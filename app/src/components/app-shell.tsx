import { useState } from "react"
import { Link, NavLink, Outlet, useLocation } from "react-router"
import { ArrowLeft01Icon, Home01Icon, InboxIcon, BubbleChatIcon, Settings01Icon, Folder01Icon, Search01Icon } from "@hugeicons/core-free-icons"
import { cn } from "@/lib/utils"
import { useHome } from "@/lib/api"
import { Icon } from "./icons"
import { createPortal } from "react-dom"
import { Logo, Mark } from "./logo"
import { BarSlot, useBarSlot } from "./bar-title"
import { Button } from "./ui/button"
import { Kbd } from "./ui/kbd"
import { useSearchDialog } from "./search"
import { usePageViews } from "@/lib/use-page-views"
import { Feel } from "./feel"
import { QuickFeedback } from "./quick-feedback"
import { Welcome } from "./welcome"
import { MoveFeedback } from "./move-feedback"
import { OfflineChip } from "./offline-chip"
import { DesktopShell } from "./desktop/shell"
import { useIsDesktop, useIsPhone } from "@/lib/use-desktop"
import { ScrollMemory } from "@/lib/scroll"
import { RouteBoundary } from "./route-boundary"
import { prefetchRoutes } from "@/lib/lazy-routes"
import { lastInputWasKey } from "@/lib/motion"

const NAV = [
  { to: "/", label: "Home", icon: Home01Icon, end: true },
  { to: "/cards", label: "Cards", icon: InboxIcon },
  { to: "/projects", label: "Projects", icon: Folder01Icon },
  { to: "/notes", label: "Notes", icon: BubbleChatIcon },
  { to: "/settings", label: "Settings", icon: Settings01Icon },
]

/**
 * The frame around every page: the phone layout below 1024px, the desktop one from there (design/desktop/README.md).
 * The quick note sits above that switch, so a recording carries on when the window is resized across it.
 * It comes first so the tab bar and the chips still paint over it, as they did when it lived inside the phone frame.
 */
export function AppShell() {
  const { pathname } = useLocation()
  const focus = pathname.startsWith("/focus") || pathname.startsWith("/call")
  usePageViews()
  const desktop = useIsDesktop()
  return (
    <>
      <QuickFeedback aboveTabBar={!focus} desktop={desktop} />
      <Welcome />
      {desktop ? <DesktopShell /> : <PhoneShell focus={focus} />}
    </>
  )
}

function PhoneShell({ focus }: { focus: boolean }) {
  const home = useHome()
  const feedbackDot = (home.data?.feedbackUnseenByMe ?? 0) > 0
  const search = useSearchDialog()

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
        {/* Phone top bar: the logo, the page's heading (PageHeader puts it here) and search, one tap away on every screen. */}
        <div data-app-bar className="group/bar sticky top-0 z-30 flex h-13 items-center gap-2.5 bg-background px-5 md:hidden">
          <NavLink to="/" className="flex shrink-0 items-center" aria-label="Norte home">
            {/* With a heading beside it the mark alone is enough; Home, which has none, keeps the wordmark. */}
            <Logo className="h-[26px] text-foreground group-has-[[data-bar-title]]/bar:hidden" />
            <Mark className="hidden size-[26px] group-has-[[data-bar-title]]/bar:block" />
          </NavLink>
          <BarSlot />
          <button type="button" onClick={search.open} aria-label="Search" className="-mr-2 flex size-10 shrink-0 items-center justify-center rounded-lg text-foreground active:bg-muted">
            <Icon icon={Search01Icon} size={22} />
          </button>
        </div>
        <main className={cn("mx-auto w-full max-w-2xl flex-1 px-5 pt-1 md:px-8 md:pt-6", focus ? "pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-12" : "pb-[calc(9rem+env(safe-area-inset-bottom))] md:pb-12")}>
          <RouteBoundary>
            <Outlet />
          </RouteBoundary>
        </main>
      </div>

      <ScrollMemory />
      <Feel />
      <MoveFeedback />
      <OfflineChip />

      {!focus && <TabBar notesDot={feedbackDot} />}
    </div>
  )
}

/**
 * A page's top: the way back (if any) sitting right on the title, one quiet line, and one action.
 * It adds no space under itself: the page's own gap is the only space between the title and the content.
 * `children`: small facts that belong to the title (counts, a link), kept tight under it.
 *
 * On a phone the title, the way back and the action go into the top bar, next to the logo, and the page
 * keeps only the quiet line and the small facts. A page with neither starts straight at its content.
 */
