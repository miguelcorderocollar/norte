import { useEffect, useRef } from "react"
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router"
import { ArrowDown01Icon, ArrowUp01Icon, Cancel01Icon, Clock01Icon, FilterHorizontalIcon } from "@hugeicons/core-free-icons"
import { EFFORTS, KINDS, PRIORITIES, type Card } from "@shared/model"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { toast } from "@/components/ui/toast"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { useCard, useCardActions, useCards, useProjects } from "@/lib/api"
import { sent } from "@/lib/sounds"
import { cn } from "@/lib/utils"
import { groupCards, STATUS_TABS, type Group, type Tab } from "@/pages/browse"
import { CardHistory } from "@/pages/card"
import { cardRowBits } from "../card-row"
import { CardContext, CardView } from "../card-view"
import { Icon } from "../icons"
import { PriorityMark } from "../priority"
import { ProjectMark } from "../project-icon"
import { snoozeDefault } from "../snooze-menu"
import { stepTab } from "@/lib/keymap"
import { cardKeys, Keys, press, useKeys } from "./keys"
import { EmptyDetail, GroupLabel, ListPane, PaneTitle, rowClass, TwoPane, usePaneEnter, useRowInView } from "./panes"
import { FlipList } from "../flip-list"

/**
 * Cards on a desktop: the list on the left, the chosen card on the right. `/cards` shows the first card,
 * `/cards/:id` that one. The filters live in the address, exactly as on the phone (same `useCards` query).
 */
