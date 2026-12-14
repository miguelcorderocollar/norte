/**
 * What a visitor sees first (#201, docs/promo-page.md). Kept free of imports so the first file stays small:
 * a signed-out visitor loads the promo page without the app.
 */

export const ABOUT_PATH = "/about"
export const SIGNIN_PATH = "/signin"
export const PRIVACY_PATH = "/privacy"

export type Entry = "promo" | "privacy" | "signin" | "app"

/** The pages anyone can read, signed in or not. They load without the app. */
export const isPublicPage = (pathname: string) => pathname === ABOUT_PATH || pathname === PRIVACY_PATH

/** Addresses on `/` that mean "sign in now": an app's signed OAuth request, an invite, or a sign-in that failed. */
const wantsSignIn = (search: string) => {
  const q = new URLSearchParams(search)
  return (q.has("sig") && q.has("client_id")) || q.has("email") || q.has("error")
}

/**
 * - `/about` is the promo page for everyone, and `/privacy` the privacy page.
 * - Signed out: `/` is the promo page, unless the address asks for sign-in or this is the installed app.
 *   Every other address is sign-in, in place, so a deep link comes back to itself.
 * - Signed in: the app.
 */
export function entryFor(at: { pathname: string; search: string; signedIn: boolean; standalone?: boolean }): Entry {
  if (at.pathname === ABOUT_PATH) return "promo"
  if (at.pathname === PRIVACY_PATH) return "privacy"
  if (at.signedIn) return "app"
  if (at.pathname === "/" && !wantsSignIn(at.search) && !at.standalone) return "promo"
  return "signin"
}

/** Longest address worth sending through sign-in as it is. */
export const MAX_RETURN = 1500

/**
 * Where a plain sign-in comes back to: a deep link (`/cards/12`) returns to itself, and the addresses that
 * aren't a place in the app (`/`, `/signin`, `/about`, `/privacy`) land on Home. Shares and "Connect Norte" have their own rules.
 */
export function returnAfterSignIn(at: { pathname: string; search: string; hash: string }): string {
  if (at.pathname === "/" || at.pathname === SIGNIN_PATH || isPublicPage(at.pathname)) return "/"
  // Only a plain path back into the app. `//host/x` or a backslash would read as another site (Better Auth refuses
  // them too, but then sign-in fails instead of landing on Home).
  if (!at.pathname.startsWith("/") || at.pathname.startsWith("//") || at.pathname.includes("\\")) return "/"
  const deep = at.pathname + at.search + at.hash
  return deep.length <= MAX_RETURN ? deep : at.pathname
}

/** Opened from the home screen, not a browser tab. */
export const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches

// A device that has signed in before loads the app at once, without asking the server first.
const HINT = "norte:signed-in"
export const signedInHint = () => {
  try {
    return localStorage.getItem(HINT) === "1"
  } catch {
    return false
  }
}
export const rememberSignedIn = (signedIn: boolean) => {
  try {
    if (signedIn) localStorage.setItem(HINT, "1")
    else localStorage.removeItem(HINT)
  } catch {
    // Private mode: the app just asks the server each time.
  }
}

/**
 * Dev mode has no sign-in. `?signed-out` on any address shows the signed-out app for this tab; `?signed-out=0` ends it.
 * Never in a build.
 */
const DEV_KEY = "norte:dev-signed-out"
export function devSignedOut(): boolean {
  if (!import.meta.env.DEV) return false
  try {
    const flag = new URLSearchParams(location.search).get("signed-out")
    if (flag !== null) {
      if (flag === "0") sessionStorage.removeItem(DEV_KEY)
      else sessionStorage.setItem(DEV_KEY, "1")
    }
    return sessionStorage.getItem(DEV_KEY) === "1"
  } catch {
    return false
  }
}

/** Is someone signed in? `null` when the server can't be reached. */
export async function fetchSignedIn(): Promise<boolean | null> {
  if (devSignedOut()) return false
  try {
    const res = await fetch("/api/me", { credentials: "same-origin" })
    if (res.status === 401) return false
    return res.ok ? true : null
  } catch {
    return null
  }
}
