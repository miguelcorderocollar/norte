import { Markdown } from "@/components/markdown"
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { Link, useLocation, useNavigate, useParams } from "react-router"
import { Add01Icon, ArrowDown01Icon, ArrowRight01Icon, ArrowUp01Icon, BubbleChatIcon, InboxIcon, Note01Icon as NoteIcon, Search01Icon, ViewIcon } from "@hugeicons/core-free-icons"
import { FEEDBACK_STATUSES, FEEDBACK_STATUS_LABEL, type FeedbackItem, type FeedbackStatus, type FeedbackThread, type SearchHit } from "@shared/model"
import { PageHeader } from "@/components/app-shell"
import { Icon } from "@/components/icons"
import { Marked } from "@/components/search"
import { VoiceInput } from "@/components/voice-input"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group"
import { NoteMenu } from "@/components/note-menu"
import { NoteTagChip, TagFilter, type TagFilterValue } from "@/components/note-tag"
import { LinkChips } from "@/components/link-chips"
import { RelationChips } from "@/components/relation-chips"
import { STATUS_STYLE, StatusBadge } from "@/components/status-badge"
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { matchesAll } from "@shared/match"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { Kbd } from "@/components/ui/kbd"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { useFeedbackActions, useProjects, useSearch, useThread, useThreads } from "@/lib/api"
import { openMove } from "@/lib/quick-feedback"
import { ago } from "@/lib/time"
import { sent } from "@/lib/sounds"
import { FlipList } from "@/components/flip-list"
import { useDebounced } from "@/lib/use-debounced"
import { cn } from "@/lib/utils"

/** Threads by project, newest activity first; inside a project, General comes first. Notes that aren't filed yet sit on top. */
export function groupThreads(threads: FeedbackThread[]) {
  const groups = new Map<string, { key: string; name: string | null; threads: FeedbackThread[] }>()
  const sorted = [...threads].sort((x, y) => Number(y.isInbox) - Number(x.isInbox))
  for (const t of sorted) {
    const key = t.projectId ?? "_none"
    if (!groups.has(key)) groups.set(key, { key, name: t.projectName, threads: [] })
    groups.get(key)!.threads.push(t)
  }
  for (const g of groups.values()) g.threads.sort((x, y) => Number(y.isGeneral) - Number(x.isGeneral))
  return [...groups.values()]
}

function FilterBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <InputGroup>
      <InputGroupAddon>
        <Icon icon={Search01Icon} />
      </InputGroupAddon>
      <InputGroupInput value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} enterKeyHint="search" autoComplete="off" />
    </InputGroup>
  )
}

export type NoteCounts = { open: number; inProgress: number; addressedWeek: number }
const WEEK = 7 * 24 * 3600 * 1000

/** Quiet counts for the Notes header, from the threads already loaded. Open means still waiting for an agent. */
export function threadCounts(threads: FeedbackThread[]): NoteCounts {
  return threads.reduce((c, t) => ({ open: c.open + t.itemCount - t.doneCount - t.inProgressCount, inProgress: c.inProgress + t.inProgressCount, addressedWeek: c.addressedWeek + t.addressedWeekCount }), { open: 0, inProgress: 0, addressedWeek: 0 })
}

/** The same counts for one thread, from its items. */
export function itemCounts(items: FeedbackItem[]): NoteCounts {
  const week = Date.now() - WEEK
  return {
    open: items.filter((i) => i.status === "new" || i.status === "seen").length,
    inProgress: items.filter((i) => i.status === "in_progress").length,
    addressedWeek: items.filter((i) => i.status === "addressed" && i.updatedAt > week).length,
  }
}

/** Small counts instead of a sentence. Zeros are left out, and nothing shows when all are zero. */
export function NoteStats({ counts, className }: { counts: NoteCounts; className?: string }) {
  const bits = [
    { n: counts.open, label: "open" },
    { n: counts.inProgress, label: "in progress" },
    { n: counts.addressedWeek, label: "addressed this week" },
  ].filter((b) => b.n > 0)
  if (!bits.length) return null
  return (
    <p aria-label="Note counts" className={cn("flex flex-wrap gap-x-3 gap-y-0.5 text-sm text-muted-foreground", className)}>
      {bits.map((b) => (
        <span key={b.label}>
          <span className="font-semibold text-foreground tabular-nums">{b.n}</span> {b.label}
        </span>
      ))}
    </p>
  )
}

