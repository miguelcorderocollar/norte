import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react"
import type { HugeiconsIconProps } from "@hugeicons/react"
import { cn } from "@/lib/utils"
import { EASE_OUT } from "@/lib/motion"
import { haptic } from "@/lib/haptics"
import { reducedMotion } from "@/lib/sounds"
import { Icon } from "./icons"

/** What waits behind one side of a row. */
export type SwipeAction = {
  icon: HugeiconsIconProps["icon"]
  label: string
  /** The label once the swipe is far enough for `onFull`. */
  fullLabel?: string
  /** Let go past the short threshold (and short of a full swipe, when there is an `onFull`). */
  onRelease?: () => void
  /** A full swipe. */
  onFull?: () => void
  /** The row flies off before `onFull` runs: for actions that take the row out of the list. */
  leaves?: boolean
}

export const LOCK = 10 // px before the direction is decided
export const SHORT = 64 // px: far enough to mean it
const EDGE = 24 // px: both edges are the system's "back" swipe (left on iOS, either side on Android)
const FLICK_SPEED = 0.5 // px per ms
const FLICK_MIN = 110
const HOLD = 24 // px: once a level is reached it holds until the finger comes back this far, so resting on a threshold doesn't flicker
const FLY_MS = 160
const BACK_MS = 200

/** How far a full swipe is, for a row this wide: about half of it. */
export const fullAt = (width: number) => Math.max(SHORT + 40, Math.min(width * 0.5, 200))

/**
 * What letting go does. A quick flick counts as a full swipe only where a full swipe is the side's one action
 * (go with the pick): next to a short action (the snooze menu), a flick would make it a guess.
 */
export function swipeOutcome(action: SwipeAction | undefined, distance: number, width: number, speed = 0, held: SwipeLevel = "none"): SwipeLevel {
  if (!action) return "none"
  const flick = !action.onRelease && speed >= FLICK_SPEED && distance >= FLICK_MIN
  if (flick && action.onFull) return "full"
  return swipeLevel(action, distance, width, held)
}

export type SwipeLevel = "full" | "release" | "none"

/**
 * The level a row shows at this distance. `held` is the level it showed a moment ago: a level is kept until the
 * finger comes back HOLD px past its threshold, so a finger resting right on a threshold doesn't flicker.
 */
export function swipeLevel(action: SwipeAction | undefined, distance: number, width: number, held: SwipeLevel = "none"): SwipeLevel {
  if (!action) return "none"
  const slack = (level: SwipeLevel) => (held === level || (level === "release" && held === "full") ? HOLD : 0)
  if (action.onFull && distance >= fullAt(width) - slack("full")) return "full"
  if (action.onRelease && distance >= SHORT - slack("release")) return "release"
  return "none"
}

type Props = {
  children: ReactNode
  enabled?: boolean
  /** Shown when the row is pulled to the right (it sits on the left). */
  right?: SwipeAction
  /** Shown when the row is pulled to the left. */
  left?: SwipeAction
  className?: string
}

/**
 * Gmail-style swipes on a list row, touch only: the row follows the finger and the action waits behind it.
 * The direction locks after 10px, so scrolling the list never starts a swipe (touch-action: pan-y leaves
 * vertical movement to the browser). Mouse and keyboard are untouched: desktop rows keep their keys.
 */
