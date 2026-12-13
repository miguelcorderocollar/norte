import { useState } from "react"
import { Link, NavLink, Outlet, useLocation, useSearchParams } from "react-router"
import { BubbleChatIcon, Folder01Icon, Home01Icon, InboxIcon, KeyboardIcon, PencilEdit02Icon, Search01Icon, Settings01Icon, Target02Icon } from "@hugeicons/core-free-icons"
import type { HugeiconsIconProps } from "@hugeicons/react"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Kbd } from "@/components/ui/kbd"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { useHome, useProjects } from "@/lib/api"
import { useQuickFeedback } from "@/lib/quick-feedback"
import { cn } from "@/lib/utils"
import { Feel } from "../feel"
import { Icon } from "../icons"
import { Logo, Mark } from "../logo"
import { MoveFeedback } from "../move-feedback"
import { OfflineChip } from "../offline-chip"
import { ProjectMark } from "../project-icon"
import { useSearchDialog } from "../search"
import { VoiceInput } from "../voice-input"
import { focusReply, ShortcutsOverlay, useKeys } from "./keys"

const NAV = [
  { to: "/", label: "Home", icon: Home01Icon, end: true },
  { to: "/focus", label: "Focus", icon: Target02Icon },
  { to: "/cards", label: "Cards", icon: InboxIcon },
  { to: "/notes", label: "Notes", icon: BubbleChatIcon },
]

/** Pages that fill the window with two panes. Everything else is one centred column. */
const TWO_PANE = /^\/(cards|notes)(\/|$)/

const ROW = "group/row relative flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 max-xl:justify-center max-xl:px-0"
const ROW_ON = "bg-accent font-semibold text-accent-foreground hover:bg-accent hover:text-accent-foreground"

/** In the icon rail (1024 to 1279px) a row is only its icon, so its name and key show in a tooltip. */
function Tip({ label, keys, children }: { label: string; keys?: string; children: React.ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent side="right" className={cn(!keys && "xl:hidden")}>
        {label}
        {keys && <Kbd>{keys}</Kbd>}
      </TooltipContent>
    </Tooltip>
  )
}

function RowIcon({ icon }: { icon: HugeiconsIconProps["icon"] }) {
  return <Icon icon={icon} size={18} className="shrink-0" />
}

/**
 * The desktop frame, from 1024px: a sidebar (an icon rail until 1280px, then names and the project list)
 * and the page. Same routes, same data hooks as the phone: only the layout is different.
 */
