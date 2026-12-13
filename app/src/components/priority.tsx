import { ArrowDown01Icon, ArrowUp01Icon } from "@hugeicons/core-free-icons"
import { DEFAULT_PRIORITY, PRIORITIES, priorityLabel, type Card, type Priority } from "@shared/model"
import { Badge } from "@/components/ui/badge"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useCardActions } from "@/lib/api"
import { cn } from "@/lib/utils"
import { Icon } from "./icons"

const MARK_ICON: Partial<Record<Priority, typeof ArrowUp01Icon>> = { high: ArrowUp01Icon, low: ArrowDown01Icon }

/** A small marker: High stands out, Low is quiet, Normal shows nothing. */
export function PriorityMark({ priority, className }: { priority: Priority; className?: string }) {
  if (priority === DEFAULT_PRIORITY) return null
  const high = priority === "high"
  return (
    <Badge
      variant={high ? "default" : "ghost"}
      className={cn(high ? "bg-brand-soft text-brand dark:bg-brand/20" : "text-muted-foreground", className)}
      aria-label={`${priorityLabel(priority)} priority`}
    >
      <Icon icon={MARK_ICON[priority]!} size={12} />
      {priorityLabel(priority)}
    </Badge>
  )
}

/** One tap to change it. The screen updates at once; a failure rolls back with a message. */
export function PriorityPicker({ card }: { card: Card }) {
  const { priority } = useCardActions()
  return (
    <div className="flex items-center gap-3">
      <span className="text-xs text-muted-foreground">Priority</span>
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
          <ToggleGroupItem key={p.id} value={p.id} className="rounded-full" aria-label={`${p.label} priority`}>
            {p.id === card.priority && MARK_ICON[p.id] && <Icon icon={MARK_ICON[p.id]!} size={12} data-icon="inline-start" />}
            {p.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  )
}
