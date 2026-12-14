import { StrictMode, useEffect, useState } from "react"
import type { Root } from "react-dom/client"

import { ThemeProvider } from "@/components/theme-provider"
import { isPublicPage, PRIVACY_PATH, rememberSignedIn } from "@/lib/entry"
import { PrivacyPage } from "@/pages/privacy"
import { PromoPage } from "@/pages/promo"

type Options = {
  signedIn: boolean
  /** Resolves to who is really signed in, when `signedIn` was only this device's memory. */
  check?: Promise<boolean | null>
  enter: (path: string) => void
  loadApp: () => Promise<unknown>
}

/** The promo and privacy pages on their own, without the app around them: what a signed-out visitor loads. */
function Standalone({ signedIn: initial, check, enter, loadApp }: Options) {
  const [signedIn, setSignedIn] = useState(initial)
  const [pathname, setPathname] = useState(location.pathname)

  // Back and forward between the two pages. Once the app takes over the root, this is gone with the page.
  useEffect(() => {
    const onPop = () => setPathname(location.pathname)
    window.addEventListener("popstate", onPop)
    return () => window.removeEventListener("popstate", onPop)
  }, [])

  /** Promo and privacy swap in place. Anything else is the app's. */
  const go = (path: string) => {
    if (!isPublicPage(path)) return enter(path)
    history.pushState(null, "", path)
    setPathname(path)
  }

  useEffect(() => {
    let live = true
    void check?.then((answer) => {
      if (answer === null || !live) return
      rememberSignedIn(answer)
      setSignedIn(answer)
    })
    return () => {
      live = false
    }
  }, [check])

  // Fetch the app's code once the page has settled, so Sign in opens at once. Not on a data-saving connection.
  useEffect(() => {
    if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return
    const timer = setTimeout(() => void loadApp().catch(() => {}), 1500)
    return () => clearTimeout(timer)
  }, [loadApp])

  return pathname === PRIVACY_PATH ? <PrivacyPage signedIn={signedIn} go={go} /> : <PromoPage signedIn={signedIn} go={go} />
}

export function mountPromo(root: Root, options: Options) {
  root.render(
    <StrictMode>
      <ThemeProvider>
        <Standalone {...options} />
      </ThemeProvider>
    </StrictMode>
  )
}
