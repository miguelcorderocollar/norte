import { Fragment, useEffect, useRef } from "react"
import { AgentPick } from "@/components/agent-pick"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Kbd } from "@/components/ui/kbd"
import { resolveKey, SEQUENCE_MS } from "@/lib/keymap"
import { useByKey } from "@/lib/motion"
import { cn } from "@/lib/utils"

type Handler = (e: KeyboardEvent) => void
type KeyMap = Record<string, Handler>

/**
 * True while the keys belong to something else: a text box, a menu, a dialog. An open dialog, sheet or menu
 * owns the keys wherever the focus is (a sheet opened from a key doesn't always take it).
 */
function busy(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null
  if (t?.closest("input, textarea, select, [contenteditable], [role='dialog'], [role='menu'], [role='listbox'], [role='combobox'], [role='slider'], [role='spinbutton']")) return true
  return !!document.querySelector("[role='dialog'], [role='alertdialog'], [role='menu']")
}

// Every key map on screen (the shell's and the page's), and the first key of a sequence while it waits for the second.
const maps = new Set<{ current: KeyMap }>()
let pending: { first: string; at: number } | null = null
const setPending = (first: string | null) => (pending = first ? { first, at: Date.now() } : null)
// Read the clock, not a timer: a slow or throttled tab must never finish a sequence late.
const takePending = () => {
  const p = pending
  pending = null
  return p && Date.now() - p.at <= SEQUENCE_MS ? p.first : null
}

function onKey(e: KeyboardEvent) {
  if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || e.isComposing) return
  // Holding Shift for ? must not end a sequence or count as a key.
  if (e.key === "Shift" || e.key === "CapsLock") return
  // Escape leaves a text box in the detail pane, so j and k work again.
  if (e.key === "Escape") {
    setPending(null)
    const t = e.target as HTMLElement | null
    if (t?.matches("textarea, input") && !t.closest("[role='dialog']")) t.blur()
    return
  }
  if (busy(e)) return setPending(null)
  // Enter on a focused button, link or tab belongs to that control, so a picked answer is never sent instead.
  // A choice button is the exception: click a choice, then Enter sends it.
  const control = (e.target as HTMLElement | null)?.closest?.("button, a[href], summary, [role='button'], [role='tab'], [role='radio'], [role='checkbox'], [role='switch'], [role='option']")
  if (e.key === "Enter" && control && !control.matches("[data-kbd='choice']")) return setPending(null)
  // A held key repeats: only moving (J, K, arrows) may repeat, so holding Y or 1 can't answer card after card.
  if (e.repeat && !["j", "k", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) return
  const all = [...maps].map((m) => m.current)
  const first = takePending()
  const hit = resolveKey(e.key, first, all)
  if (!hit) {
    // The second key of a sequence that goes nowhere (G then X) is dropped, not typed or run.
    if (first) e.preventDefault()
    return
  }
  e.preventDefault()
  if ("wait" in hit) {
    if (!e.repeat) setPending(hit.wait)
    return
  }
  for (const map of all) {
    const name = hit.run.find((n) => n in map)
    if (name) map[name](e)
  }
}

/**
 * Keyboard shortcuts. Names are `e.key` values ("j", "Enter", "?"), or two of them for a sequence ("g c": G, then C).
 * They never fire while you type, with a modifier held, or inside a dialog or menu. One listener serves every map,
 * so a sequence is decided once however many screens listen.
 */
export function useKeys(map: KeyMap) {
  const ref = useRef(map)
  useEffect(() => {
    ref.current = map
  })
  useEffect(() => {
    if (!maps.size) window.addEventListener("keydown", onKey)
    maps.add(ref)
    return () => {
      maps.delete(ref)
      if (!maps.size) window.removeEventListener("keydown", onKey)
    }
  }, [])
}

/** The detail pane on screen. Card shortcuts act on what it shows, through the same buttons a click would press. */
export const detailPane = () => document.querySelector<HTMLElement>("[data-pane='detail']")

/** Press the button a key stands for (`data-kbd="…"`), in the detail pane or anywhere on the page. */
export const press = (name: string, root: ParentNode | null = document) => root?.querySelector<HTMLElement>(`[data-kbd='${name}']`)?.click()

/** Put the cursor in the detail pane's text box (the reply on a card, the composer in a thread). */
export function focusReply() {
  const box = detailPane()?.querySelector<HTMLTextAreaElement>("[data-composer] textarea, textarea")
  box?.focus()
  box?.scrollIntoView({ block: "nearest" })
}

/** Things a key asks of the card on screen that have no button of their own (they live behind the three dots). */
export type CardCommand = "ask" | "decline"
const CARD_EVENT = "norte:card"
const sendCardCommand = (c: CardCommand) => window.dispatchEvent(new CustomEvent<CardCommand>(CARD_EVENT, { detail: c }))
export function onCardCommand(fn: (c: CardCommand) => void) {
  const handler = (e: Event) => fn((e as CustomEvent<CardCommand>).detail)
  window.addEventListener(CARD_EVENT, handler)
  return () => window.removeEventListener(CARD_EVENT, handler)
}

