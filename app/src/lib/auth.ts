import { createAuthClient } from "better-auth/react"
import { magicLinkClient } from "better-auth/client/plugins"
import { oauthProviderClient } from "@better-auth/oauth-provider/client"

// oauthProviderClient passes the signed OAuth query of the current page on every sign-in request,
// so signing in in the middle of "Connect Norte" carries on to the consent screen.
export const authClient = createAuthClient({ basePath: "/api/auth", plugins: [magicLinkClient(), oauthProviderClient()] })

/** True when this page was opened by an app asking to connect: the URL carries a signed OAuth request. */
export const oauthQuery = () => {
  const q = new URLSearchParams(window.location.search)
  return q.has("sig") && q.has("client_id") ? window.location.search.slice(1) : null
}

/** Where to go after signing in. In the middle of "Connect Norte" that is back to the authorize step. */
export const afterSignIn = () => {
  const q = oauthQuery()
  return q ? `/api/auth/oauth2/authorize?${q}` : "/"
}
