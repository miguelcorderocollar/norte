import { lazy, Suspense, type ComponentType } from "react"

// Heavier routes load on demand. Home, focus and cards stay in the main chunk
// because they are what opens first and what you move between most.
const loaders = {
  call: () => import("@/pages/call"),
  callHistory: () => import("@/pages/call-history"),
  browse: () => import("@/pages/browse"),
  projects: () => import("@/pages/projects"),
  feedback: () => import("@/pages/feedback"),
  settings: () => import("@/pages/settings"),
  stats: () => import("@/pages/stats"),
}

function route<T extends Record<string, unknown>>(
  load: () => Promise<T>,
  name: keyof T
) {
  const Page = lazy(async () => ({
    default: (await load())[name] as ComponentType,
  }))
  // No fallback: the shell stays put and the page appears as soon as it lands.
  return (
    <Suspense fallback={null}>
      <Page />
    </Suspense>
  )
}

export const CallRoute = () => route(loaders.call, "CallPage")
export const CallHistoryRoute = () =>
  route(loaders.callHistory, "CallHistoryPage")
export const BrowseRoute = () => route(loaders.browse, "BrowsePage")
export const ProjectsRoute = () => route(loaders.projects, "ProjectsPage")
export const ProjectRoute = () => route(loaders.projects, "ProjectPage")
export const FeedbackRoute = () => route(loaders.feedback, "FeedbackPage")
export const ThreadRoute = () => route(loaders.feedback, "ThreadPage")
export const SettingsRoute = () => route(loaders.settings, "SettingsPage")
export const StatsRoute = () => route(loaders.stats, "StatsPage")

/** Warm the other routes once the first screen is idle, so taps feel instant. */
export function prefetchRoutes() {
  const run = () => Object.values(loaders).forEach((load) => void load())
  if ("requestIdleCallback" in window) window.requestIdleCallback(run)
  else setTimeout(run, 2000)
}
