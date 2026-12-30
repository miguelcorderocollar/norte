import { useState } from "react"
import { Link } from "react-router"
import { Cancel01Icon, CheckmarkCircle02Icon, Clock01Icon } from "@hugeicons/core-free-icons"
import { TASK_CANT, TASK_DONE, type Card } from "@shared/model"
import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/toast"
import type { CardQueue } from "@/lib/advance"
import { useCardActions, usePrefetchCard } from "@/lib/api"
import { haptic } from "@/lib/haptics"
import { ago, agoShort } from "@/lib/time"
import { Icon } from "./icons"
import { RowSignals, UrgencyBar, urgency } from "./priority"
import { ProjectMark } from "./project-icon"
import { useQuickAnswer } from "@/lib/quick-answer"
import { SnoozeMenu, snoozeDefault, useSnooze } from "./snooze-menu"
import { SwipeRow } from "./swipe-row"

/**
 * A task with its answer in reach: Done and Can't do in one tap each, and Snooze (hold the clock for more).
 * `swipe` (Cards, phone): the same two swipes as a card row. Left snoozes; right all the way marks it done, with Undo.
 */
export function TaskRow({ card, hideProject = false, queue, swipe = false }: { card: Card; hideProject?: boolean; queue?: CardQueue; swipe?: boolean }) {
  const prefetch = usePrefetchCard()
  const { answer } = useCardActions()
  const snooze = useSnooze(card)
  const quickAnswer = useQuickAnswer(card)
  const [menu, setMenu] = useState(false)
  // Reading the clock in render only decides whether to show "Later".
  // eslint-disable-next-line react-hooks/purity
  const later = !!card.deferredUntil && card.deferredUntil > Date.now()
  const open = card.status === "waiting" || card.status === "needs_info"

  // One quiet line, always there, so task rows are one height (#186).
  // Blocking and High lead it in their colours (RowSignals).
  const bits = [later && "Later", open && card.defaultAt ? `Defaults ${ago(card.defaultAt)}` : agoShort(card.createdAt)].filter(Boolean) as string[]

  const finish = (choice: string) => {
    answer.mutate({ id: card.id, answer: { choice, via: "tap" } })
    haptic("done")
    toast.add({ title: choice === TASK_DONE ? "Marked done" : "Marked can't do" })
  }

  const snoozeDay = () => {
    const d = snoozeDefault()
    snooze(d.until, d.label)
  }

  return (
    <SwipeRow
      enabled={swipe && open}
      left={{ icon: Clock01Icon, label: "Snooze", fullLabel: "Until tomorrow", onRelease: () => setMenu(true), onFull: snoozeDay }}
      right={{ icon: CheckmarkCircle02Icon, label: "Done", onFull: () => quickAnswer({ choice: TASK_DONE }, "Marked done", card.ask), leaves: true }}
    >
    <div className="relative isolate flex flex-col gap-2 rounded-xl border bg-card px-3.5 py-3">
      <UrgencyBar level={urgency(card)} />
      <Link to={`/cards/${card.id}`} state={queue} onPointerEnter={(e) => e.pointerType === "mouse" && prefetch(card.id)} className="flex min-h-14.5 min-w-0 items-center gap-3">
        {!hideProject && (
          <span title={card.projectName}>
            <span className="sr-only">{card.projectName}</span>
            <ProjectMark name={card.projectName} icon={card.projectIcon} accent={card.projectAccent} imageUrl={card.projectIconUrl} />
          </span>
        )}
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="line-clamp-2 text-sm leading-5 font-medium">{card.ask}</span>
          <RowSignals card={card} bits={bits} className="truncate text-xs text-muted-foreground" />
        </span>
      </Link>
      {open && (
        <div className="flex items-center gap-2">
          <Button size="sm" className="flex-1" onClick={() => finish(TASK_DONE)}>
            <Icon icon={CheckmarkCircle02Icon} data-icon="inline-start" />
            Done
          </Button>
          <Button size="sm" variant="outline" className="flex-1" onClick={() => finish(TASK_CANT)}>
            <Icon icon={Cancel01Icon} data-icon="inline-start" />
            Can't do
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            className="shrink-0 text-muted-foreground"
            aria-label="Snooze for a day"
            title="Snooze for a day (right-click for more)"
            onClick={snoozeDay}
            onContextMenu={(e) => {
              e.preventDefault()
              setMenu(true)
            }}
          >
            <Icon icon={Clock01Icon} />
          </Button>
          <SnoozeMenu card={card} open={menu} onOpenChange={setMenu} />
        </div>
      )}
    </div>
    </SwipeRow>
  )
}
