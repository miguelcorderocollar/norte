import { useCallback, useEffect, useRef, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { countActions, emptyUsage, type VoiceAction, type VoiceCall, type VoiceSession, type VoiceUsage } from "@shared/voice"
import { toast } from "@/components/ui/toast"
import { track } from "./analytics"
import { api } from "./api"
import { connectionVerdict, cutInstructions, DISCONNECT_GRACE_MS, micEnergy, micWasCut, rememberMicCut, type MicEnergy } from "./call-background"
import { CallTools } from "./call-tools"
import { playSound, primeSounds, resumeSounds } from "./sounds"

export type CallState = "idle" | "connecting" | "listening" | "thinking" | "speaking" | "doing" | "ended"
/** One thing the call did, as the screen shows it. `undo` is there while it can still be taken back. */
export type CallAction = VoiceAction & { undo?: () => Promise<unknown>; undone?: boolean }
export type CallLine = { id: string; role: "user" | "assistant"; text: string; final: boolean }

// OpenAI Realtime server events: loosely typed on purpose.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ev = Record<string, any>

/** Whether this browser can do a call at all. */
export const callSupported = () => typeof RTCPeerConnection !== "undefined" && !!navigator.mediaDevices?.getUserMedia

/**
 * One voice call with Norte. The phone talks to OpenAI over WebRTC using a short-lived secret
 * from our Worker; the model's tool calls come back over the data channel and run here.
 * Audio never touches our server and isn't kept.
 */
export function useVoiceCall() {
  const qc = useQueryClient()
  const [state, setState] = useState<CallState>("idle")
  const [lines, setLines] = useState<CallLine[]>([])
  const [muted, setMuted] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [doing, setDoing] = useState<string | null>(null)
  const [result, setResult] = useState<VoiceCall | null>(null)
  const [actions, setActions] = useState<CallAction[]>([])
  const [connectMs, setConnectMs] = useState<number | null>(null)
  /** The phone cut the mic while the screen was off (Android does this to hidden pages). */
  const [micCut, setMicCut] = useState(false)

  const run = useRef<{
    pc?: RTCPeerConnection
    dc?: RTCDataChannel
    stream?: MediaStream
    audio?: HTMLAudioElement
    callId?: number
    startedAt?: number
    timer?: number
    wake?: WakeLockSentinel | null
    /** When the page went hidden, the mic energy then, and whether the mic was muted. */
    hiddenAt?: number
    hiddenEnergy?: MicEnergy | null
    hiddenMuted?: boolean
    dropTimer?: number
    usage: VoiceUsage
    actions: VoiceAction[]
    logging: Promise<unknown>[]
    speaking: boolean
    busyTools: number
    responses: number
    handled: Set<string>
    endSummary?: string | null
    ending: boolean
    remaining: number
    warned: boolean
    tools?: CallTools
    cleanup?: () => void
  }>({ usage: emptyUsage(), actions: [], logging: [], speaking: false, busyTools: 0, responses: 0, handled: new Set(), ending: false, remaining: 0, warned: false })

  const send = (e: object) => {
    const dc = run.current.dc
    if (dc?.readyState === "open") dc.send(JSON.stringify(e))
  }

  const settle = () => {
    const r = run.current
    if (r.ending) return
    setState(r.busyTools > 0 ? "doing" : r.speaking ? "speaking" : r.responses > 0 ? "thinking" : "listening")
  }

  const upsert = (id: string, role: CallLine["role"], patch: Partial<CallLine>) =>
    setLines((ls) => {
      const i = ls.findIndex((l) => l.id === id)
      if (i < 0) return [...ls, { id, role, text: "", final: false, ...patch }]
      const next = ls.slice()
      next[i] = { ...next[i], ...patch }
      return next
    })

  const finish = useCallback(
    async (summary?: string | null) => {
      const r = run.current
      if (r.ending) return
      r.ending = true
      r.cleanup?.()
      const secs = r.startedAt ? Math.round((Date.now() - r.startedAt) / 1000) : 0
      track("call_end", { seconds: secs, actions: r.actions.length })
      setState("ended")
      setDoing(null)
      const text = summary?.trim() || (r.actions.length ? r.actions.map((a) => a.text).join(". ") + "." : "Nothing was changed.")
      if (!r.callId) return
      try {
        await Promise.allSettled(r.logging)
        const call = await api<VoiceCall>(`/voice/calls/${r.callId}/end`, { method: "POST", json: { seconds: secs, summary: text, actions: r.actions, usage: r.usage } })
        setResult(call)
        qc.invalidateQueries({ queryKey: ["voice"] })
      } catch {
        setResult({ id: r.callId, startedAt: r.startedAt ?? Date.now(), endedAt: Date.now(), seconds: secs, summary: text, actions: r.actions, counts: countActions(r.actions), projects: [], costUsd: 0 })
      }
    },
    [qc],
  )

  const runTool = async (callId: string, name: string, rawArgs: string) => {
    const r = run.current
    if (r.handled.has(callId)) return
    r.handled.add(callId)
    let args: Record<string, unknown> = {}
    try {
      args = JSON.parse(rawArgs || "{}")
    } catch {
      /* the tool will say what's missing */
    }
    if (name === "end_call") {
      // Let the goodbye finish playing, then hang up.
      r.endSummary = String(args.summary ?? "")
      send({ type: "conversation.item.create", item: { type: "function_call_output", call_id: callId, output: JSON.stringify({ status: "ok" }) } })
      if (!r.speaking) window.setTimeout(() => finish(r.endSummary), 1200)
      window.setTimeout(() => finish(r.endSummary), 12_000)
      return
    }
    r.busyTools++
    setDoing(name.replace(/_/g, " "))
    settle()
    const out = await r.tools!.run(name, args)
    r.busyTools--
    setDoing(null)
    send({ type: "conversation.item.create", item: { type: "function_call_output", call_id: callId, output: JSON.stringify(out) } })
    send({ type: "response.create" })
    settle()
  }

  const onEvent = useCallback(
    (ev: Ev) => {
      const r = run.current
      switch (ev.type) {
        case "input_audio_buffer.speech_started":
          settle()
          break
        case "input_audio_buffer.speech_stopped":
          break
        case "conversation.item.added":
        case "conversation.item.created": {
          const item = ev.item as Ev
          if (item?.type === "message" && (item.role === "user" || item.role === "assistant")) upsert(item.id, item.role, {})
          break
        }
        case "conversation.item.input_audio_transcription.completed":
          upsert(ev.item_id, "user", { text: String(ev.transcript ?? "").trim(), final: true })
          break
        case "response.output_audio_transcript.delta":
          setLines((ls) => ls.map((l) => (l.id === ev.item_id ? { ...l, text: l.text + ev.delta } : l)))
          break
        case "response.output_audio_transcript.done":
          upsert(ev.item_id, "assistant", { text: String(ev.transcript ?? ""), final: true })
          break
        case "response.created":
          r.responses++
          settle()
          break
        case "output_audio_buffer.started":
          r.speaking = true
          settle()
          break
        case "output_audio_buffer.stopped":
        case "output_audio_buffer.cleared":
          r.speaking = false
          settle()
          if (r.endSummary !== undefined && r.busyTools === 0) window.setTimeout(() => finish(r.endSummary), 400)
          break
        case "response.function_call_arguments.done":
          void runTool(ev.call_id, ev.name, ev.arguments)
          break
        case "response.done": {
          r.responses = Math.max(0, r.responses - 1)
          const u = ev.response?.usage
          if (u) {
            r.usage.audioIn += u.input_token_details?.audio_tokens ?? 0
            r.usage.textIn += u.input_token_details?.text_tokens ?? 0
            r.usage.audioInCached += u.input_token_details?.cached_tokens_details?.audio_tokens ?? 0
            r.usage.textInCached += u.input_token_details?.cached_tokens_details?.text_tokens ?? 0
            r.usage.audioOut += u.output_token_details?.audio_tokens ?? 0
            r.usage.textOut += u.output_token_details?.text_tokens ?? 0
          }
          settle()
          break
        }
        case "error":
          console.warn("Realtime error", ev.error)
          if (ev.error?.type === "invalid_request_error" && /expired|session/i.test(ev.error?.message ?? "")) setError("The call dropped. Try again.")
          break
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [finish],
  )

  const toggleMute = useCallback(() => {
    const tracks = run.current.stream?.getAudioTracks() ?? []
    const next = !(tracks[0]?.enabled === false)
    tracks.forEach((t) => (t.enabled = !next))
    setMuted(next)
    try {
      navigator.mediaSession?.setMicrophoneActive?.(!next)
    } catch {
      /* not supported */
    }
  }, [])

  const start = useCallback(async () => {
    const r = run.current
    if (state !== "idle" && state !== "ended") return
    Object.assign(r, { usage: emptyUsage(), actions: [], logging: [], speaking: false, busyTools: 0, responses: 0, handled: new Set(), endSummary: undefined, ending: false, warned: false, hiddenAt: undefined, hiddenEnergy: undefined, hiddenMuted: false })
    setLines([])
    setActions([])
    setResult(null)
    setError(null)
    setMuted(false)
    setSeconds(0)
    setMicCut(false)
    setState("connecting")
    track("call_start")
    const t0 = performance.now()
    primeSounds() // a tap is what lets the phone play sounds
    r.tools = new CallTools({
      changed: () => qc.invalidateQueries(),
      chime: playSound,
      log: (a, undo) => {
        r.actions.push(a)
        track("call_action", { tool: a.tool })
        setActions((as) => [...as, { ...a, undo }])
        // Record it server-side too, so the summary counts what really happened, even if the tab dies.
        const id = r.callId
        if (id) r.logging.push(api(`/voice/calls/${id}/actions`, { method: "POST", json: a }).catch(() => {}))
      },
    })
    try {
      if (!callSupported()) throw new Error("This browser can't do calls. Try Chrome.")
      // The microphone and our token request go in parallel, so the call starts as fast as the slower of the two.
      const sessionP = api<VoiceSession>("/voice/session", { method: "POST" })
      sessionP.catch(() => {})
      const stream = await navigator.mediaDevices
        .getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
        .catch(() => {
          throw new Error("Norte needs the microphone to take a call. Allow it in the browser and try again.")
        })
      r.stream = stream
      const pc = new RTCPeerConnection()
      r.pc = pc
      const audio = new Audio()
      audio.autoplay = true
      r.audio = audio
      pc.ontrack = (e) => {
        audio.srcObject = e.streams[0]
      }
      stream.getAudioTracks().forEach((t) => pc.addTrack(t, stream))
      const dc = pc.createDataChannel("oai-events")
      r.dc = dc
      dc.onmessage = (m) => {
        try {
          onEvent(JSON.parse(m.data))
        } catch {
          /* ignore malformed events */
        }
      }
      dc.onopen = () => {
        r.startedAt = Date.now()
        setConnectMs(Math.round(performance.now() - t0))
        setState("thinking")
        // The greeting comes from the snapshot in the session instructions.
        send({ type: "response.create" })
        r.timer = window.setInterval(() => {
          const s = Math.round((Date.now() - r.startedAt!) / 1000)
          setSeconds(s)
          if (!r.warned && r.remaining - s <= 60 && r.remaining > 90) {
            r.warned = true
            send({ type: "response.create", response: { instructions: "Tell the user in one short sentence that about a minute of today's call time is left, then carry on." } })
          }
          if (s >= r.remaining) void finish("Call ended at the daily limit.")
        }, 1000)
      }
      // "disconnected" often heals by itself (a network blip, the phone dozing), so it gets a grace period.
      pc.onconnectionstatechange = () => {
        const verdict = connectionVerdict(pc.connectionState)
        window.clearTimeout(r.dropTimer)
        r.dropTimer = undefined
        if (verdict === "ok" || r.ending || !r.startedAt) return
        const drop = () => {
          if (r.ending) return
          setError("The connection dropped.")
          void finish(null)
        }
        if (verdict === "end") drop()
        else r.dropTimer = window.setTimeout(drop, DISCONNECT_GRACE_MS)
      }
      const offer = await pc.createOffer()
      await pc.setLocalDescription(offer)
      const session = await sessionP
      r.callId = session.callId
      r.remaining = session.remainingSeconds
      const res = await fetch("https://api.openai.com/v1/realtime/calls", {
        method: "POST",
        body: offer.sdp,
        headers: { Authorization: `Bearer ${session.secret}`, "Content-Type": "application/sdp" },
      })
      if (!res.ok) throw new Error("Couldn't reach the voice service. Try again.")
      await pc.setRemoteDescription({ type: "answer", sdp: await res.text() })

      // Keep the screen on and show lock-screen controls. Chrome on Android phones gives a hidden page a silent mic,
      // so locking the phone can't keep a call going: see docs/DECISIONS.md ("Voice calls with the screen locked").
      const acquire = async () => {
        try {
          const lock = (await navigator.wakeLock?.request("screen")) ?? null
          // The call may have ended while we waited, or an older lock may still be held: never leave one behind.
          if (r.ending) return void lock?.release().catch(() => {})
          void r.wake?.release().catch(() => {})
          r.wake = lock
        } catch {
          /* not allowed: fine */
        }
      }
      void acquire()
      const muteNow = () => r.stream?.getAudioTracks()[0]?.enabled === false
      const onVisibility = () => {
        if (r.ending) return
        if (document.visibilityState === "hidden") {
          // Nothing is torn down: the call carries on if the phone lets it. Note the mic's energy to check on return.
          const at = Date.now()
          Object.assign(r, { hiddenAt: at, hiddenEnergy: undefined, hiddenMuted: muteNow() })
          pc.getStats()
            .then((s) => {
              if (r.hiddenAt === at) r.hiddenEnergy = micEnergy(s)
            })
            .catch(() => {})
          return
        }
        void acquire()
        resumeSounds()
        const since = r.hiddenAt
        const before = r.hiddenEnergy ?? null
        const muted = !!r.hiddenMuted || muteNow()
        r.hiddenAt = undefined
        if (!since) return
        const hiddenMs = Date.now() - since
        pc.getStats()
          .then((s) => {
            if (r.ending || !micWasCut({ before, after: micEnergy(s), hiddenMs, muted })) return
            rememberMicCut()
            setMicCut(true)
            track("call_mic_cut", { seconds: Math.round(hiddenMs / 1000) })
            send({ type: "response.create", response: { instructions: cutInstructions(hiddenMs / 1000) } })
          })
          .catch(() => {})
      }
      const onHide = () => {
        if (r.callId && !r.ending) {
          const secs = r.startedAt ? Math.round((Date.now() - r.startedAt) / 1000) : 0
          // Only a real page close: a locked screen fires visibilitychange, not pagehide.
          navigator.sendBeacon?.(`/api/voice/calls/${r.callId}/end`, new Blob([JSON.stringify({ seconds: secs, actions: r.actions, usage: r.usage })], { type: "application/json" }))
        }
      }
      document.addEventListener("visibilitychange", onVisibility)
      window.addEventListener("pagehide", onHide)
      if ("mediaSession" in navigator) {
        navigator.mediaSession.metadata = new MediaMetadata({ title: "Call with Norte", artist: "Norte", artwork: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }] })
        navigator.mediaSession.playbackState = "playing"
        const handlers: [string, () => void][] = [
          ["hangup", () => void finish(null)],
          ["togglemicrophone", () => toggleMute()],
        ]
        for (const [a, h] of handlers) {
          try {
            navigator.mediaSession.setActionHandler(a as MediaSessionAction, h)
          } catch {
            /* action not supported in this browser */
          }
        }
      }
      r.cleanup = () => {
        if (r.timer) window.clearInterval(r.timer)
        document.removeEventListener("visibilitychange", onVisibility)
        window.clearTimeout(r.dropTimer)
        window.removeEventListener("pagehide", onHide)
        r.wake?.release().catch(() => {})
        r.wake = null
        r.dc?.close()
        r.pc?.close()
        r.stream?.getTracks().forEach((t) => t.stop())
        if (r.audio) r.audio.srcObject = null
        if ("mediaSession" in navigator) {
          navigator.mediaSession.metadata = null
          navigator.mediaSession.playbackState = "none"
        }
      }
    } catch (e) {
      r.ending = true
      r.cleanup?.()
      r.pc?.close()
      r.stream?.getTracks().forEach((t) => t.stop())
      setError((e as Error).message)
      setState("idle")
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, onEvent, finish, qc])

  /** Take back an action: it leaves the summary and the call's tally too. */
  const undo = useCallback(
    async (at: number) => {
      const r = run.current
      const a = actions.find((x) => x.at === at)
      if (!a?.undo || a.undone) return
      setActions((as) => as.map((x) => (x.at === at ? { ...x, undone: true } : x)))
      try {
        await a.undo()
        r.actions = r.actions.filter((x) => x.at !== at)
        if (r.callId) r.logging.push(api(`/voice/calls/${r.callId}/actions/undo`, { method: "POST", json: { tool: a.tool, text: a.text } }).catch(() => {}))
        qc.invalidateQueries()
      } catch (e) {
        setActions((as) => as.map((x) => (x.at === at ? { ...x, undone: false } : x)))
        toast.add({ title: "Couldn't undo that", description: (e as Error).message, type: "error" })
      }
    },
    [actions, qc],
  )

  const end = useCallback(() => finish(null), [finish])
  useEffect(
    () => () => {
      const r = run.current
      if (r.callId && !r.ending) void finish(null)
    },
    [finish],
  )

  return { state, lines, actions, muted, seconds, error, doing, result, connectMs, micCut, start, end, toggleMute, undo }
}
