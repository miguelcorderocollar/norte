import { ArrowDown01Icon, ArrowUp01Icon } from "@hugeicons/core-free-icons"
import { DEFAULT_PRIORITY, PRIORITIES, priorityLabel, type Card, type Priority } from "@shared/model"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useCardActions } from "@/lib/api"
import { BLOCKING_GROUP } from "@/lib/card-groups"
import { cn } from "@/lib/utils"
import { Icon } from "./icons"

const MARK_ICON: Partial<Record<Priority, typeof ArrowUp01Icon>> = { high: ArrowUp01Icon, low: ArrowDown01Icon }

/** A small marker, icon only: a quiet down arrow for Low. High has its own label (`HighLabel`); Normal shows nothing. */
export function PriorityMark({ priority, className }: { priority: Priority; className?: string }) {
  if (priority === DEFAULT_PRIORITY) return null
  if (priority === "high") return <HighLabel className={className} />
  const label = `${priorityLabel(priority)} priority`
  return (
    <span role="img" aria-label={label} title={label} className={cn("inline-flex shrink-0 text-muted-foreground", className)}>
      <Icon icon={MARK_ICON[priority]!} size={16} strokeWidth={2.2} />
    </span>
  )
}

/** "High", in the urgent colour with its arrow: in a row's quiet line and above the question on the card screen. `chip` puts it on a soft fill. */
export function HighLabel({ chip = false, className }: { chip?: boolean; className?: string }) {
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-0.5 font-semibold text-urgent", chip && "rounded-md bg-urgent-soft py-0.5 pr-1.5 pl-1", className)}>
      <Icon icon={ArrowUp01Icon} size={chip ? 14 : 12} strokeWidth={2.4} />
      High<span className="sr-only"> priority</span>
    </span>
  )
}

/** How loud a waiting card is in a list. Blocking beats High; Normal and Low stay quiet. Only waiting cards: the rest aren't on Miguel. */
export function urgency(card: Pick<Card, "status" | "blocking" | "priority">): "blocking" | "high" | null {
  if (card.status !== "waiting") return null
  return card.blocking ? "blocking" : card.priority === "high" ? "high" : null
}

/** A priority group's name. High is in the urgent colour; Normal and Low stay quiet so they don't compete with it. */
export function PriorityGroupName({ priority, className }: { priority: string; className?: string }) {
  if (priority === BLOCKING_GROUP) return <span className={cn("inline-flex min-w-0 items-center gap-1 truncate font-semibold text-destructive", className)}>Blocking</span>
  const p = PRIORITIES.find((x) => x.id === priority)
  const icon = MARK_ICON[priority as Priority]
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-1 truncate", className, priority === "high" ? "font-semibold text-urgent" : "text-muted-foreground")}>
      {icon && <Icon icon={icon} size={14} strokeWidth={2.4} />}
      {priority === DEFAULT_PRIORITY ? (p?.label ?? priority) : `${p?.label ?? priority} priority`}
    </span>
  )
}

/**
 * A short bar down a row's left edge: amber for High, red for blocking, which also gets a faint red wash so it reads
 * as the strongest. Set the row `relative isolate` (the wash sits under the row's content).
 */
export function UrgencyBar({ level, className }: { level: ReturnType<typeof urgency>; className?: string }) {
  if (!level) return null
  return (
    <>
      {level === "blocking" && <span aria-hidden className="pointer-events-none absolute inset-0 -z-10 rounded-[inherit] bg-destructive/6" />}
      <span aria-hidden className={cn("pointer-events-none absolute inset-y-3 left-1 w-[3px] rounded-full", level === "blocking" ? "bg-destructive" : "bg-urgent", className)} />
    </>
  )
}

/** A row's quiet line: Blocking and High first in their colours, then the type and state. Always one line high (#186). */
export function RowSignals({ card, bits, className }: { card: Card; bits: string[]; className?: string }) {
  const waiting = card.status === "waiting"
  const parts: React.ReactNode[] = []
  if (waiting && card.blocking) parts.push(<span key="blocking" className="shrink-0 font-semibold text-destructive">Blocking</span>)
  if (waiting && card.priority === "high") parts.push(<HighLabel key="high" />)
  if (bits.length) parts.push(<span key="bits" className="truncate">{bits.join(" · ")}</span>)
  if (!parts.length) return <span className={className}>{"\u00a0"}</span>
  return (
    <span className={cn("flex min-w-0 items-center gap-x-1.5", className)}>
      {parts.flatMap((p, i) => (i ? [<span key={`dot${i}`} aria-hidden className="shrink-0">·</span>, p] : [p]))}
    </span>
  )
}

/** One tap to change it. The screen updates at once; a failure rolls back with a message. */
export function PriorityPicker({ card }: { card: Card }) {
  const { priority } = useCardActions()
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-xs font-semibold text-muted-foreground">Priority</span>
      <ToggleGroup
        variant="outline"
        size="sm"
        value={[card.priority]}
        onValueChange={(v) => {
          // Tapping the selected one again would clear the group: ignore that.
          const next = (v as string[])[0] as Priority | undefined
          if (next && next !== card.priority) priority.mutate({ id: card.id, priority: next })
        }}
      >
        {PRIORITIES.map((p) => (
          <ToggleGroupItem key={p.id} value={p.id} aria-label={`${p.label} priority`}>
            {p.id === card.priority && MARK_ICON[p.id] && <Icon icon={MARK_ICON[p.id]!} size={12} data-icon="inline-start" />}
            {p.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  )
}