/** The keys that act on the card in the detail pane. They press the card's own buttons, so there is one way to answer. */
export const cardKeys: Record<string, () => void> = {
  e: focusReply,
  // 1 to 4 pick a choice (on a task: Done, Can't do); Enter sends the picked one.
  ...Object.fromEntries([1, 2, 3, 4].map((n) => [String(n), () => detailPane()?.querySelectorAll<HTMLElement>("[data-kbd='choice'], [data-kbd='act']")[n - 1]?.click()])),
  Enter: () => press("send", detailPane()),
  y: () => press("yours", detailPane()),
  m: () => press("more", detailPane()),
  c: () => press("context", detailPane()),
  a: () => sendCardCommand("ask"),
  d: () => sendCardCommand("decline"),
}

/** One shortcut, drawn: "G H" is G then H, "⌘ K" is a chord. Quiet, and never on a phone (callers hide it below 1024px). */
export function Keys({ keys, className }: { keys: string; className?: string }) {
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-0.5", className)}>
      {keys.split(" ").map((k, i) => (
        <Kbd key={i}>{k}</Kbd>
      ))}
    </span>
  )
}

/** Every shortcut, by screen. `keys`: alternatives, each a key, a chord ("⌘ K") or a sequence ("G H"). */
/** Keys, what they do, and (where an icon says it better) how that is drawn. */
const GROUPS: { title: string; keys: [string[], string, React.ReactNode?][] }[] = [
  {
    title: "Anywhere",
    keys: [
      [["/"], "Search"],
      [["⌘ K"], "Search and commands, even while typing"],
      [["N"], "New note"],
      [["V"], "Voice note. Again to send it"],
      [["Esc"], "Leave the text box"],
      [["?"], "This list"],
    ],
  },
  {
    title: "Go to",
    keys: [
      [["G H"], "Home"],
      [["G F"], "Focus"],
      [["G C"], "Cards"],
      [["G T"], "Tasks"],
      [["G N"], "Notes"],
      [["G P"], "Projects"],
      [["G S"], "Settings"],
    ],
  },
  {
    title: "Home",
    keys: [
      [["U"], "Unblock"],
      [["Q"], "Something quick"],
      [["T"], "Talk it through (a call)"],
    ],
  },
  {
    title: "Lists",
    keys: [
      [["J", "↓"], "Next"],
      [["K", "↑"], "Previous"],
      [["[", "]"], "Previous or next tab"],
    ],
  },
  {
    title: "Cards",
    keys: [
      [["F"], "Filter and group"],
      [["Z"], "Collapse or expand all groups"],
      [["S"], "Snooze for a day"],
      [["X"], "Skip to the next"],
    ],
  },
  {
    title: "On a card",
    keys: [
      [["1–4"], "Pick a choice. On a task: done, can't do (with a note)"],
      [["Enter"], "Send the picked choice"],
      [["Y"], "Go with the agent's pick", <>Go with <AgentPick size={16} className="align-[-3px]" /></>],
      [["E"], "Write an answer"],
      [["A"], "Ask for more"],
      [["D"], "Decline"],
      [["M"], "More: not now, add a note, priority"],
      [["C"], "More context"],
    ],
  },
  {
    title: "Focus",
    keys: [
      [["X", "J", "→"], "Skip"],
      [["S"], "Snooze until tomorrow"],
    ],
  },
  {
    title: "Notes",
    keys: [
      [["E", "Enter"], "Write a note"],
      [["C"], "Comment on the open note"],
      [["T"], "New thread"],
    ],
  },
  {
    title: "Projects",
    keys: [
      [["Enter"], "Answer the project's cards"],
      [["H"], "Project cards"],
      [["L"], "Project notes"],
    ],
  },
]

/** The `?` overlay: every shortcut, grouped by screen, on one sheet. */
export function ShortcutsOverlay({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  // Opened with ?, it appears at once; opened by a click, it animates.
  const byKey = useByKey(open)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={cn("max-h-[calc(100svh-3rem)] overflow-y-auto sm:max-w-3xl", byKey && "animate-none!")} overlayClassName={byKey ? "animate-none!" : undefined}>
        <DialogHeader>
          <DialogTitle>Keyboard</DialogTitle>
        </DialogHeader>
        <div className="columns-2 gap-10">
          {GROUPS.map((g) => (
            <section key={g.title} className="mb-5 flex break-inside-avoid flex-col gap-2">
              <h3 className="text-xs font-semibold text-muted-foreground">{g.title}</h3>
              <dl className="flex flex-col gap-1.5">
                {g.keys.map(([keys, label, shown]) => (
                  <div key={label} className="flex items-center justify-between gap-4 text-sm">
                    <dt>{shown ?? label}</dt>
                    <dd className="flex shrink-0 items-center gap-1.5">
                      {keys.map((k, i) => (
                        <Fragment key={k}>
                          {i > 0 && <span className="text-xs text-muted-foreground">or</span>}
                          {/* A sequence reads "G then H"; a chord sits together. */}
                          {/^[A-Z] [A-Z]$/.test(k) ? (
                            <span className="inline-flex items-center gap-1">
                              <Kbd>{k[0]}</Kbd>
                              <span className="text-xs text-muted-foreground">then</span>
                              <Kbd>{k[2]}</Kbd>
                            </span>
                          ) : (
                            <Keys keys={k} />
                          )}
                        </Fragment>
                      ))}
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
