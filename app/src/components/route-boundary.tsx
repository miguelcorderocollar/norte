import { Suspense, useEffect, useState } from "react"
import { Skeleton } from "./ui/skeleton"

/** Shows its children only after `ms`, so a wait of a few frames never flashes a skeleton. */
function After({ ms, children }: { ms: number; children: React.ReactNode }) {
  const [on, setOn] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setOn(true), ms)
    return () => clearTimeout(t)
  }, [ms])
  return on ? <>{children}</> : null
}

/**
 * One boundary for every page, living in the shell. Router navigations are transitions, so while the next
 * page's code loads the current page stays on screen (no blank frame). Only a cold start, with nothing
 * to keep, reaches the fallback: a skeleton that waits 150 ms, then fades in.
 */
export function RouteBoundary({ children }: { children: React.ReactNode }) {
  return (
    <Suspense
      fallback={
        <After ms={150}>
          <div className="flex flex-col gap-3 pt-2 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-200" aria-busy="true">
            <Skeleton className="h-8 w-40" />
            <Skeleton className="h-20 w-full rounded-2xl" />
            <Skeleton className="h-20 w-full rounded-2xl" />
          </div>
        </After>
      }
    >
      {children}
    </Suspense>
  )
}