export function DesktopShell() {
  const { pathname } = useLocation()
  const [params] = useSearchParams()
  const home = useHome()
  const projects = useProjects()
  const search = useSearchDialog()
  const [keysOpen, setKeysOpen] = useState(false)
  const [noteOpen, setNoteOpen] = useState(false)
  const quick = useQuickFeedback()
  const notesDot = (home.data?.feedbackUnseenByMe ?? 0) > 0
  const onCards = pathname.startsWith("/cards")
  const project = onCards ? params.get("project") : null
  const twoPane = TWO_PANE.test(pathname)
  // In a thread, N goes to its composer. Anywhere else it opens a quick note that Norte files.
  const newNote = () => (pathname.startsWith("/notes") ? focusReply() : setNoteOpen(true))

  useKeys({ "?": () => setKeysOpen(true), n: newNote })

  return (
    <div className="flex h-svh overflow-hidden bg-background">
      <aside className="flex w-14 shrink-0 flex-col gap-0.5 border-r p-2 xl:w-56 xl:p-3" aria-label="Main">
        <Link to="/" aria-label="Norte home" className="mb-3 flex h-9 items-center rounded-lg px-2.5 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 max-xl:justify-center max-xl:px-0">
          <Logo className="hidden h-6 text-foreground xl:block" />
          <Mark className="size-6 xl:hidden" />
        </Link>

        <Tip label="Search" keys="/">
          <button type="button" onClick={search.open} className={cn(ROW, "mb-2 xl:border xl:bg-card")}>
            <RowIcon icon={Search01Icon} />
            <span className="max-xl:hidden">Search</span>
            <Kbd className="ml-auto max-xl:hidden">⌘K</Kbd>
          </button>
        </Tip>

        {NAV.map((n) => (
          <Tip key={n.to} label={n.label}>
            <NavLink to={n.to} end={n.end} className={({ isActive }) => cn(ROW, isActive && !(n.to === "/cards" && project) && ROW_ON)}>
              <RowIcon icon={n.icon} />
              <span className="max-xl:hidden">{n.label}</span>
              {n.to === "/notes" && notesDot && <span aria-label="New replies" className="ml-auto size-2 rounded-full bg-brand max-xl:absolute max-xl:top-1.5 max-xl:right-1.5" />}
            </NavLink>
          </Tip>
        ))}

        <div className="mt-4 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto [scrollbar-width:none]">
          <Tip label="Projects">
            <NavLink
              to="/projects"
              className={({ isActive }) =>
                cn("mb-0.5 flex h-7 items-center rounded-md px-2.5 text-xs font-semibold text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 max-xl:justify-center max-xl:px-0", isActive && "text-foreground")
              }
            >
              <span className="max-xl:hidden">Projects</span>
              <Icon icon={Folder01Icon} size={18} className="xl:hidden" />
            </NavLink>
          </Tip>
          {(projects.data ?? []).map((p) => {
            const on = project === p.id
            return (
              <Tip key={p.id} label={p.name}>
                {/* A project is a filter on Cards. Click it again to see every project. */}
                <Link to={on ? "/cards" : `/cards?project=${p.id}`} aria-current={on ? "true" : undefined} className={cn(ROW, on && ROW_ON)}>
                  <ProjectMark name={p.name} icon={p.icon} accent={p.accent} className="size-5 rounded-md text-[10px]" />
                  <span className="truncate max-xl:hidden">{p.name}</span>
                  {p.waiting > 0 && <span aria-label="Cards waiting" className="ml-auto size-1.5 shrink-0 rounded-full bg-muted-foreground/60 max-xl:hidden" />}
                </Link>
              </Tip>
            )
          })}
        </div>

        <Tip label="New note" keys="N">
          <button type="button" onClick={newNote} className={ROW}>
            <RowIcon icon={PencilEdit02Icon} />
            <span className="max-xl:hidden">New note</span>
          </button>
        </Tip>
        <Tip label="Keyboard" keys="?">
          <button type="button" onClick={() => setKeysOpen(true)} className={ROW}>
            <RowIcon icon={KeyboardIcon} />
            <span className="max-xl:hidden">Keyboard</span>
          </button>
        </Tip>
        <Tip label="Settings">
          <NavLink to="/settings" className={({ isActive }) => cn(ROW, isActive && ROW_ON)}>
            <RowIcon icon={Settings01Icon} />
            <span className="max-xl:hidden">Settings</span>
          </NavLink>
        </Tip>
      </aside>

      <main className={cn("min-w-0 flex-1", twoPane ? "overflow-hidden" : "overflow-y-auto")}>
        {twoPane ? (
          <Outlet />
        ) : (
          <div className="mx-auto w-full max-w-2xl px-8 pt-8 pb-12">
            <Outlet />
          </div>
        )}
      </main>

      <Feel />
      <MoveFeedback />
      <OfflineChip />
      <ShortcutsOverlay open={keysOpen} onOpenChange={setKeysOpen} />

      <Dialog open={noteOpen} onOpenChange={setNoteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Note</DialogTitle>
            <DialogDescription>Norte files it in the right project. You can move it after.</DialogDescription>
          </DialogHeader>
          <VoiceInput
            autoFocus
            rows={4}
            placeholder="What did you notice, like or want changed?"
            submitLabel="File it"
            onSubmit={(text, _via, v) => {
              setNoteOpen(false)
              quick(v ? { voice: v } : { text })
            }}
          />
        </DialogContent>
      </Dialog>
    </div>
  )
}
