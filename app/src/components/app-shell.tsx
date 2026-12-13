import { NavLink, Outlet, useLocation } from "react-router"
import { Home01Icon, InboxIcon, BubbleChatIcon, Settings01Icon, Folder01Icon } from "@hugeicons/core-free-icons"
import { cn } from "@/lib/utils"
import { useHome } from "@/lib/api"
import { Compass, Icon } from "./icons"

const NAV = [
  { to: "/", label: "Home", icon: Home01Icon, end: true },
  { to: "/browse", label: "Browse", icon: InboxIcon },
  { to: "/projects", label: "Projects", icon: Folder01Icon },
  { to: "/feedback", label: "Feedback", icon: BubbleChatIcon },
  { to: "/settings", label: "Settings", icon: Settings01Icon },
]

export function AppShell() {
  const { pathname } = useLocation()
  const home = useHome()
  const feedbackDot = (home.data?.feedbackUnseenByMe ?? 0) > 0
  const focus = pathname.startsWith("/focus") || pathname.startsWith("/call")

  return (
    <div className="flex min-h-svh bg-background">
      {/* Desktop rail */}
      <aside className="sticky top-0 hidden h-svh w-56 shrink-0 flex-col gap-1 border-r p-3 md:flex">
        <NavLink to="/" className="mb-4 flex items-center gap-2 px-2 py-1.5">
          <Compass className="size-7" />
          <span className="text-lg font-semibold tracking-tight">Norte</span>
        </NavLink>
        {NAV.map((n) => (
          <NavLink
            key={n.to}
            to={n.to}
            end={n.end}
            className={({ isActive }) =>
              cn(
                "relative flex items-center gap-3 rounded-xl px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
                isActive && "bg-muted font-medium text-foreground",
              )
            }
          >
            <Icon icon={n.icon} size={18} />
            {n.label}
            {n.to === "/feedback" && feedbackDot && <span className="ml-auto size-2 rounded-full bg-brand" />}
          </NavLink>
        ))}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <main className={cn("mx-auto w-full max-w-2xl flex-1 px-4 pt-4 md:px-8 md:pt-8", focus ? "pb-8" : "pb-28 md:pb-12")}>
          <Outlet />
        </main>
      </div>

      {/* Phone tab bar */}
      {!focus && (
        <nav className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t bg-background/90 backdrop-blur md:hidden">
          <div className="mx-auto flex max-w-md justify-around px-2 pt-1.5">
            {NAV.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                end={n.end}
                className={({ isActive }) =>
                  cn(
                    "relative flex min-w-14 flex-col items-center gap-0.5 rounded-xl px-2 py-1 text-[11px] text-muted-foreground",
                    isActive && "text-foreground",
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon icon={n.icon} size={22} strokeWidth={isActive ? 2.2 : 1.7} />
                    {n.label}
                    {n.to === "/feedback" && feedbackDot && <span className="absolute top-0.5 right-3 size-2 rounded-full bg-brand" />}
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

export function PageHeader({ title, description, action }: { title: string; description?: string; action?: React.ReactNode }) {
  return (
    <header className="mb-6 flex items-start justify-between gap-4">
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex items-center gap-2 md:hidden">
          <Compass className="size-5" />
        </div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {action}
    </header>
  )
}
