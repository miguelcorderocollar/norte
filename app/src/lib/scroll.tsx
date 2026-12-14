import { useEffect, useLayoutEffect, useRef } from "react"
import { useLocation, useNavigationType } from "react-router"

/** Where each list was scrolled to, for this visit of the app. Lists are told apart by page and tab. */
const positions = new Map<string, number>()

/** The scroll key of an address: the page, plus the tab on Cards (each tab keeps its own place). */
export function scrollKey(pathname: string, search: string) {
  const tab = pathname === "/cards" ? new URLSearchParams(search).get("tab") : null
  return tab ? `${pathname}?tab=${tab}` : pathname
}

/**
 * Phone scroll memory. Going back (or switching a tab) puts a page where you left it; opening something new starts at the top.
 * The browser's own restoring is switched off: it runs before the page has its rows and gives up.
 */
export function ScrollMemory() {
  const { pathname, search } = useLocation()
  const type = useNavigationType()
  const key = scrollKey(pathname, search)
  const keyRef = useRef(key)
  const quiet = useRef(true) // while we place the page, scroll events are ours, not the user's
  const last = useRef<string | null>(null)

  useEffect(() => {
    const old = history.scrollRestoration
    history.scrollRestoration = "manual"
    let raf = 0
    const onScroll = () => {
      if (quiet.current) return
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => positions.set(keyRef.current, window.scrollY))
    }
    window.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      window.removeEventListener("scroll", onScroll)
      cancelAnimationFrame(raf)
      history.scrollRestoration = old
    }
  }, [])

  useLayoutEffect(() => {
    if (last.current === key) return
    const first = last.current === null
    last.current = key
    keyRef.current = key
    // A PUSH to a new page starts at the top; back, forward and a tab switch go to the saved place.
    const target = type === "PUSH" ? 0 : (positions.get(key) ?? 0)
    if (first && type !== "POP") {
      quiet.current = false
      return
    }
    quiet.current = true
    let frames = 0
    let raf = 0
    const stop = () => {
      quiet.current = false
      window.removeEventListener("wheel", stop)
      window.removeEventListener("touchstart", stop)
    }
    // The rows may arrive a moment after the page: keep trying until the page is tall enough (about a second).
    const place = () => {
      window.scrollTo(0, target)
      if (Math.abs(window.scrollY - target) < 2 || ++frames > 60) {
        stop()
        return
      }
      raf = requestAnimationFrame(place)
    }
    window.addEventListener("wheel", stop, { passive: true })
    window.addEventListener("touchstart", stop, { passive: true })
    place()
    return () => {
      cancelAnimationFrame(raf)
      stop()
    }
  }, [key, type])

  return null
}
