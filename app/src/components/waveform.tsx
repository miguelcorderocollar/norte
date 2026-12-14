import { useEffect, useRef } from "react"
import { reducedMotion } from "@/lib/sounds"
import { cn } from "@/lib/utils"

const STEP_MS = 70
const FLOOR = 0.06

/**
 * Live level bars for a recording: the newest sound comes in on the right and moves left, like other voice apps.
 * `level` is read a few times a second (0 to 1). The bars are drawn straight onto the elements, so React doesn't re-render per frame.
 * With reduced motion the bars stay still: the timer and the dot next to it say it's recording.
 * `bars` is how many to draw: 40 for the panel, a handful for the small pill.
 */
export function Waveform({ level, className, bars: count = 40 }: { level: () => number; className?: string; bars?: number }) {
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (reducedMotion()) return
    const bars = Array.from(root.current?.children ?? []) as HTMLElement[]
    const levels = new Array<number>(count).fill(0)
    const id = window.setInterval(() => {
      levels.shift()
      levels.push(level())
      bars.forEach((b, i) => {
        b.style.transform = `scaleY(${Math.max(FLOOR, levels[i])})`
        b.style.opacity = levels[i] > FLOOR ? "1" : "0.35"
      })
    }, STEP_MS)
    return () => window.clearInterval(id)
  }, [level, count])
  return (
    <div ref={root} className={cn("flex h-16 items-center justify-between gap-0.5", className)} aria-hidden>
      {Array.from({ length: count }, (_, i) => (
        <span key={i} className="h-full w-1 rounded-full bg-brand opacity-35 transition-transform duration-75 ease-linear" style={{ transform: `scaleY(${FLOOR})` }} />
      ))}
    </div>
  )
}
