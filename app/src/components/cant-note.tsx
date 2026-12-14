import { useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Kbd } from "@/components/ui/kbd"
import { Textarea } from "@/components/ui/textarea"
import { cn } from "@/lib/utils"

/**
 * The note that goes with "Can't do" on a desktop: a small box that takes the cursor at once.
 * Enter sends (the note is optional, so Enter on an empty box is a plain "Can't do"), Shift+Enter is a new line, Esc cancels.
 */
export function CantNote({ onSend, onCancel, className }: { onSend: (note: string) => void; onCancel: () => void; className?: string }) {
  const [note, setNote] = useState("")
  const box = useRef<HTMLTextAreaElement>(null)
  useEffect(() => box.current?.focus({ preventScroll: true }), [])
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <Textarea
        ref={box}
        value={note}
        rows={2}
        aria-label="Why you can't do it (optional)"
        placeholder="What got in the way? (optional)"
        className="min-h-16"
        onChange={(e) => setNote(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.keyCode === 229) return
          if (e.key === "Escape") {
            // Ours alone: a popover around this box must not also act on it.
            e.stopPropagation()
            onCancel()
          } else if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault()
            onSend(note)
          }
        }}
      />
      <div className="flex items-center justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onCancel}>
          Cancel
          <Kbd>Esc</Kbd>
        </Button>
        <Button size="sm" onClick={() => onSend(note)}>
          Send "Can't do"
          <Kbd className="bg-primary-foreground/15 text-primary-foreground">↵</Kbd>
        </Button>
      </div>
    </div>
  )
}
