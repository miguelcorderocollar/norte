import { useEffect } from "react"
import { useLocation } from "react-router"
import { routePattern, track } from "./analytics"

/** One page view per route change. */
export function usePageViews() {
  const { pathname } = useLocation()
  useEffect(() => track("page_view", { route: routePattern(pathname) }), [pathname])
}
