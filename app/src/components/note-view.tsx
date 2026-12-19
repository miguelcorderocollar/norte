import { useRef, useState } from "react"
import { Link, useLocation, useNavigate } from "react-router"
import { ArrowLeft01Icon, Image01Icon, ViewIcon } from "@hugeicons/core-free-icons"
import { FEEDBACK_STATUSES, FEEDBACK_STATUS_LABEL, NOTE_TAG_LABEL, type FeedbackItem, type FeedbackStatus } from "@shared/model"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useFeedbackActions } from "@/lib/api"
import { openMove } from "@/lib/quick-feedback"
import { sent } from "@/lib/sounds"
import { photoText } from "@/lib/attachments"
import { ago } from "@/lib/time"
import { cn } from "@/lib/utils"
import { Icon } from "./icons"
import { LinkChips } from "./link-chips"
import { Markdown } from "./markdown"
import { AttachmentGrid } from "./attachments"
import { NoteMenu } from "./note-menu"
import { NoteTagChip } from "./note-tag"
import { RelationChips } from "./relation-chips"
import { STATUS_STYLE } from "./status-badge"
import { VoiceInput } from "./voice-input"
import { draftKey } from "@/lib/saved-drafts"

/** A thread is a list of notes; one note opens at `/notes/<thread>#i<note>`. A link to a comment (`#c<id>`) opens its note. */
export const noteHref = (item: Pick<FeedbackItem, "id" | "threadId">, search = "") => `/notes/${item.threadId}${search}#i${item.id}`

/** The note the address points at, if it is in this thread. */
export function useOpenNote(items: FeedbackItem[] | undefined): FeedbackItem | null {
  const { hash } = useLocation()
  const m = /^#([ic])(\d+)$/.exec(hash)
  if (!m || !items) return null
  const n = Number(m[2])
  return items.find((i) => (m[1] === "i" ? i.id === n : i.comments.some((c) => c.id === n))) ?? null
}

/**
 * The way out of an open note. Opened from the list, it goes back in history, so the list is where you left it
 * and the browser's back button does the same thing. Opened from a link (search, a related chip), it goes to the thread.
 */
export function useCloseNote(threadId: number) {
  const navigate = useNavigate()
  // The search part stays: on a desktop it says which project's notes are listed.
  const { state, search } = useLocation()
  const fromList = !!(state as { fromList?: boolean } | null)?.fromList
  return () => (fromList ? navigate(-1) : navigate({ pathname: `/notes/${threadId}`, search }, { replace: true }))
}

const isDone = (item: FeedbackItem) => item.status === "addressed" || item.status === "wont_do"

/**
 * One note in a thread's list: its title and a small status, with the tag when it has one. Nothing else: the text,
 * comments, links and actions are one tap away. A dot marks a reply you haven't read.
 */
export function NoteRow({ item, isNew, selected, replace, className }: { item: FeedbackItem; isNew: (key: string) => boolean; selected?: boolean; replace?: boolean; className?: string }) {
  const { search } = useLocation()
  const done = isDone(item)
  const fresh = isNew(`i${item.id}`) || item.comments.some((c) => isNew(`c${c.id}`))
  const s = STATUS_STYLE[item.status]
  const inner = (
    <>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className={cn("line-clamp-2 text-[15px] leading-snug text-pretty", done ? "text-muted-foreground" : fresh ? "font-bold" : "font-semibold")}>{item.title || item.body}</span>
        <span className={cn("flex items-center gap-1.5 text-xs", selected ? "text-accent-foreground/80" : "text-muted-foreground")}>
          <Icon icon={s.icon} size={13} className={cn("shrink-0", item.status === "in_progress" && !selected && "text-brand")} />
          <span className="truncate">{[item.filing ? "Filing…" : item.id < 0 ? "Sending…" : FEEDBACK_STATUS_LABEL[item.status], item.tag && NOTE_TAG_LABEL[item.tag]].filter(Boolean).join(" · ")}</span>
          {item.attachments?.length > 0 && (
            <span className="flex shrink-0 items-center gap-0.5" aria-label={`${item.attachments.length} image${item.attachments.length === 1 ? "" : "s"}`}>
              <Icon icon={Image01Icon} size={13} />
              {item.attachments.length > 1 && <span className="tabular-nums">{item.attachments.length}</span>}
            </span>
          )}
        </span>
      </span>
      {fresh && <span aria-label="New reply" className="size-2 shrink-0 rounded-full bg-brand" />}
    </>
  )
  // The same note before and after it's saved (its temporary id becomes the real one), so FlipList doesn't animate it twice.
  const flipKey = `${item.author}:${item.body.trim()}`
  // A note still on its way has no address yet.
  if (item.id < 0)
    return (
      <div data-flip-key={flipKey} className={className}>
        {inner}
      </div>
    )
  return (
    <Link to={noteHref(item, search)} state={replace ? undefined : { fromList: true }} replace={replace} data-flip-key={flipKey} aria-current={selected ? "true" : undefined} className={className}>
      {inner}
    </Link>
  )
}

