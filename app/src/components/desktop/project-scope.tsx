import { Link } from "react-router"
import { Cancel01Icon, PencilEdit02Icon } from "@hugeicons/core-free-icons"
import type { Project } from "@shared/model"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"
import { Icon } from "../icons"
import { ProjectMark } from "../project-icon"
import { Keys } from "./keys"
import { PaneTitle } from "./panes"

type ProjectView = "cards" | "notes"
export const projectHref = (view: ProjectView, id: string, threadId?: number) =>
  `/${view}${threadId ? `/${threadId}` : ""}?${new URLSearchParams({ project: id })}`

const VIEWS = [
  { id: "cards", label: "Cards", key: "H" },
  { id: "notes", label: "Notes", key: "L" },
] as const

export function ProjectHeader({ id, project, view, action, threadId, onCompose, onClear }: {
  id: string
  project: Project | undefined
  view: ProjectView
  action?: React.ReactNode
  threadId?: number
  onCompose?: () => void
  onClear: () => void
}) {
  return (
    <>
      <PaneTitle action={
        <div className="flex shrink-0 items-center gap-1">
          {action}
          <Tooltip>
            <TooltipTrigger render={
              <Button variant="outline" size="sm" data-kbd="project-note" nativeButton={false}
                render={<Link to={projectHref("notes", id, threadId)} state={{ composeNote: true }} onClick={onCompose} />}
              />
            }>
              <Icon icon={PencilEdit02Icon} data-icon="inline-start" />
              New note
            </TooltipTrigger>
            <TooltipContent>New note <Keys keys="N" /></TooltipContent>
          </Tooltip>
        </div>
      }>
        {project && <ProjectMark name={project.name} icon={project.icon} accent={project.accent} imageUrl={project.iconUrl} className="size-6 rounded-md text-xs" />}
        <span className="truncate">{project?.name ?? id}</span>
        <Button type="button" size="icon-xs" variant="ghost" aria-label="Show every project" onClick={onClear}>
          <Icon icon={Cancel01Icon} />
        </Button>
      </PaneTitle>
      <nav aria-label="Project views" className="-mx-4 -mt-2 flex gap-4 border-b px-4">
        {VIEWS.map((v) => (
          <Tooltip key={v.id}>
            <TooltipTrigger render={
              <Link to={projectHref(v.id, id)} aria-current={view === v.id ? "page" : undefined}
                className={cn("flex h-9 items-center border-b-2 border-transparent text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50",
                  view === v.id && "border-primary font-semibold text-foreground")}
              />
            }>
              {v.label}
            </TooltipTrigger>
            <TooltipContent>{v.label} <Keys keys={v.key} /></TooltipContent>
          </Tooltip>
        ))}
      </nav>
    </>
  )
}
