import { useRef } from "react"
import { useLocation, useNavigate, useParams } from "react-router"
import { ArrowLeft01Icon } from "@hugeicons/core-free-icons"
import type { Card, CardEvent } from "@shared/model"
import { CardView } from "@/components/card-view"
import { Icon } from "@/components/icons"
import { AttachmentGrid } from "@/components/attachments"
import { VoiceInput } from "@/components/voice-input"
import { draftKey } from "@/lib/saved-drafts"
import { Button } from "@/components/ui/button"
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Separator } from "@/components/ui/separator"
import { Skeleton } from "@/components/ui/skeleton"
import { useAutoAdvance, type CardQueue } from "@/lib/advance"
import { useCard, useCardActions } from "@/lib/api"
import { ghostOut } from "@/lib/sounds"
import { Arrive } from "@/components/feel"
import { ago } from "@/lib/time"

const EVENT_LABEL: Record<string, string> = {
  asked: "asked",
  merged: "asked something similar",
  updated: "updated the card",
  note: "added a note",
  answered: "answered",
  reopened: "changed the answer",
  declined: "declined",
  deferred: "snoozed it",
  undeferred: "took the snooze back",
  undone: "took it back",
  defaulted: "applied the default",
  delivered: "saw the outcome",
  picked_up: "acted on it",
  withdrawn: "withdrew it",
  more_info_requested: "asked for more context",
  context_added: "added context",
  priority: "changed the priority",
  linked: "linked something",
}

/** What happened to the card, oldest first, and a box for a note once it's no longer waiting. */
export function CardHistory({ card, events }: { card: Card; events: CardEvent[] }) {
  const actions = useCardActions()
  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-sm font-medium text-muted-foreground">History</h3>
      <ol className="flex flex-col gap-3">
        {events.map((e) => (
          <li key={e.id} className="flex flex-col gap-0.5 text-sm">
            <span>
              <span className="font-medium">{e.actor === "me" ? (e.actorName ?? "You") : e.actor === "norte" ? "Norte" : (e.actorName ?? "An agent")}</span>{" "}
              <span className="text-muted-foreground">
                {EVENT_LABEL[e.type] ?? e.type} · {ago(e.at)}
              </span>
            </span>
            {e.body && e.type !== "deferred" && <span className="whitespace-pre-wrap text-muted-foreground">{e.body}</span>}
            {!!e.attachments?.length && <AttachmentGrid items={e.attachments} label="Comment image" />}
          </li>
        ))}
      </ol>
      {/* While a card is waiting, notes go through its one input above. */}
      {!["waiting", "needs_info"].includes(card.status) && (
        <VoiceInput
          saveKey={draftKey.cardNote(card.id)}
          placeholder="Add a note for the agents (doesn't change the answer)"
          submitLabel="Add note"
          rows={1}
          attach
          onSubmit={(body, _via, voice, images) => actions.note.mutateAsync({ id: card.id, body, voice, images })}
        />
      )}
    </section>
  )
}

export function CardPage() {
  const id = Number(useParams().id)
  const navigate = useNavigate()
  const { data, isLoading, isPlaceholderData } = useCard(id)
  const from = useLocation().state as CardQueue | null
  const advance = useAutoAdvance({ prefetch: true })
  const leaveRef = useRef<HTMLDivElement>(null)

  return (
    <div className="flex flex-col gap-2">
      <Button variant="ghost" size="sm" className="-ml-2 self-start" onClick={() => (history.length > 1 ? navigate(-1) : navigate("/cards"))}>
        <Icon icon={ArrowLeft01Icon} data-icon="inline-start" />
        Back
      </Button>

      {isLoading ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      ) : !data ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>Card not found</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="flex flex-col gap-6">
          <div ref={leaveRef}>
            <Arrive key={id}>
              <CardView
                card={data.card}
                onDone={() => {
                  ghostOut(leaveRef.current)
                  if (advance.enabled) advance.goNext(id, from ?? undefined)
                }}
              />
            </Arrive>
          </div>
          <Separator />
          {!isPlaceholderData && <CardHistory card={data.card} events={data.events} />}
        </div>
      )}
    </div>
  )
}
