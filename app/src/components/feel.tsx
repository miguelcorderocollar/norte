import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react"
import { Tick02Icon } from "@hugeicons/core-free-icons"
import { cn } from "@/lib/utils"
import { useSettings } from "@/lib/api"
import { configureFeel, getTick, subscribeTick } from "@/lib/sounds"
import { lastInputWasKey } from "@/lib/motion"
import { Icon } from "./icons"

/** Keeps the sound and motion settings in step, and shows the brief "Sent" tick. Mount once in the shell. */
export function Feel() {
  const { data } = useSettings()
  useEffect(() => {
    if (data) configureFeel(data)
  }, [data])
  const tick = useSyncExternalStore(subscribeTick, getTick)
  if (!tick) return null
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-24 z-50 flex justify-center md:bottom-8" role="status">
      <span
        key={tick.n}
        className={cn(
          "flex items-center gap-1.5 rounded-lg bg-foreground px-3.5 py-1.5 text-sm font-semibold text-background shadow-md",
          tick.leaving ? "animate-out fade-out slide-out-to-bottom-1 fill-mode-forwards duration-150" : "animate-in fade-in slide-in-from-bottom-2 duration-150",
        )}
      >
        <Icon icon={Tick02Icon} size={16} />
        {tick.label}
      </span>
    </div>
  )
}

/**
 * The next card arrives from the right (forward), as the last one leaves to the left (`ghostOut`). Reduced
 * motion: it fades. After a key press (X, 1 to 4) it just appears. Give it a key that changes per card.
 */
export function Arrive({ children, className }: { children: ReactNode; className?: string }) {
  // Decided once, when the card arrives: a later click inside it must not replay the entrance.
  const [animate] = useState(() => !lastInputWasKey())
  return <div className={cn(animate && "animate-in fade-in slide-in-from-right-6 duration-200", className)}>{children}</div>
}
