import { useMemo, useState } from "react"
import { Link, useNavigate, useSearchParams } from "react-router"
import { ArrowLeft01Icon, ArrowRight01Icon } from "@hugeicons/core-free-icons"
import { kindLabel } from "@shared/model"
import { CardView } from "@/components/card-view"
import { Compass, Icon } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { useCards } from "@/lib/api"

/** One card at a time, from whichever door was chosen. Leave whenever; nothing is tracked. */
export function FocusPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const project = params.get("project") ?? undefined
  const kind = params.get("kind") ?? undefined
  const effort = params.get("effort") ?? undefined
  const blocking = params.get("blocking") === "1"
  const random = params.get("order") === "random"
  // Freeze the queue's order for this visit, and skip cards already handled.
  const [seed] = useState(() => Date.now())
  const [handled, setHandled] = useState<number[]>([])
  const [skipped, setSkipped] = useState<number[]>([])

  const { data, isLoading } = useCards({
    status: ["waiting"],
    project,
    kind: kind ? [kind] : undefined,
    effort: effort ? [effort] : undefined,
    blocking,
    order: random ? "random" : "focus",
    limit: 50,
  })

  const queue = useMemo(() => {
    const list = (data ?? []).filter((c) => !handled.includes(c.id))
    const fresh = list.filter((c) => !skipped.includes(c.id))
    return [...fresh, ...list.filter((c) => skipped.includes(c.id))]
  }, [data, handled, skipped, seed])
  const card = queue[0]

  const title = project ? (data?.[0]?.projectName ?? project) : kind ? kindLabel(kind) : effort === "tap" ? "Something quick" : blocking ? "Unblock something" : random ? "Surprise me" : "Waiting on you"
  const left = queue.length - 1

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" size="sm" className="-ml-2" onClick={() => navigate("/")}>
          <Icon icon={ArrowLeft01Icon} data-icon="inline-start" />
          Home
        </Button>
        <span className="text-sm text-muted-foreground">{title}</span>
      </div>

      {isLoading ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-12 w-full rounded-2xl" />
          <Skeleton className="h-12 w-full rounded-2xl" />
        </div>
      ) : !card ? (
        <Empty className="rounded-3xl border border-dashed py-16">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Compass className="size-6" />
            </EmptyMedia>
            <EmptyTitle>{handled.length ? "That's all of these" : "Nothing here right now"}</EmptyTitle>
            <EmptyDescription>
              {handled.length ? `You cleared ${handled.length === 1 ? "one" : handled.length}. The answers reach agents next time they check in.` : "Try another door, or come back later."}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button nativeButton={false} render={<Link to="/" />}>
              Back home
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <>
          <CardView key={card.id} card={card} onDone={() => setHandled((h) => [...h, card.id])} />
          <div className="flex items-center justify-between border-t pt-4 text-sm text-muted-foreground">
            <span>{left === 0 ? "Last one here" : left === 1 ? "One more after this" : left <= 4 ? "A few more after this" : "More after this"}</span>
            {left > 0 && (
              <Button variant="ghost" size="sm" onClick={() => setSkipped((s) => [...s.filter((x) => x !== card.id), card.id])}>
                Skip for now
                <Icon icon={ArrowRight01Icon} data-icon="inline-end" />
              </Button>
            )}
          </div>
        </>
      )}
    </div>
  )
}
