// Short sounds made with Web Audio, so there are no audio files. Quiet and brief, so the voice
// service doesn't mistake them for speech.
let ctx: AudioContext | null = null

/** Call from a tap (starting the call): browsers only let sound start after one. */
export function primeChime() {
  try {
    ctx ??= new AudioContext()
    if (ctx.state === "suspended") void ctx.resume()
  } catch {
    ctx = null
  }
}

// Two soft notes for "done"; three rising ones for "feedback saved".
const NOTES = { done: [659.25, 880], feedback: [783.99, 987.77, 1318.51] } as const

export function playChime(kind: keyof typeof NOTES) {
  try {
    primeChime()
    if (!ctx) return
    const t0 = ctx.currentTime + 0.02
    NOTES[kind].forEach((hz, i) => {
      const osc = ctx!.createOscillator()
      const gain = ctx!.createGain()
      const t = t0 + i * 0.09
      osc.type = "sine"
      osc.frequency.value = hz
      gain.gain.setValueAtTime(0.0001, t)
      gain.gain.exponentialRampToValueAtTime(0.06, t + 0.015)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.2)
      osc.connect(gain).connect(ctx!.destination)
      osc.start(t)
      osc.stop(t + 0.22)
    })
  } catch {
    /* no sound is fine */
  }
}
