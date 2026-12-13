import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const init = vi.fn()
const capture = vi.fn()
const opt_out_capturing = vi.fn()
vi.mock("posthog-js", () => ({ default: { init, capture, opt_in_capturing: vi.fn(), opt_out_capturing, reset: vi.fn() } }))

const store = new Map<string, string>()
const flush = () => new Promise((r) => setTimeout(r, 0))

async function load(key: string) {
  vi.resetModules()
  vi.stubEnv("VITE_POSTHOG_KEY", key)
  return import("./analytics")
}

beforeEach(() => {
  store.clear()
  vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) })
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe("track", () => {
  it("does nothing without a key: posthog is never even loaded", async () => {
    const a = await load("")
    a.track("card_answer", { cardId: 1 })
    await flush()
    expect(init).not.toHaveBeenCalled()
    expect(capture).not.toHaveBeenCalled()
    expect(a.analyticsOn()).toBe(false)
  })

  it("does nothing when switched off", async () => {
    const a = await load("phc_test")
    a.setAnalyticsOn(false)
    a.track("card_answer", { cardId: 1 })
    await flush()
    expect(init).not.toHaveBeenCalled()
    expect(capture).not.toHaveBeenCalled()
  })

  it("sends with a key, anonymously, with no autocapture or recording", async () => {
    const a = await load("phc_test")
    a.track("card_snooze", { cardId: 4, from: "swipe" })
    await flush()
    expect(init).toHaveBeenCalledWith("phc_test", expect.objectContaining({ person_profiles: "identified_only", autocapture: false, disable_session_recording: true, api_host: "https://eu.i.posthog.com" }))
    expect(capture).toHaveBeenCalledWith("card_snooze", { cardId: 4, from: "swipe" })
  })

  it("stops sending after it is switched off, and again after on", async () => {
    const a = await load("phc_test")
    a.track("search")
    await flush()
    a.setAnalyticsOn(false)
    a.track("search")
    await flush()
    expect(capture).toHaveBeenCalledTimes(1)
    expect(opt_out_capturing).toHaveBeenCalled()
    a.setAnalyticsOn(true)
    a.track("search")
    await flush()
    expect(capture).toHaveBeenCalledTimes(2)
  })
})

describe("routePattern", () => {
  it("replaces ids", async () => {
    const a = await load("")
    expect(a.routePattern("/cards/12")).toBe("/cards/:id")
    expect(a.routePattern("/feedback/3/x")).toBe("/feedback/:id/x")
    expect(a.routePattern("/settings/stats")).toBe("/settings/stats")
  })
})
