import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { ackCard, answerCard, checkForAgent, declineCard, undoAnswer } from "./cards"
import type { Env } from "./env"
import { fakeD1 } from "./test/fake-d1"

function setup() {
  const { db, DB } = fakeD1()
  for (const f of readdirSync("migrations").sort()) db.exec(readFileSync(join("migrations", f), "utf8"))
  db.exec(`INSERT INTO projects (id, name, created_at, last_activity_at) VALUES ('p', 'P', 1, 1)`)
  const soon = Date.now() + 1000
  db.prepare(
    `INSERT INTO cards (id, project_id, type, ask, why, default_action, default_at, kind, effort, status, created_at, updated_at)
     VALUES (1, 'p', 'question', 'Ship it?', 'w', 'do it', ?, 'ideas', 'tap', 'waiting', 1, 1)`,
  ).run(soon)
  return { db, env: { DB, VIEWER: { person: "me", userId: null } } as unknown as Env, soon }
}
const row = (db: ReturnType<typeof setup>["db"]) => db.prepare(`SELECT * FROM cards WHERE id = 1`).get() as Record<string, unknown>

describe("undoAnswer", () => {
  it("puts an answered card back to waiting, clears the answer and logs it", async () => {
    const { db, env } = setup()
    await answerCard(env, 1, { text: "yes", via: "call" })
    const res = await undoAnswer(env, 1)
    expect(res.ok).toBe(true)
    expect(row(db)).toMatchObject({ status: "waiting", answer: null, answered_at: null, delivered_at: null })
    expect(db.prepare(`SELECT body FROM card_events WHERE type = 'undone'`).all()).toEqual([{ body: "Took back the answer" }])
    expect((await checkForAgent(env, undefined, "a")).answered).toEqual([])
    expect(db.prepare(`SELECT COUNT(*) n FROM notifications`).get()).toEqual({ n: 0 })
  })

  it("puts a declined card back to waiting and clears the reason", async () => {
    const { db, env } = setup()
    await declineCard(env, 1, "not now")
    expect((await undoAnswer(env, 1)).ok).toBe(true)
    expect(row(db)).toMatchObject({ status: "waiting", decline_reason: null, delivered_at: null })
    expect(db.prepare(`SELECT body FROM card_events WHERE type = 'undone'`).all()).toEqual([{ body: "Took back the decline" }])
    expect((await checkForAgent(env, undefined, "a")).outcomes).toEqual([])
  })

  it("refuses once an agent's check has delivered the answer", async () => {
    const { db, env } = setup()
    await answerCard(env, 1, { text: "yes", via: "call" })
    expect((await checkForAgent(env, undefined, "a")).answered).toHaveLength(1)
    const res = await undoAnswer(env, 1)
    expect(res).toMatchObject({ ok: false, status: 409, error: "An agent already has this answer." })
    expect(row(db)).toMatchObject({ status: "answered", answer: expect.anything() })
  })

  it("refuses once an agent picked it up", async () => {
    const { db, env } = setup()
    await answerCard(env, 1, { text: "yes", via: "call" })
    await ackCard(env, 1, "on it", "agent")
    const res = await undoAnswer(env, 1)
    expect(res).toMatchObject({ ok: false, status: 409, error: "An agent already picked this up." })
    expect(row(db)).toMatchObject({ status: "picked_up" })
  })

  it("refuses a card that is still waiting", async () => {
    const { env } = setup()
    expect(await undoAnswer(env, 1)).toMatchObject({ ok: false, status: 409 })
  })

  it("moves a default that would fire right away, and restores a snooze the answer cleared", async () => {
    const { db, env } = setup()
    const snooze = Date.now() + 5 * 3_600_000
    await answerCard(env, 1, { text: "yes", via: "call" })
    db.prepare(`UPDATE cards SET default_at = 1 WHERE id = 1`).run()
    await undoAnswer(env, 1, { deferredUntil: snooze })
    const r = row(db)
    expect(r.deferred_until).toBe(snooze)
    expect(r.default_at as number).toBeGreaterThan(Date.now() + 3_000_000)
  })
})
