import { useEffect, useRef, useState } from "react"
import { lastInputWasKey } from "@/lib/motion"
import { cn } from "@/lib/utils"
import { ArrowDown01Icon } from "@hugeicons/core-free-icons"
import { Compass, Icon } from "../icons"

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

/** A group's name over its rows. With `onToggle` it is a button that folds the group away, and shows the count. */
export function GroupLabel({ children, folded, count, onToggle }: { children: React.ReactNode; folded?: boolean; count?: number; onToggle?: () => void }) {
  const look = "flex items-center gap-2 px-4 py-1.5 text-xs font-semibold text-muted-foreground"
  if (!onToggle) return <h2 className={cn("sticky top-0 z-10 border-b bg-card", look)}>{children}</h2>
  return (
    <h2 className="sticky top-0 z-10 border-b bg-card">
      <button type="button" aria-expanded={!folded} onClick={onToggle} className={cn(look, "w-full text-left outline-none hover:text-foreground focus-visible:bg-muted/60")}>
        {children}
        {count !== undefined && <span className="font-normal">{count}</span>}
        <Icon icon={ArrowDown01Icon} size={14} className={cn("ml-auto", folded && "-rotate-90")} />
      </button>
    </h2>
  )
}

/** A list row's look: flat, a hairline under it, a soft fill on hover, the brand fill and a bar when it's the one on the right. */
export const rowClass = (selected: boolean) =>
  cn(
    "group/item relative flex min-h-14 items-center gap-3 border-b px-4 py-2.5 text-left outline-none transition-colors hover:bg-muted/60 focus-visible:bg-muted/60",
    selected && "bg-accent text-accent-foreground hover:bg-accent before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-primary",
  )

/** A node's layout top on the page: ignores transforms, so a row mid-slide still counts as where it ends up. */
function layoutTop(el: HTMLElement) {
  let top = 0
  for (let n: HTMLElement | null = el; n; n = n.offsetParent as HTMLElement | null) top += n.offsetTop
  return top
}

/**
 * Keeps the selected row in view: as J and K move through the list, and when a click answer reorders the list and
 * moves the selected row somewhere else. It measures layout (not the animated position) and jumps, never smooth
 * scrolls, so keys stay instant. A row already in view doesn't scroll.
 */
export function useRowInView(selected: string | number | null | undefined) {
  const ref = useRef<HTMLDivElement>(null)
  const last = useRef<{ selected: unknown; top: number } | null>(null)
  useEffect(() => {
    // The ref sits on the rows; the scrolling element is the pane around them.
    const box = ref.current?.closest<HTMLElement>(".overflow-y-auto") ?? null
    const row = ref.current?.querySelector<HTMLElement>("[aria-current='true']")
    if (!box || !row) {
      last.current = null
      return
    }
    const top = layoutTop(row) - layoutTop(box)
    const prev = last.current
    last.current = { selected, top }
    // Same row, same place: leave the reader's own scrolling alone.
    if (prev && prev.selected === selected && prev.top === top) return
    const from = top - box.clientTop - box.scrollTop
    const to = from + row.offsetHeight
    if (from >= 0 && to <= box.clientHeight) return
    row.scrollIntoView({ block: "nearest", behavior: "instant" })
  })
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