export function NotesPage() {
  const { data, isLoading } = useThreads()
  const [show, setShow] = useState<"open" | "closed">("open")
  const [filter, setFilter] = useState("")
  const debounced = useDebounced(filter, 100)
  const filtering = filter.trim().length > 0
  // Titles filter at once from what's loaded; notes and comments come from the search index a moment later.
  const found = useSearch(debounced, { type: ["feedback"], limit: 50 })
  const inside = useMemo(() => {
    const m = new Map<number, SearchHit>()
    // While the next results load, the last ones stay, so rows don't flicker as you type.
    if (filtering && found.data)
      for (const h of found.data.feedback) if (h.threadId && h.kind !== "thread" && !m.has(h.threadId)) m.set(h.threadId, h)
    return m
  }, [filtering, found.data])
  const open = useMemo(() => (data ?? []).filter((t) => t.status === "open"), [data])
  const threads = (data ?? []).filter((t) => (filtering ? matchesAll(`${t.title} ${t.description ?? ""} ${t.projectName ?? ""}`, filter) || inside.has(t.id) : t.status === show))

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Notes" action={<NewThread />}>
        <NoteStats counts={threadCounts(open)} />
      </PageHeader>
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-48 flex-1">
          <FilterBox value={filter} onChange={setFilter} placeholder="Filter threads and notes" />
        </div>
        {!filtering && (
          <Tabs value={show} onValueChange={(v) => setShow(v as "open" | "closed")}>
            <TabsList>
              <TabsTrigger value="open">Open</TabsTrigger>
              <TabsTrigger value="closed">Closed</TabsTrigger>
            </TabsList>
          </Tabs>
        )}
      </div>
      {isLoading ? (
        <Skeleton className="h-20 w-full rounded-2xl" />
      ) : threads.length ? (
        // A new thread (or one an agent starts) comes in; the ones already there don't move unless they must.
        <FlipList className="flex flex-col gap-5" items=":scope > section > *">
          {groupThreads(threads).map((g) => (
            <section key={g.key} className="flex flex-col gap-2" aria-label={g.name ?? "Not filed"}>
              <h2 className="px-1 text-xs font-medium text-muted-foreground">{g.name ?? "Not filed"}</h2>
              {g.threads.map((t) => (
                <Item key={t.id} variant="outline" className="rounded-2xl bg-card" render={<Link to={`/notes/${t.id}`} />}>
                  <ItemMedia variant="icon">
                    <Icon icon={t.isInbox ? InboxIcon : t.isGeneral ? NoteIcon : BubbleChatIcon} />
                  </ItemMedia>
                  <ItemContent>
                    <ItemTitle>
                      {t.title}
                      {t.isInbox && t.itemCount > 0 && <Badge variant="outline">Needs a home</Badge>}
                      {t.unseenByMe > 0 && <Badge>New replies</Badge>}
                    </ItemTitle>
                    <ItemDescription>
                      {[
                        `${t.itemCount} ${t.itemCount === 1 ? "item" : "items"}`,
                        t.itemCount > 0 ? `${t.doneCount} done` : "",
                        t.inProgressCount > 0 ? `${t.inProgressCount} in progress` : "",
                        t.unseenByAgent > 0 ? "agents haven't read your latest" : "agents are up to date",
                        ago(t.updatedAt),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </ItemDescription>
                    {inside.get(t.id) && (
                      <ItemDescription className="line-clamp-2">
                        <Marked text={inside.get(t.id)!.snippet} />
                      </ItemDescription>
                    )}
                  </ItemContent>
                  <ItemActions>
                    <Icon icon={ArrowRight01Icon} size={16} className="text-muted-foreground" />
                  </ItemActions>
                </Item>
              ))}
            </section>
          ))}
        </FlipList>
      ) : (
        <Empty className="rounded-3xl border border-dashed">
          <EmptyHeader>
            <EmptyTitle>{filtering ? `Nothing matches “${filter.trim()}”` : show === "open" ? "No open threads" : "Nothing closed yet"}</EmptyTitle>
            <EmptyDescription>{filtering ? "Try fewer or different words." : "Start one for a week of notes on something you're using."}</EmptyDescription>
          </EmptyHeader>
          {show === "open" && !filtering && (
            <EmptyContent>
              <NewThread />
            </EmptyContent>
          )}
        </Empty>
      )}
    </div>
  )
}

/** `compact`: only a plus button, for the desktop list header. */
export function NewThread({ compact }: { compact?: boolean } = {}) {
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState("")
  const [description, setDescription] = useState("")
  const [project, setProject] = useState("")
  const projects = useProjects()
  const { createThread } = useFeedbackActions()
  const navigate = useNavigate()
  const items = [{ value: "", label: "No project" }, ...(projects.data ?? []).map((p) => ({ value: p.id, label: p.name }))]

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {compact ? (
        <Tooltip>
          <TooltipTrigger render={<DialogTrigger render={<Button variant="ghost" size="icon-sm" data-kbd="new-thread" className="text-muted-foreground" aria-label="New thread" />} />}>
            <Icon icon={Add01Icon} size={18} />
          </TooltipTrigger>
          <TooltipContent>
            New thread
            <Kbd>T</Kbd>
          </TooltipContent>
        </Tooltip>
      ) : (
        <DialogTrigger render={<Button />}>
          <Icon icon={Add01Icon} data-icon="inline-start" />
          New thread
        </DialogTrigger>
      )}
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New thread</DialogTitle>
          <DialogDescription>Add notes to it whenever something comes up. Agents pick them up when they check.</DialogDescription>
        </DialogHeader>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="t-title">What it's about</FieldLabel>
            <Input id="t-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Norte v0, first week" />
          </Field>
          <Field>
            <FieldLabel htmlFor="t-desc">Anything agents should know (optional)</FieldLabel>
            <Textarea id="t-desc" value={description} onChange={(e) => setDescription(e.target.value)} rows={2} />
          </Field>
          <Field>
            <FieldLabel>Project</FieldLabel>
            <Select items={items} value={project} onValueChange={(v) => setProject((v as string) ?? "")}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {items.map((i) => (
                    <SelectItem key={i.value} value={i.value}>
                      {i.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
        </FieldGroup>
        <DialogFooter>
          <Button
            disabled={!title.trim()}
            onClick={() => {
              // The thread shows up in the list at once; we open it as soon as the server has given it its id.
              createThread.mutate(
                {
                  title,
                  description: description || undefined,
                  project: project || undefined,
                },
                {
                  onSuccess: (res) => location.pathname === "/notes" && navigate(`/notes/${res.thread.id}`),
                }
              )
              setOpen(false)
              setTitle("")
              setDescription("")
            }}
          >
            Start thread
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export type Filter = "all" | FeedbackStatus

/** Only one note's text is open in full at a time. A link to a note (from search) opens it. */
export function useNoteExpanded() {
  return useState<number | null>(() => {
    const m = /^#i(\d+)$/.exec(window.location.hash)
    return m ? Number(m[1]) : null
  })
}

/**
 * One visit to a thread: what was new for me when I opened it stays highlighted, even though we mark it seen
 * straight away; and coming from search, the note or comment in the #hash scrolls into view and flashes.
 */
export function useThreadVisit(id: number, data: { items: FeedbackItem[] } | undefined) {
  const actions = useFeedbackActions()
  // The ref is read and written during render on purpose: it is set once, on the first load.
  /* eslint-disable react-hooks/refs */
  const newForMe = useRef<Set<string> | null>(null)
  if (data && !newForMe.current) {
    const s = new Set<string>()
    for (const i of data.items) {
      if (i.author === "agent" && !i.seenByMeAt) s.add(`i${i.id}`)
      for (const c of i.comments) if (c.author === "agent" && !c.seenByMeAt) s.add(`c${c.id}`)
    }
    newForMe.current = s
  }
  const seen = actions.seen.mutate
  const hasNew = (newForMe.current?.size ?? 0) > 0
  /* eslint-enable react-hooks/refs */
  useEffect(() => {
    if (hasNew) seen(id)
  }, [hasNew, id, seen])

  // Coming from search: scroll to the note or comment and flash it.
  const { hash } = useLocation()
  useEffect(() => {
    if (!data || !hash) return
    const el = document.getElementById(hash.slice(1))
    if (!el) return
    el.scrollIntoView({ block: "center" })
    el.animate([{ outline: "2px solid var(--brand)", outlineOffset: "2px" }, { outline: "2px solid transparent", outlineOffset: "2px" }], { duration: 1800, easing: "ease-out" })
  }, [data, hash])

  return (key: string) => newForMe.current?.has(key) ?? false
}

export function ThreadPage() {
  const id = Number(useParams().id)
  const { data, isLoading } = useThread(id)
  const actions = useFeedbackActions()
  const [filter, setFilter] = useState<Filter>("all")
  const [text, setText] = useState("")
  const [tagFilter, setTagFilter] = useState<TagFilterValue>("all")
  const [expandedId, setExpandedId] = useNoteExpanded()

  const isNew = useThreadVisit(id, data)

  const items = useMemo(() => {
    const all = (data?.items ?? []).filter((i) => !text.trim() || matchesAll(`${i.title} ${i.body} ${i.comments.map((c) => c.body).join(" ")}`, text))
    const byStatus = filter === "all" ? all : all.filter((i) => i.status === filter)
    return tagFilter === "all" ? byStatus : byStatus.filter((i) => i.tag === tagFilter)
  }, [data, filter, text, tagFilter])

  if (isLoading) return <Skeleton className="h-40 w-full rounded-3xl" />
  if (!data) return <p className="text-muted-foreground">Thread not found.</p>
  const { thread } = data

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        back={{ to: "/notes", label: "Notes" }}
        title={thread.title}
        description={thread.projectName || undefined}
        action={
          thread.isInbox || thread.isGeneral ? undefined : (
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                actions.updateThread.mutate({
                  id,
                  status: thread.status === "open" ? "closed" : "open",
                })
              }
            >
              {thread.status === "open" ? "Close" : "Reopen"}
            </Button>
          )
        }
      >
        <NoteStats counts={itemCounts(data.items)} />
      </PageHeader>

      {thread.status === "open" && (
        <VoiceInput
          placeholder="Add a note: something you noticed, liked, or want changed"
          submitLabel="Add"
          onSubmit={(body, _via, voice) => {
            sent("feedback", "Added")
            return actions.addItem.mutateAsync({ threadId: id, body, voice })
          }}
        />
      )}

      <div className="flex flex-col gap-3">
        <FilterBox value={text} onChange={setText} placeholder="Filter notes and comments" />
        <StatusFilter items={data.items} value={filter} onChange={setFilter} />
        <TagFilter items={data.items} value={tagFilter} onChange={setTagFilter} />
      </div>

      {/* Newest first: a new note drops in at the top and the others move down to make room. */}
      <FlipList className="flex flex-col gap-3">
        {[...items].reverse().map((item) => (
          <FeedbackItemView key={item.id} item={item} inbox={thread.isInbox} isNew={isNew} expanded={expandedId === item.id} onExpand={(open) => setExpandedId(open ? item.id : null)} />
        ))}
      </FlipList>
      {!items.length && <p className="-mt-5 py-6 text-center text-sm text-muted-foreground">{text.trim() ? `Nothing matches “${text.trim()}”.` : "Nothing here."}</p>}
    </div>
  )
}

/** Filter chips by status, with counts. Statuses nobody has are hidden, unless selected. Scrolls sideways on a phone. */
export function StatusFilter({ items, value, onChange }: { items: FeedbackItem[]; value: Filter; onChange: (f: Filter) => void }) {
  const count = (s: FeedbackStatus) => items.filter((i) => i.status === s).length
  const options: { id: Filter; label: string; n: number }[] = [
    { id: "all", label: "All", n: items.length },
    ...FEEDBACK_STATUSES.map((s) => ({ id: s as Filter, label: FEEDBACK_STATUS_LABEL[s], n: count(s) })).filter((o) => o.n > 0 || o.id === value),
  ]
  return (
    <div role="group" aria-label="Filter by status" className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 md:mx-0 md:px-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {options.map((o) => {
        const on = o.id === value
        return (
          <button
            key={o.id}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(o.id)}
            className={cn(
              "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none",
              on ? "border-foreground bg-foreground text-background" : "bg-card text-muted-foreground hover:bg-muted",
            )}
          >
            {o.id !== "all" && <span className={cn("size-1.5 rounded-full", STATUS_STYLE[o.id].dot)} />}
            {o.label}
            <span className={cn("text-xs tabular-nums", on ? "text-background/70" : "text-muted-foreground/70")}>{o.n}</span>
          </button>
        )
      })}
    </div>
  )
}

function SeenMark({ author, seenByAgentAt }: { author: "me" | "agent"; seenByAgentAt: number | null }) {
  if (author !== "me") return null
  return seenByAgentAt ? (
    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
      <Icon icon={ViewIcon} size={12} />
      Seen by agent
    </span>
  ) : (
    <Badge variant="outline" className="border-brand/40 text-brand">
      Not seen by agents yet
    </Badge>
  )
}

const TITLE_CLASS = "text-base leading-snug font-semibold text-balance"

/** The item's short title, the lead of every item. Tap to change it (open items); a title you type is kept. */
function ItemHeading({ item }: { item: FeedbackItem }) {
  const actions = useFeedbackActions()
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState("")
  const title = item.title || item.body
  if (item.id < 0) return <h3 className={TITLE_CLASS}>{title}</h3>
  const save = () => {
    setEditing(false)
    if (value.trim() && value.trim() !== item.title) actions.updateItem.mutate({ id: item.id, title: value.trim() })
  }
  if (editing)
    return (
      <Input
        autoFocus
        aria-label="Title"
        value={value}
        maxLength={120}
        onChange={(e) => setValue(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter") save()
          if (e.key === "Escape") setEditing(false)
        }}
        className="h-9 text-base font-medium"
      />
    )
  return (
    <h3 className="min-w-0 flex-1">
      <button
        type="button"
        onClick={() => {
          setValue(title)
          setEditing(true)
        }}
        className={cn(TITLE_CLASS, "-mx-1 rounded-md px-1 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring")}
        aria-label={`Title: ${title}. Tap to edit`}
      >
        {title}
      </button>
    </h3>
  )
}

const DAY = 86_400_000

/** Closed items, and seen ones older than 3 days, fold to a title and a line of details. */
function isOld(item: FeedbackItem) {
  if (item.status === "addressed" || item.status === "wont_do") return true
  return item.status === "seen" && Date.now() - item.createdAt > 3 * DAY
}

/** The note's text, three lines with a soft fade and "More". Short notes show whole, with no control. */
function ClampedBody({ children, expanded, onToggle, className }: { children: string; expanded: boolean; onToggle: (open: boolean) => void; className?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [overflows, setOverflows] = useState(false)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => setOverflows(el.scrollHeight > el.clientHeight + 1 || el.dataset.open === "true")
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [children])
  const clamped = !expanded
  return (
    <div className="flex flex-col items-start gap-1">
      <div
        ref={ref}
        data-open={expanded}
        style={clamped ? { maxHeight: "calc(3 * 1.625em)" } : undefined}
        className={cn("w-full text-[15px] leading-relaxed", clamped && "overflow-hidden", clamped && overflows && "[mask-image:linear-gradient(to_bottom,black_55%,transparent)]")}
      >
        <Markdown className={className}>{children}</Markdown>
      </div>
      {overflows && (
        <button type="button" aria-expanded={expanded} onClick={() => onToggle(!expanded)} className="-ml-1 rounded-md px-1 py-0.5 text-sm font-medium text-brand outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {expanded ? "Less" : "More"}
        </button>
      )}
    </div>
  )
}

export function FeedbackItemView({
  item,
  inbox,
  isNew,
  expanded,
  onExpand,
}: {
  item: FeedbackItem
  inbox: boolean
  isNew: (key: string) => boolean
  expanded: boolean
  onExpand: (open: boolean) => void
}) {
  const actions = useFeedbackActions()
  const [replying, setReplying] = useState(false)
  // Old items start folded. Anything new for me, or not yet read by agents, stays open, as does anything you tap open.
  const [opened, setOpened] = useState<boolean | null>(null)
  const done = item.status === "addressed" || item.status === "wont_do"
  // The same note before and after it's saved (its temporary id becomes the real one), so FlipList doesn't animate it twice.
  const flipKey = `${item.author}:${item.body.trim()}`
  const statusItems = FEEDBACK_STATUSES.map((s) => ({
    value: s,
    label: FEEDBACK_STATUS_LABEL[s],
  }))
  const highlight = isNew(`i${item.id}`) || (item.author === "me" && !item.seenByAgentAt)
  const fresh = isNew(`i${item.id}`) || item.comments.some((c) => isNew(`c${c.id}`))
  const { hash } = useLocation()
  const folded = !(opened ?? (fresh || item.id < 0 || hash === `#i${item.id}` || item.comments.some((c) => hash === `#c${c.id}`) || !isOld(item)))
  const hasBody = item.body.trim() !== item.title.trim()
  const n = item.comments.length

  const details = (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs text-muted-foreground">
      <StatusBadge status={item.status} />
      <span className="font-medium text-foreground">{item.author === "me" ? "You" : (item.authorName ?? "An agent")}</span>
      <span>{ago(item.createdAt)}</span>
      <NoteTagChip item={item} readOnly={folded} />
      {isNew(`i${item.id}`) && <Badge>New reply</Badge>}
      {item.filing && (
        <Badge variant="outline" className="animate-pulse border-brand/40 text-brand">
          Filing…
        </Badge>
      )}
      {!folded && <SeenMark author={item.author} seenByAgentAt={item.seenByAgentAt} />}
      {n > 0 && (
        <span className="inline-flex items-center gap-1">
          <Icon icon={BubbleChatIcon} size={12} />
          {n}
        </span>
      )}
      <RelationChips relations={item.relations} className="contents" />
      <LinkChips links={item.links} className="contents" />
    </div>
  )
  // The agent's latest note on a status change: one muted line, not a comment.
  const statusNote = item.statusNote ? <p className="text-xs text-muted-foreground">{item.statusNote}</p> : null

  if (folded)
    return (
      <article id={`i${item.id}`} data-flip-key={flipKey} className={cn("scroll-mt-16 rounded-2xl border bg-card", done && "opacity-80")}>
        <button type="button" onClick={() => setOpened(true)} aria-expanded={false} className="flex w-full items-start gap-2 rounded-2xl p-4 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <span className="flex min-w-0 flex-1 flex-col gap-2">
            <span className={cn(TITLE_CLASS, "line-clamp-1", done && "text-muted-foreground")}>{item.title || item.body}</span>
            {details}
            {statusNote}
          </span>
          <Icon icon={ArrowDown01Icon} size={16} className="mt-0.5 shrink-0 text-muted-foreground" />
        </button>
      </article>
    )

  return (
    <article id={`i${item.id}`} data-flip-key={flipKey} className={cn("flex scroll-mt-16 flex-col gap-3 rounded-2xl border bg-card p-4", highlight && "border-brand/50 bg-brand-soft/40", done && "opacity-80")}>
      <div className="flex items-start gap-2">
        <ItemHeading item={item} />
        <NoteMenu item={item} />
        {isOld(item) && (
          <Button variant="ghost" size="icon-sm" className="-mt-1 -mr-2 shrink-0" aria-label="Fold" onClick={() => setOpened(false)}>
            <Icon icon={ArrowUp01Icon} size={16} />
          </Button>
        )}
      </div>
      {details}
      {statusNote}
      {hasBody && (
        <ClampedBody expanded={expanded} onToggle={onExpand} className={cn(done && "text-muted-foreground")}>
          {item.body}
        </ClampedBody>
      )}
      {item.comments.length > 0 && (
        <ol className="flex flex-col gap-2 border-l-2 pl-3">
          {item.comments.map((c) => {
            const fresh = isNew(`c${c.id}`)
            const unseen = c.author === "me" && !c.seenByAgentAt
            return (
              <li key={c.id} id={`c${c.id}`} className={cn("flex scroll-mt-16 flex-col gap-0.5 rounded-lg px-2 py-1.5 text-sm", (fresh || unseen) && "bg-brand-soft/50")}>
                <span className="flex items-center gap-2 text-xs text-muted-foreground">
                  <span className="font-medium text-foreground">{c.author === "me" ? "You" : (c.authorName ?? "An agent")}</span>
                  {ago(c.createdAt)}
                  {fresh && <Badge>New</Badge>}
                  <SeenMark author={c.author} seenByAgentAt={c.seenByAgentAt} />
                </span>
                <Markdown className="min-w-0">{c.body}</Markdown>
              </li>
            )
          })}
        </ol>
      )}

      {replying ? (
        <VoiceInput
          placeholder="Comment"
          submitLabel="Comment"
          rows={1}
          autoFocus
          onSubmit={(body, _via, voice) => {
            setReplying(false)
            sent("note", "Sent")
            return actions.comment.mutateAsync({ itemId: item.id, body, voice })
          }}
        />
      ) : (
        <div className="flex items-center justify-between gap-2">
          <Select
            items={statusItems}
            value={item.status}
            onValueChange={(v) =>
              actions.updateItem.mutate({
                id: item.id,
                status: v as FeedbackStatus,
              })
            }
          >
            <SelectTrigger size="sm" className="w-40" aria-label="Status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {statusItems.map((s) => (
                  <SelectItem key={s.value} value={s.value}>
                    {s.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          <div className="flex items-center gap-1">
            {item.author === "me" && item.id > 0 && (
              <Button variant={inbox ? "outline" : "ghost"} size="sm" onClick={() => openMove({ itemId: item.id, threadId: item.threadId })}>
                Move
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={() => setReplying(true)}>
              Comment
            </Button>
          </div>
        </div>
      )}
    </article>
  )
}
