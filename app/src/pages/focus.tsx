import { useLayoutEffect, useMemo, useRef, useState } from "react"
import { Link, useLocation, useNavigate, useSearchParams } from "react-router"
import { ArrowLeft01Icon, ArrowRight01Icon, CheckmarkCircle02Icon } from "@hugeicons/core-free-icons"
import { kindLabel, type Card } from "@shared/model"
import { CardView } from "@/components/card-view"
import { SwipeCard } from "@/components/swipe-card"
import { Kbd } from "@/components/ui/kbd"
import { toast } from "@/components/ui/toast"
import { snoozeQuick } from "@/lib/time"
import { Compass, Icon } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { track } from "@/lib/analytics"
import { useAutoAdvance } from "@/lib/advance"
import { useCardActions, useCards, useSaveSettings, useSettings } from "@/lib/api"
import { useFailedIds } from "@/lib/drafts"
import { ghostOut, playSound } from "@/lib/sounds"
import { toTop } from "@/lib/motion"
import { Arrive } from "@/components/feel"
import { cardKeys, useKeys } from "@/components/desktop/keys"

/** One card at a time, from whichever door was chosen. Leave whenever; nothing is tracked. */
export function FocusPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const project = params.get("project") ?? undefined
  // The Cards list hands over its filters, so several kinds, efforts or priorities can be on at once.
  const list = (key: string) => params.get(key)?.split(",").filter(Boolean) ?? []
  const kinds = list("kind")
  const efforts = list("effort")
  const priorities = list("priority")
  const q = params.get("q") ?? undefined
  // Where the way out leads: Home, or the list that opened this (Cards, with its filters).
  const back = (useLocation().state as { back?: { to: string; label: string } } | null)?.back ?? { to: "/", label: "Home" }
  const blocking = params.get("blocking") === "1"
  const random = params.get("order") === "random"
  // Freeze the queue's order for this visit, and skip cards already handled.
  const [seed] = useState(() => Date.now())
  const [cleared, setCleared] = useState(0)
  // With auto-advance off, the card you just handled stays up with a "Next card" button.
  const [justDone, setJustDone] = useState<Card | null>(null)
  const advance = useAutoAdvance()
  // A card whose send failed goes to the back, so a failure never pulls you away from the one you are on.
  const failed = useFailedIds()
  const [skipped, setSkipped] = useState<number[]>([])

  const settings = useSettings()
  const saveSettings = useSaveSettings()
  const actions = useCardActions()
  const leaveRef = useRef<HTMLDivElement>(null)

  const { data, isLoading } = useCards({
    status: ["waiting"],
    excludeType: ["task"],
    project,
    kind: kinds.length ? kinds : undefined,
    effort: efforts.length ? efforts : undefined,
    priority: priorities.length ? priorities : undefined,
    q,
    blocking,
    order: random ? "random" : "focus",
    limit: 50,
  })

  const queue = useMemo(() => {
    // Answered cards leave this list at once (optimistic), and come back if the server says no.
    const list = data ?? []
    const later = (c: Card) => skipped.includes(c.id) || failed.includes(c.id)
    return [...list.filter((c) => !later(c)), ...list.filter(later)]
  }, [data, skipped, failed, seed])
  const card = queue[0]
  // Each new card starts at the top, not halfway down under the top bar where the last one was left.
  const shownId = useRef<number | undefined>(undefined)
  useLayoutEffect(() => {
    if (shownId.current !== undefined && card && shownId.current !== card.id) toTop(leaveRef.current)
    shownId.current = card?.id
  }, [card])

  const title = project
    ? (data?.[0]?.projectName ?? project)
    : kinds.length === 1
      ? kindLabel(kinds[0])
      : efforts.length === 1 && efforts[0] === "tap"
        ? "Something quick"
        : blocking
          ? "Unblock something"
          : random
            ? "Surprise me"
            : "Waiting on you"
  const left = queue.length - 1

  // Skipping moves forward: the card leaves to the left and the next one comes in from the right (Arrive).
  // A swipe has already flung the card away, so it doesn't leave twice.
  const skip = (leave = true) => {
    if (!card || left <= 0) return
    if (leave) ghostOut(leaveRef.current)
    setSkipped((s) => [...s.filter((x) => x !== card.id), card.id])
  }

  // Shown once, with the first swipe: say what swiping does and how to turn it off.
  const swipeHint = () => {
    if (!settings.data || settings.data.swipeHintSeen) return undefined
    saveSettings.mutate({ swipeHintSeen: true })
    return (
      <span className="flex flex-col gap-2">
        <span>Swipe left to skip a card, right to snooze it until tomorrow.</span>
        <span>
          <Button size="sm" variant="outline" onClick={() => saveSettings.mutate({ swipeGestures: false })}>
            Turn swipes off
          </Button>
        </span>
      </span>
    )
  }

  const swipeSkip = () => {
    track("swipe", { direction: "left" })
    skip(false)
    const hint = swipeHint()
    if (hint) toast.add({ title: "Skipped. It stays waiting.", description: hint, timeout: 10_000 })
  }

  const swipeSnooze = () => {
    if (!card) return
    const id = card.id
    const previous = card.deferredUntil && card.deferredUntil > Date.now() ? card.deferredUntil : null
    const tomorrow = snoozeQuick()[0]
    track("swipe", { direction: "right" })
    actions.defer.mutate({ id, until: tomorrow.until, from: "swipe" })
    playSound("snooze")
    const hint = swipeHint()
    const t = toast.add({
      title: "Snoozed until tomorrow",
      timeout: 8_000,
      description: (
        <span className="flex flex-col gap-2">
          {hint ?? <span>Out of sight until then.</span>}
          <span>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                toast.close(t)
                actions.defer.mutate({ id, until: previous })
              }}
            >
              Undo
            </Button>
          </span>
        </span>
      ),
    })
  }

  // Snooze from the keyboard (S): until tomorrow, with an undo.
  const keySnooze = () => {
    if (!card) return
    const id = card.id
    const previous = card.deferredUntil && card.deferredUntil > Date.now() ? card.deferredUntil : null
    const tomorrow = snoozeQuick()[0]
    actions.defer.mutate({ id, until: tomorrow.until, from: "card" })
    playSound("snooze")
    const t = toast.add({
      title: "Snoozed until tomorrow",
      timeout: 8_000,
      description: (
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            toast.close(t)
            actions.defer.mutate({ id, until: previous })
          }}
        >
          Undo
        </Button>
      ),
    })
  }
  // The card's keys, as in Cards: X skips, S snoozes, E writes, 1 to 4 pick and Enter sends the pick.
  // → and J skip too, so a keyboard on a tablet or phone works. One rule (busy) decides when keys are ignored.
  useKeys({ x: () => skip(), j: () => skip(), ArrowRight: () => skip(), s: keySnooze, ...cardKeys })

  return (
    <div className="flex flex-col gap-2 lg:gap-3">
      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" size="sm" className="-ml-2 lg:hidden" onClick={() => navigate(back.to)}>
          <Icon icon={ArrowLeft01Icon} data-icon="inline-start" />
          {back.label}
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
      ) : justDone && !advance.enabled ? (
        <Empty className="rounded-3xl border border-dashed py-16">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Icon icon={CheckmarkCircle02Icon} size={24} />
            </EmptyMedia>
            <EmptyTitle>Done</EmptyTitle>
            <EmptyDescription className="line-clamp-2">{justDone.ask}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button onClick={() => setJustDone(null)}>
              {card ? "Next card" : "Carry on"}
              <Icon icon={ArrowRight01Icon} data-icon="inline-end" />
            </Button>
          </EmptyContent>
        </Empty>
      ) : !card ? (
        <Empty className="rounded-3xl border border-dashed py-16">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Compass className="size-6" />
            </EmptyMedia>
            <EmptyTitle>{cleared ? "That's all of these" : "Nothing here right now"}</EmptyTitle>
            <EmptyDescription>
              {cleared ? `You cleared ${cleared === 1 ? "one" : cleared}. The answers reach agents next time they check in.` : "Try another door, or come back later."}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button nativeButton={false} render={<Link to={back.to} />}>
              {back.to === "/" ? "Back home" : `Back to ${back.label}`}
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <div className="flex flex-col gap-6">
          <div ref={leaveRef} data-pane="detail">
          <Arrive key={card.id}>
          <SwipeCard enabled={settings.data?.swipeGestures ?? true} canSkip={left > 0} onSkip={swipeSkip} onSnooze={swipeSnooze}>
            <CardView
              card={card}
              onDone={() => {
                ghostOut(leaveRef.current)
                setCleared((n) => n + 1)
                if (advance.enabled) advance.explain(card.id)
                else setJustDone(card)
              }}
            />
          </SwipeCard>
          </Arrive>
          </div>
          <div className="flex items-center justify-between border-t pt-4 text-sm text-muted-foreground">
            <span>{left === 0 ? "Last one here" : left === 1 ? "One more after this" : left <= 4 ? "A few more after this" : "More after this"}</span>
            {left > 0 && (
              <Button variant="ghost" size="sm" onClick={() => skip()}>
                Skip
                <Kbd className="hidden lg:inline-flex">X</Kbd>
                <Icon icon={ArrowRight01Icon} data-icon="inline-end" />
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
