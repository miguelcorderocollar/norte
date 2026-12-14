import { useSyncExternalStore } from "react"
import { cn } from "@/lib/utils"

// The phone top bar has one place for the page's heading. The shell renders the slot; `PageHeader` fills it
// through a portal, so a page states its title once and the bar shows it. A tiny store, not context, because
// the slot and the pages that fill it sit in different branches of the tree.
let slot: HTMLElement | null = null
const listeners = new Set<() => void>()
const setSlot = (el: HTMLElement | null) => {
  if (slot === el) return
  slot = el
  listeners.forEach((l) => l())
}
const subscribe = (cb: () => void) => {
  listeners.add(cb)
  return () => void listeners.delete(cb)
}

/** Where the page heading lands in the phone top bar. Render it once, in the shell. */
export function BarSlot({ className }: { className?: string }) {
  return <div ref={setSlot} className={cn("flex min-w-0 flex-1 items-center gap-1", className)} />
}

/** The slot's element, or null while there is no phone top bar on screen. */
export function useBarSlot() {
  return useSyncExternalStore(
    subscribe,
    () => slot,
    () => null,
  )
}
