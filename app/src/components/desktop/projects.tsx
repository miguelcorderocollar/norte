import { Link, useNavigate, useParams } from "react-router"
import type { Project } from "@shared/model"
import { Skeleton } from "@/components/ui/skeleton"
import { useAllProjects } from "@/lib/api"
import { ago } from "@/lib/time"
import { cn } from "@/lib/utils"
import { ProjectPage } from "@/pages/projects"
import { ProjectMark } from "../project-icon"
import { useKeys } from "./keys"
import { EmptyDetail, GroupLabel, ListPane, PaneTitle, rowClass, TwoPane, useRowInView } from "./panes"

/** Projects on a desktop: the list on the left, the chosen project (its cards, decisions, notes and settings) on the right. */
export function DesktopProjects() {
  const all = useAllProjects()
  const navigate = useNavigate()
  const idParam = useParams().id ?? null
  const active = all.data?.filter((p) => !p.archivedAt) ?? []
  const archived = all.data?.filter((p) => p.archivedAt) ?? []
  const order = [...active, ...archived]
  const selectedId = idParam ?? order[0]?.id ?? null
  const listRef = useRowInView(selectedId)

  const move = (by: 1 | -1) => {
    if (!order.length) return
    const i = order.findIndex((p) => p.id === selectedId)
    const next = order[i < 0 ? 0 : Math.min(Math.max(i + by, 0), order.length - 1)]
    if (next.id !== selectedId || !idParam) navigate(`/projects/${next.id}`, { replace: true })
  }
  useKeys({ j: () => move(1), ArrowDown: () => move(1), k: () => move(-1), ArrowUp: () => move(-1) })

  const row = (p: Project) => {
    const selected = p.id === selectedId
    return (
      <Link key={p.id} to={`/projects/${p.id}`} replace aria-current={selected ? "true" : undefined} className={cn(rowClass(selected), p.archivedAt && "opacity-70")}>
        <ProjectMark name={p.name} icon={p.icon} accent={p.accent} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-sm font-medium">{p.name}</span>
          <span className={cn("truncate text-xs", selected ? "text-accent-foreground/80" : "text-muted-foreground")}>{[p.stage === "live" ? "Live" : "Building", p.muted && "Muted", ago(p.lastActivityAt)].filter(Boolean).join(" · ")}</span>
        </span>
        {p.waiting > 0 && !p.archivedAt && <span aria-label="Cards waiting" className="size-1.5 shrink-0 rounded-full bg-muted-foreground/60" />}
      </Link>
    )
  }

  return (
    <TwoPane
      list={
        <ListPane label="Projects" header={<PaneTitle>Projects</PaneTitle>}>
          <div ref={listRef}>
            {all.isLoading ? (
              <div className="flex flex-col gap-3 p-4">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
            ) : order.length ? (
              <>
                {active.map(row)}
                {archived.length > 0 && <GroupLabel>Archived</GroupLabel>}
                {archived.map(row)}
              </>
            ) : (
              <p className="px-4 py-10 text-center text-sm text-muted-foreground">No projects yet.</p>
            )}
          </div>
        </ListPane>
      }
      detail={
        selectedId ? (
          <section data-pane="detail" aria-label="Project" className="min-w-0 flex-1 overflow-y-auto overscroll-contain">
            <div className="mx-auto w-full max-w-3xl px-8 py-6">
              <ProjectPage key={selectedId} id={selectedId} />
            </div>
          </section>
        ) : (
          <EmptyDetail>{all.isLoading ? null : "No project here."}</EmptyDetail>
        )
      }
    />
  )
}
