import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import type { Env } from "./env"
import { runScheduler } from "./notify"

import { fakeD1 } from "./test/fake-d1"

describe("runScheduler", () => {
  it("handles 100 expiring cards in a bounded number of queries", async () => {
    const { db, counter, DB } = fakeD1()
    for (const f of readdirSync("migrations").sort()) db.exec(readFileSync(join("migrations", f), "utf8"))
    db.exec(`INSERT INTO projects (id, name, created_at, last_activity_at, defaults_on_at) VALUES ('p', 'P', 1, 1, 1)`)
    const ins = db.prepare(
      `INSERT INTO cards (project_id, type, ask, why, default_action, default_at, kind, effort, status, created_at, updated_at)
       VALUES ('p', 'question', ?, 'w', 'do it', ?, 'ideas', 'tap', 'waiting', 1, 1)`,
    )
    for (let i = 0; i < 100; i++) ins.run(`expired ${i}`, 1)
    for (let i = 0; i < 100; i++) ins.run(`fresh ${i}`, Date.now() + 1e9)
    db.prepare(`INSERT INTO settings (person, data) VALUES ('me', ?)`).run(JSON.stringify({ notifyMode: "every", quietHours: null, windows: [] }))

    const env = { DB, VIEWER: { person: "me", userId: null } } as unknown as Env
    const res = await runScheduler(env)
    console.log("queries:", counter.queries)

    expect(res.defaulted).toBe(100)
    expect(counter.queries).toBeLessThan(20)
    expect(db.prepare(`SELECT COUNT(*) n FROM cards WHERE status='defaulted'`).get()).toEqual({ n: 100 })
    expect(db.prepare(`SELECT COUNT(*) n FROM card_events WHERE type='defaulted'`).get()).toEqual({ n: 100 })
    expect(db.prepare(`SELECT COUNT(*) n FROM cards WHERE status='waiting' AND notified_at IS NOT NULL`).get()).toEqual({ n: 100 })
    expect(db.prepare(`SELECT COUNT(*) n FROM notifications`).get()).toEqual({ n: 1 })
  })

  // #83: most ticks have nothing due and shouldn't read cards (or the clock).
  function setup(settings: object) {
    const { db, counter, DB } = fakeD1()
    for (const f of readdirSync("migrations").sort()) db.exec(readFileSync(join("migrations", f), "utf8"))
    db.exec(`INSERT INTO projects (id, name, created_at, last_activity_at) VALUES ('p', 'P', 1, 1)`)
    db.prepare(`INSERT INTO settings (person, data) VALUES ('me', ?)`).run(JSON.stringify({ quietHours: null, windows: [], timezone: "UTC", ...settings }))
    const card = (notified: number | null) => {
      const r = db
        .prepare(
          `INSERT INTO cards (project_id, type, ask, why, default_action, default_at, kind, effort, status, notified_at, created_at, updated_at)
           VALUES ('p', 'question', 'a', 'w', 'd', ?, 'ideas', 'tap', 'waiting', ?, 1, 1)`,
        )
        .run(Date.now() + 1e9, notified)
      // Who was told is per person since #88.
      if (notified !== null) db.prepare(`INSERT INTO card_notified (person, card_id, at) VALUES ('me', ?, ?)`).run(r.lastInsertRowid, notified)
      return r
    }
    return { db, counter, env: { DB, VIEWER: { person: "me", userId: null } } as unknown as Env, card }
  }
  const at = (hhmm: string) => Date.parse(`2026-12-14T${hhmm}:00Z`)

  it("stops after a few queries when nothing is new", async () => {
    const { counter, env, card } = setup({ notifyMode: "digest", digestTimes: ["09:00"] })
    card(5)
    const before = counter.calls
    expect(await runScheduler(env, at("09:10"))).toEqual({ defaulted: 0, sent: null })
    // Round trips: defaults, their events and the event-log prune are one batch (#153).
    expect(counter.calls - before).toBeLessThanOrEqual(3)
  })

  it("sends the digest once in its hour, and nothing outside it", async () => {
    const { db, env, card } = setup({ notifyMode: "digest", digestTimes: ["09:00"] })
    card(null)
    expect((await runScheduler(env, at("08:50"))).sent).toBeNull()
    expect((await runScheduler(env, at("09:05"))).sent).not.toBeNull()
    card(null)
    expect((await runScheduler(env, at("09:20"))).sent).toBeNull() // slot used
    expect(db.prepare(`SELECT COUNT(*) n FROM notifications`).get()).toEqual({ n: 1 })
  })
})
