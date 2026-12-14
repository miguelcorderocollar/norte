import { useEffect, useRef, useState } from "react"
import { lastInputWasKey } from "@/lib/motion"
import { cn } from "@/lib/utils"
import { Compass } from "../icons"

/** Two panes that fill the window: a list with its own scroll on the left, the chosen thing on the right. */
export function TwoPane({ list, detail }: { list: React.ReactNode; detail: React.ReactNode }) {
  return (
    <div className="flex h-full min-w-0">
      {list}
      {detail}
    </div>
  )
}

/** The list pane: a fixed header (title, tabs, filters) over rows that scroll. */
export function ListPane({ label, header, children }: { label: string; header: React.ReactNode; children: React.ReactNode }) {
  return (
    <section aria-label={label} data-pane="list" className="flex w-[22.5rem] shrink-0 flex-col border-r bg-card 2xl:w-[26rem]">
      <header className="flex flex-col gap-3 border-b px-4 pt-4 pb-3">{header}</header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
    </section>
  )
}

export function PaneTitle({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex h-8 items-center justify-between gap-2">
      <h1 className="flex min-w-0 items-center gap-2 truncate text-lg leading-none font-extrabold tracking-tight">{children}</h1>
      {action}
    </div>
  )
}

export function GroupLabel({ children }: { children: React.ReactNode }) {
  return <h2 className="sticky top-0 z-10 flex items-center gap-2 border-b bg-card px-4 py-1.5 text-xs font-semibold text-muted-foreground">{children}</h2>
}

/** A list row's look: flat, a hairline under it, a soft fill on hover, the brand fill and a bar when it's the one on the right. */
export const rowClass = (selected: boolean) =>
  cn(
    "group/item relative flex min-h-14 items-center gap-3 border-b px-4 py-2.5 text-left outline-none transition-colors hover:bg-muted/60 focus-visible:bg-muted/60",
    selected && "bg-accent text-accent-foreground hover:bg-accent before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-primary",
  )

/** Keeps the selected row in view as J and K move through the list. */
export function useRowInView(selected: string | number | null | undefined) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.querySelector("[aria-current='true']")?.scrollIntoView({ block: "nearest" })
  }, [selected])
  return ref
}

/**
 * The detail pane's entrance when a click swaps it: a short fade (no slide: it's the same place, new content).
 * J and K swap it many times a minute, so after a key press it just changes. Decided once, when the pane mounts
 * (the pane is keyed by what it shows).
 */
export function usePaneEnter() {
  const [enter] = useState(() => !lastInputWasKey())
  return enter ? "animate-in fade-in duration-150" : undefined
}

/** The detail pane, with nothing chosen. */
export function EmptyDetail({ children }: { children: React.ReactNode }) {
  return (
    <div data-pane="detail" className="flex min-w-0 flex-1 flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
      <Compass className="size-8 opacity-40" mono />
      {children}
    </div>
  )
}
