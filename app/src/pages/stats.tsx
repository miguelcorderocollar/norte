import { useState } from "react"
import { Link } from "react-router"
import { ArrowLeft01Icon } from "@hugeicons/core-free-icons"
import { kindLabel } from "@shared/model"
import type { AnswerTimeRow, Stats, StatsWeek } from "@shared/stats"
import { PageHeader } from "@/components/app-shell"
import { Icon } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useStats } from "@/lib/api"
import { cn } from "@/lib/utils"

const RANGES = [
  { weeks: 4, label: "4 weeks" },
  { weeks: 12, label: "12 weeks" },
  { weeks: 26, label: "6 months" },
]

/** "12 min", "3.5 hours", "2.1 days". */
export function duration(ms: number) {
  if (ms < 60_000) return "under a minute"
  const min = ms / 60_000
  if (min < 60) return `${Math.round(min)} min`
  const h = min / 60
  if (h < 48) return `${h < 10 ? Math.round(h * 10) / 10 : Math.round(h)} hours`
  return `${Math.round((h / 24) * 10) / 10} days`
}

const weekLabel = (start: number) => new Date(start).toLocaleDateString(undefined, { day: "numeric", month: "short", timeZone: "UTC" })

/** `embedded`: inside the desktop Settings pane, which already has the way back and the title. */
export function StatsPage({ embedded }: { embedded?: boolean } = {}) {
  const [weeks, setWeeks] = useState(12)
  const { data, isError } = useStats(weeks)

  return (
    <div className="@container flex flex-col gap-5">
      {!embedded && (
        <>
          <Button variant="ghost" size="sm" nativeButton={false} render={<Link to="/settings" />} className="self-start">
            <Icon icon={ArrowLeft01Icon} data-icon="inline-start" />
            Settings
          </Button>
          <PageHeader title="Stats" />
        </>
      )}
      <ToggleGroup variant="outline" size="sm" value={[String(weeks)]} onValueChange={(v) => v[0] && setWeeks(Number(v[0]))} className="self-start">
        {RANGES.map((r) => (
          <ToggleGroupItem key={r.weeks} value={String(r.weeks)}>
            {r.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {isError && !data ? (
        <p className="text-sm text-muted-foreground">Couldn't load stats. Pull to refresh and try again.</p>
      ) : !data ? (
        <Skeleton className="h-96 w-full rounded-3xl" />
      ) : (
        <Body stats={data} />
      )}
    </div>
  )
}

function Body({ stats }: { stats: Stats }) {
  const { weeks, totals } = stats
  return (
    <>
      <div className="grid grid-cols-3 gap-2">
        <Tile label="Answered" value={totals.answered} />
        <Tile label="Tasks done" value={totals.tasks} />
        <Tile label="Notes" value={totals.feedback} />
      </div>
      {/* One column on a phone; two when the page is wide enough (the desktop Settings pane). */}
      <div className="grid gap-5 @3xl:grid-cols-2 @3xl:items-start">
        <WeeklyChart title="Cards answered" description="Questions, offers and approvals you answered" weeks={weeks} field="answered" unit="answered" />
        <WeeklyChart title="Tasks done" description="Tasks you marked Done" weeks={weeks} field="tasks" unit="done" />
        <WeeklyChart title="Notes written" description="Quick notes and thread notes" weeks={weeks} field="feedback" unit="notes" />
        <div className="order-last @3xl:order-none">
          <Outcomes o={stats.outcomes} />
        </div>
        <div className="@3xl:col-span-2">
          <AnswerTimes stats={stats} />
        </div>
      </div>
    </>
  )
}

function Tile({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-2xl border bg-card p-3">
      <span className="text-2xl font-semibold tabular-nums tracking-tight">{value}</span>
      <span className="text-xs text-muted-foreground">{label}</span>
    </div>
  )
}

/** Bars from the baseline, one per week. Tap or focus a bar to read its week. */
function WeeklyChart({ title, description, weeks, field, unit }: { title: string; description: string; weeks: StatsWeek[]; field: "answered" | "tasks" | "feedback"; unit: string }) {
  const [picked, setPicked] = useState<number | null>(null)
  const max = Math.max(1, ...weeks.map((w) => w[field]))
  const shown = weeks[picked ?? weeks.length - 1]
  const empty = weeks.every((w) => w[field] === 0)
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <p className="text-sm tabular-nums" aria-live="polite">
          <span className="font-semibold">{shown[field]}</span> <span className="text-muted-foreground">{unit} · week of {weekLabel(shown.start)}{picked === null ? " (this week)" : ""}</span>
        </p>
        {empty ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Nothing yet in this range.</p>
        ) : (
          <div className="flex h-28 items-end gap-0.5 border-b" role="group" aria-label={`${title} by week`}>
            {weeks.map((w, i) => {
              const v = w[field]
              const active = (picked ?? weeks.length - 1) === i
              return (
                <button
                  key={w.start}
                  type="button"
                  aria-label={`Week of ${weekLabel(w.start)}: ${v} ${unit}`}
                  onClick={() => setPicked(picked === i ? null : i)}
                  onMouseEnter={() => setPicked(i)}
                  onMouseLeave={() => setPicked(null)}
                  className="group flex h-full min-w-0 flex-1 items-end outline-none"
                >
                  <span
                    className={cn("w-full rounded-t-[4px] transition-colors group-focus-visible:ring-2 group-focus-visible:ring-ring", active ? "bg-primary" : "bg-primary/40")}
                    style={{ height: v === 0 ? 2 : `${Math.max(4, (v / max) * 100)}%`, opacity: v === 0 ? 0.4 : 1 }}
                  />
                </button>
              )
            })}
          </div>
        )}
        <div className="flex justify-between text-xs text-muted-foreground">
          <span>{weekLabel(weeks[0].start)}</span>
          <span>{weekLabel(weeks[weeks.length - 1].start)}</span>
        </div>
      </CardContent>
    </Card>
  )
}

function AnswerTimes({ stats }: { stats: Stats }) {
  const t = stats.answerTime
  const [by, setBy] = useState<"project" | "kind">("project")
  const list = by === "project" ? t.byProject : t.byKind
  const top = Math.max(1, ...list.map((r) => r.medianMs))
  return (
    <Card>
      <CardHeader>
        <CardTitle>Time to answer</CardTitle>
        <CardDescription>From the card being asked to your answer. Tasks are left out.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {t.count === 0 ? (
          <p className="py-4 text-center text-sm text-muted-foreground">No answers in this range yet.</p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2">
              <Big label="Median" ms={t.medianMs} />
              <Big label="Average" ms={t.avgMs} />
            </div>
            <ToggleGroup variant="outline" size="sm" value={[by]} onValueChange={(v) => v[0] && setBy(v[0] as typeof by)} className="self-start">
              <ToggleGroupItem value="project">By project</ToggleGroupItem>
              <ToggleGroupItem value="kind">By kind</ToggleGroupItem>
            </ToggleGroup>
            <ul className="flex flex-col gap-3">
              {list.map((r) => (
                <TimeRow key={r.id} r={r} label={by === "kind" ? kindLabel(r.id) : r.name} top={top} />
              ))}
            </ul>
          </>
        )}
      </CardContent>
    </Card>
  )
}

function Big({ label, ms }: { label: string; ms: number }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-2xl bg-muted p-3">
      <span className="text-xl font-semibold tabular-nums tracking-tight">{duration(ms)}</span>
      <span className="text-xs text-muted-foreground">{label}</span>
    </div>
  )
}

function TimeRow({ r, label, top }: { r: AnswerTimeRow; label: string; top: number }) {
  return (
    <li className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="min-w-0 truncate">{label}</span>
        <span className="shrink-0 tabular-nums text-muted-foreground">{r.count} {r.count === 1 ? "card" : "cards"}</span>
      </div>
      <div className="h-1.5 rounded-full bg-muted">
        <div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(3, (r.medianMs / top) * 100)}%` }} />
      </div>
      <p className="text-xs tabular-nums text-muted-foreground">
        Median {duration(r.medianMs)} · average {duration(r.avgMs)}
      </p>
    </li>
  )
}

function Outcomes({ o }: { o: Stats["outcomes"] }) {
  const total = o.answered + o.defaulted + o.declined
  const parts = [
    { label: "Answered", n: o.answered, cls: "bg-primary" },
    { label: "Default applied", n: o.defaulted, cls: "bg-muted-foreground/50" },
    { label: "Declined", n: o.declined, cls: "bg-border" },
  ]
  return (
    <Card>
      <CardHeader>
        <CardTitle>Answered or defaulted</CardTitle>
        <CardDescription>How cards ended: you answered, or the agent went with its default.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {total === 0 ? (
          <p className="py-4 text-center text-sm text-muted-foreground">No finished cards in this range yet.</p>
        ) : (
          <>
            <div className="flex h-3 gap-0.5 overflow-hidden rounded-full" role="img" aria-label={parts.map((p) => `${p.label} ${p.n}`).join(", ")}>
              {parts.filter((p) => p.n).map((p) => (
                <div key={p.label} className={p.cls} style={{ flex: p.n }} />
              ))}
            </div>
            <ul className="flex flex-col gap-1.5 text-sm">
              {parts.map((p) => (
                <li key={p.label} className="flex items-center gap-2">
                  <span className={cn("size-2.5 rounded-full", p.cls)} />
                  <span className="flex-1">{p.label}</span>
                  <span className="tabular-nums text-muted-foreground">
                    {p.n} · {Math.round((p.n / total) * 100)}%
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </CardContent>
    </Card>
  )
}
