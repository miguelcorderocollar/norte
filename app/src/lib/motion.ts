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

