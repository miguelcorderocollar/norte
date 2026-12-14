import { describe, expect, it } from "vitest"
import type { Env } from "./env"
import { fakeD1 } from "./test/fake-d1"
import worker from "./index"

// A phone may send the same note twice (a lost reply, a replay after a reload). With a clientId it is filed once.
describe("idempotent sends", () => {
  const { DB, db } = fakeD1()
  const env = { DB, VIEWER: { person: "me", userId: null }, DEV_MODE: "true", DEV_MCP_TOKEN: "dev-token", BETTER_AUTH_SECRET: `once-${"x".repeat(32)}`, ALLOWED_GITHUB: "someone", EMAIL_FROM: "x <x@example.com>" } as unknown as Env
  const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext
  const post = async (path: string, body: unknown) => {
    const res = await worker.fetch(new Request(`http://localhost:5173/api${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), env, ctx)
    return { status: res.status, json: (await res.json()) as Record<string, unknown> }
  }
  const count = (sql: string, ...a: unknown[]) => (db.prepare(sql).get(...a) as { n: number }).n

  it("files a thread note, a comment and a card note once per clientId", async () => {
    await post("/dev/seed?reset=1", {})
    const cardId = (db.prepare(`SELECT id FROM cards WHERE status = 'waiting' LIMIT 1`).get() as { id: number }).id
    const threadId = (db.prepare(`SELECT id FROM feedback_threads LIMIT 1`).get() as { id: number }).id

    const a = await post(`/feedback/${threadId}/items`, { body: "dup note", clientId: "c-1" })
    const b = await post(`/feedback/${threadId}/items`, { body: "dup note", clientId: "c-1" })
    expect(b.json.itemId).toBe(a.json.itemId)
    expect(count(`SELECT COUNT(*) n FROM feedback_items WHERE body = 'dup note'`)).toBe(1)
    await post(`/feedback/${threadId}/items`, { body: "other", clientId: "c-2" })
    await post(`/feedback/${threadId}/items`, { body: "no id" })
    await post(`/feedback/${threadId}/items`, { body: "no id" })
    expect(count(`SELECT COUNT(*) n FROM feedback_items WHERE body = 'no id'`)).toBe(2)

    const itemId = a.json.itemId as number
    for (let i = 0; i < 3; i++) expect((await post(`/feedback/items/${itemId}/comments`, { body: "dup comment", clientId: "c-3" })).status).toBe(200)
    expect(count(`SELECT COUNT(*) n FROM feedback_comments WHERE body = 'dup comment'`)).toBe(1)

    for (let i = 0; i < 3; i++) await post(`/cards/${cardId}/note`, { body: "dup card note", clientId: "c-4" })
    expect(count(`SELECT COUNT(*) n FROM card_events WHERE card_id = ? AND body = 'dup card note'`, cardId)).toBe(1)
  })

  it("gives the claim back when the write fails, so a retry goes through; a missing note is a 404", async () => {
    const missing = await post(`/feedback/items/999999/comments`, { body: "x", clientId: "c-5" })
    expect(missing.status).toBe(404)
    expect(count(`SELECT COUNT(*) n FROM client_sends WHERE client_id LIKE '%c-5'`)).toBe(0)
  })
})
