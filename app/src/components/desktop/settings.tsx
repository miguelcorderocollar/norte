import { Link, Navigate, useNavigate, useParams, useSearchParams } from "react-router"
import { cn } from "@/lib/utils"
import { SettingsPage, settingsSection, useSettingsSections } from "@/pages/settings"
import { Icon } from "../icons"
import { useKeys } from "./keys"
import { ListPane, PaneTitle, rowClass, TwoPane } from "./panes"

/** Settings on a desktop: the sections on the left, one on the right. The same sections and addresses (`/settings/<section>`) as the phone. */
export function DesktopSettings() {
  const { section: id } = useParams()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const sections = useSettingsSections()
  // Older links used `/settings?section=voice`.
  const legacy = settingsSection(params.get("section") ?? undefined)
  const found = settingsSection(id)
  const current = found?.id ?? "notifications"
  const section = settingsSection(current)!
  const stats = current === "stats"

  const move = (by: 1 | -1) => {
    const i = sections.findIndex((r) => r.id === current)
    const next = sections[Math.min(Math.max(i + by, 0), sections.length - 1)]
    if (next.id !== current) navigate(`/settings/${next.id}`, { replace: true })
  }
  useKeys({ j: () => move(1), ArrowDown: () => move(1), k: () => move(-1), ArrowUp: () => move(-1) })

  if (id && !found) return <Navigate to="/settings" replace />
  if (!id && legacy) return <Navigate to={`/settings/${legacy.id}`} replace />

  return (
    <TwoPane
      list={
        <ListPane label="Settings" header={<PaneTitle>Settings</PaneTitle>}>
          {sections.map((r) => {
            const selected = r.id === current
            return (
              <Link key={r.id} to={`/settings/${r.id}`} replace aria-current={selected ? "true" : undefined} className={cn(rowClass(selected), "min-h-12")}>
                <Icon icon={r.icon} size={18} className={cn("shrink-0", selected ? "text-accent-foreground" : "text-muted-foreground")} />
                <span className="truncate text-sm font-medium">{r.label}</span>
              </Link>
            )
          })}
        </ListPane>
      }
      detail={
        <section data-pane="detail" aria-label={section.label} className="min-w-0 flex-1 overflow-y-auto overscroll-contain">
          <div className={cn("mx-auto flex w-full flex-col gap-4 px-8 py-6", stats ? "max-w-5xl" : "max-w-2xl")}>
            <h2 className="text-2xl leading-tight font-extrabold tracking-tight">{section.label}</h2>
            <SettingsPage section={current} />
          </div>
        </section>
      }
    />
  )
}
