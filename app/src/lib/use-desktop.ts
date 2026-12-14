import { useSyncExternalStore } from "react"

/** From this width the app is the desktop layout: a sidebar, and two panes on Cards and Notes (design/desktop/README.md). */
export const DESKTOP_QUERY = "(min-width: 1024px)"

const subscribe = (cb: () => void) => {
  const mq = window.matchMedia(DESKTOP_QUERY)
  mq.addEventListener("change", cb)
  return () => mq.removeEventListener("change", cb)
}

/** True on a window at least 1024px wide. Only the layout changes: the data hooks are the same as on the phone. */
export function useIsDesktop() {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(DESKTOP_QUERY).matches,
    () => false,
  )
}
