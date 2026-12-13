import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { BrowserRouter, Route, Routes } from "react-router"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"

import "./index.css"
import { AppShell } from "@/components/app-shell"
import { SearchProvider } from "@/components/search"
import { ThemeProvider } from "@/components/theme-provider"
import { Toaster } from "@/components/ui/toast"
import { TooltipProvider } from "@/components/ui/tooltip"
import { registerServiceWorker } from "@/lib/push"
import { BrowsePage } from "@/pages/browse"
import { CallPage } from "@/pages/call"
import { CallHistoryPage } from "@/pages/call-history"
import { CardPage } from "@/pages/card"
import { FeedbackPage, ThreadPage } from "@/pages/feedback"
import { FocusPage } from "@/pages/focus"
import { HomePage } from "@/pages/home"
import { ProjectPage, ProjectsPage } from "@/pages/projects"
import { SettingsPage } from "@/pages/settings"
import { SignInPage } from "@/pages/signin"
import { ApiError, useMe } from "@/lib/api"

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
    queries: { staleTime: 10_000, refetchOnWindowFocus: true, retry: 1 },
  },
})

registerServiceWorker()

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <Toaster>
            <BrowserRouter>
              <Gate>
                <SearchProvider>
                  <Routes>
                    <Route element={<AppShell />}>
                      <Route index element={<HomePage />} />
                      <Route path="focus" element={<FocusPage />} />
                      <Route path="call" element={<CallPage />} />
                      <Route path="call/history" element={<CallHistoryPage />} />
                      <Route path="browse" element={<BrowsePage />} />
                      <Route path="cards/:id" element={<CardPage />} />
                      <Route path="projects" element={<ProjectsPage />} />
                      <Route path="projects/:id" element={<ProjectPage />} />
                      <Route path="feedback" element={<FeedbackPage />} />
                      <Route path="feedback/:id" element={<ThreadPage />} />
                      <Route path="settings" element={<SettingsPage />} />
                      <Route path="*" element={<HomePage />} />
                    </Route>
                  </Routes>
                </SearchProvider>
              </Gate>
            </BrowserRouter>
          </Toaster>
        </TooltipProvider>
      </QueryClientProvider>
    </ThemeProvider>
  </StrictMode>
)
