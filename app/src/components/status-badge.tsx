import { CheckmarkCircle02Icon, Progress03Icon, MinusSignCircleIcon, ViewIcon, SparklesIcon } from "@hugeicons/core-free-icons"
import { FEEDBACK_STATUS_LABEL, type FeedbackStatus } from "@shared/model"
import { cn } from "@/lib/utils"
import { Icon } from "./icons"

/** One look per status, semantic tokens only. Brand colours replace these when branding lands. */
export const STATUS_STYLE: Record<FeedbackStatus, { icon: typeof ViewIcon; badge: string; dot: string }> = {
  new: { icon: SparklesIcon, badge: "border-border bg-card text-muted-foreground", dot: "bg-muted-foreground/50" },
  seen: { icon: ViewIcon, badge: "border-transparent bg-secondary text-secondary-foreground", dot: "bg-secondary-foreground/60" },
  in_progress: { icon: Progress03Icon, badge: "border-transparent bg-accent text-accent-foreground", dot: "bg-brand" },
  addressed: { icon: CheckmarkCircle02Icon, badge: "border-transparent bg-brand text-brand-foreground", dot: "bg-brand" },
  wont_do: { icon: MinusSignCircleIcon, badge: "border-dashed border-border bg-muted text-muted-foreground", dot: "bg-muted-foreground/40" },
}

export function StatusBadge({ status, className }: { status: FeedbackStatus; className?: string }) {
  const s = STATUS_STYLE[status]
  return (
    <span className={cn("inline-flex h-5 shrink-0 items-center gap-1 rounded-md border px-2 text-xs font-semibold whitespace-nowrap", s.badge, className)}>
      <Icon icon={s.icon} size={12} />
      {FEEDBACK_STATUS_LABEL[status]}
    </span>
  )
}
