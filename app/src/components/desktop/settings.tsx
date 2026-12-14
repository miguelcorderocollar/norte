import { Link, useLocation, useNavigate, useSearchParams } from "react-router"
import { Robot01Icon, ChartHistogramIcon, InboxIcon, Mic01Icon, Notification03Icon, UserCircleIcon } from "@hugeicons/core-free-icons"
import type { HugeiconsIconProps } from "@hugeicons/react"
import { cn } from "@/lib/utils"
import { SETTINGS_SECTIONS, SettingsPage, type SettingsSection } from "@/pages/settings"
import { StatsPage } from "@/pages/stats"
import { Icon } from "../icons"
import { useKeys } from "./keys"
import { ListPane, PaneTitle, rowClass, TwoPane } from "./panes"

const ICONS: Record<SettingsSection | "stats", HugeiconsIconProps["icon"]> = {
  notifications: Notification03Icon,
  cards: InboxIcon,
  voice: Mic01Icon,
  agents: Robot01Icon,
  account: UserCircleIcon,
  stats: ChartHistogramIcon,
}

/** Settings on a desktop: the groups on the left, one group on the right. Stats is one of them (`/settings/stats`). */
export function DesktopSettings() {
  const { pathname } = useLocation()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const stats = pathname.startsWith("/settings/stats")
  const section = (SETTINGS_SECTIONS.find((s) => s.id === params.get("section"))?.id ?? "notifications") as SettingsSection
  const rows = [...SETTINGS_SECTIONS.map((s) => ({ id: s.id as string, label: s.label as string, to: `/settings?section=${s.id}` })), { id: "stats", label: "Stats", to: "/settings/stats" }]
  const current = stats ? "stats" : section
  const label = rows.find((r) => r.id === current)!.label

  const move = (by: 1 | -1) => {
    const i = rows.findIndex((r) => r.id === current)
    const next = rows[Math.min(Math.max(i + by, 0), rows.length - 1)]
    if (next.id !== current) navigate(next.to, { replace: true })
  }
  useKeys({ j: () => move(1), ArrowDown: () => move(1), k: () => move(-1), ArrowUp: () => move(-1) })

  return (
    <TwoPane
      list={
        <ListPane label="Settings" header={<PaneTitle>Settings</PaneTitle>}>
          {rows.map((r) => {
            const selected = r.id === current
            return (
              <Link key={r.id} to={r.to} replace aria-current={selected ? "true" : undefined} className={cn(rowClass(selected), "min-h-12")}>
                <Icon icon={ICONS[r.id as keyof typeof ICONS]} size={18} className={cn("shrink-0", selected ? "text-accent-foreground" : "text-muted-foreground")} />
                <span className="truncate text-sm font-medium">{r.label}</span>
              </Link>
            )
          })}
        </ListPane>
      }
      detail={
        <section data-pane="detail" aria-label={label} className="min-w-0 flex-1 overflow-y-auto overscroll-contain">
          <div className={cn("mx-auto flex w-full flex-col gap-5 px-8 py-8", stats ? "max-w-5xl" : "max-w-2xl")}>
            <h2 className="text-2xl leading-tight font-extrabold tracking-tight">{label}</h2>
            {stats ? <StatsPage embedded /> : <SettingsPage section={section} />}
          </div>
        </section>
      }
    />
  )
}
