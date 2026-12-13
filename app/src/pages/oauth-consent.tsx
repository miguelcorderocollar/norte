import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { MCP_SCOPES, shortAppName } from "@shared/model"
import { Compass } from "@/components/icons"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { useMe } from "@/lib/api"

type ClientInfo = { client_name?: string; client_uri?: string }

/** Host only, so the person sees where "Allow" sends them, whatever the app calls itself. */
const hostOf = (url: string | null | undefined) => {
  try {
    return url ? new URL(url).host : null
  } catch {
    return null
  }
}

/**
 * "Connect Norte" screen (#85). An app (Claude.ai, ChatGPT…) sent you here to ask for access.
 * Only a signed-in, allow-listed person gets this far: sign-in is the same one as the app's.
 * The app's name is whatever it says it is, so the screen also shows where Allow sends you back.
 */
export function OAuthConsentPage() {
  const query = new URLSearchParams(window.location.search)
  const clientId = query.get("client_id") ?? ""
  const requested = new Set((query.get("scope") ?? "").split(/\s+/).filter(Boolean))
  const offered = MCP_SCOPES.filter((s) => requested.has(s.id))
  const me = useMe()
  const client = useQuery({
    queryKey: ["oauth-client", clientId],
    enabled: !!clientId,
    retry: false,
    queryFn: async () => {
      const res = await fetch(`/api/auth/oauth2/public-client?client_id=${encodeURIComponent(clientId)}`)
      if (!res.ok) throw new Error("Norte doesn't know this app.")
      return (await res.json()) as ClientInfo
    },
  })
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(offered.map((s) => s.id)))
  const [state, setState] = useState<"idle" | "allow" | "deny">("idle")
  const [error, setError] = useState<string | null>(null)

  const name = shortAppName(client.data?.client_name?.trim() || "An app")
  const returnsTo = hostOf(query.get("redirect_uri"))
  const broken = !clientId || !query.get("sig") || client.isError

  const answer = async (accept: boolean) => {
    setState(accept ? "allow" : "deny")
    setError(null)
    try {
      const res = await fetch("/api/auth/oauth2/consent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // offline_access is "stay connected": it only lets the app refresh its key, until you revoke it.
        body: JSON.stringify({
          accept,
          scope: accept ? [...chosen, ...(requested.has("offline_access") ? ["offline_access"] : [])].join(" ") : undefined,
          oauth_query: window.location.search.slice(1),
        }),
      })
      const data = (await res.json().catch(() => null)) as { url?: string; message?: string; error_description?: string } | null
      if (!res.ok || !data?.url) throw new Error(data?.error_description ?? data?.message ?? "That didn't work. Start again from the app.")
      window.location.href = data.url
    } catch (e) {
      setError((e as Error).message)
      setState("idle")
    }
  }

  return (
    <main className="flex min-h-svh items-center justify-center bg-background px-6 py-12">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <Compass className="size-12" />
          {broken ? (
            <>
              <h1 className="text-2xl font-semibold tracking-tight">This link can't connect an app</h1>
              <p className="text-muted-foreground">Open Norte from the app you want to connect, and start from there.</p>
            </>
          ) : client.isLoading ? (
            <Skeleton className="h-16 w-full rounded-2xl" />
          ) : (
            <>
              <h1 className="text-2xl font-semibold tracking-tight">Connect {name} to Norte?</h1>
              <p className="text-muted-foreground">
                {name} wants to read and answer through your Norte{me.data?.user ? `, signed in as ${me.data.user.email}` : ""}.
              </p>
            </>
          )}
        </div>

        {!broken && !client.isLoading && (
          <>
            <fieldset className="flex flex-col gap-1 rounded-3xl border bg-card p-2">
              <legend className="sr-only">What {name} can do</legend>
              {offered.length === 0 && <p className="p-3 text-sm text-muted-foreground">It asked for nothing Norte can give.</p>}
              {offered.map((s) => (
                <label key={s.id} className="flex cursor-pointer items-start gap-3 rounded-2xl p-3 hover:bg-accent/50">
                  <Checkbox
                    className="mt-0.5"
                    checked={chosen.has(s.id)}
                    onCheckedChange={(on) =>
                      setChosen((cur) => {
                        const next = new Set(cur)
                        if (on) next.add(s.id)
                        else next.delete(s.id)
                        return next
                      })
                    }
                  />
                  <span className="flex flex-col gap-0.5">
                    <span className="text-sm font-medium">{s.label}</span>
                    <span className="text-sm text-muted-foreground">{s.hint}</span>
                  </span>
                </label>
              ))}
            </fieldset>

            {returnsTo && (
              <p className="rounded-2xl border bg-muted/40 px-4 py-3 text-center text-sm text-muted-foreground">
                Returns to <span className="break-all text-base font-semibold text-foreground">{returnsTo}</span>
              </p>
            )}
            <p className="text-center text-xs text-muted-foreground">You can disconnect it any time in Settings → Connected apps.</p>

            {error && (
              <Alert variant="destructive">
                <AlertTitle>Couldn't connect</AlertTitle>
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}

            <div className="flex flex-col gap-2">
              <Button size="lg" className="h-12 rounded-full text-base" disabled={state !== "idle" || chosen.size === 0} onClick={() => answer(true)}>
                {state === "allow" && <Spinner data-icon="inline-start" />}
                Allow
              </Button>
              <Button variant="ghost" size="lg" className="h-12 rounded-full" disabled={state !== "idle"} onClick={() => answer(false)}>
                {state === "deny" && <Spinner data-icon="inline-start" />}
                Cancel
              </Button>
            </div>
          </>
        )}
      </div>
    </main>
  )
}
