import { afterEach, describe, expect, it, vi } from "vitest"
import { configureHaptics, haptic, HAPTICS, type HapticKind } from "./haptics"

afterEach(() => {
  vi.unstubAllGlobals()
  configureHaptics(true)
})

describe("haptics", () => {
  it("every pulse is short: 10 to 20 ms", () => {
    for (const k of Object.keys(HAPTICS) as HapticKind[]) {
      expect(HAPTICS[k]).toBeGreaterThanOrEqual(10)
      expect(HAPTICS[k]).toBeLessThanOrEqual(20)
    }
  })
  it("vibrates once per call, and not at all when switched off", () => {
    const vibrate = vi.fn(() => true)
    vi.stubGlobal("navigator", { vibrate })
    haptic("tick")
    expect(vibrate).toHaveBeenCalledExactlyOnceWith(HAPTICS.tick)
    configureHaptics(false)
    haptic("done")
    expect(vibrate).toHaveBeenCalledTimes(1)
  })
  it("does nothing where the browser has no vibration (iOS Safari)", () => {
    vi.stubGlobal("navigator", {})
    expect(() => haptic("done")).not.toThrow()
  })
})
