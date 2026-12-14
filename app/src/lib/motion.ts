import { useState } from "react"

/** The curves in index.css (`--ease-out`, `--ease-in-out`), for code that animates with `element.animate()`. */
export const EASE_OUT = "cubic-bezier(0.23, 1, 0.32, 1)"
export const EASE_IN_OUT = "cubic-bezier(0.77, 0, 0.175, 1)"

/** How long list motion takes: rows that move or arrive, and rows that leave (exits are shorter). */
export const MOVE_MS = 200
export const LEAVE_MS = 150

// Was the last thing the user did a key press? Keyboard actions (J, K, X, 1 to 4) repeat all day, so they
// change the screen without motion. A tap or click animates as usual.
let lastInput: "pointer" | "key" = "pointer"
if (typeof window !== "undefined") {
  window.addEventListener("pointerdown", () => (lastInput = "pointer"), { capture: true, passive: true })
  window.addEventListener(
    "keydown",
    (e) => {
      if (!e.metaKey && !e.ctrlKey && !e.altKey) lastInput = "key"
    },
    { capture: true, passive: true },
  )
}
export const lastInputWasKey = () => lastInput === "key"


/** Scroll whatever scrolls `el` (the page on a phone, the main pane on a computer) back to the top, at once. */
export function toTop(el: HTMLElement | null) {
  for (let p = el?.parentElement; p && p !== document.body; p = p.parentElement) {
    if (p.scrollTop > 0 && /(auto|scroll)/.test(getComputedStyle(p).overflowY)) {
      p.scrollTop = 0
      return
    }
  }
  if (window.scrollY > 0) window.scrollTo(0, 0)
}

/**
 * For a dialog: was it opened (or closed) from the keyboard? Then it appears and goes at once. Read when `open`
 * changes, so a click inside it later doesn't change the answer.
 */
export function useByKey(open: boolean) {
  const [seen, setSeen] = useState({ open, key: false })
  if (seen.open !== open) setSeen({ open, key: lastInputWasKey() })
  return seen.open === open ? seen.key : lastInputWasKey()
}
