import { useEffect, useRef } from "react"
import { Link } from "react-router"
import { ArrowLeft01Icon, Call02Icon, CallEnd01Icon, Mic01Icon, MicOff01Icon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/icons"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { callSupported, useVoiceCall, type CallState } from "@/lib/call"
import { useHome, useMe, useVoiceCalls, useVoiceUsage } from "@/lib/api"
import { ago } from "@/lib/time"
import { cn } from "@/lib/utils"
import { softCount } from "@shared/model"

const LABEL: Record<CallState, string> = {
  idle: "Ready when you are",
  connecting: "Connecting…",
  listening: "Listening",
  thinking: "Thinking",
  speaking: "Norte is speaking",
  doing: "Working on it",
  ended: "Call ended",
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`

/** The orb: calm when listening, rings out when Norte talks. */
function Orb({ state }: { state: CallState }) {
  const live = state === "listening" || state === "speaking" || state === "thinking" || state === "doing"
  return (
    <div className="relative flex size-44 items-center justify-center">
      {state === "speaking" && (
        <>
          <span className="absolute inset-0 rounded-full bg-brand/15 motion-safe:animate-ping" />
          <span className="absolute inset-4 rounded-full bg-brand/20 motion-safe:animate-pulse" />
        </>
      )}
      <span
        className={cn(
          "relative flex size-32 items-center justify-center rounded-full border transition-all duration-300",
          live ? "border-brand/40 bg-brand-soft text-brand" : "bg-muted text-muted-foreground",
          state === "listening" && "motion-safe:animate-pulse",
          state === "speaking" && "scale-110 bg-brand text-brand-foreground",
          (state === "thinking" || state === "doing") && "scale-95",
        )}
      >
        <Icon icon={Call02Icon} size={40} />
      </span>
    </div>
  )
}

export function CallPage() {
  const me = useMe()
  const home = useHome()
  const usage = useVoiceUsage()
  const calls = useVoiceCalls()
  const call = useVoiceCall()
  const endRef = useRef<HTMLDivElement>(null)
  const active = call.state !== "idle" && call.state !== "ended"
  const supported = callSupported()

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end", behavior: "smooth" })
  }, [call.lines])

  const used = usage.data ? Math.round(usage.data.usedSeconds / 60) : 0
  const blocked = usage.data && (!usage.data.enabled || usage.data.remainingSeconds < 30)
  const noKey = me.data && !me.data.voiceCalls

  return (
    <div className="flex min-h-[calc(100svh-2rem)] flex-col md:min-h-[calc(100svh-4rem)]">
      <header className="flex items-center justify-between gap-2">
        <Button variant="ghost" size="sm" nativeButton={false} render={<Link to="/" />} className={cn(active && "invisible")}>
          <Icon icon={ArrowLeft01Icon} data-icon="inline-start" />
          Home
        </Button>
        {active && <span className="text-sm text-muted-foreground tabular-nums">{mmss(call.seconds)}</span>}
      </header>

      <div className="flex flex-1 flex-col items-center gap-3 pt-4">
        <Orb state={call.state} />
        <p className="text-lg font-semibold tracking-tight" aria-live="polite">
          {call.state === "doing" && call.doing ? `Doing: ${call.doing}` : LABEL[call.state]}
        </p>

        {call.state === "idle" && (
          <div className="flex flex-col items-center gap-1 text-center text-sm text-muted-foreground">
            <p>{home.data ? `${softCount(home.data.waiting).replace(/^./, (c) => c.toUpperCase())}. Norte will walk you through it.` : "Norte will walk you through what's waiting."}</p>
            <p>Hands-free. It reads every action back and waits for your yes.</p>
          </div>
        )}

        {call.error && (
          <Alert variant="destructive" className="w-full">
            <AlertTitle>Couldn't take the call</AlertTitle>
            <AlertDescription>{call.error}</AlertDescription>
          </Alert>
        )}
        {noKey && call.state === "idle" && (
          <Alert className="w-full">
            <AlertTitle>No OpenAI key yet</AlertTitle>
            <AlertDescription>Add OPENAI_API_KEY to .dev.vars (or as a Worker secret) to turn calls on.</AlertDescription>
          </Alert>
        )}
        {!supported && (
          <Alert className="w-full">
            <AlertTitle>This browser can't do calls</AlertTitle>
            <AlertDescription>Open Norte in Chrome, on the phone or the desktop.</AlertDescription>
          </Alert>
        )}

        {(active || call.state === "ended") && call.lines.length > 0 && (
          <ul className="mt-2 flex max-h-[38svh] w-full flex-col gap-2 overflow-y-auto rounded-3xl border bg-card p-3 text-[15px]" aria-label="Transcript">
            {call.lines
              .filter((l) => l.text || !l.final)
              .map((l) => (
                <li key={l.id} className={cn("max-w-[88%] rounded-2xl px-3 py-2 leading-snug", l.role === "user" ? "self-end bg-muted" : "self-start bg-brand-soft")}>
                  {l.text || <span className="text-muted-foreground">…</span>}
                </li>
              ))}
            <div ref={endRef} />
          </ul>
        )}

        {call.state === "ended" && call.result && (
          <section className="flex w-full flex-col gap-2 rounded-3xl border bg-card p-4">
            <h2 className="text-sm font-medium text-muted-foreground">Summary · {mmss(call.result.seconds)}</h2>
            <p className="text-[15px] leading-relaxed">{call.result.summary}</p>
          </section>
        )}

        {call.state === "idle" && calls.data && calls.data.length > 0 && (
          <section className="mt-4 flex w-full flex-col gap-2">
            <h2 className="text-sm font-medium text-muted-foreground">Recent calls</h2>
            <ul className="flex flex-col gap-2">
              {calls.data.slice(0, 5).map((c) => (
                <li key={c.id} className="flex flex-col gap-1 rounded-2xl border bg-card p-3 text-sm">
                  <span className="text-xs text-muted-foreground">
                    {ago(c.startedAt)} · {mmss(c.seconds)}
                    {c.actions.length > 0 && ` · ${c.actions.length} action${c.actions.length === 1 ? "" : "s"}`}
                  </span>
                  <span className="leading-relaxed">{c.summary ?? "No summary."}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <div className="pb-safe sticky bottom-0 flex items-center justify-center gap-6 bg-gradient-to-t from-background from-70% to-transparent pt-6 pb-4">
        {active ? (
          <>
            <Button
              size="icon-lg"
              variant={call.muted ? "default" : "outline"}
              className="size-16 rounded-full [&_svg]:size-7"
              aria-label={call.muted ? "Unmute microphone" : "Mute microphone"}
              aria-pressed={call.muted}
              onClick={call.toggleMute}
            >
              <Icon icon={call.muted ? MicOff01Icon : Mic01Icon} size={26} />
            </Button>
            <Button size="icon-lg" variant="destructive" className="size-20 rounded-full [&_svg]:size-9" aria-label="End call" onClick={call.end}>
              <Icon icon={CallEnd01Icon} size={32} />
            </Button>
          </>
        ) : (
          <div className="flex w-full flex-col items-center gap-2">
            <Button
              size="lg"
              className="h-16 w-full max-w-xs rounded-full bg-brand text-lg text-brand-foreground hover:bg-brand/90"
              disabled={!supported || !!noKey || !!blocked}
              onClick={call.start}
            >
              <Icon icon={Call02Icon} data-icon="inline-start" />
              {call.state === "ended" ? "Call again" : "Start the call"}
            </Button>
            {usage.data && (
              <p className="text-xs text-muted-foreground">
                {!usage.data.enabled ? "Calls are switched off in Settings." : blocked ? "Today's call time is used up." : `${used} of ${usage.data.capMinutes} minutes used today`}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
