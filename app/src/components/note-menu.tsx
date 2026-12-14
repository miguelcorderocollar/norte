import { useState } from "react"
import type { FeedbackItem } from "@shared/model"
import { Copy01Icon, Delete02Icon, FolderTransferIcon, Link04Icon, MoreHorizontalIcon } from "@hugeicons/core-free-icons"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { toast } from "@/components/ui/toast"
import { useFeedbackActions } from "@/lib/api"
import { openMove } from "@/lib/quick-feedback"
import { Icon } from "./icons"
import { LinkToDialog } from "./link-picker"

/**
 * The three dots on a note: move it, link it to a card or another note, copy its text, delete it. Delete is at once, with Undo for a few seconds
 * (no confirm dialog; it's reversible). `onDeleted` runs after a delete, so the screen showing the note can close.
 */
export function NoteMenu({ item, onDeleted }: { item: FeedbackItem; onDeleted?: () => void }) {
  const { deleteItem, restoreItem } = useFeedbackActions()
  const [linking, setLinking] = useState(false)
  if (item.id < 0) return null // still being sent

  const remove = () => {
    deleteItem.mutate({ item })
    toast.add({
      title: "Note deleted",
      description: item.title,
      timeout: 5000,
      actionProps: { children: "Undo", onClick: () => restoreItem.mutate({ item }) },
    })
    onDeleted?.()
  }
  const copy = () => {
    navigator.clipboard?.writeText(item.body).then(
      () => toast.add({ title: "Copied", type: "success", timeout: 2000 }),
      () => toast.add({ title: "Couldn't copy", type: "error", timeout: 3000 }),
    )
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" className="-mr-1 shrink-0" aria-label="More: move, link, copy, delete" />}>
          <Icon icon={MoreHorizontalIcon} size={16} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-40">
          {item.author === "me" && (
            <DropdownMenuItem onClick={() => openMove({ itemId: item.id, threadId: item.threadId })}>
              <Icon icon={FolderTransferIcon} size={16} />
              Move
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onClick={() => setLinking(true)}>
            <Icon icon={Link04Icon} size={16} />
            Link to…
          </DropdownMenuItem>
          <DropdownMenuItem onClick={copy}>
            <Icon icon={Copy01Icon} size={16} />
            Copy text
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={remove}>
            <Icon icon={Delete02Icon} size={16} />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <LinkToDialog open={linking} onOpenChange={setLinking} self={{ type: "feedback", id: item.id, label: item.title || item.body, status: item.status, threadId: item.threadId }} relations={item.relations} />
    </>
  )
}
