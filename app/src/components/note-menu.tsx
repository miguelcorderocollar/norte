import type { FeedbackItem } from "@shared/model"
import { Copy01Icon, Delete02Icon, MoreHorizontalIcon } from "@hugeicons/core-free-icons"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { toast } from "@/components/ui/toast"
import { useFeedbackActions } from "@/lib/api"
import { Icon } from "./icons"

/** The three dots on a note: copy its text, delete it. Delete is at once, with Undo for a few seconds (no confirm dialog; it's reversible). */
export function NoteMenu({ item }: { item: FeedbackItem }) {
  const { deleteItem, restoreItem } = useFeedbackActions()
  if (item.id < 0) return null // still being sent

  const remove = () => {
    deleteItem.mutate({ item })
    toast.add({
      title: "Note deleted",
      description: item.title,
      timeout: 5000,
      actionProps: { children: "Undo", onClick: () => restoreItem.mutate({ item }) },
    })
  }
  const copy = () => {
    navigator.clipboard?.writeText(item.body).then(
      () => toast.add({ title: "Copied", type: "success", timeout: 2000 }),
      () => toast.add({ title: "Couldn't copy", type: "error", timeout: 3000 }),
    )
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" className="-mt-1 -mr-1 shrink-0" aria-label="More: copy, delete" />}>
        <Icon icon={MoreHorizontalIcon} size={16} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-40">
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
  )
}
