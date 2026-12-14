import { NavLink, Outlet, useLocation } from "react-router"
import { Home01Icon, InboxIcon, BubbleChatIcon, Settings01Icon, Folder01Icon, Search01Icon } from "@hugeicons/core-free-icons"
import { cn } from "@/lib/utils"
import { useHome } from "@/lib/api"
import { Icon } from "./icons"
import { Logo } from "./logo"
import { Kbd } from "./ui/kbd"
import { useSearchDialog } from "./search"
import { usePageViews } from "@/lib/use-page-views"
import { Feel } from "./feel"
import { QuickFeedback } from "./quick-feedback"
import { MoveFeedback } from "./move-feedback"
import { OfflineChip } from "./offline-chip"
import { DesktopShell } from "./desktop/shell"
import { useIsDesktop } from "@/lib/use-desktop"
import { ScrollMemory } from "@/lib/scroll"

const NAV = [
  { to: "/", label: "Home", icon: Home01Icon, end: true },
  { to: "/cards", label: "Cards", icon: InboxIcon },
  { to: "/projects", label: "Projects", icon: Folder01Icon },
  { to: "/notes", label: "Notes", icon: BubbleChatIcon },
  { to: "/settings", label: "Settings", icon: Settings01Icon },
]

export function AppShell() {
  const { pathname } = useLocation()
  const home = useHome()
  const feedbackDot = (home.data?.feedbackUnseenByMe ?? 0) > 0
  const focus = pathname.startsWith("/focus") || pathname.startsWith("/call")
  const search = useSearchDialog()
  usePageViews()
  // From 1024px the desktop frame takes over (design/desktop/README.md). Below it, nothing changes.
  const desktop = useIsDesktop()
  if (desktop) return <DesktopShell />

  return (
    <div className="flex min-h-svh bg-background">
      {/* Desktop rail */}
      <aside className="sticky top-0 hidden h-svh w-56 shrink-0 flex-col gap-1 border-r p-3 md:flex">
        <NavLink to="/" className="mb-4 flex items-center gap-2 px-2 py-1.5">
          <Logo className="h-7 text-foreground" />
        </NavLink>
        <button
          type="button"
          onClick={search.open}
          className="mb-1 flex items-center gap-3 rounded-lg border bg-card px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <Icon icon={Search01Icon} size={18} />
          Search
          <Kbd className="ml-auto">/</Kbd>
        </button>
        {NAV.map((n) => (
          <NavLink
            key={n.to}
            to={n.to}
            end={n.end}
            className={({ isActive }) =>
              cn(
                "relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
                isActive && "bg-primary font-bold text-primary-foreground hover:bg-primary hover:text-primary-foreground",
              )
            }
          >
            <Icon icon={n.icon} size={18} />
            {n.label}
            {n.to === "/notes" && feedbackDot && <span className="ml-auto size-2 rounded-full bg-brand" />}
          </NavLink>
        ))}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Phone top bar: search is one tap away on every screen. */}
        <div data-app-bar className="sticky top-0 z-30 flex h-13 items-center justify-between bg-background px-5 md:hidden">
          <NavLink to="/" className="flex items-center gap-2" aria-label="Norte home">
            <Logo className="h-[26px] text-foreground" />
          </NavLink>
          <button type="button" onClick={search.open} aria-label="Search" className="-mr-2 flex size-10 items-center justify-center rounded-lg text-foreground active:bg-muted">
            <Icon icon={Search01Icon} size={22} />
          </button>
        </div>
        <main className={cn("mx-auto w-full max-w-2xl flex-1 px-5 pt-3 md:px-8 md:pt-8", focus ? "pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-12" : "pb-[calc(9rem+env(safe-area-inset-bottom))] md:pb-12")}>
          <Outlet />
        </main>
      </div>

      <ScrollMemory />
      <QuickFeedback aboveTabBar={!focus} />
      <Feel />
      <MoveFeedback />
      <OfflineChip />

      {/* Phone tab bar: icons only; the place you are sits in a wider pill (docs/brand.md). */}
      {!focus && (
        <nav className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t bg-background md:hidden" aria-label="Main">
          <div className="mx-auto flex max-w-md items-center justify-between px-4 pt-2">
            {NAV.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                end={n.end}
                aria-label={n.label}
                className={({ isActive }) =>
                  cn(
                    "relative flex h-11 w-12 items-center justify-center rounded-[10px] text-muted-foreground transition-[background-color,color] duration-150 ease-out active:bg-muted",
                    isActive && "w-[72px] bg-primary text-primary-foreground active:bg-primary",
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon icon={n.icon} size={24} strokeWidth={isActive ? 2 : 1.7} />
                    {n.to === "/notes" && feedbackDot && !isActive && <span className="absolute top-2 right-2.5 size-2 rounded-full bg-brand ring-2 ring-background" />}
                  </>
                )}
              </NavLink>
            ))}
          </div>
        </nav>
      )}
    </div>
  )
}

export function PageHeader({ title, description, action, className }: { title: string; description?: string; action?: React.ReactNode; className?: string }) {
  return (
    <header className={cn("mb-6 flex items-start justify-between gap-4", className)}>
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="text-[28px] leading-tight font-extrabold tracking-tight">{title}</h1>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {action}
    </header>
  )
}
