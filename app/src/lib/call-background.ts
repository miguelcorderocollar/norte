// What a call does when the phone locks or the app goes to the background. See docs/DECISIONS.md
// ("Voice calls with the screen locked"): Chrome on Android phones feeds the page silence from the mic
// once it's hidden, and gives no event for it. We can only notice afterwards, from the WebRTC stats.

/** How long a `disconnected` connection gets to come back before the call ends. ICE often recovers. */
export const DISCONNECT_GRACE_MS = 15_000

/** What to do with a peer connection state: end the call now, give it time, or carry on. */
export function connectionVerdict(state: RTCPeerConnectionState): "end" | "wait" | "ok" {
  if (state === "failed" || state === "closed") return "end"
  if (state === "disconnected") return "wait"
  return "ok"
}

/** Total mic energy so far, from the outgoing audio's media-source stats. */
export type MicEnergy = { energy: number; seconds: number }

export function micEnergy(stats: RTCStatsReport | Iterable<[string, Record<string, unknown>]>): MicEnergy | null {
  for (const [, s] of stats as Iterable<[string, Record<string, unknown>]>) {
    if (s.type === "media-source" && s.kind === "audio" && typeof s.totalAudioEnergy === "number") {
      return { energy: s.totalAudioEnergy, seconds: typeof s.totalSamplesDuration === "number" ? s.totalSamplesDuration : 0 }
    }
  }
  return null
}

/** Hidden for less than this, a silent mic is just the user not talking. */
export const MIN_HIDDEN_MS = 8_000

/**
 * Was the mic cut while the page was hidden? A working mic never gives exactly nothing: even a quiet room
 * adds some energy. Android's "background app gets silence" gives digital zero, or stops counting at all.
 * `before` must show the mic worked while visible (some energy already), so a broken mic isn't blamed on the lock.
 */
export function micWasCut(o: { before: MicEnergy | null; after: MicEnergy | null; hiddenMs: number; muted: boolean }) {
  if (o.muted || o.hiddenMs < MIN_HIDDEN_MS || !o.before || !o.after || !(o.before.energy > 0)) return false
  return o.after.energy - o.before.energy < 1e-10
}

/** A phone or tablet, where locking the screen is the usual way to put it away. */
export const isPhone = () => typeof navigator !== "undefined" && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)

const KEY = "norte.call.lockCutsMic"
/** Remember on this device that locking cut the mic, so the next call says so up front. */
export function rememberMicCut() {
  try {
    localStorage.setItem(KEY, "1")
  } catch {
    /* private mode: fine */
  }
}
export function micCutSeen() {
  try {
    return localStorage.getItem(KEY) === "1"
  } catch {
    return false
  }
}

/** What the model hears after a cut, so it doesn't think the user went quiet on purpose. */
export const cutInstructions = (seconds: number) =>
  `The phone was locked for about ${Math.max(1, Math.round(seconds))} seconds and the user's microphone was cut, so you heard nothing in that time. In one short sentence, say you lost them while the screen was off and ask them to repeat anything they said. Then carry on.`
