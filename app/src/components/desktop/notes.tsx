import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { Link, useLocation, useNavigate, useParams } from "react-router"
import { BubbleChatIcon, InboxIcon, Note01Icon } from "@hugeicons/core-free-icons"
import type { FeedbackThread } from "@shared/model"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useFeedbackActions, useThread, useThreads } from "@/lib/api"
import { sent } from "@/lib/sounds"
import { ago } from "@/lib/time"
import { cn } from "@/lib/utils"
import { FeedbackItemView, groupThreads, itemCounts, NewThread, NoteStats, threadCounts, StatusFilter, useNoteExpanded, useThreadVisit, type Filter } from "@/pages/feedback"
import { Icon } from "../icons"
import { TagFilter, type TagFilterValue } from "../note-tag"
import { VoiceInput } from "../voice-input"
import { focusReply, press, useKeys } from "./keys"
import { EmptyDetail, GroupLabel, ListPane, PaneTitle, rowClass, TwoPane, usePaneEnter, useRowInView } from "./panes"
import { FlipList } from "../flip-list"

/** Notes on a desktop: threads on the left, the chosen thread on the right with its composer pinned at the bottom. */
export function DesktopNotes() {
  const { data, isLoading } = useThreads()
  const navigate = useNavigate()
  const idParam = Number(useParams().id) || null
  const [show, setShow] = useState<"open" | "closed">("open")
  const groups = useMemo(() => groupThreads((data ?? []).filter((t) => t.status === show)), [data, show])
  const order = groups.flatMap((g) => g.threads)
  // With none chosen, open where something is new, then where there is anything at all.
  const selectedId = idParam ?? (order.find((t) => t.unseenByMe > 0) ?? order.find((t) => t.itemCount > 0) ?? order[0])?.id ?? null
  const listRef = useRowInView(selectedId)

  const move = (by: 1 | -1) => {
    if (!order.length) return
    const i = order.findIndex((t) => t.id === selectedId)
    const next = order[i < 0 ? 0 : Math.min(Math.max(i + by, 0), order.length - 1)]
    if (next.id !== selectedId || !idParam) navigate(`/notes/${next.id}`, { replace: true })
  }
  useKeys({
    j: () => move(1),
    ArrowDown: () => move(1),
    k: () => move(-1),
    ArrowUp: () => move(-1),
    e: focusReply,
    Enter: focusReply,
    t: () => press("new-thread"),
    "[": () => setShow("open"),
    "]": () => setShow("closed"),
  })

  return (
    <TwoPane
      list={
        <ListPane
          label="Threads"
          header={
            <>
              <PaneTitle action={<NewThread compact />}>Notes</PaneTitle>
              <NoteStats counts={threadCounts((data ?? []).filter((t) => t.status === "open"))} className="px-1 text-xs" />
              <Tabs value={show} onValueChange={(v) => setShow(v as "open" | "closed")}>
                <TabsList className="w-full">
                  <TabsTrigger value="open">Open</TabsTrigger>
                  <TabsTrigger value="closed">Closed</TabsTrigger>
                </TabsList>
              </Tabs>
            </>
          }
        >
          <div ref={listRef}>
            {isLoading ? (
              <div className="flex flex-col gap-3 p-4">
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="h-10 w-full" />
                ))}
              </div>
            ) : order.length ? (
              <FlipList items=":scope > section > *">
                {groups.map((g) => (
                  <section key={g.key} aria-label={g.name ?? "Not filed"}>
                    <GroupLabel>{g.name ?? "Not filed"}</GroupLabel>
                    {g.threads.map((t) => (
                      <ThreadRow key={t.id} thread={t} selected={t.id === selectedId} />
                    ))}
                  </section>
                ))}
              </FlipList>
            ) : (
              <p className="px-4 py-10 text-center text-sm text-muted-foreground">{show === "open" ? "No open threads." : "Nothing closed yet."}</p>
            )}
          </div>
        </ListPane>
      }
      detail={selectedId ? <Thread key={selectedId} id={selectedId} /> : <EmptyDetail>{isLoading ? null : "No thread here."}</EmptyDetail>}
    />
  )
}

