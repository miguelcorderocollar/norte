import { useState } from "react"
import { useLocation, useSearchParams } from "react-router"
import { ArrowDown01Icon, Search01Icon } from "@hugeicons/core-free-icons"
import { EFFORTS, KINDS, PRIORITIES, type Card } from "@shared/model"
import { PageHeader } from "@/components/app-shell"
import { CardRow } from "@/components/card-row"
import { FlipList } from "@/components/flip-list"
import { TaskRow } from "@/components/task-row"
import { Icon } from "@/components/icons"
import { ProjectMark } from "@/components/project-icon"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useCards, useProjects } from "@/lib/api"
import { swipeTarget, useSwipeTabs } from "@/lib/swipe-tabs"
import { cn } from "@/lib/utils"

export const STATUS_TABS = {
  waiting: { label: "Waiting", status: ["waiting", "needs_info"] },
  tasks: { label: "Tasks", status: ["waiting", "needs_info"] },
  answered: { label: "Answered", status: ["answered"] },
  done: { label: "Done", status: ["picked_up", "declined", "defaulted", "withdrawn"] },
  all: { label: "All", status: [] as string[] },
} as const
export type Tab = keyof typeof STATUS_TABS

export type Group = "project" | "priority"

/** Cards in groups, each group in the order of the list (projects by first appearance, priorities high to low). */
export function groupCards(cards: Card[], by: Group) {
  const groups = new Map<string, { key: string; cards: Card[] }>()
  for (const c of cards) {
    const key = by === "project" ? c.projectId : c.priority
    if (!groups.has(key)) groups.set(key, { key, cards: [] })
    groups.get(key)!.cards.push(c)
  }
  const list = [...groups.values()]
  if (by === "priority") list.sort((a, b) => PRIORITIES.findIndex((p) => p.id === a.key) - PRIORITIES.findIndex((p) => p.id === b.key))
  return list
}

function GroupHeader({ by, group }: { by: Group; group: { key: string; cards: Card[] } }) {
  const first = group.cards[0]
  return (
    <div className="flex items-center gap-2 px-1 pt-2">
      {by === "project" ? (
        <>
          <ProjectMark name={first.projectName} icon={first.projectIcon} accent={first.projectAccent} imageUrl={first.projectIconUrl} />
          <h2 className="font-heading text-sm font-medium">{first.projectName}</h2>
        </>
      ) : (
        <h2 className="font-heading text-sm font-medium">
          {PRIORITIES.find((p) => p.id === group.key)?.label ?? group.key} priority
        </h2>
      )}
      <span className="text-xs text-muted-foreground">{group.cards.length}</span>
    </div>
  )
}

