import { useState } from "react"
import { Link, useLocation, useSearchParams } from "react-router"
import { ArrowDown01Icon, FilterHorizontalIcon, Search01Icon, UnfoldLessIcon, UnfoldMoreIcon } from "@hugeicons/core-free-icons"
import { PRIORITIES, type Card } from "@shared/model"
import { PageHeader } from "@/components/app-shell"
import { CardFilterFields, filterCount, readCardFilters, type Group } from "@/components/card-filters"
import { CardRow } from "@/components/card-row"
import { FlipList } from "@/components/flip-list"
import { TaskRow } from "@/components/task-row"
import { Icon } from "@/components/icons"
import { ProjectMark } from "@/components/project-icon"
import { Button } from "@/components/ui/button"
import { Drawer, DrawerContent, DrawerFooter, DrawerHeader, DrawerTitle } from "@/components/ui/drawer"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useCards, useProjects } from "@/lib/api"
import { useCollapsed } from "@/lib/collapsed"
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

export type { Group }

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

/** The Cards filters as the one-at-a-time deck reads them, so "Answer" goes through the cards on screen. */
export function deckSearch(params: URLSearchParams) {
  const next = new URLSearchParams()
  for (const key of ["project", "kind", "effort", "priority", "blocking", "q"]) {
    const v = params.get(key)
    if (v) next.set(key, v)
  }
  const s = next.toString()
  return s ? `?${s}` : ""
}

/** A group's name and count. Tap it to fold the group away or open it again. */
function GroupHeader({ by, group, folded, onToggle }: { by: Group; group: { key: string; cards: Card[] }; folded: boolean; onToggle: () => void }) {
  const first = group.cards[0]
  return (
    <h2 className="pt-2">
      <button type="button" aria-expanded={!folded} onClick={onToggle} className="flex min-h-9 w-full items-center gap-2 rounded-lg px-1 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
        {by === "project" && <ProjectMark name={first.projectName} icon={first.projectIcon} accent={first.projectAccent} imageUrl={first.projectIconUrl} />}
        <span className="truncate font-heading text-sm font-medium">{by === "project" ? first.projectName : `${PRIORITIES.find((p) => p.id === group.key)?.label ?? group.key} priority`}</span>
        <span className="text-xs text-muted-foreground">{group.cards.length}</span>
        <Icon icon={ArrowDown01Icon} size={16} className={cn("ml-auto text-muted-foreground transition-transform duration-150", folded && "-rotate-90")} />
      </button>
    </h2>
  )
}

