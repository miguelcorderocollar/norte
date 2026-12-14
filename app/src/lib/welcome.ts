import { useSyncExternalStore } from "react"

// The welcome tour (#200) is one sheet for the whole app. It opens itself on a first visit and again from Settings,
// so the open state lives here, outside any one screen.
let open = false
const listeners = new Set<() => void>()
const set = (next: boolean) => {
  if (open === next) return
  open = next
  listeners.forEach((l) => l())
}

export const openWelcome = () => set(true)
export const closeWelcome = () => set(false)

export function useWelcomeOpen() {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => open,
    () => false,
  )
}

/** Screenshots and tests turn the first-visit tour off with `localStorage["norte.welcome"] = "off"` (`npm run shot` does). */
export function welcomeSuppressed() {
  try {
    return localStorage.getItem("norte.welcome") === "off"
  } catch {
    return false
  }
}
