import { useCallback, useSyncExternalStore } from "react"
import { onlineManager, useQueryClient, type QueryClient } from "@tanstack/react-query"
import { toast } from "@/components/ui/toast"
import { track } from "./analytics"
import { api } from "./api"
import { isNetworkError, queueNote, whenPlaced } from "./note-outbox"
import { playSound } from "./sounds"
import { transcribeNote, type VoiceNote } from "./voice-note"

/** The page a shared note came from. */
export type NoteSource = { url: string; title?: string }
type Input = { text: string; source?: NoteSource } | { voice: VoiceNote }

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

// The toast lives outside the router, so the shell hands over its `navigate` (see MoveFeedback).
let go: ((to: string) => void) | null = null
export const setNoteNavigator = (fn: typeof go) => {
  go = fn
}

const refresh = (qc: QueryClient) => ["threads", "thread", "home"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }))

/**
 * One-tap feedback. Returns at once: the screen shows "Filing…" in a toast while the voice note is
 * turned into text, filed, and routed to a project. The note then appears once, in the thread it was filed to
 * (the Inbox only when no place was found), and the toast says where: tap it to open the note, or Move it.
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
    if ("voice" in input) toast.update(id, { description: body.slice(0, 80) })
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
    // The model answers in a second or two. Nothing lists the note until then, so it never flashes in the Inbox first.
    const place = await whenPlaced(itemId)
    refresh(qc)
    playSound("feedback")
    const filed = !!place && !place.inbox && !place.pending
    // Routing that never answered: the server shows the note in the Inbox once it gives up waiting.
    if (place?.pending) setTimeout(() => refresh(qc), 30_000)
    toast.update(id, {
      title: filed ? `Filed in ${place.projectName ?? place.threadTitle}` : "Saved to your Inbox",
      description: filed ? place.threadTitle : "Couldn't tell which project it's for.",
      type: "success",
      timeout: 8000,
      actionProps: { children: "Move", onClick: () => openMove({ itemId, threadId: place?.threadId ?? 0 }) },
      data: place
        ? {
            onOpen: () => {
              toast.close(id)
              go?.(`/notes/${place.threadId}#i${itemId}`)
            },
          }
        : undefined,
    })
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
