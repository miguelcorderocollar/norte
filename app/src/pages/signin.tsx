import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { GithubIcon, Mail01Icon } from "@hugeicons/core-free-icons"
import { Compass, Icon } from "@/components/icons"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Field, FieldGroup, FieldLabel, FieldSeparator } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { authClient } from "@/lib/auth"

/** A share survives sign-in: come back to /share with its text. Everything else lands on the home page. */
const returnTo = () => (location.pathname === "/share" ? location.pathname + location.search : "/")

/** Shown when the API says nobody is signed in. Only allow-listed people get past it. */
export function SignInPage() {
  const options = useQuery({
    queryKey: ["signin-options"],
    queryFn: () => fetch("/api/signin-options").then((r) => r.json() as Promise<{ github: boolean; email: boolean }>),
  })
  const [email, setEmail] = useState("")
  const [state, setState] = useState<"idle" | "github" | "sending" | "sent">("idle")
  const [error, setError] = useState<string | null>(() => new URLSearchParams(location.search).get("error"))

  const github = async () => {
    setState("github")
    const { error } = await authClient.signIn.social({ provider: "github", callbackURL: returnTo(), errorCallbackURL: "/" })
    if (error) {
      setError(error.message ?? "GitHub sign-in failed.")
      setState("idle")
    }
  }

  const sendLink = async (e: React.FormEvent) => {
    e.preventDefault()
    setState("sending")
    setError(null)
    const { error } = await authClient.signIn.magicLink({ email: email.trim(), callbackURL: returnTo(), errorCallbackURL: "/" })
    if (error) {
      setError(error.message ?? "Couldn't send the link.")
      setState("idle")
    } else setState("sent")
  }

  return (
    <main className="flex min-h-svh items-center justify-center bg-background px-6 py-12">
      <div className="flex w-full max-w-sm flex-col gap-8">
        <div className="flex flex-col items-center gap-3 text-center">
          <Compass className="size-14" />
          <h1 className="text-3xl font-semibold tracking-tight">Norte</h1>
          <p className="text-muted-foreground">Where your agents' questions wait for you.</p>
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
              <Button size="lg" className="h-12 rounded-full text-base" disabled={state !== "idle"} onClick={github}>
                {state === "github" ? <Spinner data-icon="inline-start" /> : <Icon icon={GithubIcon} data-icon="inline-start" />}
                Continue with GitHub
              </Button>
            )}
            <FieldSeparator>or</FieldSeparator>
            <form onSubmit={sendLink}>
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="email">Email me a sign-in link</FieldLabel>
                  <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
                </Field>
                <Button type="submit" variant="outline" size="lg" className="h-12 rounded-full" disabled={state !== "idle" || !email.includes("@")}>
                  {state === "sending" && <Spinner data-icon="inline-start" />}
                  Send link
                </Button>
              </FieldGroup>
            </form>
          </div>
        )}
      </div>
    </main>
  )
}