export function PageHeader({
  title,
  description,
  action,
  back,
  children,
  className,
}: {
  title: string
  description?: string
  action?: React.ReactNode
  /** `desktop: false` hides it from 1024px, where the list beside the page is the way back. */
  back?: { to: string; label: string; desktop?: boolean }
  children?: React.ReactNode
  className?: string
}) {
  const phone = useIsPhone()
  const slot = useBarSlot()

  if (phone) {
    return (
      <>
        {slot &&
          createPortal(
            <>
              {back && (
                <Button variant="ghost" size="icon" className="-mx-1.5 shrink-0" nativeButton={false} aria-label={`Back to ${back.label}`} render={<Link to={back.to} />}>
                  <Icon icon={ArrowLeft01Icon} size={22} />
                </Button>
              )}
              <h1 data-bar-title className="min-w-0 flex-1 truncate text-xl leading-none font-extrabold tracking-tight">
                {title}
              </h1>
              {action && <div className="flex shrink-0 items-center">{action}</div>}
            </>,
            slot,
          )}
        {(description || children) && (
          <header className={cn("flex flex-col gap-1", className)}>
            {description && <p className="text-sm text-muted-foreground">{description}</p>}
            {children}
          </header>
        )}
      </>
    )
  }

  return (
    <header className={cn("flex flex-col", className)}>
      {back && (
        <Button variant="ghost" size="sm" className={cn("-ml-2 self-start", back.desktop === false && "lg:hidden")} nativeButton={false} render={<Link to={back.to} />}>
          <Icon icon={ArrowLeft01Icon} data-icon="inline-start" />
          {back.label}
        </Button>
      )}
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-[28px] leading-tight font-extrabold tracking-tight">{title}</h1>
          {description && <p className="text-sm text-muted-foreground">{description}</p>}
          {children}
        </div>
        {action}
      </div>
    </header>
  )
}

/** Which tab holds this path: Home only for "/", the others for their whole section. -1 when none does. */
function tabIndex(pathname: string) {
  return NAV.findIndex((n) => (n.end ? pathname === n.to : pathname === n.to || pathname.startsWith(n.to + "/")))
}

/**
 * Phone tab bar: icons only; the place you are sits in a wider pill (docs/brand.md).
 * Five equal slots, so no icon moves when the tab changes. One pill sits behind them and slides to the active
 * slot with a transform (#203). The page changes at once; the pill only catches up.
 */
function TabBar({ notesDot }: { notesDot: boolean }) {
  const { pathname } = useLocation()
  const index = tabIndex(pathname)
  // `at` is where the pill is (it stays put while no tab is active). `moved` is true once a tap changed the tab:
  // nothing animates on first paint, and a tab changed from the keyboard jumps (docs/brand.md "Keys don't animate").
  const [pill, setPill] = useState({ at: Math.max(index, 0), moved: false })
  if (index >= 0 && index !== pill.at) setPill({ at: index, moved: !lastInputWasKey() })

  return (
    <nav onPointerDown={prefetchRoutes} className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t bg-background md:hidden" aria-label="Main">
      <div className="relative mx-auto flex max-w-md px-4 pt-2">
        <div className="pointer-events-none absolute inset-x-4 top-2 h-11" aria-hidden>
          <div
            data-tab-pill
            className={cn(
              "flex h-full w-1/5 justify-center transition-opacity duration-150 ease-out",
              pill.moved && "motion-safe:transition-[translate,opacity] motion-safe:duration-[280ms] motion-safe:ease-spring",
              index < 0 && "opacity-0",
            )}
            style={{ translate: `${pill.at * 100}%` }}
          >
            <div className="h-full w-[72px] max-w-full rounded-[10px] bg-primary" />
          </div>
        </div>
        {NAV.map((n, i) => {
          const active = i === index
          return (
            <NavLink key={n.to} to={n.to} end={n.end} aria-label={n.label} className="group relative flex h-11 flex-1 justify-center">
              <span
                className={cn(
                  "relative flex h-11 w-12 items-center justify-center rounded-[10px] text-muted-foreground transition-[background-color,color] duration-150 ease-out",
                  // The new icon turns to the pill's text colour as the pill lands, not before.
                  active ? cn("text-primary-foreground", pill.moved && "motion-safe:delay-75") : "group-active:bg-muted",
                )}
              >
                <span className={cn("flex", active && pill.moved && "motion-safe:animate-tab-pop")}>
                  <Icon icon={n.icon} size={24} strokeWidth={active ? 2 : 1.7} />
                </span>
                {n.to === "/notes" && notesDot && !active && <span className="absolute top-2 right-2.5 size-2 rounded-full bg-brand ring-2 ring-background" />}
              </span>
            </NavLink>
          )
        })}
      </div>
    </nav>
  )
}
