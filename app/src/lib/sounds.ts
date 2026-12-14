// Short sounds and the "Sent" tick, used by the call screen and the app. Web Audio only, so there are no files.
// Quiet and brief (under 400 ms), played on their own audio context: they never pause or talk over the model.
import type { Settings } from "@shared/model"
import { configureHaptics, haptic, type HapticKind } from "./haptics"
import { EASE_OUT, lastInputWasKey } from "./motion"

export type SoundKind = "answer" | "more" | "snooze" | "decline" | "note" | "feedback" | "sent"

type Note = { hz: number; at: number; len: number }
type Sound = { wave: OscillatorType; gain: number; notes: Note[] }

/** One distinct sound per action. `at` and `len` are in seconds. */
export const SOUNDS: Record<SoundKind, Sound> = {
  answer: { wave: "sine", gain: 0.06, notes: [{ hz: 659.25, at: 0, len: 0.2 }, { hz: 880, at: 0.09, len: 0.2 }] }, // two rising notes
  more: { wave: "triangle", gain: 0.05, notes: [{ hz: 523.25, at: 0, len: 0.14 }, { hz: 698.46, at: 0.1, len: 0.2 }, { hz: 659.25, at: 0.2, len: 0.14 }] }, // a lilt, like a question
  snooze: { wave: "sine", gain: 0.06, notes: [{ hz: 783.99, at: 0, len: 0.2 }, { hz: 587.33, at: 0.1, len: 0.25 }] }, // two falling notes
  decline: { wave: "triangle", gain: 0.07, notes: [{ hz: 261.63, at: 0, len: 0.22 }] }, // one low note
  note: { wave: "sine", gain: 0.05, notes: [{ hz: 1174.66, at: 0, len: 0.09 }] }, // a tiny pip
  feedback: { wave: "sine", gain: 0.06, notes: [{ hz: 783.99, at: 0, len: 0.16 }, { hz: 987.77, at: 0.08, len: 0.16 }, { hz: 1318.51, at: 0.16, len: 0.18 }] }, // three rising notes
  sent: { wave: "sine", gain: 0.04, notes: [{ hz: 880, at: 0, len: 0.12 }] }, // soft confirmation
}

/** How long a sound lasts, in ms. */
export const soundMs = (k: SoundKind) => Math.round(Math.max(...SOUNDS[k].notes.map((n) => (n.at + n.len + 0.02) * 1000)))

/** Which sound each voice tool makes. Reads make none. */
const TOOL_SOUND: Record<string, SoundKind> = {
  answer_card: "answer",
  ask_for_more: "more",
  snooze_card: "snooze",
  decline_card: "decline",
  add_note: "note",
  add_feedback: "feedback",
}
export const soundForTool = (tool: string): SoundKind | undefined => TOOL_SOUND[tool]

// ---- Preferences, set from Settings by <Feel /> so plain code can read them. ----
let soundsOn = true
let motionPref: Settings["motion"] = "system"
export function configureFeel(s: Pick<Settings, "sounds" | "motion" | "haptics">) {
  soundsOn = s.sounds
  configureHaptics(s.haptics)
  motionPref = s.motion
  syncMotionAttr()
}
/** Movement or a cross-fade? "Reduced" and an OS reduced-motion setting both mean fade only (never nothing, so it stays visible). */
export function reducedMotion() {
  if (motionPref === "reduced") return true
  if (motionPref === "full") return false
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
}
/** CSS reads the same answer from <html data-motion>: index.css fades instead of sliding, and `motion-safe:` follows it. */
function syncMotionAttr() {
  if (typeof document === "undefined") return
  document.documentElement.dataset.motion = reducedMotion() ? "reduced" : "full"
}
if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
  syncMotionAttr()
  window.matchMedia("(prefers-reduced-motion: reduce)").addEventListener?.("change", syncMotionAttr)
}

let ctx: AudioContext | null = null

/** Call from a tap (starting the call): browsers only let sound start after one. */
export function primeSounds() {
  try {
    ctx ??= new AudioContext()
    if (ctx.state === "suspended") void ctx.resume()
  } catch {
    ctx = null
  }
}

