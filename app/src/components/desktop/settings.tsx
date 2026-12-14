import { Fragment } from "react"
import { Link, Navigate, useNavigate, useParams, useSearchParams } from "react-router"
import { CompassIcon } from "@hugeicons/core-free-icons"
import { cn } from "@/lib/utils"
import { openWelcome } from "@/lib/welcome"
import { ADMIN_SECTIONS, SettingsPage, settingsSection, useSettingsSections } from "@/pages/settings"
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
  const current = found?.id ?? "profile"
  const section = settingsSection(current)!
  const stats = current === "stats"
  const firstAdmin = sections.find((r) => ADMIN_SECTIONS.includes(r.id))?.id

  const move = (by: 1 | -1) => {
    const i = sections.findIndex((r) => r.id === current)
    const next = sections[Math.min(Math.max(i + by, 0), sections.length - 1)]
    if (next.id !== current) navigate(`/settings/${next.id}`, { replace: true })
  }
  useKeys({ j: () => move(1), ArrowDown: () => move(1), k: () => move(-1), ArrowUp: () => move(-1) })

  if (id && !found) return <Navigate to="/settings" replace />
  if (id && found && found.id !== id) return <Navigate to={`/settings/${found.id}`} replace />
  if (!id && legacy) return <Navigate to={`/settings/${legacy.id}`} replace />

  // Opens the welcome tour again (#200). It sits with the person's own settings, above the admin's.
  const tour = (
    <button type="button" onClick={openWelcome} className={cn(rowClass(false), "min-h-12")}>
      <Icon icon={CompassIcon} size={18} className="shrink-0 text-muted-foreground" />
      <span className="truncate text-sm font-medium">Welcome tour</span>
    </button>
  )

  return (
    <TwoPane
      list={
        <ListPane label="Settings" header={<PaneTitle>Settings</PaneTitle>}>
          {sections.map((r) => {
            const selected = r.id === current
            return (
              <Fragment key={r.id}>
                {r.id === firstAdmin && tour}
                {r.id === firstAdmin && <h3 className="mt-3 px-3 pb-1 text-xs font-semibold text-muted-foreground">Admin</h3>}
                <Link to={`/settings/${r.id}`} replace aria-current={selected ? "true" : undefined} className={cn(rowClass(selected), "min-h-12")}>
                  <Icon icon={r.icon} size={18} className={cn("shrink-0", selected ? "text-accent-foreground" : "text-muted-foreground")} />
                  <span className="truncate text-sm font-medium">{r.label}</span>
                </Link>
              </Fragment>
            )
          })}
          {!firstAdmin && tour}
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
