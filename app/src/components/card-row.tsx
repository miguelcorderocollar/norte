import { Link } from "react-router"
import { ArrowRight01Icon } from "@hugeicons/core-free-icons"
import { STATUS_LABEL, TYPE_LABEL, effortLabel, kindLabel, type Card } from "@shared/model"
import { Badge } from "@/components/ui/badge"
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item"
import { ago } from "@/lib/time"
import { PriorityMark } from "./priority"
import { MoreContext } from "./card-view"
import { Icon, KIND_ICON, TYPE_ICON } from "./icons"

export function CardRow({ card }: { card: Card }) {
  // Reading the clock in render is fine here: it only decides whether to show a "deferred" chip.
  // eslint-disable-next-line react-hooks/purity
  const deferred = card.deferredUntil && card.deferredUntil > Date.now()
  return (
    <div className="flex flex-col rounded-2xl border bg-card">
      <Item render={<Link to={`/cards/${card.id}`} />} className="rounded-2xl">
        <ItemMedia variant="icon">
          <Icon icon={KIND_ICON[card.kind]} />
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
            <span>{kindLabel(card.kind)}</span>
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
          <Icon icon={ArrowRight01Icon} size={16} className="text-muted-foreground" />
        </ItemActions>
      </Item>
      {/* The second level is never hidden: tap to read it here, without opening the card. */}
      {card.details && (
        <div className="px-4 pb-3">
          <MoreContext details={card.details} />
        </div>
      )}
    </div>
  )
}
