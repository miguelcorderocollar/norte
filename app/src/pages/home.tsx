import { Link } from "react-router"
import { useState } from "react"
import { ArrowDown01Icon, ArrowRight01Icon, Call02Icon, FlashIcon } from "@hugeicons/core-free-icons"
import { kindLabel, KINDS, type HomeSummary } from "@shared/model"
import { Compass, Icon } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Kbd } from "@/components/ui/kbd"
import { Skeleton } from "@/components/ui/skeleton"
import { press, useKeys } from "@/components/desktop/keys"
import { CardRow } from "@/components/card-row"
import { FlipList } from "@/components/flip-list"
import { ProjectMark } from "@/components/project-icon"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useCards, useHome, useMe } from "@/lib/api"
import { cn } from "@/lib/utils"

/** A way in: one line and a quiet count. Rows sit together in one bordered list (docs/brand.md: lists are a title and one line). */
function Door({ to, title, count }: { to: string; title: string; count?: number }) {
  return (
    <Link to={to} className="group flex min-h-12 items-center gap-3 px-4 py-2.5 transition-colors hover:bg-muted/60 active:bg-muted">
      <span className="min-w-0 flex-1 truncate font-bold">{title}</span>
      {count != null && <span className="text-sm text-muted-foreground tabular-nums">{count}</span>}
      <Icon icon={ArrowRight01Icon} size={18} className="shrink-0 text-muted-foreground" />
    </Link>
  )
}

function Doors({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("flex flex-col divide-y overflow-hidden rounded-xl border bg-card", className)}>{children}</div>
}

/** A project as a small tile: its icon, its name and how many decisions wait. Two to a row on a phone. */
function ProjectTile({ p }: { p: HomeSummary["projects"][number] }) {
  return (
    <Link
      to={`/focus?project=${p.id}`}
      aria-label={`${p.name}, ${p.waiting} waiting`}
      className="flex h-11 min-w-0 items-center gap-2 rounded-xl border bg-card pr-3 pl-2.5 transition-[background-color,scale] duration-150 ease-out outline-none motion-safe:active:scale-[0.98] hover:bg-muted/60 focus-visible:ring-[3px] focus-visible:ring-ring/50 active:bg-muted"
    >
      <ProjectMark name={p.name} icon={p.icon} accent={p.accent} imageUrl={p.iconUrl} />
      <span className="min-w-0 flex-1 truncate text-sm font-bold">{p.name}</span>
      <span className="text-sm text-muted-foreground tabular-nums">{p.waiting}</span>
    </Link>
  )
}

