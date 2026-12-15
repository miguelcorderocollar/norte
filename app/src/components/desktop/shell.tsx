import { useEffect, useState } from "react"
import { RouteBoundary } from "../route-boundary"
import { Link, NavLink, Outlet, useLocation, useNavigate, useSearchParams } from "react-router"
import { BubbleChatIcon, Folder01Icon, Home01Icon, InboxIcon, KeyboardIcon, PencilEdit02Icon, Search01Icon, Settings01Icon, Target02Icon } from "@hugeicons/core-free-icons"
import type { HugeiconsIconProps } from "@hugeicons/react"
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
import { TypedNoteDialog } from "../quick-feedback"
import { useSearchDialog } from "../search"
import { onShellCommand } from "./commands"
import { projectHref } from "./project-scope"
import { focusReply, Keys, press, ShortcutsOverlay, useKeys } from "./keys"

const NAV = [
  { to: "/", label: "Home", icon: Home01Icon, end: true, keys: "G H" },
  { to: "/focus", label: "Focus", icon: Target02Icon, keys: "G F" },
  { to: "/cards", label: "Cards", icon: InboxIcon, keys: "G C" },
  { to: "/notes", label: "Notes", icon: BubbleChatIcon, keys: "G N" },
]

/** Pages that fill the window with two panes. Everything else is one centred column. */
const TWO_PANE = /^\/(cards|notes|projects|settings)(\/|$)/

const ROW = "group/row relative flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 max-xl:justify-center max-xl:px-0"
const ROW_ON = "bg-accent font-semibold text-accent-foreground hover:bg-accent hover:text-accent-foreground"

/** A row's name and key, on hover. In the icon rail (1024 to 1279px) the row is only its icon, so this is also its name. */
function Tip({ label, keys, children }: { label: string; keys?: string; children: React.ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent side="right" className={cn(!keys && "xl:hidden")}>
        {label}
        {keys && <Keys keys={keys} />}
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
  const navigate = useNavigate()
  const home = useHome()
  const projects = useProjects()
  const search = useSearchDialog()
  const [keysOpen, setKeysOpen] = useState(false)
  const [noteOpen, setNoteOpen] = useState(false)
  const quick = useQuickFeedback()
  const notesDot = (home.data?.feedbackUnseenByMe ?? 0) > 0
  const onCards = pathname.startsWith("/cards")
  const onNotes = pathname.startsWith("/notes")
  const project = onCards || onNotes ? params.get("project") : null
  const twoPane = TWO_PANE.test(pathname)
  const newNote = () => {
    if (project) press("project-note")
    else if (onNotes) focusReply()
    else setNoteOpen(true)
  }

  useKeys({
    "?": () => setKeysOpen(true),
    n: newNote,
    ...(project ? {
      h: () => { if (!onCards) navigate(projectHref("cards", project)) },
      l: () => { if (!onNotes) navigate(projectHref("notes", project)) },
    } : {}),
    // Go to: G, then the page's letter.
    "g h": () => navigate("/"),
    "g f": () => navigate("/focus"),
    "g c": () => navigate("/cards"),
    "g t": () => navigate("/cards?tab=tasks"),
    "g n": () => navigate("/notes"),
    "g p": () => navigate("/projects"),
    "g s": () => navigate("/settings"),
  })
  // The command palette asks; the shell does.
  // The voice note belongs to the quick note, which lives above this frame.
  useEffect(
    () =>
      onShellCommand((c) => {
        if (c === "new-note") {
          if (project) press("project-note")
          else setNoteOpen(true)
        }
        else if (c === "shortcuts") setKeysOpen(true)
      }),
    [project],
  )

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
          <Tip key={n.to} label={n.label} keys={n.keys}>
            <NavLink to={n.to} end={n.end} aria-current={project ? false : "page"} className={({ isActive }) => cn(ROW, isActive && !project && ROW_ON)}>
              <RowIcon icon={n.icon} />
              <span className="max-xl:hidden">{n.label}</span>
              {n.to === "/notes" && notesDot && <span aria-label="New replies" className="ml-auto size-2 rounded-full bg-brand max-xl:absolute max-xl:top-1.5 max-xl:right-1.5" />}
            </NavLink>
          </Tip>
        ))}

        <div className="mt-4 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto [scrollbar-width:none]">
          <Tip label="Projects" keys="G P">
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
                {/* Click the selected project again to return to the unscoped list. */}
                <Link to={on ? (onNotes ? "/notes" : "/cards") : projectHref("cards", p.id)} aria-current={on ? "true" : undefined} className={cn(ROW, on && ROW_ON)}>
                  <ProjectMark name={p.name} icon={p.icon} accent={p.accent} imageUrl={p.iconUrl} className="size-5 rounded-md text-[10px]" />
                  <span className="truncate max-xl:hidden">{p.name}</span>
                  {p.waiting > 0 && (
                    <span
                      aria-label={`${p.waiting} waiting`}
                      className={cn(
                        // The same small square as a key hint (Kbd) or an option number.
                        // Overpass digits sit a little high, so pt-px (and pt-0.5 on the small one) centres them.
                        "ml-auto inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-md px-1 pt-px text-xs font-medium tabular-nums",
                        // Icon-only sidebar: a corner badge cut out of the icon by a ring in the row's colour.
                        "max-xl:absolute max-xl:top-0.5 max-xl:right-0.5 max-xl:ml-0 max-xl:h-4 max-xl:min-w-4 max-xl:rounded-[5px] max-xl:px-0.5 max-xl:pt-0.5 max-xl:text-[10px] max-xl:ring-2",
                        on
                          ? "bg-background text-foreground max-xl:ring-accent"
                          : "bg-muted text-muted-foreground max-xl:ring-background group-hover/row:bg-background group-hover/row:max-xl:ring-muted",
                      )}
                    >
                      {p.waiting > 99 ? "99+" : p.waiting}
                    </span>
                  )}
                </Link>
              </Tip>
            )
          })}
        </div>

        <Tip label={project ? "New project note" : "New note"} keys="N">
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
        <Tip label="Settings" keys="G S">
          <NavLink to="/settings" className={({ isActive }) => cn(ROW, isActive && ROW_ON)}>
            <RowIcon icon={Settings01Icon} />
            <span className="max-xl:hidden">Settings</span>
          </NavLink>
        </Tip>
      </aside>

      <main className={cn("min-w-0 flex-1", twoPane ? "overflow-hidden" : "overflow-y-auto")}>
        <RouteBoundary>
          {twoPane ? (
            <Outlet />
          ) : (
            <div className={cn("mx-auto w-full px-8 pt-6 pb-12", pathname === "/" ? "max-w-5xl" : "max-w-2xl")}>
              <Outlet />
            </div>
          )}
        </RouteBoundary>
      </main>

      <Feel />
      <MoveFeedback />
      <OfflineChip />
      <ShortcutsOverlay open={keysOpen} onOpenChange={setKeysOpen} />

      {/* The same typed quick note as the phone's pencil button. The mic floats bottom right (QuickFeedback, in AppShell). */}
      <TypedNoteDialog open={noteOpen} onOpenChange={setNoteOpen} onSend={quick} />
    </div>
  )
}