/** Back from the background: the phone may have suspended the chimes' audio context. Never creates one. */
export function resumeSounds() {
  if (ctx?.state === "suspended") void ctx.resume().catch(() => {})
}

export function playSound(kind: SoundKind) {
  if (!soundsOn) return
  try {
    primeSounds()
    if (!ctx) return
    const { wave, gain: peak, notes } = SOUNDS[kind]
    const t0 = ctx.currentTime + 0.02
    for (const n of notes) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      const t = t0 + n.at
      osc.type = wave
      osc.frequency.value = n.hz
      gain.gain.setValueAtTime(0.0001, t)
      gain.gain.exponentialRampToValueAtTime(peak, t + 0.015)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + n.len)
      osc.connect(gain).connect(ctx.destination)
      osc.start(t)
      osc.stop(t + n.len + 0.02)
    }
  } catch {
    /* no sound is fine */
  }
}

// ---- The "Sent" tick ----
let tick: { label: string; n: number; leaving?: boolean } | null = null
const listeners = new Set<() => void>()
export const subscribeTick = (cb: () => void) => (listeners.add(cb), () => listeners.delete(cb))
export const getTick = () => tick
let tickTimer: ReturnType<typeof setTimeout> | undefined
const TICK_OUT_MS = 150

/** Show the brief tick at the bottom of the screen. */
export function showTick(label = "Sent") {
  tick = { label, n: (tick?.n ?? 0) + 1 }
  listeners.forEach((l) => l())
  clearTimeout(tickTimer)
  // It leaves the way it came (a short fade down), then goes.
  tickTimer = setTimeout(() => {
    if (tick) tick = { ...tick, leaving: true }
    listeners.forEach((l) => l())
    tickTimer = setTimeout(() => {
      tick = null
      listeners.forEach((l) => l())
    }, TICK_OUT_MS)
  }, 1200)
}

/** The pulse that goes with each sound: answers and snoozes have their own, the rest a light tick. */
const SOUND_HAPTIC: Partial<Record<SoundKind, HapticKind>> = { answer: "done", snooze: "snooze" }

/** Everything that says "that went": the action's sound, a short vibration and the tick. */
export function sent(kind: SoundKind, label = "Sent") {
  playSound(kind)
  haptic(SOUND_HAPTIC[kind] ?? "tick")
  showTick(label)
}

/**
 * Fade (or slide) a copy of what was on screen away, so the handled card visibly leaves even though the
 * real one is already replaced. Call it just before the state changes.
 */
export function ghostOut(el: HTMLElement | null) {
  if (!el || typeof el.animate !== "function" || lastInputWasKey()) return
  const r = el.getBoundingClientRect()
  if (!r.width) return
  // Scrolled so the card runs under the top bar: the page goes back to the top for the next card, and a copy left
  // where the old one was would float in the wrong place. The next card's arrival is enough.
  const bar = document.querySelector("[data-app-bar]")?.getBoundingClientRect()
  if (r.top < (bar && bar.height ? bar.bottom : 0)) return
  const g = el.cloneNode(true) as HTMLElement
  // z-20 keeps the copy under the sticky top bar (z-30). data-ghost stops the copy replaying its own entrance (index.css).
  Object.assign(g.style, { position: "fixed", left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, margin: "0", pointerEvents: "none", zIndex: "20", overflow: "hidden" })
  g.setAttribute("data-ghost", "")
  g.setAttribute("aria-hidden", "true")
  g.inert = true
  document.body.appendChild(g)
  const reduce = reducedMotion()
  // A light blur on the way out blends the two cards into one movement instead of two overlapping ones.
  const end = reduce ? { opacity: 0 } : { opacity: 0, transform: "translateX(-28px)", filter: "blur(2px)" }
  const start = reduce ? { opacity: 1 } : { opacity: 1, transform: "none", filter: "blur(0px)" }
  g.animate([start, end], { duration: 150, easing: EASE_OUT, fill: "forwards" }).finished.then(() => g.remove(), () => g.remove())
}
