import { useRef } from "react"

const MIN = 56 // px: a deliberate swipe
const EDGE = 24 // px: the left edge is the system's "back" swipe

/** -1: go to the previous tab (swiped right), 1: the next (swiped left), 0: not a tab swipe (too short, or mostly vertical). */
export function swipeStep(dx: number, dy: number): -1 | 0 | 1 {
  if (Math.abs(dx) < MIN || Math.abs(dx) < Math.abs(dy) * 1.8) return 0
  return dx < 0 ? 1 : -1
}

/** The tab to go to for a swipe, or null at either end. */
export function swipeTarget<T extends string>(tabs: readonly T[], current: T, step: -1 | 0 | 1): T | null {
  if (!step) return null
  return tabs[tabs.indexOf(current) + step] ?? null
}

/**
 * Touch handlers for a phone tab view: swipe sideways to change tab. Decided when the finger lifts, so vertical scrolling is never touched.
 * Starts on inputs, buttons that scroll sideways (`data-no-swipe`) or at the screen edge are ignored.
 */
export function useSwipeTabs(onStep: (step: -1 | 1) => void) {
  const start = useRef<{ x: number; y: number } | null>(null)
  return {
    onTouchStart: (e: React.TouchEvent) => {
      const t = e.touches[0]
      const el = e.target as HTMLElement
      start.current = e.touches.length > 1 || t.clientX < EDGE || el.closest("input, textarea, [data-no-swipe]") ? null : { x: t.clientX, y: t.clientY }
    },
    onTouchEnd: (e: React.TouchEvent) => {
      const s = start.current
      start.current = null
      if (!s) return
      const t = e.changedTouches[0]
      const step = swipeStep(t.clientX - s.x, t.clientY - s.y)
      if (step) onStep(step)
    },
    onTouchCancel: () => {
      start.current = null
    },
  }
}
