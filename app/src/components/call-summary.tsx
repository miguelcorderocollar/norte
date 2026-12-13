import { Link } from "react-router"
import { actionHref, COUNT_LABELS, totalCounts, type VoiceAction, type VoiceCall, type VoiceCounts } from "@shared/voice"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

export const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`
export const money = (usd: number) => (usd < 0.01 ? "under 1¢" : `${(usd * 100).toFixed(usd < 0.1 ? 1 : 0)}¢`)

const KEYS = Object.keys(COUNT_LABELS) as (keyof VoiceCounts)[]

/** The small numbers of a call. Only what happened; "no changes" when nothing did. */
export function CountChips({ counts, className }: { counts: VoiceCounts; className?: string }) {
  const shown = KEYS.filter((k) => counts[k] > 0)
  if (!shown.length) return <span className={cn("text-xs text-muted-foreground", className)}>No changes</span>
  return (
    <ul className={cn("flex flex-wrap gap-1.5", className)}>
      {shown.map((k) => (
        <li key={k} className="rounded-full bg-muted px-2 py-0.5 text-xs tabular-nums">
          <span className="font-medium">{counts[k]}</span> <span className="text-muted-foreground">{COUNT_LABELS[k][counts[k] === 1 ? 0 : 1]}</span>
        </li>
      ))}
    </ul>
  )
}

/** The end-of-call card, like a phone's call screen but about what got done. */
export function CallSummaryCard({ call }: { call: VoiceCall }) {
  const total = totalCounts(call.counts)
  return (
    <section className="flex w-full flex-col gap-4 rounded-3xl border bg-card p-4" aria-label="Call summary">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold tracking-tight">{total === 0 ? "Nothing changed" : `${total} thing${total === 1 ? "" : "s"} done`}</h2>
        <span className="text-sm text-muted-foreground tabular-nums">
          {mmss(call.seconds)}
          {call.costUsd > 0 && ` · ${money(call.costUsd)}`}
        </span>
      </div>
      {total > 0 && (
        <dl className="grid grid-cols-3 gap-2">
          {KEYS.filter((k) => call.counts[k] > 0).map((k) => (
            <div key={k} className="flex flex-col rounded-2xl bg-muted px-3 py-2">
              <dd className="text-2xl leading-none font-semibold tabular-nums">{call.counts[k]}</dd>
              <dt className="mt-1 text-xs text-muted-foreground">{COUNT_LABELS[k][call.counts[k] === 1 ? 0 : 1]}</dt>
            </div>
          ))}
        </dl>
      )}
      {call.projects.length > 0 && <p className="text-sm text-muted-foreground">In {call.projects.map((p) => p.name).join(", ")}</p>}
      <ActionList actions={call.actions} />
      {call.summary && <p className="text-[15px] leading-relaxed">{call.summary}</p>}
    </section>
  )
}

/**
 * What a call did, one row each, linking to the card or feedback item. While the call is on, `onUndo` shows
 * an Undo where the action can be taken back, and links open in a new tab so the call isn't dropped.
 */
export function ActionList({
  actions,
  live = false,
  onUndo,
  className,
}: {
  actions: (VoiceAction & { undo?: unknown; undone?: boolean })[]
  live?: boolean
  onUndo?: (at: number) => void
  className?: string
}) {
  if (!actions.length) return null
  return (
    <ul className={cn("flex w-full flex-col gap-1.5", className)} aria-label="What this call did">
      {actions.map((a) => {
        const href = actionHref(a)
        return (
          <li key={a.at} className={cn("flex items-center gap-2 rounded-2xl border bg-card py-2 pr-2 pl-3 text-sm", a.undone && "opacity-60")}>
            <span className={cn("min-w-0 flex-1 leading-snug", a.undone && "line-through")}>
              {href ? (
                <Link to={href} {...(live && { target: "_blank", rel: "noopener" })} className="underline-offset-2 hover:underline">
                  {a.text}
                </Link>
              ) : (
                a.text
              )}
            </span>
            {a.undone ? (
              <span className="shrink-0 text-xs text-muted-foreground">Undone</span>
            ) : (
              live &&
              !!a.undo &&
              onUndo && (
                <Button variant="ghost" size="sm" className="shrink-0" onClick={() => onUndo(a.at)}>
                  Undo
                </Button>
              )
            )}
          </li>
        )
      })}
    </ul>
  )
}
