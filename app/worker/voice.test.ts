import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { callCost, DEFAULT_VOICE_MODEL, isVoiceModel, VOICE_TOOLS, voiceModelOf } from "@shared/voice"
import { OWNER_PERSON as PERSON, type Env } from "./env"
import { getSettings, saveSettings } from "./settings"
import { fakeD1 } from "./test/fake-d1"
import { createVoiceSession, endVoiceCall, instructions, voiceUsage } from "./voice"

describe("voice instructions", () => {
  const text = instructions("Waiting now: 0 cards.", 600)
  it("tells the agent to act at once and never narrate", () => {
    expect(text).toMatch(/Act at once/)
    expect(text).toMatch(/Never say that you are using a tool/)
    expect(text).not.toMatch(/confirmed|read it back|spoken yes/i)
  })
  it("separates snooze from skip, and keeps addresses short", () => {
    expect(text).toMatch(/Snooze when they say snooze, later or tomorrow/)
    expect(text).toMatch(/Skip a card only when they say skip or next/)
    expect(text).toMatch(/Never spell out an email address/)
  })
  it("opens by asking what they feel like working on, not with a greeting", () => {
    expect(text).toMatch(/Open with one short question/)
    expect(text).toMatch(/what they feel like working on today/)
    expect(text).toMatch(/counts per project/)
    expect(text).not.toMatch(/greeting them/)
  })
  it("has no confirmation argument on any tool", () => {
    for (const t of VOICE_TOOLS) expect(JSON.stringify(t.parameters)).not.toContain("confirmed")
  })
})

