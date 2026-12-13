import { useSyncExternalStore } from "react"

/** What you had typed or picked for a card whose send failed. Kept so nothing is lost and nothing yanks you back. */
export type Draft = { mode?: "reply" | "ask" | "note"; text?: string; picked?: string | null }
export type StoredDraft = Draft & { n: number }

const drafts = new Map<number, StoredDraft>()
let failed: readonly number[] = []
let counter = 0
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** A send for this card failed: keep its draft and, unless it never left your screen (a note), mark it so queues put it at the back. */
export function setDraft(id: number, d: Draft, queueLast = true) {
  drafts.set(id, { ...d, n: ++counter })
  if (queueLast && !failed.includes(id)) failed = [...failed, id]
  emit()
}

/** You're sending again, so the old draft no longer applies. */
export function clearDraft(id: number) {
  if (!drafts.delete(id)) return
  failed = failed.filter((x) => x !== id)
  emit()
}

export const useDraft = (id: number) => useSyncExternalStore(subscribe, () => drafts.get(id))
export const useFailedIds = () => useSyncExternalStore(subscribe, () => failed)
