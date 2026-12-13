import { useRef, useState } from "react"
import { Link } from "react-router"
import { ArrowRight01Icon, Clock01Icon } from "@hugeicons/core-free-icons"
import { STATUS_LABEL, TYPE_LABEL, effortLabel, kindLabel, type Card } from "@shared/model"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item"
import { ago } from "@/lib/time"
import { PriorityMark } from "./priority"
import { MoreContext } from "./card-view"
import { Icon, KIND_ICON, TYPE_ICON } from "./icons"
import { ProjectMark } from "./project-icon"
import { SnoozeMenu, snoozeDefault, useSnooze } from "./snooze-menu"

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

/** `quickSnooze` (Browse): a clock button snoozes for a day in one tap; long-press or right-click gives the choices. */
export function CardRow({ card, quickSnooze = false }: { card: Card; quickSnooze?: boolean }) {
  const [menu, setMenu] = useState(false)
  const snooze = useSnooze(card)
  const press = useLongPress(() => quickSnooze && setMenu(true))
  const canSnooze = quickSnooze && (card.status === "waiting" || card.status === "needs_info")
  // Reading the clock in render is fine here: it only decides whether to show a "deferred" chip.
  // eslint-disable-next-line react-hooks/purity
  const deferred = card.deferredUntil && card.deferredUntil > Date.now()
  return (
    <div className="flex flex-col rounded-2xl border bg-card">
      <div className="flex items-center">
      <Item
        render={<Link to={`/cards/${card.id}`} />}
        className="min-w-0 flex-1 rounded-2xl select-none [-webkit-touch-callout:none]"
        {...(canSnooze ? press : {})}
      >
        <ItemMedia variant="icon">
          <ProjectMark name={card.projectName} icon={card.projectIcon} accent={card.projectAccent} />
        </ItemMedia>
        <ItemContent>
          <ItemTitle className="line-clamp-2">{card.ask}</ItemTitle>
          <ItemDescription className="flex flex-wrap items-center gap-x-1.5">
            <span>{card.projectName}</span>
            <span aria-hidden>·</span>
            {card.type !== "question" && (
              <>
                <span className="inline-flex items-center gap-1 font-medium text-foreground">
                  <Icon icon={TYPE_ICON[card.type]} size={12} />
                  {TYPE_LABEL[card.type]}
                </span>
                <span aria-hidden>·</span>
              </>
            )}
            <span className="inline-flex items-center gap-1">
              <Icon icon={KIND_ICON[card.kind]} size={12} />
              {kindLabel(card.kind)}
            </span>
            <span aria-hidden>·</span>
            <span>{effortLabel(card.effort)}</span>
            <span aria-hidden>·</span>
            <span>{ago(card.updatedAt)}</span>
          </ItemDescription>
        </ItemContent>
        <ItemActions className="flex-col items-end gap-1">
          {card.status === "waiting" && <PriorityMark priority={card.priority} />}
          {card.status === "needs_info" ? (
            <Badge variant="outline">Asked for more</Badge>
          ) : card.status !== "waiting" ? (
            <Badge variant={card.status === "picked_up" ? "secondary" : "outline"}>{STATUS_LABEL[card.status]}</Badge>
          ) : card.followups.at(-1)?.a ? (
            <Badge className="bg-brand text-brand-foreground">Context added</Badge>
          ) : card.blocking ? (
            <Badge variant="outline" className="border-brand/40 text-brand">
              Holding work up
            </Badge>
          ) : deferred ? (
            <Badge variant="ghost">Later</Badge>
          ) : null}
          {!canSnooze && <Icon icon={ArrowRight01Icon} size={16} className="text-muted-foreground" />}
        </ItemActions>
      </Item>
      {canSnooze && (
        <Button
          variant="ghost"
          size="icon"
          className="mr-2 shrink-0 text-muted-foreground"
          aria-label="Snooze for a day"
          title="Snooze for a day (hold for more)"
          onClick={() => {
            const d = snoozeDefault()
            snooze(d.until, d.label)
          }}
        >
          <Icon icon={Clock01Icon} />
        </Button>
      )}
      </div>
      {canSnooze && <SnoozeMenu card={card} open={menu} onOpenChange={setMenu} />}
      {/* The second level is never hidden: tap to read it here, without opening the card. */}
      {card.details && (
        <div className="px-4 pb-3">
          <MoreContext details={card.details} />
        </div>
      )}
    </div>
  )
}
