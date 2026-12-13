import { useEffect, useSyncExternalStore, type ReactNode } from "react"
import { Tick02Icon } from "@hugeicons/core-free-icons"
import { cn } from "@/lib/utils"
import { useSettings } from "@/lib/api"
import { configureFeel, getTick, reducedMotion, subscribeTick } from "@/lib/sounds"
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
          "flex items-center gap-1.5 rounded-lg bg-foreground px-3.5 py-1.5 text-sm font-semibold text-background shadow-md animate-in fade-in duration-150",
          !reducedMotion() && "slide-in-from-bottom-2",
        )}
      >
        <Icon icon={Tick02Icon} size={16} />
        {tick.label}
      </span>
    </div>
  )
}

/** The next card arrives: slides in, or fades in when motion is reduced. Give it a key that changes per card. */
export function Arrive({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("animate-in fade-in duration-200", !reducedMotion() && "slide-in-from-right-6", className)}>{children}</div>
}
