import { lazy, Suspense, type ComponentType } from "react"

// Heavier routes load on demand. Home, focus and cards stay in the main chunk
// because they are what opens first and what you move between most.
const loaders = {
  call: () => import("@/pages/call"),
  callHistory: () => import("@/pages/call-history"),
  cards: () => import("@/pages/browse"),
  projects: () => import("@/pages/projects"),
  notes: () => import("@/pages/feedback"),
  settings: () => import("@/pages/settings"),
  stats: () => import("@/pages/stats"),
}

/**
 * One lazy component per page, made once. Making it inside a render gave every render a new component type:
 * the page remounted (and blanked) on each URL change, so filters never showed and going back flashed empty.
 */
function route<T extends Record<string, unknown>>(load: () => Promise<T>, name: keyof T) {
  const Page = lazy(async () => ({
    default: (await load())[name] as ComponentType,
  }))
  // No fallback: the shell stays put and the page appears as soon as it lands.
  return function LazyRoute() {
    return (
      <Suspense fallback={null}>
        <Page />
      </Suspense>
    )
  }
}

export const CallRoute = route(loaders.call, "CallPage")
export const CallHistoryRoute = route(loaders.callHistory, "CallHistoryPage")
export const CardsRoute = route(loaders.cards, "CardsPage")
export const ProjectsRoute = route(loaders.projects, "ProjectsPage")
export const ProjectRoute = route(loaders.projects, "ProjectPage")
export const NotesRoute = route(loaders.notes, "NotesPage")
export const ThreadRoute = route(loaders.notes, "ThreadPage")
export const SettingsRoute = route(loaders.settings, "SettingsPage")
export const StatsRoute = route(loaders.stats, "StatsPage")

/** Warm the other routes once the first screen is idle, so taps feel instant. */
export function prefetchRoutes() {
  const run = () => Object.values(loaders).forEach((load) => void load())
  if ("requestIdleCallback" in window) window.requestIdleCallback(run)
  else setTimeout(run, 2000)
}