export function DesktopCards() {
  const [params, setParams] = useSearchParams()
  const { search } = useLocation()
  const navigate = useNavigate()
  const idParam = Number(useParams().id) || null

  const tab = (params.get("tab") as Tab) || "waiting"
  const project = params.get("project") ?? ""
  const kinds = params.get("kind")?.split(",").filter(Boolean) ?? []
  const efforts = params.get("effort")?.split(",").filter(Boolean) ?? []
  const priorities = params.get("priority")?.split(",").filter(Boolean) ?? []
  const q = params.get("q") ?? ""
  const group: Group = params.get("group") === "priority" ? "priority" : "project"
  const set = (key: string, value: string | string[] | null) => {
    const next = new URLSearchParams(params)
    const v = Array.isArray(value) ? value.join(",") : value
    if (v) next.set(key, v)
    else next.delete(key)
    setParams(next, { replace: true })
  }
  const active = kinds.length + efforts.length + priorities.length + (group === "priority" ? 1 : 0)

  const projects = useProjects()
  const cards = useCards({
    status: [...STATUS_TABS[tab].status],
    project: project || undefined,
    kind: kinds,
    effort: efforts,
    priority: priorities,
    q: q || undefined,
    deferred: true,
    // Tasks have their own tab; the others show decisions, with Done and All keeping every type (as on the phone).
    ...(tab === "tasks" ? { type: ["task"] } : tab === "waiting" ? { excludeType: ["task"] } : {}),
    order: tab === "waiting" || tab === "tasks" ? "focus" : "recent",
  })
  const groups = groupCards(cards.data ?? [], group)
  // The order on screen, which is the order J and K move in.
  const order = groups.flatMap((g) => g.cards)
  const selectedId = idParam ?? order[0]?.id ?? null
  const selected = order.find((c) => c.id === selectedId)
  const listRef = useRowInView(selectedId)
  const actions = useCardActions()

  const open = (id: number | null) => navigate(`/cards${id ? `/${id}` : ""}${search}`, { replace: true })
  const move = (by: 1 | -1) => {
    if (!order.length) return
    const i = order.findIndex((c) => c.id === selectedId)
    const next = order[i < 0 ? 0 : Math.min(Math.max(i + by, 0), order.length - 1)]
    if (next.id !== selectedId || !idParam) open(next.id)
  }
  // After an answer the card leaves a Waiting list at once (optimistic): go to the one that was under it, or the one above.
  // The last order that still held the open card: by the time an answer lands the card is already out of the list.
  const orderRef = useRef(order)
  useEffect(() => {
    if (!selectedId || order.some((c) => c.id === selectedId)) orderRef.current = order
  })
  const moveOn = (from: number) => {
    const list = orderRef.current
    const i = list.findIndex((c) => c.id === from)
    const next = i < 0 ? list[0] : (list[i + 1] ?? list[i - 1])
    open(next && next.id !== from ? next.id : null)
  }
  const snooze = (card: Card | undefined) => {
    if (!card || (card.status !== "waiting" && card.status !== "needs_info")) return
    const d = snoozeDefault()
    actions.defer.mutate({ id: card.id, until: d.until, from: "list" })
    toast.add({ title: `Snoozed until ${d.label}`, description: "Out of sight until then." })
    sent("snooze", "Snoozed")
    // Snoozing another row from the list keeps you on the card you're reading.
    if (card.id === selectedId) moveOn(card.id)
  }

  const tabStep = (by: 1 | -1) => {
    const to = stepTab(Object.keys(STATUS_TABS) as Tab[], tab, by)
    if (to !== tab) set("tab", to === "waiting" ? null : to)
  }

  useKeys({
    j: () => move(1),
    ArrowDown: () => move(1),
    k: () => move(-1),
    ArrowUp: () => move(-1),
    x: () => move(1),
    s: () => snooze(selected),
    f: () => press("filter"),
    "[": () => tabStep(-1),
    "]": () => tabStep(1),
    ...cardKeys,
  })

  const projectName = project ? (projects.data?.find((p) => p.id === project)?.name ?? project) : null

  return (
    <TwoPane
      list={
        <ListPane
          label="Cards"
          header={
            <>
              <PaneTitle
                action={
                  <Popover>
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <PopoverTrigger
                            render={<Button variant="ghost" size={active ? "sm" : "icon-sm"} data-kbd="filter" className={cn("text-muted-foreground", active && "text-brand")} aria-label={active ? `Filters: ${active} on` : "Filters"} />}
                          />
                        }
                      >
                        <Icon icon={FilterHorizontalIcon} size={18} />
                        {active > 0 && active}
                      </TooltipTrigger>
                      <TooltipContent>
                        Filter and group
                        <Keys keys="F" />
                      </TooltipContent>
                    </Tooltip>
                    <PopoverContent align="end" className="w-80 gap-3">
                      <FilterRow label="Group by">
                        <ToggleGroup variant="outline" size="sm" value={[group]} onValueChange={(v) => v[0] && set("group", v[0] === "project" ? null : String(v[0]))}>
                          <ToggleGroupItem value="project">Project</ToggleGroupItem>
                          <ToggleGroupItem value="priority">Priority</ToggleGroupItem>
                        </ToggleGroup>
                      </FilterRow>
                      <FilterRow label="Kind">
                        <ToggleGroup multiple variant="outline" size="sm" className="flex-wrap" value={kinds} onValueChange={(v) => set("kind", v as string[])}>
                          {KINDS.map((k) => (
                            <ToggleGroupItem key={k.id} value={k.id}>
                              {k.label}
                            </ToggleGroupItem>
                          ))}
                        </ToggleGroup>
                      </FilterRow>
                      <FilterRow label="Priority">
                        <ToggleGroup multiple variant="outline" size="sm" value={priorities} onValueChange={(v) => set("priority", v as string[])}>
                          {PRIORITIES.map((p) => (
                            <ToggleGroupItem key={p.id} value={p.id}>
                              {p.label}
                            </ToggleGroupItem>
                          ))}
                        </ToggleGroup>
                      </FilterRow>
                      <FilterRow label="Effort">
                        <ToggleGroup multiple variant="outline" size="sm" value={efforts} onValueChange={(v) => set("effort", v as string[])}>
                          {EFFORTS.map((e) => (
                            <ToggleGroupItem key={e.id} value={e.id}>
                              {e.label}
                            </ToggleGroupItem>
                          ))}
                        </ToggleGroup>
                      </FilterRow>
                    </PopoverContent>
                  </Popover>
                }
              >
                {projectName ? (
                  <>
                    <span className="truncate">{projectName}</span>
                    <button type="button" aria-label="Show every project" onClick={() => set("project", null)} className="rounded-md p-1 text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50">
                      <Icon icon={Cancel01Icon} size={14} />
                    </button>
                  </>
                ) : (
                  "Cards"
                )}
              </PaneTitle>
              <Tabs value={tab} onValueChange={(v) => set("tab", v === "waiting" ? null : String(v))}>
                <TabsList className="w-full">
                  {Object.entries(STATUS_TABS).map(([k, t]) => (
                    <TabsTrigger key={k} value={k} className="px-1.5">
                      {t.label}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
            </>
          }
        >
          <div ref={listRef}>
            {cards.isLoading ? (
              <div className="flex flex-col gap-3 p-4">
                {[0, 1, 2, 3].map((i) => (
                  <Skeleton key={i} className="h-10 w-full" />
                ))}
              </div>
            ) : order.length ? (
              <FlipList key={search} items=":scope > section > *">
              {groups.map((g) => (
                <section key={g.key}>
                  {/* One project chosen in the sidebar: the pane title already says it. */}
                  {!(group === "project" && project) && (
                    <GroupLabel>
                      {group === "project" ? (
                        <>
                          <ProjectMark name={g.cards[0].projectName} icon={g.cards[0].projectIcon} accent={g.cards[0].projectAccent} imageUrl={g.cards[0].projectIconUrl} className="size-4 rounded text-[9px]" />
                          {g.cards[0].projectName}
                        </>
                      ) : (
                        `${PRIORITIES.find((p) => p.id === g.key)?.label ?? g.key} priority`
                      )}
                    </GroupLabel>
                  )}
                  {g.cards.map((c) => (
                    <Row key={c.id} card={c} selected={c.id === selectedId} to={`/cards/${c.id}${search}`} hideProject={group === "project"} hidePriority={group === "priority"} onSnooze={() => snooze(c)} />
                  ))}
                </section>
              ))}
              </FlipList>
            ) : (
              <p className="px-4 py-10 text-center text-sm text-muted-foreground">{(tab === "waiting" || tab === "tasks") && !active && !q ? "Nothing is waiting on you." : "Nothing matches."}</p>
            )}
          </div>
        </ListPane>
      }
      detail={
        selectedId ? (
          <Detail key={selectedId} id={selectedId} fromList={selected} onDone={() => moveOn(selectedId)} onMove={move} onSnooze={snooze} />
        ) : (
          <EmptyDetail>{cards.isLoading ? null : "No card here."}</EmptyDetail>
        )
      }
    />
  )
}

function FilterRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-semibold text-muted-foreground">{label}</span>
      {children}
    </div>
  )
}

