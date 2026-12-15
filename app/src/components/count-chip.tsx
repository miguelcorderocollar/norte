import { BubbleChatIcon, CheckmarkCircle02Icon, CircleIcon, HistoryIcon } from "@hugeicons/core-free-icons"
import type { HugeiconsIconProps } from "@hugeicons/react"
import type { FeedbackThread } from "@shared/model"
import { ago, agoShort } from "@/lib/time"
import { cn } from "@/lib/utils"
import { Icon } from "./icons"
import { STATUS_STYLE } from "./status-badge"

const TONE = {
  /** Still waiting: a quiet fill. */
  neutral: "bg-secondary text-secondary-foreground",
  /** Being worked on: the soft brand fill. */
  soft: "bg-accent text-accent-foreground",
  /** Finished: no fill, it's history. */
  quiet: "text-muted-foreground",
  /** Something new for the user: the one chip that asks for a tap. */
  brand: "bg-brand text-brand-foreground",
} as const

/**
 * A count as an icon and a number, no words (the user's note 86, #204). `label` is the words it replaces:
 * read by screen readers and shown on hover.
 */
export function CountChip({ icon, n, label, tone = "neutral", className }: { icon: HugeiconsIconProps["icon"]; n: number; label: string; tone?: keyof typeof TONE; className?: string }) {
  return (
    <span title={`${n} ${label}`} className={cn("inline-flex h-5 shrink-0 items-center gap-1 rounded-md px-1.5 text-xs font-semibold tabular-nums", TONE[tone], tone === "quiet" && "px-0.5", className)}>
      <Icon icon={icon} size={12} aria-hidden />
      <span aria-hidden>{n}</span>
      <span className="sr-only">
        {n} {label}
      </span>
    </span>
  )
}

export const COUNT_ICON = {
  open: CircleIcon,
  inProgress: STATUS_STYLE.in_progress.icon,
  done: CheckmarkCircle02Icon,
  replies: BubbleChatIcon,
} as const

/** The latest update as a history clock and a compact figure: now, 6m, 3h, 1d. */
export function Updated({ at, className }: { at: number; className?: string }) {
  return (
    <span title={`Updated ${ago(at)}`} className={cn("inline-flex h-5 shrink-0 items-center gap-1 text-xs text-muted-foreground tabular-nums", className)}>
      <Icon icon={HistoryIcon} size={12} aria-hidden />
      <span aria-hidden>{agoShort(at)}</span>
      <span className="sr-only">Updated {ago(at)}</span>
    </span>
  )
}

/** One thread's counts: new replies, open, in progress, done. Zeros are left out. */
export function ThreadChips({ thread: t, className }: { thread: FeedbackThread; className?: string }) {
  const open = t.itemCount - t.doneCount - t.inProgressCount
  return (
    <span className={cn("flex min-h-5 min-w-0 items-center gap-1.5", className)}>
      {t.unseenByMe > 0 && <CountChip icon={COUNT_ICON.replies} n={t.unseenByMe} label={t.unseenByMe === 1 ? "new reply" : "new replies"} tone="brand" />}
      {open > 0 && <CountChip icon={COUNT_ICON.open} n={open} label="open" />}
      {t.inProgressCount > 0 && <CountChip icon={COUNT_ICON.inProgress} n={t.inProgressCount} label="in progress" tone="soft" />}
      {t.doneCount > 0 && <CountChip icon={COUNT_ICON.done} n={t.doneCount} label="done" tone="quiet" />}
    </span>
  )
}