describe("voice model switch (#50)", () => {
  function setup() {
    const { db, DB } = fakeD1()
    for (const f of readdirSync("migrations").sort()) db.exec(readFileSync(join("migrations", f), "utf8"))
    return { db, env: { DB, VIEWER: { person: "me", userId: null }, OPENAI_API_KEY: "k" } as unknown as Env }
  }
  const usage = { audioIn: 1000, audioInCached: 0, textIn: 2000, textInCached: 0, audioOut: 3000, textOut: 500 }

  it("defaults to the mini and falls back to it for anything not on the list", async () => {
    const { env } = setup()
    expect((await getSettings(env)).voiceModel).toBe("gpt-realtime-2.1-mini")
    expect(voiceModelOf("evil-model").id).toBe(DEFAULT_VOICE_MODEL)
    expect(voiceModelOf(null).id).toBe(DEFAULT_VOICE_MODEL)
    await env.DB.prepare(`INSERT INTO settings (person, data) VALUES (?, ?)`).bind(PERSON, JSON.stringify({ voiceModel: "gpt-4-whatever" })).run()
    expect((await getSettings(env)).voiceModel).toBe(DEFAULT_VOICE_MODEL)
  })

  it("accepts only allowlisted ids when saving", async () => {
    const { env } = setup()
    await expect(saveSettings(env, { voiceModel: "gpt-realtime-9" })).rejects.toThrow(/listed call models/)
    expect((await saveSettings(env, { voiceModel: "gpt-realtime-2.1" })).voiceModel).toBe("gpt-realtime-2.1")
    expect(isVoiceModel("gpt-realtime-2.1")).toBe(true)
    expect(isVoiceModel("gpt-realtime-2.1; drop")).toBe(false)
  })

  it("prices a call with the model's own table", () => {
    const mini = callCost(usage, 60)
    const full = callCost(usage, 60, "gpt-realtime-2.1")
    expect(callCost(usage, 60, "gpt-realtime-2.1-mini")).toBe(mini)
    expect(callCost(usage, 60, "unknown")).toBe(mini)
    expect(full).toBeGreaterThan(mini * 2.5)
    const m = voiceModelOf("gpt-realtime-2.1-mini").price
    expect(mini).toBeCloseTo((1000 * m.audioIn + 2000 * m.textIn + 3000 * m.audioOut + 500 * m.textOut) / 1e6 + 0.003, 8)
  })

  async function call(env: Env, model: string | null, seconds = 120) {
    const t = Date.now() - 200_000
    const row = await env.DB.prepare(`INSERT INTO voice_calls (person, started_at, model) VALUES (?, ?, ?) RETURNING id`).bind(PERSON, t, model).first<{ id: number }>()
    return endVoiceCall(env, row!.id, { seconds, usage })
  }

  it("records each call's cost with the model it started on", async () => {
    const { env } = setup()
    const mini = await call(env, "gpt-realtime-2.1-mini")
    const old = await call(env, null) // from before the switch
    const full = await call(env, "gpt-realtime-2.1")
    expect(mini!.costUsd).toBeCloseTo(callCost(usage, 120), 8)
    expect(old!.costUsd).toBeCloseTo(mini!.costUsd, 8)
    expect(full!.costUsd).toBeCloseTo(callCost(usage, 120, "gpt-realtime-2.1"), 8)
    expect(full!.costUsd).toBeGreaterThan(mini!.costUsd * 2.5)
  })

  it("shows the chosen model's price per minute, from its own calls", async () => {
    const { env } = setup()
    expect(await voiceUsage(env, true)).toMatchObject({ model: "gpt-realtime-2.1-mini", measured: false, costPerMinute: 0.034 })
    await saveSettings(env, { voiceModel: "gpt-realtime-2.1" })
    expect(await voiceUsage(env, true)).toMatchObject({ model: "gpt-realtime-2.1", measured: false, costPerMinute: 0.1 })
    await call(env, "gpt-realtime-2.1-mini")
    expect((await voiceUsage(env, true)).measured).toBe(false) // a mini call doesn't price the full model
    await call(env, "gpt-realtime-2.1")
    const u = await voiceUsage(env, true)
    expect(u.measured).toBe(true)
    expect(u.costPerMinute).toBeCloseTo(callCost(usage, 120, "gpt-realtime-2.1") / 2, 6)
  })

  it("sends only the allowlisted model to OpenAI and stores it on the call", async () => {
    const { env } = setup()
    await saveSettings(env, { voiceModel: "gpt-realtime-2.1" })
    let sent: { session: { model: string } } | undefined
    const real = globalThis.fetch
    globalThis.fetch = (async (_u: unknown, init?: RequestInit) => {
      sent = JSON.parse(String(init?.body))
      return new Response(JSON.stringify({ value: "secret", expires_at: 1 }))
    }) as typeof fetch
    try {
      const r = await createVoiceSession(env, true)
      expect(r.status).toBe(200)
      expect(sent!.session.model).toBe("gpt-realtime-2.1")
      expect((r.body as { model: string }).model).toBe("gpt-realtime-2.1")
      const row = await env.DB.prepare(`SELECT model FROM voice_calls`).first<{ model: string }>()
      expect(row!.model).toBe("gpt-realtime-2.1")
    } finally {
      globalThis.fetch = real
    }
  })

  it("never uses Full for someone who isn't the admin (#167)", async () => {
    const { env } = setup()
    await saveSettings(env, { voiceModel: "gpt-realtime-2.1" })
    expect(await voiceUsage(env, false)).toMatchObject({ model: "gpt-realtime-2.1-mini", costPerMinute: 0.034 })
    let sent: { session: { model: string } } | undefined
    const real = globalThis.fetch
    globalThis.fetch = (async (_u: unknown, init?: RequestInit) => {
      sent = JSON.parse(String(init?.body))
      return new Response(JSON.stringify({ value: "secret", expires_at: 1 }))
    }) as typeof fetch
    try {
      const r = await createVoiceSession(env, false)
      expect(r.status).toBe(200)
      expect(sent!.session.model).toBe("gpt-realtime-2.1-mini")
      expect((await env.DB.prepare(`SELECT model FROM voice_calls`).first<{ model: string }>())!.model).toBe("gpt-realtime-2.1-mini")
    } finally {
      globalThis.fetch = real
    }
  })
})
