import { useMutationState, useIsRestoring } from "@tanstack/react-query"
import { onlineManager } from "@tanstack/react-query"
import { useSyncExternalStore } from "react"
import { subscribeNotes, waitingNotes } from "@/lib/note-outbox"

const subscribe = (cb: () => void) => onlineManager.subscribe(cb)

/** A quiet note that the phone is offline and how many changes wait to be sent. Hidden when everything is normal. */
export function OfflineChip() {
  const online = useSyncExternalStore(subscribe, () => onlineManager.isOnline(), () => true)
  const restoring = useIsRestoring()
  const notes = useSyncExternalStore(subscribeNotes, waitingNotes, () => 0)
  const waiting = useMutationState({ filters: { status: "pending" }, select: (m) => m.state.isPaused }).filter(Boolean).length + notes
  if (restoring || (online && waiting === 0)) return null
  const text = online ? `Sending ${waiting}…` : waiting ? `Offline · ${waiting} to send` : "Offline"
  return (
    <div
      role="status"
      className="pointer-events-none fixed inset-x-0 top-14 z-50 flex justify-center md:top-3"
    >
      <span className="rounded-full border bg-muted px-3 py-1 text-xs font-medium text-muted-foreground shadow-sm">{text}</span>
    </div>
  )
}
