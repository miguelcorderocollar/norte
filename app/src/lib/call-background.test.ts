import { describe, expect, it } from "vitest"
import { connectionVerdict, cutInstructions, micEnergy, micWasCut, MIN_HIDDEN_MS } from "./call-background"

const stats = (energy: number, seconds: number) =>
  new Map<string, Record<string, unknown>>([
    ["o1", { type: "outbound-rtp", kind: "audio" }],
    ["s1", { type: "media-source", kind: "audio", totalAudioEnergy: energy, totalSamplesDuration: seconds }],
  ])

describe("connection drops", () => {
  it("a short disconnect waits; only failed or closed ends the call", () => {
    expect(connectionVerdict("disconnected")).toBe("wait")
    expect(connectionVerdict("failed")).toBe("end")
    expect(connectionVerdict("closed")).toBe("end")
    for (const s of ["new", "connecting", "connected"] as const) expect(connectionVerdict(s)).toBe("ok")
  })
})

describe("mic cut while the screen was off", () => {
  const before = micEnergy(stats(0.4, 30))
  const long = MIN_HIDDEN_MS + 12_000

  it("reads the mic's energy from the media-source stats", () => {
    expect(before).toEqual({ energy: 0.4, seconds: 30 })
    expect(micEnergy(new Map([["x", { type: "outbound-rtp", kind: "audio" }]]))).toBeNull()
  })

  it("no energy at all while hidden means the phone fed silence", () => {
    expect(micWasCut({ before, after: micEnergy(stats(0.4, 50)), hiddenMs: long, muted: false })).toBe(true)
    // Or it stopped counting altogether.
    expect(micWasCut({ before, after: micEnergy(stats(0.4, 30)), hiddenMs: long, muted: false })).toBe(true)
  })

  it("a quiet room still adds a little energy, so it isn't a cut", () => {
    expect(micWasCut({ before, after: micEnergy(stats(0.4 + 2e-6, 50)), hiddenMs: long, muted: false })).toBe(false)
  })

  it("doesn't blame the lock when muted, hidden briefly, the mic never worked, or stats are missing", () => {
    const after = micEnergy(stats(0.4, 50))
    expect(micWasCut({ before, after, hiddenMs: long, muted: true })).toBe(false)
    expect(micWasCut({ before, after, hiddenMs: MIN_HIDDEN_MS - 1, muted: false })).toBe(false)
    expect(micWasCut({ before: micEnergy(stats(0, 30)), after: micEnergy(stats(0, 50)), hiddenMs: long, muted: false })).toBe(false)
    expect(micWasCut({ before: null, after, hiddenMs: long, muted: false })).toBe(false)
    expect(micWasCut({ before, after: null, hiddenMs: long, muted: false })).toBe(false)
  })

  it("tells the model how long, in whole seconds", () => {
    expect(cutInstructions(21.6)).toContain("about 22 seconds")
  })
})
