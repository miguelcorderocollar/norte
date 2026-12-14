import { useMemo, useState } from "react"
import { BubbleChatIcon, Cancel01Icon, InboxIcon, Search01Icon, Tick02Icon } from "@hugeicons/core-free-icons"
import { FEEDBACK_STATUS_LABEL, MARK_CLOSE, MARK_OPEN, STATUS_LABEL, relationLabel, type CardStatus, type FeedbackStatus, type Relation, type RelationRef, type SearchHit } from "@shared/model"
import { Dialog, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { MIN_SEARCH_CHARS, useRelationActions, useSearch, type LinkEnd } from "@/lib/api"
import { useDebounced } from "@/lib/use-debounced"
import { cn } from "@/lib/utils"
import { Icon } from "./icons"
import { KeyboardDialogContent } from "./keyboard-dialog"

const plain = (s: string) => s.split(MARK_OPEN).join("").split(MARK_CLOSE).join("")
const key = (r: RelationRef) => `${r.type}:${r.id}`

/** A search hit as something a link can point at. Projects and whole threads can't be linked; a comment links its note. */
function toEnd(h: SearchHit): LinkEnd | null {
  if (h.kind === "card") return { type: "card", id: Number(h.id), label: plain(h.title), status: h.status ?? "" }
  if (h.kind === "item" || h.kind === "comment") {
    const id = h.kind === "item" ? Number(h.id) : h.itemId
    return id && h.threadId ? { type: "feedback", id, label: plain(h.title), status: h.status ?? "", threadId: h.threadId } : null
  }
  return null
}

const statusOf = (e: { type: RelationRef["type"]; status: string }) => (e.type === "card" ? STATUS_LABEL[e.status as CardStatus] : FEEDBACK_STATUS_LABEL[e.status as FeedbackStatus]) ?? e.status

/**
 * "Link to…": search for a card or a note and tie it to this one. It stays open so several can be added; what is
 * linked already is listed first, each with a remove button. Both sides show the chip at once (see useRelationActions).
 */
export function LinkToDialog({ open, onOpenChange, self, relations }: { open: boolean; onOpenChange: (open: boolean) => void; self: LinkEnd; relations: Relation[] }) {
  const { link, unlink } = useRelationActions()
  const [text, setText] = useState("")
  const q = useDebounced(text, 100)
  const typed = text.trim().length >= MIN_SEARCH_CHARS
  const { data } = useSearch(q, { type: ["card", "feedback"], limit: 20 })
  const linked = useMemo(() => new Set(relations.map((r) => key(r.other))), [relations])
  const ends = useMemo(() => {
    if (!typed || !data) return []
    const seen = new Set<string>([key(self)])
    const out: LinkEnd[] = []
    for (const h of [...data.cards, ...data.feedback]) {
      const e = toEnd(h)
      if (e && !seen.has(key(e))) {
        seen.add(key(e))
        out.push(e)
      }
    }
    return out
  }, [typed, data, self])
  const fresh = typed && data?.q === q.trim()

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) setText("")
        onOpenChange(o)
      }}
    >
      <KeyboardDialogContent open={open} showCloseButton={false} className="gap-3 p-4 max-lg:max-h-[min(var(--vvh),36rem)] lg:max-w-lg">
        <DialogHeader className="gap-0.5">
          <DialogTitle>Link to…</DialogTitle>
          <DialogDescription className="sr-only">Search for a card or a note to link to this one. You can add several.</DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-2 rounded-xl border bg-background px-3">
          <Icon icon={Search01Icon} size={16} className="shrink-0 text-muted-foreground" />
          <input
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Find a card or a note"
            aria-label="Find a card or a note"
            enterKeyHint="search"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            className="h-11 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
          />
        </div>
        <div className="-mx-1 flex max-h-[min(22rem,50svh)] min-h-0 flex-col gap-3 overflow-y-auto overscroll-contain px-1">
          {relations.length > 0 && (
            <section className="flex flex-col">
              <h3 className="px-2 pb-1 text-xs font-medium text-muted-foreground">Linked</h3>
              {relations.map((r) => (
                <div key={r.id} className="flex items-center gap-1 rounded-xl pr-1 hover:bg-muted">
                  <Row end={r.other} lead={relationLabel(r)} className="flex-1" />
                  <button
                    type="button"
                    aria-label={`Remove link to ${r.other.label}`}
                    // A link still being saved has no real id yet; removing it now would come back on the next refetch.
                    disabled={r.id < 0}
                    onClick={() => unlink.mutate({ relation: r, self })}
                    className="grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-background hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-40"
                  >
                    <Icon icon={Cancel01Icon} size={15} />
                  </button>
                </div>
              ))}
            </section>
          )}
          {typed && (
            <section className={cn("flex flex-col transition-opacity", !fresh && "opacity-60")}>
              {ends.map((e) =>
                linked.has(key(e)) ? null : (
                  <button key={key(e)} type="button" onClick={() => link.mutate({ a: self, b: e })} className="rounded-xl text-left hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none">
                    <Row end={e} />
                  </button>
                ),
              )}
              {fresh && !ends.some((e) => !linked.has(key(e))) && (
                <p className="flex items-center justify-center gap-1.5 px-2 py-6 text-center text-sm text-muted-foreground">
                  {ends.length ? (
                    <>
                      <Icon icon={Tick02Icon} size={14} /> All linked
                    </>
                  ) : (
                    <>Nothing found for “{text.trim()}”.</>
                  )}
                </p>
              )}
            </section>
          )}
        </div>
      </KeyboardDialogContent>
    </Dialog>
  )
}

function Row({ end, lead, className }: { end: { type: RelationRef["type"]; id: number; label: string; status: string }; lead?: string; className?: string }) {
  const meta = [lead, end.type === "card" ? `Card #${end.id}` : "Note", statusOf(end)].filter(Boolean).join(" · ")
  return (
    <span className={cn("flex min-w-0 items-start gap-3 px-2 py-2", className)}>
      <Icon icon={end.type === "card" ? InboxIcon : BubbleChatIcon} size={18} className="mt-0.5 shrink-0 text-muted-foreground" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="line-clamp-2 text-sm font-medium">{end.label}</span>
        <span className="truncate text-xs text-muted-foreground">{meta}</span>
      </span>
    </span>
  )
}
