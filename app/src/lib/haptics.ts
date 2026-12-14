// Short vibrations on a phone, so a swipe or an answer can be felt. Android only: iOS Safari has no
// navigator.vibrate, and there this does nothing. Kept subtle: one pulse of 20 ms at most.

export type HapticKind = "tick" | "snooze" | "done"

/** Pulse lengths in ms. `tick`: a swipe crossed a threshold. `snooze`: put off. `done`: answered or finished. */
export const HAPTICS: Record<HapticKind, number> = { tick: 10, snooze: 14, done: 18 }

// Set from Settings by <Feel /> (see configureFeel in sounds.ts).
let hapticsOn = true
export function configureHaptics(on: boolean) {
  hapticsOn = on
}

export const hapticsSupported = () => typeof navigator !== "undefined" && typeof navigator.vibrate === "function"

export function haptic(kind: HapticKind) {
  if (!hapticsOn || !hapticsSupported()) return
  try {
    navigator.vibrate(HAPTICS[kind])
  } catch {
    /* no vibration is fine */
  }
}
