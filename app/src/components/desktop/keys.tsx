import { useEffect, useRef } from "react"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Kbd } from "@/components/ui/kbd"
import { useByKey } from "@/lib/motion"
import { cn } from "@/lib/utils"

type Handler = (e: KeyboardEvent) => void

/** True while the keys belong to something else: a text box, a menu, a dialog. */
function busy(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null
  return !!t?.closest("input, textarea, select, [contenteditable], [role='dialog'], [role='menu'], [role='listbox'], [role='combobox'], [role='slider'], [role='spinbutton']")
}

/**
 * Single-key shortcuts for the desktop layout. Keys are `e.key` values ("j", "Enter", "?").
 * They never fire while you type, with a modifier held, or inside a dialog.
 */
export function useKeys(map: Record<string, Handler>) {
  const ref = useRef(map)
  useEffect(() => {
    ref.current = map
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return
      // Escape leaves a text box in the detail pane, so j and k work again.
      if (e.key === "Escape") {
        const t = e.target as HTMLElement | null
        if (t?.matches("textarea, input") && !t.closest("[role='dialog']")) t.blur()
        return
      }
      if (busy(e)) return
      // Enter on a focused button, link or tab belongs to that control, so a picked answer is never sent instead.
      // A choice button is the exception: click a choice, then Enter sends it.
      const control = (e.target as HTMLElement | null)?.closest?.("button, a[href], summary, [role='button'], [role='tab'], [role='radio'], [role='checkbox'], [role='switch'], [role='option']")
      if (e.key === "Enter" && control && !control.matches("[data-kbd='choice']")) return
      const handler = ref.current[e.key] ?? ref.current[e.key.toLowerCase()]
      if (!handler) return
      e.preventDefault()
      handler(e)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])
}

/** The detail pane on screen. Card shortcuts act on what it shows, through the same buttons a click would press. */
export const detailPane = () => document.querySelector<HTMLElement>("[data-pane='detail']")

/** Put the cursor in the detail pane's text box (the reply on a card, the composer in a thread). */
export function focusReply() {
  const box = detailPane()?.querySelector<HTMLTextAreaElement>("[data-composer] textarea, textarea")
  box?.focus()
  box?.scrollIntoView({ block: "nearest" })
}

/** The keys that act on the card in the detail pane. They press the card's own buttons, so there is one way to answer. */
export const cardKeys: Record<string, () => void> = {
  e: focusReply,
  // 1 to 4 pick a choice; Enter sends the picked one.
  ...Object.fromEntries([1, 2, 3, 4].map((n) => [String(n), () => detailPane()?.querySelectorAll<HTMLElement>("[data-kbd='choice']")[n - 1]?.click()])),
  Enter: () => detailPane()?.querySelector<HTMLElement>("[data-kbd='send']")?.click(),
}

const GROUPS: { title: string; keys: [string[], string][] }[] = [
  {
    title: "Move",
    keys: [
      [["J"], "Next in the list"],
      [["K"], "Previous in the list"],
      [["Enter"], "Open, or send the picked choice"],
      [["/"], "Search"],
      [["⌘", "K"], "Search and commands, even while typing"],
    ],
  },
  {
    title: "On a card",
    keys: [
      [["1", "–", "4"], "Pick a choice"],
      [["E"], "Write an answer"],
      [["S"], "Snooze for a day"],
      [["X"], "Skip"],
      [["Esc"], "Leave the text box"],
    ],
  },
  {
    title: "Anywhere",
    keys: [
      [["N"], "New note"],
      [["?"], "This list"],
    ],
  },
]

/** The `?` overlay: every shortcut on one small sheet. */
export function ShortcutsOverlay({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  // Opened with ?, it appears at once; opened by a click, it animates.
  const byKey = useByKey(open)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={cn("sm:max-w-md", byKey && "animate-none!")} overlayClassName={byKey ? "animate-none!" : undefined}>
        <DialogHeader>
          <DialogTitle>Keyboard</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-5">
          {GROUPS.map((g) => (
            <section key={g.title} className="flex flex-col gap-2">
              <h3 className="text-xs font-semibold text-muted-foreground">{g.title}</h3>
              <dl className="flex flex-col gap-1.5">
                {g.keys.map(([keys, label]) => (
                  <div key={label} className="flex items-center justify-between gap-4 text-sm">
                    <dt>{label}</dt>
                    <dd className="flex items-center gap-1">
                      {keys.map((k, i) => (k === "–" ? <span key={i} className="text-xs text-muted-foreground">to</span> : <Kbd key={i}>{k}</Kbd>))}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}
