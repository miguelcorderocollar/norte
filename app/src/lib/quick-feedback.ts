import { useCallback, useSyncExternalStore } from "react"
import { onlineManager, useQueryClient, type QueryClient } from "@tanstack/react-query"
import { toast } from "@/components/ui/toast"
import { track } from "./analytics"
import { api } from "./api"
import { uploadImages, type PendingImage } from "./attachments"
import { isNetworkError, queueNote, whenPlaced } from "./note-outbox"
import { playSound } from "./sounds"
import { transcribeNote, type VoiceNote } from "./voice-note"

/** The page a shared note came from. */
export type NoteSource = { url: string; title?: string }
export type QuickNoteInput = ({ text: string; source?: NoteSource } | { voice: VoiceNote }) & { images?: PendingImage[] }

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

// The notes being processed, each with its current step. The pill in QuickFeedback shows the newest.
export type NoteStep = "Transcribing" | "Filing"
type Working = { id: string; step: NoteStep }
let working: Working[] = []
const setStep = (id: string, step: NoteStep | null) => {
  working = step ? (working.some((w) => w.id === id) ? working.map((w) => (w.id === id ? { id, step } : w)) : [...working, { id, step }]) : working.filter((w) => w.id !== id)
  listeners.forEach((l) => l())
}
export const useWorking = () =>
  useSyncExternalStore(
    (cb) => (listeners.add(cb), () => listeners.delete(cb)),
    () => working,
  )

const refresh = (qc: QueryClient) => ["threads", "thread", "home"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }))

/**
 * One-tap feedback. Returns at once: a small pill shows the step (Transcribing, Filing) while the note is
 * turned into text, filed, and routed to a project. The note then appears once, in the thread it was filed to
 * (the Inbox only when no place was found), and the toast says where: tap it to open the note, or Move it.
 * Nothing is lost: a failure keeps the words or the recording and offers Retry.
 */
function quickSend(qc: QueryClient, input: QuickNoteInput, clientId: string = crypto.randomUUID(), uploaded?: string[]) {
  // While it works, only a small pill shows the step (no text from the note). A toast comes only when it's done or went wrong.
  const id = crypto.randomUUID()
  setStep(id, "voice" in input ? "Transcribing" : "Filing")
  let toastId: string | undefined
  const say = (o: Parameters<typeof toast.add>[0]) => {
    setStep(id, null)
    if (toastId) toast.update(toastId, o)
    else toastId = toast.add(o)
  }
  // The same id on a Retry: if the first try did reach the server, it's filed once, not twice.
  const retry = (what: QuickNoteInput, sameId = false, attachments?: string[]) => {
    if (toastId) toast.close(toastId)
    quickSend(qc, what, sameId ? clientId : undefined, attachments)
  }
  void (async () => {
    let body: string
    const source = "text" in input ? input.source : undefined
    const fields = source ? { sourceUrl: source.url, sourceTitle: source.title } : {}
    try {
      body = "voice" in input ? await input.voice.text : input.text
    } catch (e) {
      const voice = (input as { voice: VoiceNote }).voice
      say({
        title: "Couldn't transcribe your note",
        description: `${(e as Error).message.replace(/\.?$/, ".")}`,
        type: "error",
        timeout: 0,
        actionProps: { children: "Retry", onClick: () => retry({ voice: transcribeNote(voice.blob, voice.prefix), images: input.images }) },
      })
      return
    }
    if ("voice" in input) setStep(id, "Filing")
    let itemId: number
    // No connection: keep the note on the phone; it goes out (once, by clientId) when we're back.
    const keep = () => {
      queueNote({ clientId, body, ...fields })
      say({ title: "Saved on this phone", description: "It goes out when you're back online.", type: "success", timeout: 6000 })
    }
    const hasImages = !!input.images?.length
    if (!hasImages && !onlineManager.isOnline()) return keep()
    let attachments = uploaded
    try {
      if (!attachments && input.images?.length) attachments = await uploadImages(input.images)
      ;({ itemId } = await api<{ itemId: number; threadId: number }>("/feedback/quick", { method: "POST", json: { body, clientId, attachments, ...fields } }))
    } catch (e) {
      if (!hasImages && isNetworkError(e)) return keep()
      refresh(qc)
      say({
        title: "Your note didn't go through",
        description: (e as Error).message,
        type: "error",
        timeout: 0,
        actionProps: { children: "Retry", onClick: () => retry({ text: body, source, images: input.images }, true, attachments) },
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
    say({
      title: filed ? `Filed in ${place.projectName ?? place.threadTitle}` : "Saved to your Inbox",
      description: filed ? place.threadTitle : "Couldn't tell which project it's for.",
      type: "success",
      timeout: 8000,
      actionProps: { children: "Move", onClick: () => openMove({ itemId, threadId: place?.threadId ?? 0 }) },
      data: place
        ? {
            onOpen: () => {
              if (toastId) toast.close(toastId)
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
    (input: QuickNoteInput) => {
      track("quick_note", { via: "voice" in input ? "voice" : "text" })
      quickSend(qc, input)
    },
    [qc],
  )
}
