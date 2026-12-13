import { useState } from "react"
import { Link } from "react-router"
import { ArrowLeft01Icon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/icons"
import { PageHeader } from "@/components/app-shell"
import { ActionList, CountChips, mmss, money } from "@/components/call-summary"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { useVoiceCalls } from "@/lib/api"
import { when } from "@/lib/time"
import { cn } from "@/lib/utils"

/** Recent calls, like a phone's call log. Filtered in place by project, so it's instant. */
export function CallHistoryPage() {
  const { data, isLoading } = useVoiceCalls(100)
  const [project, setProject] = useState<string | null>(null)
  const projects = new Map<string, string>()
  for (const c of data ?? []) for (const p of c.projects) projects.set(p.id, p.name)
  const calls = (data ?? []).filter((c) => !project || c.projects.some((p) => p.id === project))

  return (
    <div className="flex flex-col gap-4">
      <Button variant="ghost" size="sm" nativeButton={false} render={<Link to="/call" />} className="self-start">
        <Icon icon={ArrowLeft01Icon} data-icon="inline-start" />
        Call
      </Button>
      <PageHeader title="Calls" description="What each call got done." />

      {projects.size > 1 && (
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1" role="group" aria-label="Filter by project">
          {[[null, "All"] as const, ...[...projects].sort((a, b) => a[1].localeCompare(b[1]))].map(([id, name]) => (
            <button
              key={id ?? "all"}
              type="button"
              aria-pressed={project === id}
              onClick={() => setProject(id)}
              className={cn(
                "shrink-0 rounded-full border px-3 py-1.5 text-sm transition-colors",
                project === id ? "border-brand/40 bg-brand-soft font-medium text-brand" : "bg-card text-muted-foreground hover:text-foreground",
              )}
            >
              {name}
            </button>
          ))}
        </div>
      )}

      {isLoading ? (
        <Skeleton className="h-24 w-full rounded-2xl" />
      ) : !calls.length ? (
        <Empty className="rounded-3xl border border-dashed">
          <EmptyHeader>
            <EmptyTitle>{project ? "No calls touched this project" : "No calls yet"}</EmptyTitle>
            <EmptyDescription>{project ? "Pick another project, or All." : "Your calls with Norte show up here."}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="flex flex-col gap-2">
          {calls.map((c) => (
            <li key={c.id} className="flex flex-col gap-2 rounded-2xl border bg-card p-3">
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <span className="font-medium">{when(c.startedAt)}</span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {mmss(c.seconds)} · {money(c.costUsd)}
                </span>
              </div>
              <CountChips counts={c.counts} />
              {c.projects.length > 0 && <p className="text-xs text-muted-foreground">{c.projects.map((p) => p.name).join(", ")}</p>}
              <ActionList actions={c.actions} />
              {c.summary && <p className="text-sm leading-relaxed text-muted-foreground">{c.summary}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
