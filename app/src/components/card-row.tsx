import { useRef, useState } from "react"
import { Link, useNavigate } from "react-router"
import { ArrowRight01Icon, Clock01Icon } from "@hugeicons/core-free-icons"
import { STATUS_LABEL, TYPE_LABEL, type Card } from "@shared/model"
import { Button } from "@/components/ui/button"
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item"
import { usePrefetchCard } from "@/lib/api"
import { PriorityMark } from "./priority"
import { Icon } from "./icons"
import { ProjectMark } from "./project-icon"
import type { CardQueue } from "@/lib/advance"
import { pickAnswer, useQuickAnswer } from "@/lib/quick-answer"
import { AGENT_PICK_ICON } from "./agent-pick"
import { SnoozeMenu, snoozeDefault, useSnooze } from "./snooze-menu"
import { SwipeRow } from "./swipe-row"

const LONG_PRESS_MS = 450

/** Long-press (touch) or right-click opens `onOpen`; the tap that ends a long press doesn't open the card. */
function useLongPress(onOpen: () => void) {
  const timer = useRef<number | undefined>(undefined)
  const start = useRef<{ x: number; y: number } | null>(null)
  const fired = useRef(false)
  const cancel = () => {
    window.clearTimeout(timer.current)
    start.current = null
  }
  return {
    onPointerDown: (e: React.PointerEvent) => {
      fired.current = false
      if (e.pointerType === "mouse") return
      start.current = { x: e.clientX, y: e.clientY }
      timer.current = window.setTimeout(() => {
        fired.current = true
        onOpen()
      }, LONG_PRESS_MS)
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (start.current && Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > 8) cancel()
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault()
      fired.current = true
      onOpen()
    },
    onClickCapture: (e: React.MouseEvent) => {
      if (fired.current) {
        e.preventDefault()
        e.stopPropagation()
        fired.current = false
      }
    },
  }
}

/** The quiet line under a row's title: type (unless it's a plain question) and one word of state at most. No chips: they squeezed the title. */
export function cardRowBits(card: Card) {
  const deferred = card.deferredUntil && card.deferredUntil > Date.now()
  const waiting = card.status === "waiting"
  const state =
    card.status === "needs_info" ? "Asked for more" : !waiting ? STATUS_LABEL[card.status] : card.followups.at(-1)?.a ? "New context" : deferred ? "Later" : null
  return [card.type !== "question" && TYPE_LABEL[card.type], state].filter(Boolean) as string[]
}

/**
 * The same line, always rendered so rows are one height (#186). No age: The user finds "16 hours ago" adds nothing (note 59),
 * so an empty line holds its height with a non-breaking space.
 */
export function cardRowMeta(card: Card) {
  return cardRowBits(card).join(" · ") || "\u00a0"
}

/**
 * `quickSnooze` (Browse): a clock button snoozes for a day in one tap; long-press or right-click gives the choices.
 * On a phone the row also swipes (#177): left a little opens the snooze choices, all the way snoozes for a day;
 * right all the way goes with the agent's pick, shown as the robot (Undo on the toast), or opens the card when there is no pick.
 * `hideProject`: the list is already under that project, so the row gives its width to the title.
 */
export function CardRow({
  card,
  quickSnooze = false,
  hideProject = false,
  hidePriority = false,
  queue,
}: {
  card: Card
  quickSnooze?: boolean
  hideProject?: boolean
  /** The list is already grouped by priority. */
  hidePriority?: boolean
  /** The list this row sits in (card ids, in order, and where it lives): after an answer, the card page moves on to the next one. */
  queue?: CardQueue
}) {
  const prefetch = usePrefetchCard()
  const [menu, setMenu] = useState(false)
  const snooze = useSnooze(card)
  const navigate = useNavigate()
  const quickAnswer = useQuickAnswer(card)
  const press = useLongPress(() => quickSnooze && setMenu(true))
  const canSnooze = quickSnooze && (card.status === "waiting" || card.status === "needs_info")
  const waiting = card.status === "waiting"
  const meta = cardRowMeta(card)
  const blocking = card.blocking && waiting
  const pick = pickAnswer(card)
  const snoozeDay = () => {
    const d = snoozeDefault()
    snooze(d.until, d.label)
  }
  return (
    <SwipeRow
      enabled={canSnooze}
      left={{ icon: Clock01Icon, label: "Snooze", fullLabel: "Until tomorrow", onRelease: () => setMenu(true), onFull: snoozeDay }}
      right={
        pick
          ? { icon: AGENT_PICK_ICON, label: card.recommended ?? "", onFull: () => quickAnswer(pick, card.recommended ?? "Sent", card.ask), leaves: true }
          : { icon: ArrowRight01Icon, label: "Open", onRelease: () => navigate(`/cards/${card.id}`, { state: queue }) }
      }
    >
    <div className="flex flex-col rounded-xl border bg-card">
      <div className="flex items-center">
        <Item render={(props) => <Link {...props} to={`/cards/${card.id}`} state={queue} onPointerEnter={(e) => e.pointerType === "mouse" && prefetch(card.id)} />} className="min-h-21 min-w-0 flex-1 flex-nowrap gap-3 rounded-xl px-3.5 py-3 select-none [-webkit-touch-callout:none]" {...(canSnooze ? press : {})}>
          {!hideProject && (
            <ItemMedia variant="icon" title={card.projectName}>
              <span className="sr-only">{card.projectName}</span>
              <ProjectMark name={card.projectName} icon={card.projectIcon} accent={card.projectAccent} imageUrl={card.projectIconUrl} />
            </ItemMedia>
          )}
          <ItemContent className="gap-0.5">
            {/* Two lines at most, and the quiet line always: every row is the same height (#186). */}
            <ItemTitle className="line-clamp-2 leading-5">{card.ask}</ItemTitle>
            <ItemDescription className="flex items-center gap-x-1.5 truncate text-xs">
              {blocking && <span className="font-semibold text-destructive">Blocking{cardRowBits(card).length > 0 && " ·"}</span>}
              <span className="truncate">{meta}</span>
            </ItemDescription>
          </ItemContent>
          <ItemActions className="gap-1">
            {waiting && !hidePriority && <PriorityMark priority={card.priority} />}
            {!canSnooze && <Icon icon={ArrowRight01Icon} size={16} className="text-muted-foreground" />}
          </ItemActions>
        </Item>
        {canSnooze && (
          <Button
            variant="ghost"
            size="icon"
            className="mr-1.5 shrink-0 text-muted-foreground"
            aria-label="Snooze for a day"
            title="Snooze for a day (hold for more)"
            onClick={snoozeDay}
          >
            <Icon icon={Clock01Icon} />
          </Button>
        )}
      </div>
      {canSnooze && <SnoozeMenu card={card} open={menu} onOpenChange={setMenu} />}
    </div>
    </SwipeRow>
  )
}
