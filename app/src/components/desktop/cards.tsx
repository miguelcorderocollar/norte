import { useEffect, useRef, useState } from "react"
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router"
import { ArrowDown01Icon, ArrowUp01Icon, Cancel01Icon, CheckmarkCircle02Icon, Clock01Icon, FilterHorizontalIcon, UnfoldLessIcon, UnfoldMoreIcon } from "@hugeicons/core-free-icons"
import { PRIORITIES, TASK_CANT, TASK_DONE, type Card } from "@shared/model"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { toast } from "@/components/ui/toast"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { useCard, useCardActions, useCards, useProjects } from "@/lib/api"
import { sent } from "@/lib/sounds"
import { cn } from "@/lib/utils"
import { useCollapsed } from "@/lib/collapsed"
import { groupCards, STATUS_TABS, type Tab } from "@/pages/browse"
import { CardFilterFields, FilterCount, filterCount, readCardFilters } from "../card-filters"
import { CardHistory } from "@/pages/card"
import { cardRowBits, cardRowMeta } from "../card-row"
import { CardContext, CardView } from "../card-view"
import { CantNote } from "../cant-note"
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
  const filters = readCardFilters(params)
  const { kinds, efforts, priorities, group } = filters
  const q = params.get("q") ?? ""
  const set = (key: string, value: string | string[] | null) => {
    const next = new URLSearchParams(params)
    const v = Array.isArray(value) ? value.join(",") : value
    if (v) next.set(key, v)
    else next.delete(key)
    setParams(next, { replace: true })
  }
  const clear = () => {
    const next = new URLSearchParams(params)
    for (const key of ["priority", "kind", "effort"]) next.delete(key)
    setParams(next, { replace: true })
  }
  // The project is chosen in the sidebar and shown in the pane title, so it isn't counted here.
  const active = filterCount(filters, false)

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
  const collapsed = useCollapsed(`cards.${group}`)
  const groupKeys = groups.map((g) => g.key)
  const allFolded = collapsed.all(groupKeys)
  // One project chosen in the sidebar: the pane title already says it, so there is no group label to fold.
  const labelled = !(group === "project" && project)
  const folded = (key: string) => labelled && collapsed.has(key)
  // The order on screen, which is the order J and K move in. Folded groups are skipped.
  const order = groups.flatMap((g) => (folded(g.key) ? [] : g.cards))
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
    // Never land on a card hidden in a folded group: the open card's own group may have been folded since.
    const hidden = new Set(groups.flatMap((g) => (folded(g.key) ? g.cards.map((c) => c.id) : [])))
    const list = orderRef.current.filter((c) => c.id === from || !hidden.has(c.id))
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
  // A task answered from its row, without opening it: Done at once, Can't do with an optional note.
  const finishTask = (card: Card, choice: string, text?: string) => {
    actions.answer.mutate({ id: card.id, answer: { choice, text: text?.trim() || undefined, via: "tap" } })
    toast.add({ title: choice === TASK_DONE ? "Marked done" : "Marked can't do" })
    sent("answer")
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
    z: () => press("fold"),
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
                  <div className="flex items-center gap-0.5">
                  {labelled && groups.length > 1 && (
                    <Tooltip>
                      <TooltipTrigger render={<Button variant="ghost" size="icon-sm" data-kbd="fold" className="text-muted-foreground" aria-label={allFolded ? "Expand all groups" : "Collapse all groups"} onClick={() => collapsed.toggleAll(groupKeys)} />}>
                        <Icon icon={allFolded ? UnfoldMoreIcon : UnfoldLessIcon} size={18} />
                      </TooltipTrigger>
                      <TooltipContent>
                        {allFolded ? "Expand all" : "Collapse all"}
                        <Keys keys="Z" />
                      </TooltipContent>
                    </Tooltip>
                  )}
                  <Popover>
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <PopoverTrigger
                            render={<Button variant="ghost" size={active ? "sm" : "icon-sm"} data-kbd="filter" className={cn("text-muted-foreground", active && "bg-accent text-accent-foreground hover:bg-accent")} aria-label={active ? `Filters: ${active} on` : "Filters"} />}
                          />
                        }
                      >
                        <Icon icon={FilterHorizontalIcon} size={18} />
                        {active > 0 && <FilterCount n={active} />}
                      </TooltipTrigger>
                      <TooltipContent>
                        Filter and group
                        <Keys keys="F" />
                      </TooltipContent>
                    </Tooltip>
                    <PopoverContent align="end" className="w-80 gap-3">
                      <CardFilterFields value={filters} set={set} />
                      {active > 0 && (
                        <Button variant="ghost" size="sm" className="self-start text-muted-foreground" onClick={clear}>
                          Clear
                        </Button>
                      )}
                    </PopoverContent>
                  </Popover>
                  </div>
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
            ) : groups.length ? (
              <FlipList key={search} items=":scope > section > *">
              {groups.map((g) => (
                <section key={g.key}>
                  {/* One project chosen in the sidebar: the pane title already says it. */}
                  {labelled && (
                    <GroupLabel folded={folded(g.key)} count={g.cards.length} onToggle={() => collapsed.toggle(g.key)}>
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
                  {!folded(g.key) && g.cards.map((c) => (
                    <Row key={c.id} card={c} selected={c.id === selectedId} to={`/cards/${c.id}${search}`} hideProject={group === "project"} hidePriority={group === "priority"} onSnooze={() => snooze(c)} onTask={(choice, text) => finishTask(c, choice, text)} />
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

function Row({ card, selected, to, hideProject, hidePriority, onSnooze, onTask }: { card: Card; selected: boolean; to: string; hideProject: boolean; hidePriority: boolean; onSnooze: () => void; onTask: (choice: string, text?: string) => void }) {
  const waiting = card.status === "waiting"
  const canSnooze = waiting || card.status === "needs_info"
  const task = card.type === "task" && canSnooze
  const [cant, setCant] = useState(false)
  const meta = cardRowMeta(card)
  const blocking = card.blocking && waiting
  return (
    <div className="group/wrap relative">
      <Link to={to} replace aria-current={selected ? "true" : undefined} className={cn(rowClass(selected), "min-h-20")}>
        {!hideProject && <ProjectMark name={card.projectName} icon={card.projectIcon} accent={card.projectAccent} imageUrl={card.projectIconUrl} />}
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className={cn("line-clamp-2 text-sm leading-5", waiting ? "font-semibold" : "font-medium")}>{card.ask}</span>
          <span className={cn("flex items-center gap-x-1.5 truncate text-xs", selected ? "text-accent-foreground/80" : "text-muted-foreground")}>
            {blocking && <span className="font-semibold text-destructive">Blocking{cardRowBits(card).length > 0 && " ·"}</span>}
            <span className="truncate">{meta}</span>
          </span>
        </span>
        {waiting && !hidePriority && <PriorityMark priority={card.priority} className={cn(canSnooze && "group-hover/wrap:invisible")} />}
      </Link>
      {/* Hover: answer a task or snooze for a day without opening the card. */}
      {canSnooze && (
        <div className={cn("absolute top-1/2 right-2.5 flex -translate-y-1/2 items-center rounded-lg bg-card opacity-0 shadow-xs transition-opacity group-hover/wrap:opacity-100 focus-within:opacity-100", cant && "opacity-100")}>
          {task && (
            <>
              <RowButton label="Done" onClick={() => onTask(TASK_DONE)}>
                <Icon icon={CheckmarkCircle02Icon} size={16} />
              </RowButton>
              <Popover open={cant} onOpenChange={setCant}>
                <Tooltip>
                  <TooltipTrigger render={<PopoverTrigger render={<Button variant="ghost" size="icon-sm" aria-label="Can't do, with a note" className="text-muted-foreground" />} />}>
                    <Icon icon={Cancel01Icon} size={16} />
                  </TooltipTrigger>
                  <TooltipContent>Can't do</TooltipContent>
                </Tooltip>
                <PopoverContent align="end" className="w-80 p-3">
                  <CantNote
                    onSend={(text) => {
                      setCant(false)
                      onTask(TASK_CANT, text)
                    }}
                    onCancel={() => setCant(false)}
                  />
                </PopoverContent>
              </Popover>
            </>
          )}
          <RowButton label="Snooze for a day" keys="S" onClick={onSnooze}>
            <Icon icon={Clock01Icon} size={16} />
          </RowButton>
        </div>
      )}
    </div>
  )
}

/** One of a row's hover actions. */
function RowButton({ label, keys, onClick, children }: { label: string; keys?: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<Button variant="ghost" size="icon-sm" aria-label={label} onClick={onClick} className="text-muted-foreground" />}>{children}</TooltipTrigger>
      <TooltipContent>
        {label}
        {keys && <Keys keys={keys} />}
      </TooltipContent>
    </Tooltip>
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
