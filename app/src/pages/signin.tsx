import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { GithubIcon, Mail01Icon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/icons"
import { Logo } from "@/components/logo"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Field, FieldGroup, FieldLabel, FieldSeparator } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { Link } from "react-router"
import { afterSignIn, authClient, oauthQuery } from "@/lib/auth"
import { ABOUT_PATH, SIGNIN_PATH } from "@/lib/entry"
import { stashShare } from "@/lib/share"

/** Longest callback URL worth sending as it is. Longer shares only come back if the device can keep them. */
const MAX_RETURN = 1500

/** Addresses that aren't a place in the app: after signing in from them you land on Home. */
const NOT_A_PLACE = ["/", SIGNIN_PATH, ABOUT_PATH]

/**
 * Where sign-in comes back to (docs/promo-page.md).
 * "Connect Norte" returns to the app that asked. A share survives: its text waits on the device and a short
 * `/share?s=…` comes back (#148). A deep link (`/cards/12`) returns to itself. Everything else lands on Home.
 */
const returnTo = () => {
  if (oauthQuery()) return afterSignIn()
  const here = location.pathname + location.search
  if (location.pathname === "/share") {
    if (new URLSearchParams(location.search).has("s")) return here
    return stashShare(location.search) ?? (here.length <= MAX_RETURN ? here : "/share")
  }
  if (NOT_A_PLACE.includes(location.pathname)) return "/"
  const deep = here + location.hash
  return deep.length <= MAX_RETURN ? deep : location.pathname
}

/** Shown when the API says nobody is signed in. Only allow-listed people get past it. */
export function SignInPage() {
  const options = useQuery({
    queryKey: ["signin-options"],
    queryFn: () => fetch("/api/signin-options").then((r) => r.json() as Promise<{ github: boolean; email: boolean }>),
  })
  const connecting = oauthQuery() !== null
  // An invite links here with ?email=, so the address is already filled in.
  const [email, setEmail] = useState(() => new URLSearchParams(location.search).get("email") ?? "")
  const [state, setState] = useState<"idle" | "github" | "sending" | "sent">("idle")
  const [error, setError] = useState<string | null>(() => new URLSearchParams(location.search).get("error"))

  const github = async () => {
    setState("github")
    const { error } = await authClient.signIn.social({ provider: "github", callbackURL: returnTo(), errorCallbackURL: SIGNIN_PATH })
    if (error) {
      setError(error.message ?? "GitHub sign-in failed.")
      setState("idle")
    }
  }

  const sendLink = async (e: React.FormEvent) => {
    e.preventDefault()
    setState("sending")
    setError(null)
    const { error } = await authClient.signIn.magicLink({ email: email.trim(), callbackURL: returnTo(), errorCallbackURL: SIGNIN_PATH })
    if (error) {
      setError(error.message ?? "Couldn't send the link.")
      setState("idle")
    } else setState("sent")
  }

  return (
    <main className="flex min-h-svh items-center justify-center bg-background px-6 py-12">
      <div className="flex w-full max-w-sm flex-col gap-8">
        <div className="flex flex-col items-center gap-3 text-center">
          <h1>
            <Logo className="h-11 text-foreground" />
          </h1>
          <p className="text-muted-foreground">{connecting ? "Sign in to connect an app to Norte." : "Where your agents' questions wait for you."}</p>
        </div>

        {error && (
          <Alert variant="destructive">
            <AlertTitle>Couldn't sign you in</AlertTitle>
            <AlertDescription>{error === "unable_to_create_user" || error === "FORBIDDEN" ? "This account isn't allowed in Norte." : error}</AlertDescription>
          </Alert>
        )}

        {state === "sent" ? (
          <Alert>
            <Icon icon={Mail01Icon} />
            <AlertTitle>Check your email</AlertTitle>
            <AlertDescription>If {email} is allowed in, a sign-in link is on its way. It works once, for 10 minutes.</AlertDescription>
          </Alert>
        ) : (
          <div className="flex flex-col gap-6">
            {options.data?.github !== false && (
              <Button size="lg" className="h-12 text-base" disabled={state !== "idle"} onClick={github}>
                {state === "github" ? <Spinner data-icon="inline-start" /> : <Icon icon={GithubIcon} data-icon="inline-start" />}
                Continue with GitHub
              </Button>
            )}
            {options.data?.github !== false && <FieldSeparator>or</FieldSeparator>}
            <form onSubmit={sendLink}>
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="email">Email me a sign-in link</FieldLabel>
                  <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
                </Field>
                <Button type="submit" variant="outline" size="lg" className="h-12" disabled={state !== "idle" || !email.includes("@")}>
                  {state === "sending" && <Spinner data-icon="inline-start" />}
                  Send link
                </Button>
              </FieldGroup>
            </form>
          </div>
        )}

        {!connecting && (
          <p className="text-center text-sm text-muted-foreground">
            Access is by invite.{" "}
            <Link to={ABOUT_PATH} className="font-bold text-brand underline-offset-4 hover:underline">
              About Norte
            </Link>
          </p>
        )}
      </div>
    </main>
  )
}
