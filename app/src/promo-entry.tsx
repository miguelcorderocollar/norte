import { StrictMode, useEffect, useState } from "react"
import type { Root } from "react-dom/client"

import { ThemeProvider } from "@/components/theme-provider"
import { rememberSignedIn } from "@/lib/entry"
import { PromoPage } from "@/pages/promo"

type Options = {
  signedIn: boolean
  /** Resolves to who is really signed in, when `signedIn` was only this device's memory. */
  check?: Promise<boolean | null>
  enter: (path: string) => void
  loadApp: () => Promise<unknown>
}

/** The promo page on its own, without the app around it: what a signed-out visitor loads. */
function Standalone({ signedIn: initial, check, enter, loadApp }: Options) {
  const [signedIn, setSignedIn] = useState(initial)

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

  return <PromoPage signedIn={signedIn} go={enter} />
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
