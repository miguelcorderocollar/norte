import { useCallback, useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { Link } from "react-router"
import { ArrowLeft01Icon, Call02Icon, CallEnd01Icon, Mic01Icon, MicOff01Icon, Moon02Icon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/icons"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { callSupported, useVoiceCall, type CallState } from "@/lib/call"
import { isPhone, micCutSeen } from "@/lib/call-background"
import { haptic } from "@/lib/haptics"
import { useHome, useMe, useVoiceCalls, useVoiceUsage } from "@/lib/api"
import { ago } from "@/lib/time"
import { ActionList, CallSummaryCard, CountChips, mmss } from "@/components/call-summary"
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

/** How long a press wakes the pocket screen. Long enough that a pocket can't do it. */
const HOLD_MS = 800

/**
 * Pocket mode: a black screen that ignores taps. The call's wake lock keeps the screen on, so the page stays
 * visible and the phone keeps the mic (a locked Android phone gives the page silence). Hold to come back.
 */
function Pocket({ state, seconds, onExit }: { state: CallState; seconds: number; onExit: () => void }) {
  const timer = useRef<number | undefined>(undefined)
  const [holding, setHolding] = useState(false)
  useEffect(() => {
    // Full screen hides the status bar too. The tap on the moon button is what allows it.
    document.documentElement.requestFullscreen?.({ navigationUI: "hide" }).catch(() => {})
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onExit()
    window.addEventListener("keydown", onKey)
    return () => {
      window.removeEventListener("keydown", onKey)
      window.clearTimeout(timer.current)
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
    }
  }, [onExit])
  const down = () => {
    // A second finger restarts the hold rather than stacking a timer the first finger's release can't cancel.
    window.clearTimeout(timer.current)
    setHolding(true)
    timer.current = window.setTimeout(() => {
      haptic("tick")
      onExit()
    }, HOLD_MS)
  }
  const up = () => {
    setHolding(false)
    window.clearTimeout(timer.current)
  }
  // Pure black in both themes: on an OLED screen black pixels are off, so this costs little battery.
  return createPortal(
    <div
      role="dialog"
      aria-label="Pocket mode. Press and hold to come back."
      className="fixed inset-0 z-[100] flex touch-none flex-col items-center justify-center gap-3 bg-black select-none"
      onPointerDown={down}
      onPointerUp={up}
      onPointerCancel={up}
      onPointerLeave={up}
      onContextMenu={(e) => e.preventDefault()}
    >
      <span className={cn("size-2 rounded-full bg-white/20 transition-colors", state === "speaking" && "bg-white/50")} />
      <p className="text-sm text-white/35 tabular-nums">{mmss(seconds)}</p>
      <p className="text-xs text-white/25">{holding ? "Keep holding" : "Hold to come back"}</p>
    </div>,
    document.body,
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
  const [pocket, setPocket] = useState(false)
  const exitPocket = useCallback(() => setPocket(false), [])
  const lockCut = isPhone() && micCutSeen()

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
            <p>Hands-free. Say what to do and it does it, with a chime.</p>
            {lockCut && <p>Locking this phone cuts the mic. Use pocket mode instead.</p>}
          </div>
        )}

        {active && call.micCut && (
          <Alert className="w-full">
            <AlertTitle>The phone cut the mic while locked</AlertTitle>
            <AlertDescription>Norte heard nothing while the screen was off. Use pocket mode instead: the screen stays on, black, and ignores taps.</AlertDescription>
          </Alert>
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

        {active && <ActionList actions={call.actions} live onUndo={call.undo} />}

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

        {call.state === "ended" && call.result && <CallSummaryCard call={call.result} />}

        {call.state === "idle" && calls.data && calls.data.length > 0 && (
          <section className="mt-4 flex w-full flex-col gap-2">
            <div className="flex items-baseline justify-between">
              <h2 className="text-sm font-medium text-muted-foreground">Recent calls</h2>
              <Link to="/call/history" className="text-sm text-brand">
                See all
              </Link>
            </div>
            <ul className="flex flex-col gap-2">
              {calls.data.slice(0, 5).map((c) => (
                <li key={c.id} className="flex flex-col gap-1 rounded-2xl border bg-card p-3 text-sm">
                  <span className="text-xs text-muted-foreground">
                    {ago(c.startedAt)} · {mmss(c.seconds)}
                  </span>
                  <CountChips counts={c.counts} />
                  <span className="leading-relaxed">{c.summary ?? "No summary."}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <div className="pb-safe sticky bottom-0 flex items-center justify-center gap-6 border-t bg-background pt-4 pb-4">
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
            <Button size="icon-lg" variant="outline" className="size-16 rounded-full [&_svg]:size-7" aria-label="Pocket mode" onClick={() => setPocket(true)}>
              <Icon icon={Moon02Icon} size={26} />
            </Button>
          </>
        ) : (
          <div className="flex w-full flex-col items-center gap-2">
            <Button
              size="lg"
              className="h-16 w-full max-w-xs text-lg"
              disabled={!supported || !!noKey || !!blocked}
              onClick={() => {
                setPocket(false)
                void call.start()
              }}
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
      {active && pocket && <Pocket state={call.state} seconds={call.seconds} onExit={exitPocket} />}
    </div>
  )
}
