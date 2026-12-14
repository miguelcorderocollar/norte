import { createContext, Fragment, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react"
import { useNavigate } from "react-router"
import { BubbleChatIcon, Cancel01Icon, Clock01Icon, Folder01Icon, InboxIcon, Search01Icon } from "@hugeicons/core-free-icons"
import { FEEDBACK_STATUS_LABEL, MARK_CLOSE, MARK_OPEN, STATUS_LABEL, type CardStatus, type FeedbackStatus, type SearchHit } from "@shared/model"
import { Icon } from "@/components/icons"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { Kbd } from "@/components/ui/kbd"
import { track } from "@/lib/analytics"
import { MIN_SEARCH_CHARS, useSearch } from "@/lib/api"
import { useDebounced } from "@/lib/use-debounced"
import { useIsDesktop } from "@/lib/use-desktop"
import { matchesAll } from "@shared/match"
import { useCommands, type Command } from "./desktop/commands"
import { Keys } from "./desktop/keys"
import { ago } from "@/lib/time"
import { cn } from "@/lib/utils"

// ---------- open/close from anywhere ----------

const SearchContext = createContext<{ open: () => void }>({ open: () => {} })
export const useSearchDialog = () => useContext(SearchContext)

export function SearchProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  const value = useMemo(() => ({ open: () => setOpen(true) }), [])

  // "/" or Cmd/Ctrl+K opens search, unless you're typing somewhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      const typing = !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey)) {
        e.preventDefault()
        setOpen(true)
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  return (
    <SearchContext.Provider value={value}>
      {children}
      <SearchDialog open={open} onOpenChange={setOpen} />
    </SearchContext.Provider>
  )
}

// ---------- recent searches (this device only) ----------

const RECENT_KEY = "norte.recentSearches"
function loadRecent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]")
    return Array.isArray(v) ? v.filter((x) => typeof x === "string").slice(0, 8) : []
  } catch {
    return []
  }
}
function saveRecent(list: string[]) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list))
  } catch {
    /* private mode or full: recents are a convenience */
  }
}

// ---------- helpers ----------

/** Titles and snippets arrive with matched words wrapped in MARK_OPEN/MARK_CLOSE. */
export function Marked({ text }: { text: string }) {
  const parts = text.split(MARK_OPEN)
  return (
    <>
      {parts.map((part, i) => {
        if (i === 0) return <Fragment key={i}>{part}</Fragment>
        const [hit, rest] = part.split(MARK_CLOSE)
        return (
          <Fragment key={i}>
            <mark className="rounded-sm bg-brand-soft px-0.5 text-foreground">{hit}</mark>
            {rest}
          </Fragment>
        )
      })}
    </>
  )
}

function hitPath(h: SearchHit) {
  if (h.kind === "project") return `/projects/${h.id}`
  if (h.kind === "card") return `/cards/${h.id}`
  if (h.kind === "thread") return `/notes/${h.threadId}`
  return `/notes/${h.threadId}#${h.kind === "item" ? "i" : "c"}${h.id}`
}

function statusText(h: SearchHit) {
  if (!h.status) return null
  if (h.type === "card") return STATUS_LABEL[h.status as CardStatus] ?? h.status
  if (h.kind === "thread") return h.status === "open" ? "Open" : "Closed"
  return FEEDBACK_STATUS_LABEL[h.status as FeedbackStatus] ?? h.status
}

const KIND_LABEL: Record<SearchHit["kind"], string> = { project: "Project", card: "Card", thread: "Thread", item: "Note in", comment: "Comment in" }

// ---------- the dialog ----------

function SearchDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const navigate = useNavigate()
  const [text, setText] = useState("")
  const [active, setActive] = useState(0)
  const [version, setVersion] = useState(0) // bumps when recents change
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const recent = useMemo(() => (open ? loadRecent() : []), [open, version])
  const listRef = useRef<HTMLDivElement>(null)
  const q = useDebounced(text, 100)
  const some = text.trim().length > 0
  const typed = text.trim().length >= MIN_SEARCH_CHARS
  const { data } = useSearch(q)

  const setOpen = (o: boolean) => {
    if (!o) setText("")
    onOpenChange(o)
  }

  const fresh = typed && data?.q === q.trim() // results are for what's in the box, not the last thing
  const hits = useMemo(() => (typed && data ? [...data.projects, ...data.cards, ...data.feedback] : []), [typed, data])
  // Desktop: the same box runs commands (go to a page or a project, new note, theme). They sit above the results.
  const desktop = useIsDesktop()
  const allCommands = useCommands(desktop && open)
  const commands = useMemo(() => (some ? allCommands.filter((c) => matchesAll(`${c.label} ${c.words ?? ""}`, text)).slice(0, 6) : allCommands.filter((c) => c.pinned)), [allCommands, some, text])
  const total = commands.length + hits.length
  const at = Math.min(active, Math.max(total - 1, 0))
  const run = (c: Command) => {
    setOpen(false)
    c.run()
  }
  const groups = useMemo(
    () =>
      typed && data
        ? ([
            ["Projects", data.projects],
            ["Cards", data.cards],
            ["Notes", data.feedback],
          ] as const).filter(([, l]) => l.length)
        : [],
    [typed, data],
  )
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${at}"]`)?.scrollIntoView({ block: "nearest" })
  }, [at])

  const choose = useCallback(
    (h: SearchHit) => {
      const term = text.trim()
      track("search", { hitKind: h.kind, results: hits.length, chars: term.length })
      if (term) {
        const next = [term, ...recent.filter((r) => r.toLowerCase() !== term.toLowerCase())].slice(0, 8)
        saveRecent(next)
      }
      setOpen(false)
      navigate(hitPath(h))
    },
    [text, recent, hits.length, navigate, onOpenChange], // eslint-disable-line react-hooks/exhaustive-deps
  )

  let index = commands.length - 1
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        showCloseButton={false}
        // On a computer search opens from a key (/ or ⌘K), many times a day: it appears at once. On a phone it's a tap, and animates.
        overlayClassName="md:animate-none!"
        className="md:animate-none! top-3 flex max-h-[min(34rem,calc(100svh-1.5rem))] translate-y-0 flex-col gap-0 overflow-hidden rounded-3xl p-0 sm:top-[10vh] sm:max-w-xl"
      >
        <DialogTitle className="sr-only">Search</DialogTitle>
        <div className="flex items-center gap-2 border-b px-4">
          <Icon icon={Search01Icon} size={18} className="shrink-0 text-muted-foreground" />
          <input
            autoFocus
            value={text}
            onChange={(e) => {
              setText(e.target.value)
              setActive(0)
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault()
                setActive((a) => Math.min(a + 1, total - 1))
              } else if (e.key === "ArrowUp") {
                e.preventDefault()
                setActive((a) => Math.max(a - 1, 0))
              } else if (e.key === "Enter" && at < commands.length && commands[at]) {
                e.preventDefault()
                run(commands[at])
              } else if (e.key === "Enter" && hits[at - commands.length]) {
                e.preventDefault()
                choose(hits[at - commands.length])
              }
            }}
            placeholder={desktop ? "Search, or run a command" : "Search cards, notes, projects"}
            aria-label="Search"
            enterKeyHint="search"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            className="h-14 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
          />
          {some ? (
            <button type="button" aria-label="Clear" onClick={() => setText("")} className="rounded-md p-2 text-muted-foreground hover:bg-muted">
              <Icon icon={Cancel01Icon} size={16} />
            </button>
          ) : (
            <Kbd className="hidden sm:inline-flex">esc</Kbd>
          )}
          <button type="button" onClick={() => setOpen(false)} className="rounded-md px-2 py-2 text-sm text-muted-foreground sm:hidden">
            Close
          </button>
        </div>

        <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
          {commands.length > 0 && (
            <section className="flex flex-col pb-1">
              <h3 className="px-3 pt-1 pb-1 text-xs font-medium text-muted-foreground">{some ? "Commands" : "Go to"}</h3>
              {commands.map((c, i) => (
                <button key={c.id} type="button" data-index={i} onMouseMove={() => setActive(i)} onClick={() => run(c)} className={cn("flex items-center gap-3 rounded-xl px-3 py-2 text-left text-sm", i === at && "bg-muted")}>
                  <Icon icon={c.icon} size={18} className="shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate font-medium">{c.label}</span>
                  {c.keys && <Keys keys={c.keys} />}
                </button>
              ))}
            </section>
          )}
          {!typed ? (
            some ? (
              commands.length ? null : <p className="px-3 py-8 text-center text-sm text-muted-foreground">Keep typing…</p>
            ) : recent.length ? (
              <section className="flex flex-col">
                <div className="flex items-center justify-between px-3 pt-1 pb-1">
                  <h3 className="text-xs font-medium text-muted-foreground">Recent</h3>
                  <button
                    type="button"
                    className="text-xs text-muted-foreground hover:text-foreground"
                    onClick={() => {
                      saveRecent([])
                      setVersion((v) => v + 1)
                    }}
                  >
                    Clear
                  </button>
                </div>
                {recent.map((r) => (
                  <button key={r} type="button" onClick={() => setText(r)} className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm hover:bg-muted">
                    <Icon icon={Clock01Icon} size={16} className="shrink-0 text-muted-foreground" />
                    <span className="truncate">{r}</span>
                  </button>
                ))}
              </section>
            ) : (
              commands.length ? null : <p className="px-3 py-8 text-center text-sm text-muted-foreground">Find a card, a note, or a project.</p>
            )
          ) : groups.length ? (
            <div className={cn("flex flex-col gap-2 transition-opacity", !fresh && "opacity-60")}>
              {groups.map(([label, list]) => (
                <section key={label} className="flex flex-col">
                  <h3 className="px-3 pt-1 pb-1 text-xs font-medium text-muted-foreground">{label}</h3>
                  {list.map((h) => {
                    const i = ++index
                    return <HitRow key={`${h.kind}${h.id}`} hit={h} index={i} active={i === at} onHover={() => setActive(i)} onChoose={() => choose(h)} />
                  })}
                </section>
              ))}
            </div>
          ) : fresh && !commands.length ? (
            <p className="px-3 py-8 text-center text-sm text-muted-foreground">Nothing found for “{text.trim()}”.</p>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  )
}