function ThreadRow({ thread: t, selected }: { thread: FeedbackThread; selected: boolean }) {
  const open = t.itemCount - t.doneCount - t.inProgressCount
  const bits = [t.itemCount === 0 ? "Empty" : open > 0 ? `${open} open` : t.inProgressCount === 0 && "All done", t.inProgressCount > 0 && `${t.inProgressCount} in progress`, t.isInbox && t.itemCount > 0 && "Needs a home"].filter(Boolean)
  return (
    <Link to={`/notes/${t.id}`} replace aria-current={selected ? "true" : undefined} className={rowClass(selected)}>
      <Icon icon={t.isInbox ? InboxIcon : t.isGeneral ? Note01Icon : BubbleChatIcon} size={18} className={cn("shrink-0", selected ? "text-accent-foreground" : "text-muted-foreground")} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-baseline justify-between gap-3">
          <span className={cn("truncate text-sm", t.unseenByMe > 0 ? "font-bold" : "font-medium")}>{t.title}</span>
          <span className={cn("shrink-0 text-xs tabular-nums", selected ? "text-accent-foreground/80" : "text-muted-foreground")}>{ago(t.updatedAt)}</span>
        </span>
        <span className={cn("truncate text-xs", selected ? "text-accent-foreground/80" : "text-muted-foreground")}>{bits.join(" · ")}</span>
      </span>
      {t.unseenByMe > 0 && <span aria-label="New replies" className="size-2 shrink-0 rounded-full bg-brand" />}
    </Link>
  )
}

/** One thread: its notes oldest first, so the newest sits just above the composer. The notes are the phone's `FeedbackItemView`. */
function Thread({ id }: { id: number }) {
  const { data, isLoading } = useThread(id)
  const paneEnter = usePaneEnter()
  const actions = useFeedbackActions()
  const isNew = useThreadVisit(id, data)
  const [filter, setFilter] = useState<Filter>("all")
  const [tagFilter, setTagFilter] = useState<TagFilterValue>("all")
  const [expandedId, setExpandedId] = useNoteExpanded()
  const { hash } = useLocation()
  const scroller = useRef<HTMLDivElement>(null)
  const count = data?.items.length ?? -1

  // Open at the newest note, and stay there when one is added. A #hash from search wins.
  useLayoutEffect(() => {
    if (count >= 0 && !hash && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight
  }, [count, hash])
  // Markdown and images settle a moment later: keep the bottom in view while they do.
  useEffect(() => {
    if (count < 0 || hash) return
    const t = setTimeout(() => scroller.current && (scroller.current.scrollTop = scroller.current.scrollHeight), 150)
    return () => clearTimeout(t)
  }, [count, hash])

  if (isLoading)
    return (
      <div data-pane="detail" className="flex min-w-0 flex-1 flex-col gap-3 p-10">
        <Skeleton className="h-6 w-56" />
        <Skeleton className="h-28 w-full max-w-2xl" />
      </div>
    )
  if (!data) return <EmptyDetail>Thread not found.</EmptyDetail>
  const { thread } = data
  const byStatus = filter === "all" ? data.items : data.items.filter((i) => i.status === filter)
  const items = tagFilter === "all" ? byStatus : byStatus.filter((i) => i.tag === tagFilter)

  return (
    <section data-pane="detail" aria-label="Thread" className={cn("flex min-w-0 flex-1 flex-col", paneEnter)}>
      <header className="flex h-12 shrink-0 items-center justify-between gap-4 border-b px-6">
        <div className="flex min-w-0 items-baseline gap-3">
          <h2 className="truncate text-base font-extrabold tracking-tight">{thread.title}</h2>
          {thread.projectName && <span className="shrink-0 truncate text-sm text-muted-foreground">{thread.projectName}</span>}
          <NoteStats counts={itemCounts(data.items)} className="shrink-0 flex-nowrap" />
        </div>
        {!thread.isInbox && !thread.isGeneral && (
          <Button variant="outline" size="sm" onClick={() => actions.updateThread.mutate({ id, status: thread.status === "open" ? "closed" : "open" })}>
            {thread.status === "open" ? "Close" : "Reopen"}
          </Button>
        )}
      </header>

      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-8 py-6">
          {data.items.length > 1 && (
            <div className="flex flex-col gap-2 pb-2">
              <StatusFilter items={data.items} value={filter} onChange={setFilter} />
              <TagFilter items={data.items} value={tagFilter} onChange={setTagFilter} />
            </div>
          )}
          {/* Oldest first: a new note rises in at the bottom, just above the composer. */}
          <FlipList className="flex flex-col gap-3" enterFrom="bottom">
            {items.map((item) => (
              <FeedbackItemView key={item.id} item={item} inbox={thread.isInbox} isNew={isNew} expanded={expandedId === item.id} onExpand={(open) => setExpandedId(open ? item.id : null)} />
            ))}
          </FlipList>
          {!items.length && <p className="py-10 text-center text-sm text-muted-foreground">{data.items.length ? "Nothing matches." : "No notes yet."}</p>}
        </div>
      </div>

      {thread.status === "open" && (
        <footer data-composer className="shrink-0 border-t bg-background px-8 py-4">
          <div className="mx-auto w-full max-w-3xl">
            <VoiceInput
              placeholder="Add a note: something you noticed, liked, or want changed"
              submitLabel="Add"
              onSubmit={(body, _via, voice) => {
                sent("feedback", "Added")
                return actions.addItem.mutateAsync({ threadId: id, body, voice })
              }}
            />
          </div>
        </footer>
      )}
    </section>
  )
}