/** Everything, with filters: when you want to choose for yourself rather than take a door. */
export function CardsPage() {
  const [params, setParams] = useSearchParams()
  const tab = (params.get("tab") as Tab) || "waiting"
  const filters = readCardFilters(params)
  const { project, kinds, efforts, priorities, group } = filters
  const q = params.get("q") ?? ""
  const blocking = params.get("blocking") === "1"

  const set = (key: string, value: string | string[] | null) => {
    const next = new URLSearchParams(params)
    const v = Array.isArray(value) ? value.join(",") : value
    if (v) next.set(key, v)
    else next.delete(key)
    setParams(next, { replace: true })
  }
  const clear = () => {
    const next = new URLSearchParams(params)
    for (const key of ["project", "priority", "kind", "effort"]) next.delete(key)
    setParams(next, { replace: true })
  }

  // Filters wait in one sheet (docs/brand.md: extra detail on tap). The button says how many are on.
  const [filtersOpen, setFiltersOpen] = useState(false)
  const active = filterCount(filters)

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

  const groups = cards.data ? groupCards(cards.data, group) : []
  const collapsed = useCollapsed(`cards.${group}`)
  const groupKeys = groups.map((g) => g.key)
  const allFolded = collapsed.all(groupKeys)
  // The order on screen: opening a card from here carries it, so answering moves on to the next one down.
  const queue = { queue: groups.flatMap((g) => (collapsed.has(g.key) ? [] : g.cards.map((c) => c.id))), list: `/cards${search}` }
  const count = cards.data?.length

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Cards"
        action={
          // One at a time, through what the list shows. Only Waiting has cards to answer.
          tab === "waiting" && count ? (
            <Button nativeButton={false} className="lg:hidden" render={<Link to={`/focus${deckSearch(params)}`} state={{ back: { to: `/cards${search}`, label: "Cards" } }} />}>
              Answer
            </Button>
          ) : undefined
        }
      />

      <Tabs value={tab} onValueChange={(v) => set("tab", v === "waiting" ? null : String(v))}>
        <TabsList className="w-full">
          {Object.entries(STATUS_TABS).map(([k, t]) => (
            <TabsTrigger key={k} value={k}>
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <div className="flex gap-2">
        <InputGroup className="min-w-0 flex-1">
          <InputGroupInput placeholder="Search" defaultValue={q} onChange={(e) => set("q", e.target.value || null)} />
          <InputGroupAddon>
            <Icon icon={Search01Icon} />
          </InputGroupAddon>
        </InputGroup>
        <Button variant="outline" size={active ? "default" : "icon"} className={cn(active > 0 && "text-brand")} aria-label={active ? `Filters: ${active} on` : "Filters"} onClick={() => setFiltersOpen(true)}>
          <Icon icon={FilterHorizontalIcon} size={18} />
          {active > 0 && active}
        </Button>
        {groups.length > 1 && (
          <Button variant="outline" size="icon" aria-label={allFolded ? "Expand all groups" : "Collapse all groups"} title={allFolded ? "Expand all" : "Collapse all"} onClick={() => collapsed.toggleAll(groupKeys)}>
            <Icon icon={allFolded ? UnfoldMoreIcon : UnfoldLessIcon} size={18} />
          </Button>
        )}
      </div>

      <Drawer open={filtersOpen} onOpenChange={setFiltersOpen}>
        <DrawerContent>
          <DrawerHeader className="flex-row items-center justify-between text-left!">
            <DrawerTitle className="text-lg font-extrabold">Filters</DrawerTitle>
            {active > 0 && (
              <Button variant="ghost" size="sm" className="-mr-2 text-muted-foreground" onClick={clear}>
                Clear
              </Button>
            )}
          </DrawerHeader>
          <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-4 pt-3 pb-4">
            <CardFilterFields value={filters} set={set} projects={projects.data} />
          </div>
          <DrawerFooter>
            <Button size="lg" className="h-12 text-base" onClick={() => setFiltersOpen(false)}>
              {count === undefined ? "Show cards" : count === 1 ? "Show 1 card" : `Show ${count} cards`}
            </Button>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>

      {/* Swipe sideways to change tab (phone). The list keeps scrolling up and down as usual. */}
      <div className="flex min-h-[60svh] flex-col gap-5" {...swipe}>
      {cards.isLoading ? (
        <div className="flex flex-col gap-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-16 w-full rounded-2xl" />
          ))}
        </div>
      ) : cards.data?.length ? (
        // Rows and group headers move as one list: a snoozed or answered row fades while the rest close the gap.
        // Keyed by the URL: a tab or filter change swaps the list at once instead of crossfading two lists.
        <FlipList key={search} className="flex flex-col gap-2" items=":scope > section > *">
          {groups.map((g) => (
            <section key={g.key} className="flex flex-col gap-2">
              <GroupHeader by={group} group={g} folded={collapsed.has(g.key)} onToggle={() => collapsed.toggle(g.key)} />
              {!collapsed.has(g.key) &&
                g.cards.map((c) =>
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
            {!active && <EmptyDescription>Try another tab or search.</EmptyDescription>}
          </EmptyHeader>
          {active > 0 && (
            <EmptyContent>
              <Button variant="outline" onClick={clear}>
                Clear filters
              </Button>
            </EmptyContent>
          )}
        </Empty>
      )}
      </div>
    </div>
  )
}