export function SwipeRow({ children, enabled = true, right, left, className }: Props) {
  const [dx, setDx] = useState(0)
  const [phase, setPhase] = useState<"idle" | "drag" | "back" | "out">("idle")
  // The level shown while dragging (see swipeLevel); letting go does what it shows.
  const level = useRef<SwipeLevel>("none")
  const [shownLevel, setShownLevel] = useState<SwipeLevel>("none")
  const start = useRef<{ id: number; x: number; y: number; t: number; locked: boolean; width: number } | null>(null)
  const swiped = useRef(false)
  const timers = useRef<number[]>([])
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), [])

  if (!enabled || (!right && !left)) return <div className={className}>{children}</div>

  const back = () => {
    start.current = null
    level.current = "none"
    setShownLevel("none")
    // Nothing to animate back from (a scroll took over before the row moved): straight to idle, or no transitionend ever comes.
    setPhase(reducedMotion() || dx === 0 ? "idle" : "back")
    setDx(0)
  }

  const down = (e: PointerEvent<HTMLDivElement>) => {
    swiped.current = false
    if (e.pointerType === "mouse" || !e.isPrimary || phase === "out" || e.clientX < EDGE || e.clientX > window.innerWidth - EDGE) return
    start.current = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, locked: false, width: e.currentTarget.offsetWidth }
  }

  const move = (e: PointerEvent<HTMLDivElement>) => {
    const s = start.current
    if (!s || s.id !== e.pointerId) return
    const mx = e.clientX - s.x
    const my = e.clientY - s.y
    if (!s.locked) {
      if (Math.abs(mx) < LOCK && Math.abs(my) < LOCK) return
      if (Math.abs(my) > Math.abs(mx)) {
        start.current = null // a scroll, not a swipe
        return
      }
      s.locked = true
      swiped.current = true
      e.currentTarget.setPointerCapture(e.pointerId)
      setPhase("drag")
    }
    // A side with nothing behind it resists.
    const next = (mx > 0 ? right : left) ? mx : mx * 0.15
    // Crossing back over the middle changes side: nothing is held there.
    if (Math.sign(next) !== Math.sign(dx)) level.current = "none"
    const now = swipeLevel(mx > 0 ? right : left, Math.abs(next), s.width, level.current)
    // One pulse as a threshold is crossed (either way), never on every move.
    if (now !== level.current) haptic("tick")
    level.current = now
    setShownLevel(level.current)
    setDx(next)
  }

  const up = (e: PointerEvent<HTMLDivElement>) => {
    const s = start.current
    if (!s || s.id !== e.pointerId) return
    start.current = null
    if (!s.locked) return
    const mx = e.clientX - s.x
    const action = mx > 0 ? right : left
    const outcome = swipeOutcome(action, Math.abs(mx), s.width, Math.abs(mx) / Math.max(1, e.timeStamp - s.t), level.current)
    if (outcome === "none" || !action) return back()
    if (outcome === "release") {
      back()
      return action.onRelease!()
    }
    if (!action.leaves || reducedMotion()) {
      back()
      return action.onFull!()
    }
    // Off it goes, then the action. The list usually drops the row; if it stays (the All tab), it comes back.
    setPhase("out")
    setDx((mx < 0 ? -1 : 1) * (s.width + 16))
    timers.current.push(window.setTimeout(() => action.onFull!(), FLY_MS), window.setTimeout(back, FLY_MS + 350))
  }

  const action = dx > 0 ? right : left
  const active = dx !== 0 || phase !== "idle"
  const shown = phase === "drag" ? shownLevel : "none"
  const full = !!action?.onFull && (phase === "out" || shown === "full")
  const armed = full || shown === "release"

  return (
    <div
      className={cn("relative touch-pan-y", active && "overflow-hidden rounded-xl", className)}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={back}
      // The tap that ends a swipe is not a tap on the row.
      onClickCapture={(e) => {
        if (!swiped.current) return
        swiped.current = false
        e.preventDefault()
        e.stopPropagation()
      }}
    >
      {active && action && (
        <div
          aria-hidden
          className={cn(
            "absolute inset-0 flex items-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors duration-150",
            dx > 0 ? "justify-start" : "justify-end",
            full ? "bg-primary text-primary-foreground" : armed ? "bg-muted text-foreground" : "bg-muted text-muted-foreground",
          )}
        >
          <Icon icon={action.icon} size={18} className={cn("shrink-0", dx < 0 && "order-last")} />
          <span className="truncate">{(full && action.fullLabel) || action.label}</span>
        </div>
      )}
      <div
        onTransitionEnd={(e) => e.target === e.currentTarget && phase === "back" && setPhase("idle")}
        style={{
          transform: active ? `translateX(${dx}px)` : undefined,
          // Flung out or snapping back, it keeps the finger's speed and settles: ease-out both ways.
          transition: phase === "drag" || phase === "idle" ? "none" : `transform ${phase === "out" ? FLY_MS : BACK_MS}ms ${EASE_OUT}`,
        }}
        className={cn("relative", phase === "drag" && "select-none")}
      >
        {children}
      </div>
    </div>
  )
}
