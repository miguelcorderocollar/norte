import { Component, createRef, type ElementType, type HTMLAttributes, type ReactNode } from "react"
import { cn } from "@/lib/utils"
import { EASE_OUT, LEAVE_MS, MOVE_MS, lastInputWasKey } from "@/lib/motion"
import { reducedMotion } from "@/lib/sounds"

type Box = { x: number; y: number; w: number; h: number }
type Snapshot = { boxes: Map<HTMLElement, Box>; order: HTMLElement[] } | null

type Props = HTMLAttributes<HTMLElement> & {
  as?: ElementType
  children?: ReactNode
  /** A selector for the rows, when they aren't the direct children (rows inside group sections). */
  items?: string
  /** Where new rows come from: above for newest-first lists, below for oldest-first ones. */
  enterFrom?: "top" | "bottom"
}

/** More changes than this at once is a different list (a filter swap), not an edit: rows just fade in. */
const BIG_CHANGE = 12
const GHOST = "data-flip-ghost"
/** Put this on a row whose element can be replaced by an equal one (an optimistic row and its saved copy). */
export const FLIP_KEY = "data-flip-key"
const running = new WeakMap<HTMLElement, Animation>()

function rows(container: HTMLElement, selector?: string) {
  const els = selector ? container.querySelectorAll<HTMLElement>(selector) : (container.children as HTMLCollectionOf<HTMLElement>)
  return Array.from(els).filter((el) => !el.hasAttribute(GHOST))
}

/**
 * A list whose rows move instead of jumping (FLIP, with the Web Animations API, so no library). When a row
 * arrives, the rows below slide down to make room while it fades in; when one leaves (answered, snoozed,
 * filtered out), a copy fades where it was while the rest close the gap. The real DOM changes at once, so an
 * optimistic update is never held back: the motion only decorates it. Reduced motion: rows fade, nothing slides.
 *
 * It measures in getSnapshotBeforeUpdate, which runs just before React touches the DOM, so the "before" is exact.
 */
export class FlipList extends Component<Props> {
  ref = createRef<HTMLElement>()

  getSnapshotBeforeUpdate(): Snapshot {
    const c = this.ref.current
    if (!c || typeof c.animate !== "function") return null
    const box = c.getBoundingClientRect()
    if (!box.width && !box.height) return null
    const order = rows(c, this.props.items)
    const boxes = new Map<HTMLElement, Box>()
    for (const el of order) {
      const r = el.getBoundingClientRect()
      boxes.set(el, { x: r.left - box.left, y: r.top - box.top, w: r.width, h: r.height })
    }
    return { boxes, order }
  }

  componentDidUpdate(_prev: Props, _state: unknown, snap: Snapshot) {
    const c = this.ref.current
    if (!c || !snap) return
    const now = rows(c, this.props.items)
    const present = new Set(now)
    const entered = now.filter((el) => !snap.boxes.has(el))
    const kept = now.filter((el) => snap.boxes.has(el))
    const left = snap.order.filter((el) => !present.has(el))
    const sameOrder = !entered.length && !left.length && kept.every((el, i) => snap.order[i] === el)
    if (sameOrder) return
    // Keyboard actions (1 then Enter, S, typing in a filter) change the list without motion: they repeat all day.
    if (lastInputWasKey()) return

    const fade = reducedMotion()
    const big = entered.length + left.length > BIG_CHANGE
    const box = c.getBoundingClientRect()
    const vh = window.innerHeight

    // An optimistic row swapped for the saved one (a temporary id becomes the real one) is a new element, but the
    // same row: rows that can be swapped carry the same `data-flip-key` before and after. It neither leaves nor
    // arrives; it only moves, if it has to.
    const swapped = new Set<HTMLElement>()
    const twinOf = new Map<HTMLElement, HTMLElement>()
    for (const el of entered) {
      const key = el.getAttribute(FLIP_KEY)
      const twin = key && left.find((o) => !swapped.has(o) && o.getAttribute(FLIP_KEY) === key)
      if (twin) {
        swapped.add(twin).add(el)
        twinOf.set(el, twin)
      }
    }
    // Nothing but swaps (the saved copy replacing the optimistic one): nothing really changed for the reader, and
    // the saved row's extra controls shouldn't nudge the rows below a second time.
    if (twinOf.size && twinOf.size === entered.length && twinOf.size === left.length) return

    // Rows that left: a copy fades out where the row was, out of the flow, so the gap closes at once.
    if (!big)
      for (const el of left) {
        if (swapped.has(el)) continue
        const was = snap.boxes.get(el)!
        if (box.top + was.y > vh || box.top + was.y + was.h < 0) continue
        // When the list got shorter, the part of a copy below its new end would cover what follows the list: cut it.
        const room = box.height - was.y
        if (room <= 0) continue
        const g = el.cloneNode(true) as HTMLElement
        g.setAttribute(GHOST, "")
        g.setAttribute("aria-hidden", "true")
        g.inert = true
        Object.assign(g.style, {
          position: "absolute",
          top: `${was.y - c.clientTop + c.scrollTop}px`,
          left: `${was.x - c.clientLeft + c.scrollLeft}px`,
          width: `${was.w}px`,
          height: `${was.h}px`,
          margin: "0",
          pointerEvents: "none",
          boxSizing: "border-box",
          clipPath: room < was.h ? `inset(0 0 ${was.h - room}px 0)` : "",
        })
        c.prepend(g) // first, so the rows sliding into the gap pass over it
        const done = () => g.remove()
        g.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: fade ? "none" : "scale(0.98)" }], { duration: LEAVE_MS, easing: EASE_OUT, fill: "forwards" }).finished.then(done, done)
      }

    // Rows that stayed: start where they were and slide to where they are.
    if (!fade && !big)
      for (const el of [...kept, ...twinOf.keys()]) {
        const was = snap.boxes.get(twinOf.get(el) ?? el)!
        running.get(el)?.cancel()
        const r = el.getBoundingClientRect()
        const dx = was.x - (r.left - box.left)
        const dy = was.y - (r.top - box.top)
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue
        // Off screen before and after: nobody sees it move.
        if ((r.bottom < 0 || r.top > vh) && (r.bottom + dy < 0 || r.top + dy > vh)) continue
        // A long way (about a screen or more): sliding that far is a blur, so it fades in place.
        if (Math.hypot(dx, dy) > vh) {
          running.set(el, el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: LEAVE_MS, easing: EASE_OUT }))
          continue
        }
        running.set(el, el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: MOVE_MS, easing: EASE_OUT }))
      }

    // New rows: fade in, with a short drop (or rise) from the side they came from.
    const from = this.props.enterFrom === "bottom" ? 8 : -8
    for (const el of entered) {
      if (swapped.has(el)) continue
      if (big) {
        const r = el.getBoundingClientRect()
        if (r.bottom < 0 || r.top > vh) continue
      }
      const start = fade || big ? "none" : `translateY(${from}px) scale(0.98)`
      running.set(el, el.animate([{ opacity: 0, transform: start }, { opacity: 1, transform: "none" }], { duration: big ? LEAVE_MS : MOVE_MS, easing: EASE_OUT }))
    }
  }

  render() {
    const { as: As = "div", className, children, items: _items, enterFrom: _enterFrom, ...rest } = this.props
    return (
      <As ref={this.ref} className={cn("relative", className)} {...rest}>
        {children}
      </As>
    )
  }
}
