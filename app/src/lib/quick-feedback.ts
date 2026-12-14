import { useCallback, useSyncExternalStore } from "react"
import { onlineManager, useQueryClient, type QueryClient } from "@tanstack/react-query"
import type { FeedbackItem, FeedbackThread } from "@shared/model"
import { toast } from "@/components/ui/toast"
import { track } from "./analytics"
import { api } from "./api"
import { isNetworkError, queueNote } from "./note-outbox"
import { sent } from "./sounds"
import { transcribeNote, type VoiceNote } from "./voice-note"

/** The page a shared note came from. */
export type NoteSource = { url: string; title?: string }
type Input = { text: string; source?: NoteSource } | { voice: VoiceNote }

export type Placement = { itemId: number; threadId: number; threadTitle: string; projectId: string | null; projectName: string | null; inbox: boolean; pending: boolean }

// Which note the Move sheet is open for. A tiny store so a toast button anywhere can open it.
type MoveTarget = { itemId: number; threadId: number } | null
let moveTarget: MoveTarget = null
const listeners = new Set<() => void>()
export const openMove = (t: NonNullable<MoveTarget>) => {
  moveTarget = t
  listeners.forEach((l) => l())
}
export const closeMove = () => {
  moveTarget = null
  listeners.forEach((l) => l())
}
export const useMoveTarget = () =>
  useSyncExternalStore(
    (cb) => (listeners.add(cb), () => listeners.delete(cb)),
    () => moveTarget,
  )

let tempId = -1_000_000

/** Put the note into the Inbox in the lists at once, "Filing…", so it is there before the server answers. */
function showFiling(qc: QueryClient, body: string) {
  const inbox = qc.getQueryData<FeedbackThread[]>(["threads", null])?.find((t) => t.isInbox)
  if (!inbox) return
  const t = Date.now()
  const item: FeedbackItem = {
    id: tempId--,
    threadId: inbox.id,
    author: "me",
    authorName: null,
    body,
    title: body.split(/\s+/).slice(0, 8).join(" "),
    titleSource: "fallback",
    tag: null,
    tagSource: null,
    links: [], relations: [], statusNote: null, statusNoteAt: null, sourceUrl: null, sourceTitle: null,
    status: "new",
    filing: true,
    seenByAgentAt: null,
    seenByMeAt: t,
    createdAt: t,
    updatedAt: t,
    comments: [],
  }
  qc.setQueryData<{ thread: FeedbackThread; items: FeedbackItem[] }>(["thread", inbox.id], (d) => d && { thread: { ...d.thread, itemCount: d.thread.itemCount + 1 }, items: [...d.items, item] })
  qc.setQueriesData<FeedbackThread[]>({ queryKey: ["threads"] }, (l) => l?.map((x) => (x.id === inbox.id ? { ...x, itemCount: x.itemCount + 1 } : x)))
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

const refresh = (qc: QueryClient) => ["threads", "thread", "home"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }))

/**
 * One-tap feedback. Returns at once: the screen shows "Filing…" in a toast while the voice note is
 * turned into text, filed, and routed to a project. The toast then says where it went, with a Move button.
 * Nothing is lost: a failure keeps the words or the recording and offers Retry.
 */
function quickSend(qc: QueryClient, input: Input, clientId: string = crypto.randomUUID()) {
  const id = toast.add({ title: "Filing…", description: "voice" in input ? "Turning your note into text" : input.text.slice(0, 80), type: "loading", timeout: 0 })
  // The same id on a Retry: if the first try did reach the server, it's filed once, not twice.
  const retry = (what: Input, sameId = false) => {
    toast.close(id)
    quickSend(qc, what, sameId ? clientId : undefined)
  }
  void (async () => {
    let body: string
    const source = "text" in input ? input.source : undefined
    const fields = source ? { sourceUrl: source.url, sourceTitle: source.title } : {}
    try {
      body = "voice" in input ? await input.voice.text : input.text
    } catch (e) {
      const voice = (input as { voice: VoiceNote }).voice
      toast.update(id, {
        title: "Couldn't turn your note into text",
        description: `${(e as Error).message.replace(/\.?$/, ".")} Your recording is kept.`,
        type: "error",
        timeout: 0,
        actionProps: { children: "Retry", onClick: () => retry({ voice: transcribeNote(voice.blob, voice.prefix) }) },
      })
      return
    }
    showFiling(qc, body)
    sent("feedback", "Noted")
    let itemId: number
    // No connection: keep the note on the phone; it goes out (once, by clientId) when we're back.
    const keep = () => {
      queueNote({ clientId, body, ...fields })
      toast.update(id, { title: "Saved on this phone", description: "It goes out when you're back online.", type: "success", timeout: 6000 })
    }
    if (!onlineManager.isOnline()) return keep()
    try {
      ;({ itemId } = await api<{ itemId: number; threadId: number }>("/feedback/quick", { method: "POST", json: { body, clientId, ...fields } }))
    } catch (e) {
      if (isNetworkError(e)) return keep()
      refresh(qc)
      toast.update(id, {
        title: "Your note didn't go through",
        description: (e as Error).message,
        type: "error",
        timeout: 0,
        actionProps: { children: "Retry", onClick: () => retry({ text: body, source }, true) },
      })
      return
    }
    refresh(qc)
    // The model answers in a second or two. Look a few times, then say where it ended up.
    let place: Placement | null = null
    for (let i = 0; i < 20; i++) {
      await wait(i === 0 ? 700 : 1200)
      place = await api<Placement>(`/feedback/items/${itemId}/placement`).catch(() => null)
      if (place && !place.pending) break
    }
    refresh(qc)
    const move = { children: "Move", onClick: () => openMove({ itemId, threadId: place?.threadId ?? 0 }) }
    if (!place || place.inbox || place.pending)
      toast.update(id, { title: "Saved to your Inbox", description: "Couldn't tell which project it's for. Move it when you like.", type: "success", timeout: 8000, actionProps: move })
    else toast.update(id, { title: `Filed in ${place.projectName ?? place.threadTitle}`, description: place.threadTitle, type: "success", timeout: 8000, actionProps: move })
  })()
}

export function useQuickFeedback() {
  const qc = useQueryClient()
  return useCallback(
    (input: Input) => {
      track("quick_note", { via: "voice" in input ? "voice" : "text" })
      quickSend(qc, input)
    },
    [qc],
  )
}
