import { useEffect, useMemo, useState, useSyncExternalStore } from "react"
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router"
import { BubbleChatIcon, InboxIcon, Note01Icon } from "@hugeicons/core-free-icons"
import type { FeedbackThread } from "@shared/model"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useFeedbackActions, useProjects, useThread, useThreads } from "@/lib/api"
import { dock } from "@/lib/dock"
import { sent } from "@/lib/sounds"
import { photoText } from "@/lib/attachments"
import { cn } from "@/lib/utils"
import { groupThreads, itemCounts, NewThread, NoteStats, threadCounts, StatusFilter, useThreadVisit, type Filter } from "@/pages/feedback"
import { ThreadChips, Updated } from "../count-chip"
import { Icon } from "../icons"
import { TagFilter, type TagFilterValue } from "../note-tag"
import { NoteBack, NoteComment, NoteDetail, NoteRow, useCloseNote, useOpenNote } from "../note-view"
import { VoiceInput } from "../voice-input"
import { draftKey } from "@/lib/saved-drafts"
import { detailPane, focusReply, press, useKeys } from "./keys"
import { EmptyDetail, GroupLabel, ListPane, PaneTitle, rowClass, TwoPane, usePaneEnter, useRowInView } from "./panes"
import { FlipList } from "../flip-list"
import { ProjectHeader, projectHref } from "./project-scope"

/** Notes on a desktop: threads on the left, the chosen thread on the right: its notes as a list, and the open note. */
export function DesktopNotes() {
  const [params] = useSearchParams()
  const projectId = params.get("project")
  const { data, isLoading } = useThreads(projectId ?? undefined)
  const projects = useProjects(!!projectId)
  const { key, state } = useLocation()
  const compose = !!(state as { composeNote?: boolean } | null)?.composeNote
  const navigate = useNavigate()
  const idParam = Number(useParams().id) || null
  const [statusFilter, setStatusFilter] = useState<"open" | "closed">("open")
  const threads = useMemo(() => (data ?? []).filter((t) => !projectId || t.projectId === projectId), [data, projectId])
  const explicit = threads.find((t) => t.id === idParam)
  const show = projectId ? explicit?.status ?? statusFilter : statusFilter
  const groups = useMemo(() => groupThreads(threads.filter((t) => t.status === show)), [threads, show])
  const order = groups.flatMap((g) => g.threads).filter((t) => t.id > 0)
  // Project Notes starts in General. Across projects, open where something is new, then where there's anything at all.
  const general = projectId && show === "open" ? order.find((t) => t.isGeneral) : undefined
  const fallback = order.find((t) => t.unseenByMe > 0) ?? order.find((t) => t.itemCount > 0) ?? order[0]
  const selectedId = projectId ? (explicit ?? general ?? fallback)?.id ?? null : idParam ?? fallback?.id ?? null
  const threadHref = (id: number) => projectId ? projectHref("notes", projectId, id) : `/notes/${id}`
  const newNoteThreadId = explicit?.status === "open" ? explicit.id : undefined
  const setShow = (value: "open" | "closed") => {
    setStatusFilter(value)
    if (projectId && explicit && explicit.status !== value) navigate(projectHref("notes", projectId), { replace: true })
  }
  const listRef = useRowInView(selectedId)

  const move = (by: 1 | -1) => {
    if (!order.length) return
    const i = order.findIndex((t) => t.id === selectedId)
    const next = order[i < 0 ? 0 : Math.min(Math.max(i + by, 0), order.length - 1)]
    if (next.id !== selectedId || !idParam) navigate(threadHref(next.id), { replace: true })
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
              {projectId ? (
                <ProjectHeader id={projectId} project={projects.data?.find((p) => p.id === projectId)} view="notes"
                  action={<NewThread key={projectId} compact projectId={projectId} />}
                  threadId={newNoteThreadId} onCompose={() => setStatusFilter("open")} onClear={() => navigate("/notes", { replace: true })}
                />
              ) : (
                <PaneTitle action={<NewThread compact />}>Notes</PaneTitle>
              )}
              <NoteStats counts={threadCounts(threads.filter((t) => t.status === "open"))} className="px-1 text-xs" />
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
                    {!projectId && <GroupLabel>{g.name ?? "Not filed"}</GroupLabel>}
                    {g.threads.map((t) => (
                      <ThreadRow key={t.id} thread={t} href={threadHref(t.id)} selected={t.id === selectedId} />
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
      detail={selectedId ? <Thread key={selectedId} id={selectedId} composeKey={compose ? key : undefined} /> : <EmptyDetail>{isLoading ? null : "No thread here."}</EmptyDetail>}
    />
  )
}

function ThreadRow({ thread: t, href, selected }: { thread: FeedbackThread; href: string; selected: boolean }) {
  const contents = (
    <>
      <Icon icon={t.isInbox ? InboxIcon : t.isGeneral ? Note01Icon : BubbleChatIcon} size={18} className={cn("shrink-0", selected ? "text-accent-foreground" : "text-muted-foreground")} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-center justify-between gap-3">
          <span className={cn("truncate text-sm", t.unseenByMe > 0 ? "font-bold" : "font-medium")}>{t.title}</span>
          <Updated at={t.updatedAt} className={cn(selected && "text-accent-foreground/80")} />
        </span>
        <ThreadChips thread={t} className={cn(selected && "[&>.bg-accent]:bg-card/70 [&>.bg-secondary]:bg-card/70 [&>.text-muted-foreground]:text-accent-foreground/80")} />
      </span>
    </>
  )
  // A new thread is visible optimistically. Its link works once it has a server ID.
  if (t.id < 0) return <div className={rowClass(false)}>{contents}</div>
  return (
    <Link to={href} replace aria-current={selected ? "true" : undefined} className={rowClass(selected)}>
      {contents}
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
function Thread({ id, composeKey }: { id: number; composeKey?: string }) {
  const { data, isLoading } = useThread(id)
  const paneEnter = usePaneEnter()
  const actions = useFeedbackActions()
  const isNew = useThreadVisit(id, data)
  const [filter, setFilter] = useState<Filter>("all")
  const [tagFilter, setTagFilter] = useState<TagFilterValue>("all")
  const wide = useIsWide()
  const fromHash = useOpenNote(data?.items)
  const close = useCloseNote(id)

  const ready = data?.thread.status === "open"
  useEffect(() => {
    if (composeKey && ready) detailPane()?.querySelector<HTMLTextAreaElement>("[data-composer='note'] textarea")?.focus()
  }, [composeKey, ready])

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
                  saveKey={draftKey.thread(id)}
                  placeholder="Add a note"
                  submitLabel="Add"
                  rows={1}
                  attach
                  onSubmit={(body, _via, voice, images) => {
                    sent("feedback", "Added")
                    return actions.addItem.mutateAsync({ threadId: id, body: body || photoText(images), voice, images })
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
