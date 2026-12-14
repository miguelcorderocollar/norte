/**
 * Things docked to the bottom of the desktop window, like a thread's composer. What floats in the bottom right corner
 * (the voice note button, toasts) reads `--dock-bottom` and sits above the tallest one, so it never covers a Send button.
 */
const docked = new Map<HTMLElement, number>()
const apply = () => document.documentElement.style.setProperty("--dock-bottom", `${Math.max(0, ...docked.values())}px`)

/** A ref for a docked footer: `<footer ref={dock}>`. It keeps `--dock-bottom` right as the footer grows, shrinks and leaves. */
export function dock(el: HTMLElement | null) {
  if (!el || typeof ResizeObserver === "undefined") return
  const measure = () => {
    docked.set(el, el.offsetHeight)
    apply()
  }
  const ro = new ResizeObserver(measure)
  ro.observe(el)
  measure()
  return () => {
    ro.disconnect()
    docked.delete(el)
    apply()
  }
}
