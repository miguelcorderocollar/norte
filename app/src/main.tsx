import { createRoot } from "react-dom/client"

import "./index.css"
import { devSignedOut, entryFor, fetchSignedIn, isPublicPage, isStandalone, rememberSignedIn, signedInHint } from "@/lib/entry"

/**
 * The first file a visitor loads, kept small (#201). It picks one of two bundles:
 * the promo and privacy pages for a signed-out visitor, or the app. See docs/promo-page.md.
 */
const root = createRoot(document.getElementById("root")!)
const loadApp = () => import("./app")
const openApp = async () => (await loadApp()).mount(root)
const loadPromo = () => import("./promo-entry")

/** Promo → app without a page load: change the address, then put the app in the same root. */
const enter = (path: string) => {
  history.pushState(null, "", path)
  void openApp()
}

async function start() {
  const { pathname, search } = location
  const hint = signedInHint() && !devSignedOut()

  // /about and /privacy are for everyone: show the page now with what this device remembers, then check.
  if (isPublicPage(pathname)) {
    const check = fetchSignedIn()
    return (await loadPromo()).mountPromo(root, { signedIn: hint, check, enter, loadApp })
  }

  // Signed in here before, or an address that is never the promo page: straight to the app (it handles sign-in).
  if (hint || entryFor({ pathname, search, signedIn: false, standalone: isStandalone() }) !== "promo") return openApp()

  // `/` on a device that hasn't signed in: ask who this is while the promo page's code loads.
  const promo = loadPromo()
  const signedIn = await fetchSignedIn()
  if (signedIn === false) return (await promo).mountPromo(root, { signedIn: false, enter, loadApp })
  if (signedIn) rememberSignedIn(true)
  return openApp()
}

void start()
