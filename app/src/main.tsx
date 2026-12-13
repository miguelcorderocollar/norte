import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { BrowserRouter, Route, Routes } from "react-router"
import { QueryClient } from "@tanstack/react-query"
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client"

import "./index.css"
import { AppShell } from "@/components/app-shell"
import { SearchProvider } from "@/components/search"
import { ThemeProvider } from "@/components/theme-provider"
import { Toaster } from "@/components/ui/toast"
import { TooltipProvider } from "@/components/ui/tooltip"
import { registerServiceWorker } from "@/lib/push"
import { CardPage } from "@/pages/card"
import { FocusPage } from "@/pages/focus"
import { HomePage } from "@/pages/home"
import { SignInPage } from "@/pages/signin"
import {
  BrowseRoute,
  CallHistoryRoute,
  CallRoute,
  FeedbackRoute,
  prefetchRoutes,
  ProjectRoute,
  ProjectsRoute,
  SettingsRoute,
  StatsRoute,
  ThreadRoute,
} from "@/lib/lazy-routes"
import { ApiError, useMe } from "@/lib/api"
import { OFFLINE_GC_TIME, persistOptions, registerOfflineMutations } from "@/lib/offline"

/** Everything behind sign-in. Local dev stays open, so the API answers /me even when signed out. */
function Gate({ children }: { children: React.ReactNode }) {
  const me = useMe()
  if (me.isLoading) return null
  if (me.error instanceof ApiError && me.error.status === 401)
    return <SignInPage />
  return <>{children}</>
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 10_000, refetchOnWindowFocus: true, retry: 1, gcTime: OFFLINE_GC_TIME },
  },
})

registerOfflineMutations(queryClient)
registerServiceWorker()
prefetchRoutes()

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <PersistQueryClientProvider client={queryClient} persistOptions={persistOptions} onSuccess={() => queryClient.resumePausedMutations()}>
        <TooltipProvider>
          <Toaster>
            <BrowserRouter>
              <Gate>
                <SearchProvider>
                  <Routes>
                    <Route element={<AppShell />}>
                      <Route index element={<HomePage />} />
                      <Route path="focus" element={<FocusPage />} />
                      <Route path="call" element={<CallRoute />} />
                      <Route
                        path="call/history"
                        element={<CallHistoryRoute />}
                      />
                      <Route path="browse" element={<BrowseRoute />} />
                      <Route path="cards/:id" element={<CardPage />} />
                      <Route path="projects" element={<ProjectsRoute />} />
                      <Route path="projects/:id" element={<ProjectRoute />} />
                      <Route path="feedback" element={<FeedbackRoute />} />
                      <Route path="feedback/:id" element={<ThreadRoute />} />
                      <Route path="settings" element={<SettingsRoute />} />
                      <Route path="settings/stats" element={<StatsRoute />} />
                      <Route path="*" element={<HomePage />} />
                    </Route>
                  </Routes>
                </SearchProvider>
              </Gate>
            </BrowserRouter>
          </Toaster>
        </TooltipProvider>
      </PersistQueryClientProvider>
    </ThemeProvider>
  </StrictMode>
)