/** The way back from an open note to its thread's list. */
export function NoteBack({ threadId, label }: { threadId: number; label: string }) {
  const close = useCloseNote(threadId)
  const { search } = useLocation()
  return (
    <Button
      variant="ghost"
      size="sm"
      className="-ml-2 max-w-full self-start"
      nativeButton={false}
      render={
        <Link
          to={{ pathname: `/notes/${threadId}`, search }}
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey) return
            e.preventDefault()
            close()
          }}
        />
      }
    >
      <Icon icon={ArrowLeft01Icon} data-icon="inline-start" />
      <span className="truncate">{label}</span>
    </Button>
  )
}

function SeenMark({ author, seenByAgentAt }: { author: "me" | "agent"; seenByAgentAt: number | null }) {
  if (author !== "me") return null
  return seenByAgentAt ? (
    <span className="inline-flex items-center gap-1">
      <Icon icon={ViewIcon} size={12} />
      Seen by agent
    </span>
  ) : (
    <span className="font-medium text-brand">Not seen by agents yet</span>
  )
}

const TITLE_CLASS = "text-[22px] leading-tight font-extrabold tracking-tight text-balance"

/** The note's title. Tap to change it; a title you type is kept. */
function NoteTitle({ item }: { item: FeedbackItem }) {
  const actions = useFeedbackActions()
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState("")
  const title = item.title || item.body
  // Enter and Escape unmount the input while it has focus, which fires blur: it must not save a second time, or save what Escape threw away.
  const done = useRef(false)
  const finish = (keep: boolean) => {
    if (done.current) return
    done.current = true
    setEditing(false)
    if (keep && value.trim() && value.trim() !== item.title) actions.updateItem.mutate({ id: item.id, title: value.trim() })
  }
  if (editing)
    return (
      <Input
        autoFocus
        aria-label="Title"
        value={value}
        maxLength={120}
        enterKeyHint="done"
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => finish(true)}
        onKeyDown={(e) => {
          if (e.key === "Enter") finish(true)
          if (e.key === "Escape") finish(false)
        }}
        className="h-10 min-w-0 flex-1 text-base font-semibold"
      />
    )
  return (
    <h1 className="min-w-0 flex-1">
      <button
        type="button"
        onClick={() => {
          done.current = false
          setValue(title)
          setEditing(true)
        }}
        className={cn(TITLE_CLASS, "-mx-1 rounded-md px-1 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring")}
        aria-label={`Title: ${title}. Tap to edit`}
      >
        {title}
      </button>
    </h1>
  )
}

const STATUS_ITEMS = FEEDBACK_STATUSES.map((s) => ({ value: s, label: FEEDBACK_STATUS_LABEL[s] }))

/**
 * One note in full: title, status and tag, the whole text, what it's linked to and its comments.
 * `onClose` runs when the note is deleted. The comment box is `NoteComment`, placed by the screen.
 */