function HitRow({ hit, index, active, onHover, onChoose }: { hit: SearchHit; index: number; active: boolean; onHover: () => void; onChoose: () => void }) {
  const icon = hit.type === "project" ? Folder01Icon : hit.type === "card" ? InboxIcon : BubbleChatIcon
  const feedbackNote = hit.kind === "item" || hit.kind === "comment"
  const meta = [hit.kind === "project" ? null : hit.projectName, statusText(hit), hit.type === "project" ? null : ago(hit.updatedAt)].filter(Boolean)
  return (
    <button
      type="button"
      data-index={index}
      onMouseMove={onHover}
      onClick={onChoose}
      className={cn("flex items-start gap-3 rounded-xl px-3 py-2.5 text-left", active && "bg-muted")}
    >
      <Icon icon={icon} size={18} className="mt-0.5 shrink-0 text-muted-foreground" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="line-clamp-2 text-sm font-medium">
          {feedbackNote && <span className="font-normal text-muted-foreground">{KIND_LABEL[hit.kind]} </span>}
          <Marked text={hit.title} />
        </span>
        {hit.snippet && (
          <span className="line-clamp-2 text-[13px] leading-snug text-muted-foreground">
            <Marked text={hit.snippet} />
          </span>
        )}
        {meta.length > 0 && <span className="text-xs text-muted-foreground/80">{meta.join(" · ")}</span>}
      </span>
    </button>
  )
}
