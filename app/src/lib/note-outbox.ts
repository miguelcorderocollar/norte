// Quick notes written with no connection wait here, on the phone, and go out when it's back.
// The server files a note once per clientId, so a send that is repeated (two tabs, a reload mid-send) never doubles it.
import { onlineManager } from "@tanstack/react-query"
import { toast } from "@/components/ui/toast"
import { api, ApiError } from "./api"

const KEY = "norte-note-outbox"
export type Waiting = { clientId: string; body: string }

let listeners: (() => void)[] = []
let flushing = false

const read = (): Waiting[] => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]")
    return Array.isArray(v) ? v.filter((x) => typeof x?.clientId === "string" && typeof x?.body === "string") : []
  } catch {
    return []
  }
}
const write = (list: Waiting[]) => {
  try {
    if (list.length) localStorage.setItem(KEY, JSON.stringify(list))
    else localStorage.removeItem(KEY)
  } catch {
    // Storage full or blocked: the note then only lives until the page closes.
  }
  listeners.forEach((l) => l())
}

export const waitingNotes = () => read().length
export const subscribeNotes = (cb: () => void) => {
  listeners.push(cb)
  window.addEventListener("storage", cb)
  return () => {
    listeners = listeners.filter((l) => l !== cb)
    window.removeEventListener("storage", cb)
  }
}
export const clearNoteOutbox = () => write([])

/** A request that never reached the server (as opposed to one the server refused). */
export const isNetworkError = (e: unknown) => !(e instanceof ApiError)

export function queueNote(n: Waiting) {
  const list = read()
  if (!list.some((x) => x.clientId === n.clientId)) write([...list, n])
}

/** Send what waits, oldest first, one at a time. A refused note is dropped with a toast; a network failure keeps the rest for later. */
export async function flushNotes(onSent?: () => void) {
  if (flushing || !onlineManager.isOnline()) return
  flushing = true
  try {
    for (const n of read()) {
      try {
        await api("/feedback/quick", { method: "POST", json: n })
      } catch (e) {
        if (isNetworkError(e)) break
        toast.add({ title: "A note made offline didn't go through", description: (e as Error).message, type: "error" })
      }
      write(read().filter((x) => x.clientId !== n.clientId))
      onSent?.()
    }
  } finally {
    flushing = false
  }
}