export function NoteDetail({ item, inbox, isNew, onClose }: { item: FeedbackItem; inbox: boolean; isNew: (key: string) => boolean; onClose: () => void }) {
  const actions = useFeedbackActions()
  const hasBody = item.body.trim() !== item.title.trim()
  return (
    <article aria-label="Note" className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-col gap-2">
        <div className="flex items-start gap-2">
          <NoteTitle item={item} />
          <NoteMenu item={item} onDeleted={onClose} />
        </div>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <span className="font-medium text-foreground">{item.author === "me" ? "You" : (item.authorName ?? "An agent")}</span>
          <span>{ago(item.createdAt)}</span>
          <SeenMark author={item.author} seenByAgentAt={item.seenByAgentAt} />
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Select items={STATUS_ITEMS} value={item.status} onValueChange={(v) => actions.updateItem.mutate({ id: item.id, status: v as FeedbackStatus })}>
          <SelectTrigger size="sm" className="w-40" aria-label="Status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {STATUS_ITEMS.map((s) => (
                <SelectItem key={s.value} value={s.value}>
                  {s.label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        <NoteTagChip item={item} />
        {/* A note with no home yet: moving it is the main thing to do. Elsewhere Move sits behind the three dots. */}
        {inbox && item.author === "me" && (
          <Button variant="outline" size="sm" className="ml-auto" onClick={() => openMove({ itemId: item.id, threadId: item.threadId })}>
            Move
          </Button>
        )}
      </div>
      {/* The agent's latest note on a status change: one muted line, not a comment. */}
      {item.statusNote && <p className="text-sm text-muted-foreground">{item.statusNote}</p>}

      {hasBody && !photoOnly(item) && <Markdown className={cn("min-w-0 text-[15px] leading-relaxed", isDone(item) && "text-muted-foreground")}>{item.body}</Markdown>}
      <AttachmentGrid items={item.attachments ?? []} label="Photo" />

      {(item.relations.length > 0 || item.links.length > 0) && (
        <div className="flex flex-wrap gap-1.5">
          <RelationChips relations={item.relations} className="contents" />
          <LinkChips links={item.links} className="contents" />
        </div>
      )}

      {item.comments.length > 0 && (
        <ol aria-label="Comments" className="flex flex-col gap-1 border-t pt-3">
          {item.comments.map((c) => {
            const fresh = isNew(`c${c.id}`)
            const unseen = c.author === "me" && !c.seenByAgentAt
            return (
              <li key={c.id} id={`c${c.id}`} className={cn("-mx-2 flex scroll-mt-16 flex-col gap-0.5 rounded-lg px-2 py-2 text-sm", (fresh || unseen) && "bg-brand-soft/50")}>
                <span className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                  <span className="font-medium text-foreground">{c.author === "me" ? "You" : (c.authorName ?? "An agent")}</span>
                  {ago(c.createdAt)}
                  {fresh && <Badge>New</Badge>}
                  <SeenMark author={c.author} seenByAgentAt={c.seenByAgentAt} />
                </span>
                {!photoOnly(c) && <Markdown className="min-w-0">{c.body}</Markdown>}
                <AttachmentGrid items={c.attachments ?? []} label="Photo" className="mt-1" />
              </li>
            )
          })}
        </ol>
      )}
    </article>
  )
}

/** A note or comment that is only images carries a placeholder text ("Photo", "3 photos"): show the images, not the word. */
const photoOnly = (x: { body: string; attachments?: unknown[] }) => !!x.attachments?.length && /^(Photo|\d+ photos)$/.test(x.body.trim())

/** The comment box under an open note. It is part of the page, not a popup, so the keyboard scrolls it into view. */
export function NoteComment({ item }: { item: FeedbackItem }) {
  const actions = useFeedbackActions()
  return (
    <VoiceInput
      saveKey={draftKey.comment(item.id)}
      placeholder="Comment"
      submitLabel="Comment"
      rows={1}
      attach
      onSubmit={(body, _via, voice, images) => {
        sent("note", "Sent")
        return actions.comment.mutateAsync({ itemId: item.id, body: body || photoText(images), voice, images })
      }}
    />
  )
}
