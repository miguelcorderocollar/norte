import { useEffect, useRef } from "react"
import { reducedMotion } from "@/lib/sounds"
import { cn } from "@/lib/utils"

const BARS = 40
const STEP_MS = 70
const FLOOR = 0.06

/**
 * Live level bars for a recording: the newest sound comes in on the right and moves left, like other voice apps.
 * `level` is read a few times a second (0 to 1). The bars are drawn straight onto the elements, so React doesn't re-render per frame.
 * With reduced motion the bars stay still: the timer and the dot next to it say it's recording.
 */
export function Waveform({ level, className }: { level: () => number; className?: string }) {
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (reducedMotion()) return
    const bars = Array.from(root.current?.children ?? []) as HTMLElement[]
    const levels = new Array<number>(BARS).fill(0)
    const id = window.setInterval(() => {
      levels.shift()
      levels.push(level())
      bars.forEach((b, i) => {
        b.style.transform = `scaleY(${Math.max(FLOOR, levels[i])})`
        b.style.opacity = levels[i] > FLOOR ? "1" : "0.35"
      })
    }, STEP_MS)
    return () => window.clearInterval(id)
  }, [level])
  return (
    <div ref={root} className={cn("flex h-16 items-center justify-between gap-0.5", className)} aria-hidden>
      {Array.from({ length: BARS }, (_, i) => (
        <span key={i} className="h-full w-1 rounded-full bg-brand opacity-35 transition-transform duration-75 ease-linear" style={{ transform: `scaleY(${FLOOR})` }} />
      ))}
    </div>
  )
}