function Row({ card, selected, to, hideProject, hidePriority, onSnooze }: { card: Card; selected: boolean; to: string; hideProject: boolean; hidePriority: boolean; onSnooze: () => void }) {
  const waiting = card.status === "waiting"
  const canSnooze = waiting || card.status === "needs_info"
  return (
    <div className="group/wrap relative">
      <Link to={to} replace aria-current={selected ? "true" : undefined} className={rowClass(selected)}>
        {!hideProject && <ProjectMark name={card.projectName} icon={card.projectIcon} accent={card.projectAccent} imageUrl={card.projectIconUrl} />}
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className={cn("line-clamp-2 text-sm leading-snug", waiting ? "font-semibold" : "font-medium")}>{card.ask}</span>
          <span className={cn("flex items-center gap-x-1.5 truncate text-xs", selected ? "text-accent-foreground/80" : "text-muted-foreground")}>
            {card.blocking && waiting && <span className="font-semibold text-destructive">Blocking ·</span>}
            <span className="truncate">{cardRowBits(card).join(" · ")}</span>
          </span>
        </span>
        {waiting && !hidePriority && <PriorityMark priority={card.priority} className={cn(canSnooze && "group-hover/wrap:invisible")} />}
      </Link>
      {/* Hover: snooze for a day without opening the card. */}
      {canSnooze && (
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Snooze for a day"
                onClick={onSnooze}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 bg-card text-muted-foreground opacity-0 shadow-xs transition-opacity group-hover/wrap:opacity-100 focus-visible:opacity-100"
              />
            }
          >
            <Icon icon={Clock01Icon} size={16} />
          </TooltipTrigger>
          <TooltipContent side="left">
            Snooze for a day
            <Keys keys="S" />
          </TooltipContent>
        </Tooltip>
      )}
    </div>
  )
}

function ToolButton({ label, keys, onClick, children }: { label: string; keys: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label={label} onClick={onClick} />}>{children}</TooltipTrigger>
      <TooltipContent>
        {label}
        <Keys keys={keys} />
      </TooltipContent>
    </Tooltip>
  )
}

/**
 * One card in the detail pane. The card itself is the phone's `CardView`; from about 830px of pane width its
 * facts and history sit beside it rather than under it.
 */
function Detail({ id, fromList, onDone, onMove, onSnooze }: { id: number; fromList?: Card; onDone: () => void; onMove: (by: 1 | -1) => void; onSnooze: (card: Card) => void }) {
  const { data, isLoading } = useCard(id)
  const paneEnter = usePaneEnter()
  // The list already has the card: show it at once, and let the history arrive.
  const card = data?.card ?? fromList
  if (!card)
    return isLoading ? (
      <div data-pane="detail" className="flex min-w-0 flex-1 flex-col gap-3 p-10">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-16 w-full max-w-xl" />
      </div>
    ) : (
      <EmptyDetail>Card not found.</EmptyDetail>
    )
  const waiting = card.status === "waiting" || card.status === "needs_info"
  return (
    <section data-pane="detail" aria-label="Card" className={cn("@container flex min-w-0 flex-1 flex-col", paneEnter)}>
      <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b px-4">
        <Link to={`/projects/${card.projectId}`} className="truncate rounded-md px-2 py-1 text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50">
          {card.projectName}
        </Link>
        <div className="flex items-center gap-0.5">
          {waiting && (
            <ToolButton label="Snooze for a day" keys="S" onClick={() => onSnooze(card)}>
              <Icon icon={Clock01Icon} size={18} />
            </ToolButton>
          )}
          <ToolButton label="Previous" keys="K" onClick={() => onMove(-1)}>
            <Icon icon={ArrowUp01Icon} size={18} />
          </ToolButton>
          <ToolButton label="Next" keys="J" onClick={() => onMove(1)}>
            <Icon icon={ArrowDown01Icon} size={18} />
          </ToolButton>
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="mx-auto grid w-full max-w-2xl gap-8 px-8 py-6 @[52rem]:max-w-5xl @[52rem]:grid-cols-[minmax(0,1fr)_15rem] @[52rem]:gap-10">
          <CardView card={card} onDone={onDone} hideContext />
          <aside className="flex flex-col gap-6 border-t pt-6 @[52rem]:border-t-0 @[52rem]:border-l @[52rem]:pt-0 @[52rem]:pl-8 @[52rem]:text-[13px] @[52rem]:**:text-[13px]">
            <CardContext card={card} className="border-t-0 pt-0" />
            {data && <CardHistory card={data.card} events={data.events} />}
          </aside>
        </div>
      </div>
    </section>
  )
}
