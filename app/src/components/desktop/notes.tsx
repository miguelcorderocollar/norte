import { useMemo, useState, useSyncExternalStore } from "react"
import { Link, useNavigate, useParams } from "react-router"
import { BubbleChatIcon, InboxIcon, Note01Icon } from "@hugeicons/core-free-icons"
import type { FeedbackThread } from "@shared/model"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useFeedbackActions, useThread, useThreads } from "@/lib/api"
import { dock } from "@/lib/dock"
import { sent } from "@/lib/sounds"
import { ago } from "@/lib/time"
import { cn } from "@/lib/utils"
import { groupThreads, itemCounts, NewThread, NoteStats, threadCounts, StatusFilter, useThreadVisit, type Filter } from "@/pages/feedback"
import { Icon } from "../icons"
import { TagFilter, type TagFilterValue } from "../note-tag"
import { NoteBack, NoteComment, NoteDetail, NoteRow, useCloseNote, useOpenNote } from "../note-view"
import { VoiceInput } from "../voice-input"
import { detailPane, focusReply, press, useKeys } from "./keys"
import { EmptyDetail, GroupLabel, ListPane, PaneTitle, rowClass, TwoPane, usePaneEnter, useRowInView } from "./panes"
import { FlipList } from "../flip-list"

/** Notes on a desktop: threads on the left, the chosen thread on the right: its notes as a list, and the open note. */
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
    c: () => detailPane()?.querySelector<HTMLTextAreaElement>("[data-composer='comment'] textarea")?.focus(),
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

const WIDE_QUERY = "(min-width: 1440px)"
const subscribeWide = (cb: () => void) => {
  const mq = window.matchMedia(WIDE_QUERY)
  mq.addEventListener("change", cb)
  return () => mq.removeEventListener("change", cb)
}
/** From 1440px there is room for the thread's notes and one open note side by side. */
const useIsWide = () => useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE_QUERY).matches, () => false)

/**
 * One thread: a plain list of its notes, newest first, and the open note next to it. On a narrower window the
 * open note takes the list's place, with a way back. The rows and the note are the phone's (`note-view`).
 */
function Thread({ id }: { id: number }) {
  const { data, isLoading } = useThread(id)
  const paneEnter = usePaneEnter()
  const actions = useFeedbackActions()
  const isNew = useThreadVisit(id, data)
  const [filter, setFilter] = useState<Filter>("all")
  const [tagFilter, setTagFilter] = useState<TagFilterValue>("all")
  const wide = useIsWide()
  const fromHash = useOpenNote(data?.items)
  const close = useCloseNote(id)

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
  const items = (tagFilter === "all" ? byStatus : byStatus.filter((i) => i.tag === tagFilter)).slice().reverse()
  // Side by side, a note is always open: the one in the address, else one with something new, else the newest.
  const open = fromHash ?? (wide ? (items.find((i) => i.id > 0 && (isNew(`i${i.id}`) || i.comments.some((c) => isNew(`c${c.id}`)))) ?? items.find((i) => i.id > 0) ?? null) : null)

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

      <div className="flex min-h-0 flex-1">
        {(wide || !open) && (
          <div aria-label="Notes" className={cn("flex min-h-0 min-w-0 flex-col", wide ? "w-[22rem] shrink-0 border-r" : "flex-1")}>
            {data.items.length > 1 && (
              <div className="flex shrink-0 flex-col gap-2 border-b px-4 pt-3 pb-2">
                <StatusFilter items={data.items} value={filter} onChange={setFilter} />
                <TagFilter items={data.items} value={tagFilter} onChange={setTagFilter} />
              </div>
            )}
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              <FlipList className="flex flex-col">
                {items.map((item) => (
                  <NoteRow key={item.id} item={item} isNew={isNew} selected={wide && item.id === open?.id} replace={wide} className={rowClass(wide && item.id === open?.id)} />
                ))}
              </FlipList>
              {!items.length && <p className="py-10 text-center text-sm text-muted-foreground">{data.items.length ? "Nothing matches." : "No notes yet."}</p>}
            </div>
            {thread.status === "open" && (
              <footer ref={dock} data-composer="note" className="shrink-0 border-t bg-background px-4 py-3">
                <VoiceInput
                  placeholder="Add a note"
                  submitLabel="Add"
                  rows={1}
                  onSubmit={(body, _via, voice) => {
                    sent("feedback", "Added")
                    return actions.addItem.mutateAsync({ threadId: id, body, voice })
                  }}
                />
              </footer>
            )}
          </div>
        )}
        {open && (
          <div key={open.id} className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              <div className="mx-auto flex w-full max-w-2xl flex-col px-8 py-6">
                {!wide && <NoteBack threadId={id} label={thread.title} />}
                <NoteDetail item={open} inbox={thread.isInbox} isNew={isNew} onClose={close} />
              </div>
            </div>
            <footer ref={dock} data-composer="comment" className="shrink-0 border-t bg-background px-8 py-3">
              <div className="mx-auto w-full max-w-2xl">
                <NoteComment item={open} />
              </div>
            </footer>
          </div>
        )}
      </div>
    </section>
  )
}