/** The newest waiting cards, with a few quick filters. One cached request feeds every filter. */
function Latest({ blocking, projects }: { blocking: number; projects: { id: string; name: string }[] }) {
  const [filter, setFilter] = useState("all")
  const cards = useCards({ status: ["waiting", "needs_info"], excludeType: ["task"], order: "recent", deferred: true, limit: 40 })
  // Snoozed cards stay out of sight until their time comes. The clock is read once per visit, so render stays pure.
  const [openedAt] = useState(() => Date.now())
  const all = (cards.data ?? []).filter((c) => !(c.deferredUntil && c.deferredUntil > openedAt))
  if (all.length === 0) return null
  const filters = [{ id: "all", label: "All" }, ...(blocking > 0 ? [{ id: "blocking", label: "Blocking" }] : []), ...projects.slice(0, 2).map((p) => ({ id: p.id, label: p.name }))]
  const active = filters.some((f) => f.id === filter) ? filter : "all"
  const rows = all.filter((c) => (active === "all" ? true : active === "blocking" ? c.blocking : c.projectId === active)).slice(0, 5)
  return (
    <section className="flex flex-col gap-2.5">
      <h2 className="text-sm font-semibold text-muted-foreground">Latest</h2>
      {filters.length > 1 && (
        <ToggleGroup variant="outline" size="sm" className="max-w-full flex-wrap" value={[active]} onValueChange={(v) => v[0] && setFilter(String(v[0]))}>
          {filters.map((f) => (
            <ToggleGroupItem key={f.id} value={f.id} className="max-w-40 truncate">
              {f.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      )}
      {/* A filter swaps the list at once (the chip is the feedback); within one filter, new cards come in. */}
      {rows.length > 0 && (
        <FlipList key={active} className="flex flex-col gap-2">
          {rows.map((c) => (
            <CardRow key={c.id} card={c} />
          ))}
        </FlipList>
      )}
    </section>
  )
}

export function HomePage() {
  const { data, isLoading } = useHome()
  const me = useMe()
  const [byKind, setByKind] = useState(false)
  // Home's main ways in, from the keyboard. They follow the same links a click would.
  useKeys({ u: () => press("unblock"), q: () => press("quick"), t: () => press("talk") })

  if (isLoading || !data) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-12 w-full rounded-xl" />
        <div className="grid grid-cols-2 gap-2">
          <Skeleton className="h-11 rounded-xl" />
          <Skeleton className="h-11 rounded-xl" />
        </div>
        <Skeleton className="h-20 w-full rounded-xl" />
        <Skeleton className="h-20 w-full rounded-xl" />
      </div>
    )
  }

  const quick = data.quick > 0
  const talk = !!me.data?.voiceCalls

  return (
    <div className="flex flex-col gap-6 lg:grid lg:grid-cols-2 lg:items-start lg:gap-10">
      {/* Desktop: the ways in on the left, the newest cards on the right. Phone: one column, same order. */}
      <div className="flex min-w-0 flex-col gap-6">
        {data.blocking > 0 && (
          <section className="flex items-center justify-between gap-3 rounded-xl border bg-card py-2.5 pr-2.5 pl-4">
            <span className="flex items-center gap-2 font-bold">
              <span className="size-2 rounded-full bg-destructive" />
              {data.blocking} blocking
            </span>
            <Button variant={talk && data.waiting > 0 ? "outline" : "default"} nativeButton={false} data-kbd="unblock" render={<Link to={data.blocking > data.blockingTasks ? "/focus?blocking=1" : "/cards?tab=tasks"} />}>
              Unblock
              <Kbd className="hidden lg:inline-flex">U</Kbd>
            </Button>
          </section>
        )}

        {data.waiting === 0 ? (
          <Empty className="rounded-xl border border-dashed">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Compass className="size-6" />
              </EmptyMedia>
              <EmptyTitle>All clear</EmptyTitle>
            </EmptyHeader>
            <EmptyContent>
              <Button variant="outline" nativeButton={false} render={<Link to="/cards?status=answered,picked_up,declined,defaulted" />}>
                See past answers
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
          <>
            {/* Two ways to start, each its own button. The call is the main one. */}
            {(quick || talk) && (
              <section className={cn("grid gap-2", quick && talk && "grid-cols-2")}>
                {quick && (
                  <Button variant="outline" className="h-12 rounded-xl text-base font-bold" nativeButton={false} data-kbd="quick" render={<Link to="/focus?effort=tap" />}>
                    <Icon icon={FlashIcon} data-icon="inline-start" />
                    Something quick
                    <Kbd className="hidden lg:inline-flex">Q</Kbd>
                  </Button>
                )}
                {talk && (
                  <Button className="h-12 rounded-xl text-base font-bold" nativeButton={false} data-kbd="talk" render={<Link to="/call" />}>
                    <Icon icon={Call02Icon} data-icon="inline-start" />
                    Talk it through
                    <Kbd className="hidden bg-primary-foreground/15 text-primary-foreground lg:inline-flex">T</Kbd>
                  </Button>
                )}
              </section>
            )}

            {data.projects.length > 0 && (
              <section className="@container">
                <div className="grid grid-cols-2 gap-2 @md:grid-cols-3">
                  {data.projects.slice(0, 6).map((p) => (
                    <ProjectTile key={p.id} p={p} />
                  ))}
                </div>
              </section>
            )}
          </>
        )}

        {(data.tasks > 0 || data.feedbackUnseenByMe > 0) && (
          <Doors>
            {data.tasks > 0 && <Door to="/cards?tab=tasks" title="Tasks" count={data.tasks} />}
            {data.feedbackUnseenByMe > 0 && <Door to="/notes" title="Agents replied to your notes" count={data.feedbackUnseenByMe} />}
          </Doors>
        )}
      </div>

      {data.waiting > 0 && (
        <div className="flex min-w-0 flex-col gap-6">
          <Latest blocking={data.blocking - data.blockingTasks} projects={data.projects} />

          {data.kinds.length > 0 && (
            <section className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => setByKind((v) => !v)}
                aria-expanded={byKind}
                className="flex items-center gap-1 self-start text-sm font-semibold text-muted-foreground hover:text-foreground"
              >
                By kind of thinking
                <Icon icon={ArrowDown01Icon} size={16} className={cn("transition-transform duration-150", byKind && "rotate-180")} />
              </button>
              {byKind && (
                <Doors className="animate-in fade-in slide-in-from-top-1 duration-150">
                  {KINDS.filter((k) => data.kinds.some((x) => x.kind === k.id)).map((k) => (
                    <Door key={k.id} to={`/focus?kind=${k.id}`} title={kindLabel(k.id)} count={data.kinds.find((x) => x.kind === k.id)?.waiting ?? 0} />
                  ))}
                </Doors>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  )
}
