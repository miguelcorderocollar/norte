import { NOTE_TAGS, NOTE_TAG_LABEL, type FeedbackItem, type NoteTag } from "@shared/model"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { useFeedbackActions } from "@/lib/api"
import { cn } from "@/lib/utils"

/**
 * The tag on a note (#107): one quiet chip. Tap it to change the tag or clear it (a manual tag sticks).
 * An untagged note of mine shows a faint "Tag" chip so it can be set in one tap. Agents' notes and notes
 * still being sent show nothing.
 */
export function NoteTagChip({ item, readOnly }: { item: FeedbackItem; readOnly?: boolean }) {
  const { updateItem } = useFeedbackActions()
  if (item.author !== "me" || item.id < 0) return null
  // Inside a folded row (itself a button) the tag is plain text.
  if (readOnly) return item.tag ? <span className="inline-flex h-5 items-center rounded-md border bg-muted/60 px-1.5 font-medium text-foreground/80">{NOTE_TAG_LABEL[item.tag]}</span> : null
  const set = (tag: NoteTag | null) => updateItem.mutate({ id: item.id, tag })
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={item.tag ? `Tag: ${NOTE_TAG_LABEL[item.tag]}. Tap to change` : "Add a tag"}
        className={cn(
          "inline-flex h-5 items-center rounded-md border px-1.5 text-xs outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50",
          item.tag ? "bg-muted/60 font-medium text-foreground/80" : "border-dashed text-muted-foreground/70",
        )}
      >
        {item.tag ? NOTE_TAG_LABEL[item.tag] : "Tag"}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-40">
        {NOTE_TAGS.map((t) => (
          <DropdownMenuItem key={t} onClick={() => set(t)} className={cn(item.tag === t && "font-medium")}>
            {NOTE_TAG_LABEL[t]}
          </DropdownMenuItem>
        ))}
        {item.tag && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => set(null)}>No tag</DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export type TagFilterValue = NoteTag | "all"

/** Filter chips by tag, with counts, like the status filter. Hidden until some note has a tag. Scrolls sideways on a phone. */
export function TagFilter({ items, value, onChange }: { items: FeedbackItem[]; value: TagFilterValue; onChange: (v: TagFilterValue) => void }) {
  const options = NOTE_TAGS.map((t) => ({ id: t, n: items.filter((i) => i.tag === t).length })).filter((o) => o.n > 0 || o.id === value)
  if (!options.length) return null
  return (
    <div role="group" aria-label="Filter by tag" className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 md:mx-0 md:px-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {[{ id: "all" as TagFilterValue, n: items.length }, ...options].map((o) => {
        const on = o.id === value
        return (
          <button
            key={o.id}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? "all" : o.id)}
            className={cn(
              "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none",
              on ? "border-foreground bg-foreground text-background" : "bg-card text-muted-foreground hover:bg-muted",
            )}
          >
            {o.id === "all" ? "Any tag" : NOTE_TAG_LABEL[o.id]}
            <span className={cn("tabular-nums", on ? "text-background/70" : "text-muted-foreground/70")}>{o.n}</span>
          </button>
        )
      })}
    </div>
  )
}
