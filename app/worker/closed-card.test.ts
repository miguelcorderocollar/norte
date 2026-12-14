import { describe, expect, it } from "vitest"
import type { Env } from "./env"
import { fakeD1 } from "./test/fake-d1"
import worker from "./index"

// The app can't answer, decline or snooze a card an agent already acted on, and a replayed offline tap
// never overwrites a decision. A live "Change answer" on an answered card still works.
describe("closed cards", () => {
  const { DB, db } = fakeD1()
  const env = { DB, VIEWER: { person: "me", userId: null }, DEV_MODE: "true", DEV_MCP_TOKEN: "dev-token", BETTER_AUTH_SECRET: `closed-${"x".repeat(32)}`, ALLOWED_GITHUB: "someone", EMAIL_FROM: "x <x@example.com>" } as unknown as Env
  const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext
  const post = async (path: string, body: unknown) => {
    const res = await worker.fetch(new Request(`http://localhost:5173/api${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), env, ctx)
    return { status: res.status, json: (await res.json().catch(() => null)) as { error?: string } | null }
  }
  const status = (id: number) => (db.prepare(`SELECT status FROM cards WHERE id = ?`).get(id) as { status: string }).status

  it("refuses withdrawn and picked-up cards with a 409 and a short message", async () => {
    await post("/dev/seed?reset=1", {})
    const id = (db.prepare(`SELECT id FROM cards WHERE status = 'waiting' LIMIT 1`).get() as { id: number }).id
    for (const s of ["withdrawn", "picked_up"]) {
      db.prepare(`UPDATE cards SET status = ? WHERE id = ?`).run(s, id)
      for (const [path, body] of [[`/cards/${id}/answer`, { text: "yes" }], [`/cards/${id}/decline`, {}], [`/cards/${id}/defer`, { until: Date.now() + 1e6 }]] as const) {
        const r = await post(path, body)
        expect([path, r.status, r.json?.error]).toEqual([path, 409, `That card is already ${s.replace("_", " ")}.`])
      }
      expect(status(id)).toBe(s)
    }
  })

  it("lets a live tap change an answer, but refuses the same tap as an offline replay", async () => {
    await post("/dev/seed?reset=1", {})
    const id = (db.prepare(`SELECT id FROM cards WHERE status = 'waiting' LIMIT 1`).get() as { id: number }).id
    expect((await post(`/cards/${id}/answer`, { text: "first" })).status).toBe(200)
    expect((await post(`/cards/${id}/answer`, { text: "changed" })).status).toBe(200)
    const replay = await post(`/cards/${id}/answer`, { text: "late", replay: true })
    expect(replay.status).toBe(409)
    expect(replay.json?.error).toContain("already answered")
    const events = db.prepare(`SELECT body FROM card_events WHERE card_id = ? AND body LIKE 'late%'`).all(id)
    expect(events).toHaveLength(0)
  })
})
