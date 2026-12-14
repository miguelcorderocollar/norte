import { useRef, useState, type PointerEvent, type ReactNode } from "react"
import { cn } from "cn"
import { haptic } from "@/lib/haptics"
import { reducedMotion } from "@/lib/sounds"
import { EASE_OUT } from "@/lib/motion"

type Props = {
  children: ReactNode
  enabled: boolean
  /** Swiping left is allowed (there is another card to move to). */
  canSkip: boolean
  onSkip: () => void
  onSnooze: () => void
}

/** How far (px) a drag must go to count, or a quick flick past FLICK_MIN. */
const THRESHOLD = 96
const FLICK_SPEED = 0.5 // px per ms
const FLICK_MIN = 40
const FLY_MS = 160
const IGNORE = "input, textarea, select, [contenteditable], [role='slider'], [data-no-swipe]"

/**
 * Tinder-style swipe on touch: left skips, right snoozes. The card follows the finger with a light tilt
 * and snaps back when you let go too early. Vertical scrolling stays with the browser (touch-action: pan-y).
 */
export function SwipeCard({ children, enabled, canSkip, onSkip, onSnooze }: Props) {
  const [dx, setDx] = useState(0)
  const [phase, setPhase] = useState<"idle" | "drag" | "back" | "out">("idle")
  const start = useRef<{ id: number; x: number; y: number; t: number; locked: boolean } | null>(null)
  // Whether the drag is past the threshold: one pulse each time that changes.
  const past = useRef(false)

  if (!enabled) return <>{children}</>

  const reset = () => {
    start.current = null
    setPhase("back")
    setDx(0)
  }

  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse" || !e.isPrimary || phase === "out") return
    if ((e.target as HTMLElement).closest(IGNORE)) return
    start.current = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, locked: false }
    past.current = false
  }

  const move = (e: PointerEvent<HTMLDivElement>) => {
    const s = start.current
    if (!s || s.id !== e.pointerId) return
    const mx = e.clientX - s.x
    const my = e.clientY - s.y
    if (!s.locked) {
      if (Math.abs(mx) < 10 && Math.abs(my) < 10) return
      if (Math.abs(my) > Math.abs(mx)) {
        start.current = null // a scroll, not a swipe
        return
      }
      s.locked = true
      e.currentTarget.setPointerCapture(e.pointerId)
      setPhase("drag")
    }
    const over = Math.abs(mx) >= THRESHOLD && (mx > 0 || canSkip)
    if (over !== past.current) haptic("tick")
    past.current = over
    // Skip needs somewhere to go: with nothing after this card, left resists.
    setDx(mx < 0 && !canSkip ? mx * 0.15 : mx)
  }

  const up = (e: PointerEvent<HTMLDivElement>) => {
    const s = start.current
    if (!s || s.id !== e.pointerId) return
    start.current = null
    if (!s.locked) return
    const mx = e.clientX - s.x
    const speed = Math.abs(mx) / Math.max(1, e.timeStamp - s.t)
    const go = Math.abs(mx) >= THRESHOLD || (speed >= FLICK_SPEED && Math.abs(mx) >= FLICK_MIN)
    const dir = mx < 0 ? "skip" : "snooze"
    if (!go || (dir === "skip" && !canSkip)) return reset()
    const act = dir === "skip" ? onSkip : onSnooze
    // A quick flick never crossed the threshold: it still gets its pulse.
    if (!past.current) haptic("tick")
    if (reducedMotion()) {
      setPhase("idle")
      setDx(0)
      return act()
    }
    setPhase("out")
    setDx((mx < 0 ? -1 : 1) * window.innerWidth)
    window.setTimeout(act, FLY_MS)
  }

  const progress = Math.min(1, Math.abs(dx) / THRESHOLD)
  const tilt = reducedMotion() ? 0 : Math.max(-8, Math.min(8, dx / 20))
  const label = dx < 0 ? "Skip" : "Snooze until tomorrow"

  return (
    <div
      className="relative touch-pan-y"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={reset}
    >
      {dx !== 0 && phase !== "idle" && (
        <div
          aria-hidden
          className={cn(
            "pointer-events-none absolute top-2 z-10 rounded-md border bg-card px-3 py-1 text-sm font-semibold",
            dx < 0 ? "right-2 text-muted-foreground" : "left-2 text-primary"
          )}
          style={{ opacity: progress }}
        >
          {label}
        </div>
      )}
      <div
        onTransitionEnd={() => phase === "back" && setPhase("idle")}
        style={{
          transform: dx || phase !== "idle" ? `translateX(${dx}px) rotate(${tilt}deg)` : undefined,
          transformOrigin: "50% 100%",
          // Flung out or snapping back, it keeps the finger's speed and settles: ease-out both ways, never ease-in.
          transition: phase === "drag" || reducedMotion() ? "none" : `transform ${phase === "out" ? FLY_MS : 200}ms ${EASE_OUT}`,
        }}
        className={cn(phase === "drag" && "select-none")}
      >
        {children}
      </div>
    </div>
  )
}