/** Everything, with filters: when you want to choose for yourself rather than take a door. */
export function CardsPage() {
  const [params, setParams] = useSearchParams()
  const tab = (params.get("tab") as Tab) || "waiting"
  const project = params.get("project") ?? ""
  const kinds = params.get("kind")?.split(",").filter(Boolean) ?? []
  const efforts = params.get("effort")?.split(",").filter(Boolean) ?? []
  const priorities = params.get("priority")?.split(",").filter(Boolean) ?? []
  const q = params.get("q") ?? ""
  const blocking = params.get("blocking") === "1"
  const group: Group = params.get("group") === "priority" ? "priority" : "project"

  const set = (key: string, value: string | string[] | null) => {
    const next = new URLSearchParams(params)
    const v = Array.isArray(value) ? value.join(",") : value
    if (v) next.set(key, v)
    else next.delete(key)
    setParams(next, { replace: true })
  }

  // Filters fold away (docs/brand.md: extra detail on tap). The button says how many are on.
  const [filtersOpen, setFiltersOpen] = useState(false)
  const active = kinds.length + efforts.length + priorities.length + (group === "priority" ? 1 : 0)
  const showFilters = filtersOpen

  const { search } = useLocation()
  const tabKeys = Object.keys(STATUS_TABS) as Tab[]
  const swipe = useSwipeTabs((step) => {
    const to = swipeTarget(tabKeys, tab, step)
    if (to) set("tab", to === "waiting" ? null : to)
  })

  const projects = useProjects()
  const cards = useCards({
    status: [...STATUS_TABS[tab].status],
    // Tasks have their own tab; the others show decisions, with Done and All keeping every type.
    ...(tab === "tasks" ? { type: ["task"] } : tab === "waiting" ? { excludeType: ["task"] } : {}),
    project: project || undefined,
    kind: kinds,
    effort: efforts,
    priority: priorities,
    blocking: blocking || undefined,
    q: q || undefined,
    deferred: true,
    order: tab === "waiting" || tab === "tasks" ? "focus" : "recent",
  })

  const shown = cards.data ? groupCards(cards.data, group) : []
  // The order on screen: opening a card from here carries it, so answering moves on to the next one down.
  const queue = { queue: shown.flatMap((g) => g.cards.map((c) => c.id)), list: `/cards${search}` }

  const projectItems = [{ value: "", label: "All projects" }, ...(projects.data ?? []).map((p) => ({ value: p.id, label: p.name }))]

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Cards" />

      <Tabs value={tab} onValueChange={(v) => set("tab", v === "waiting" ? null : String(v))}>
        <TabsList className="w-full">
          {Object.entries(STATUS_TABS).map(([k, t]) => (
            <TabsTrigger key={k} value={k}>
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <div className="flex flex-col gap-3">
        <div className="flex gap-2">
          <InputGroup className="flex-1">
            <InputGroupInput placeholder="Search" defaultValue={q} onChange={(e) => set("q", e.target.value || null)} />
            <InputGroupAddon>
              <Icon icon={Search01Icon} />
            </InputGroupAddon>
          </InputGroup>
          <Select items={projectItems} value={project} onValueChange={(v) => set("project", (v as string) || null)}>
            <SelectTrigger className="w-40 shrink-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {projectItems.map((p) => (
                  <SelectItem key={p.value} value={p.value}>
                    {p.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>

        <button
          type="button"
          onClick={() => setFiltersOpen((v) => !v)}
          aria-expanded={showFilters}
          className="flex items-center gap-1 self-start text-sm font-bold text-brand underline-offset-4 hover:underline"
        >
          {active ? `Filters · ${active}` : "Filters"}
          <Icon icon={ArrowDown01Icon} size={16} className={cn("transition-transform duration-150", showFilters && "rotate-180")} />
        </button>
        {showFilters && (
          <div className="flex flex-col gap-3 rounded-xl border bg-card p-3 animate-in fade-in slide-in-from-top-1 duration-150">
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground">Group by</span>
          <ToggleGroup variant="outline" size="sm" value={[group]} onValueChange={(v) => v[0] && set("group", v[0] === "project" ? null : String(v[0]))}>
            <ToggleGroupItem value="project">
              Project
            </ToggleGroupItem>
            <ToggleGroupItem value="priority">
              Priority
            </ToggleGroupItem>
          </ToggleGroup>
        </div>

        <div>
          <ToggleGroup multiple variant="outline" size="sm" className="flex-wrap" value={kinds} onValueChange={(v) => set("kind", v as string[])}>
            {KINDS.map((k) => (
              <ToggleGroupItem key={k.id} value={k.id}>
                {k.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
        <ToggleGroup multiple variant="outline" size="sm" value={priorities} onValueChange={(v) => set("priority", v as string[])}>
          {PRIORITIES.map((p) => (
            <ToggleGroupItem key={p.id} value={p.id}>
              {p.label} priority
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <ToggleGroup multiple variant="outline" size="sm" value={efforts} onValueChange={(v) => set("effort", v as string[])}>
          {EFFORTS.map((e) => (
            <ToggleGroupItem key={e.id} value={e.id}>
              {e.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
          </div>
        )}
      </div>

      {/* Swipe sideways to change tab (phone). The list keeps scrolling up and down as usual. */}
      <div className="flex min-h-[60svh] flex-col gap-5" {...swipe}>
      {cards.isLoading ? (
        <div className="flex flex-col gap-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-20 w-full rounded-2xl" />
          ))}
        </div>
      ) : cards.data?.length ? (
        // Rows and group headers move as one list: a snoozed or answered row fades while the rest close the gap.
        // Keyed by the URL: a tab or filter change swaps the list at once instead of crossfading two lists.
        <FlipList key={search} className="flex flex-col gap-2" items=":scope > section > *">
          {shown.map((g) => (
            <section key={g.key} className="flex flex-col gap-2">
              <GroupHeader by={group} group={g} />
              {g.cards.map((c) =>
                tab === "tasks" ? (
                  <TaskRow key={c.id} card={c} queue={queue} hideProject={group === "project"} />
                ) : (
                <CardRow key={c.id} card={c} queue={queue} quickSnooze hideProject={group === "project"} hidePriority={group === "priority"} />
                ),
              )}
            </section>
          ))}
        </FlipList>
      ) : (
        <Empty className="rounded-3xl border border-dashed">
          <EmptyHeader>
            <EmptyTitle>Nothing matches</EmptyTitle>
            <EmptyDescription>Try fewer filters.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      </div>
    </div>
  )
}
