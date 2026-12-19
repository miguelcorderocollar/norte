import { lazy, StrictMode, Suspense, useEffect } from "react"
import type { Root } from "react-dom/client"
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate, useParams } from "react-router"
import { QueryClient } from "@tanstack/react-query"
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client"

import { AppShell } from "@/components/app-shell"
import { SearchProvider } from "@/components/search"
import { ThemeProvider } from "@/components/theme-provider"
import { Toaster } from "@/components/ui/toast"
import { TooltipProvider } from "@/components/ui/tooltip"
import { registerServiceWorker } from "@/lib/push"
import { CardsScreen, NotesScreen, prefetchDesktop, ProjectsScreen, SettingsScreen } from "@/components/desktop/routes"
import { pruneDrafts, setDraftOwner } from "@/lib/saved-drafts"
import { DESKTOP_QUERY } from "@/lib/use-desktop"
import { FocusPage } from "@/pages/focus"
import { HomePage } from "@/pages/home"
import { SharePage } from "@/pages/share"
import { OAuthConsentPage } from "@/pages/oauth-consent"
import { SignInPage } from "@/pages/signin"
import {
  CallHistoryRoute,
  CallRoute,
  prefetchRoutes,
} from "@/lib/lazy-routes"
import { ApiError, useMe } from "@/lib/api"
import { afterSignIn, oauthQuery } from "@/lib/auth"
import { devSignedOut, entryFor, isStandalone, rememberSignedIn, SIGNIN_PATH } from "@/lib/entry"
import { OFFLINE_GC_TIME, persistOptions, registerOfflineMutations } from "@/lib/offline"

// The promo page is its own chunk: the app doesn't carry it, and a signed-out visitor loads it without the app.
const PromoPage = lazy(() => import("@/pages/promo").then((m) => ({ default: m.PromoPage })))
const PrivacyPage = lazy(() => import("@/pages/privacy").then((m) => ({ default: m.PrivacyPage })))

/** /signin when already signed in: carry on to the app, or back to the app that asked to connect. */
function AlreadySignedIn() {
  const connecting = oauthQuery() !== null
  useEffect(() => {
    if (connecting) window.location.replace(afterSignIn())
  }, [connecting])
  return connecting ? null : <Navigate to="/" replace />
}

/**
 * Everything behind sign-in, and what a signed-out visitor gets instead (docs/promo-page.md):
 * the promo page on `/`, sign-in everywhere else, so a deep link comes back to itself.
 * Local dev stays open, so the API answers /me even when signed out (`?signed-out` fakes it).
 */
function Gate({ children }: { children: React.ReactNode }) {
  const me = useMe()
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  // The dev switch also wins over a `me` kept from a moment ago.
  const signedOut = devSignedOut() || (me.error instanceof ApiError && me.error.status === 401)
  const signedIn = !!me.data && !signedOut
  // Saved drafts belong to one person: another account on this browser starts clean. Set while rendering, before any form reads its draft.
  if (signedIn) setDraftOwner(me.data?.user?.email ?? null)
  useEffect(() => {
    if (signedIn || signedOut) rememberSignedIn(signedIn)
  }, [signedIn, signedOut])
  if (me.isLoading && !signedOut) return null
  const entry = entryFor({ pathname, search, signedIn: !signedOut, standalone: isStandalone() })
  if (entry === "promo")
    return (
      <Suspense fallback={null}>
        <PromoPage signedIn={!signedOut} go={navigate} />
      </Suspense>
    )
  if (entry === "privacy")
    return (
      <Suspense fallback={null}>
        <PrivacyPage signedIn={!signedOut} go={navigate} />
      </Suspense>
    )
  if (entry === "signin") return <SignInPage />
  if (pathname === SIGNIN_PATH) return <AlreadySignedIn />
  return <>{children}</>
}

/** Old addresses (/browse, /feedback) keep working for installed apps and saved links: query and #hash carry over. */
function Redirect({ to, withId }: { to: string; withId?: boolean }) {
  const { search, hash } = useLocation()
  const { id } = useParams()
  return <Navigate to={`${to}${withId && id ? `/${id}` : ""}${search}${hash}`} replace />
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 10_000, refetchOnWindowFocus: true, retry: 1, gcTime: OFFLINE_GC_TIME },
  },
})

let started = false

/** Put the app in the page. Loading this file does nothing by itself, so the promo page can fetch it ahead of time. */
export function mount(root: Root) {
  pruneDrafts()
  if (!started) {
    started = true
    registerOfflineMutations(queryClient)
    registerServiceWorker()
    prefetchRoutes()
    if (window.matchMedia(DESKTOP_QUERY).matches) prefetchDesktop()
  }
  root.render(
    <StrictMode>
      <ThemeProvider>
        <PersistQueryClientProvider client={queryClient} persistOptions={persistOptions} onSuccess={() => queryClient.resumePausedMutations()}>
          <TooltipProvider>
            <Toaster>
              <BrowserRouter>
                <Gate>
                  <SearchProvider>
                    <Routes>
                      <Route path="oauth/consent" element={<OAuthConsentPage />} />
                      <Route element={<AppShell />}>
                        <Route index element={<HomePage />} />
                        <Route path="share" element={<SharePage />} />
                        <Route path="focus" element={<FocusPage />} />
                        <Route path="call" element={<CallRoute />} />
                        <Route
                          path="call/history"
                          element={<CallHistoryRoute />}
                        />
                        <Route path="cards/:id?" element={<CardsScreen />} />
                        <Route path="browse" element={<Redirect to="/cards" />} />
                        <Route path="projects/:id?" element={<ProjectsScreen />} />
                        <Route path="notes/:id?" element={<NotesScreen />} />
                        <Route path="feedback" element={<Redirect to="/notes" />} />
                        <Route path="feedback/:id" element={<Redirect to="/notes" withId />} />
                        <Route path="settings/:section?" element={<SettingsScreen />} />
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
}
