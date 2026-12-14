import { lazy, Suspense } from "react"
import { useParams } from "react-router"
import { CardsRoute, NotesRoute, ProjectRoute, ProjectsRoute, SettingsRoute, StatsRoute, ThreadRoute } from "@/lib/lazy-routes"
import { useIsDesktop } from "@/lib/use-desktop"
import { CardPage } from "@/pages/card"

// The two-pane screens load only on a desktop-sized window, so the phone's bundle stays as it was.
const loaders = {
  cards: () => import("./cards"),
  notes: () => import("./notes"),
  projects: () => import("./projects"),
  settings: () => import("./settings"),
}
const DesktopCards = lazy(async () => ({ default: (await loaders.cards()).DesktopCards }))
const DesktopNotes = lazy(async () => ({ default: (await loaders.notes()).DesktopNotes }))
const DesktopProjects = lazy(async () => ({ default: (await loaders.projects()).DesktopProjects }))
const DesktopSettings = lazy(async () => ({ default: (await loaders.settings()).DesktopSettings }))

/** Warm the desktop screens once the first one is idle. */
export function prefetchDesktop() {
  const run = () => Object.values(loaders).forEach((load) => void load())
  if ("requestIdleCallback" in window) window.requestIdleCallback(run)
  else setTimeout(run, 2000)
}

/** `/cards` and `/cards/:id`. Phone: the list, or one card. Desktop: both, side by side. */
export function CardsScreen() {
  const desktop = useIsDesktop()
  const { id } = useParams()
  if (!desktop) return id ? <CardPage /> : <CardsRoute />
  return (
    <Suspense fallback={null}>
      <DesktopCards />
    </Suspense>
  )
}

/** `/notes` and `/notes/:id`. Phone: the threads, or one thread. Desktop: both, side by side. */
export function NotesScreen() {
  const desktop = useIsDesktop()
  const { id } = useParams()
  if (!desktop) return id ? <ThreadRoute /> : <NotesRoute />
  return (
    <Suspense fallback={null}>
      <DesktopNotes />
    </Suspense>
  )
}

/** `/projects` and `/projects/:id`. Phone: the list, or one project. Desktop: both, side by side. */
export function ProjectsScreen() {
  const desktop = useIsDesktop()
  const { id } = useParams()
  if (!desktop) return id ? <ProjectRoute /> : <ProjectsRoute />
  return (
    <Suspense fallback={null}>
      <DesktopProjects />
    </Suspense>
  )
}

/** `/settings` and `/settings/stats`. Phone: one long page, and Stats on its own. Desktop: groups on the left, one on the right. */
export function SettingsScreen({ stats }: { stats?: boolean }) {
  const desktop = useIsDesktop()
  if (!desktop) return stats ? <StatsRoute /> : <SettingsRoute />
  return (
    <Suspense fallback={null}>
      <DesktopSettings />
    </Suspense>
  )
}
