import { useEffect, useState } from "react"

/**
 * How much of the bottom of the screen the on-screen keyboard covers, and how tall the visible area is.
 *
 * iOS Safari and Android Chrome (108+) both leave the layout viewport alone when the keyboard opens and shrink
 * only the visual viewport, so a `position: fixed; bottom: 0` box ends up behind the keyboard. Measuring the
 * visual viewport tells us where its bottom edge really is. (`interactive-widget=resizes-content` would make
 * Android resize the whole layout instead, but iOS ignores it, and it would move the tab bar too.)
 * `top` is how far the visible area has scrolled down the page (iOS does this to show a focused field), for things
 * pinned to the top edge of what you can see. `enabled` keeps the listeners off while nothing needs them.
 */
export function useKeyboardInset(enabled: boolean) {
  const [box, setBox] = useState({ inset: 0, height: 0, top: 0 })
  useEffect(() => {
    const vv = window.visualViewport
    if (!enabled || !vv) return
    const read = () => {
      const inset = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop))
      const height = Math.round(vv.height)
      const top = Math.max(0, Math.round(vv.offsetTop))
      setBox((cur) => (cur.inset === inset && cur.height === height && cur.top === top ? cur : { inset, height, top }))
    }
    read()
    vv.addEventListener("resize", read)
    vv.addEventListener("scroll", read)
    return () => {
      vv.removeEventListener("resize", read)
      vv.removeEventListener("scroll", read)
    }
  }, [enabled])
  return box
}
