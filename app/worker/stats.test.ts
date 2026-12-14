import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import type { Env } from "./env"
import { getStats, weekStart } from "./stats"
import { fakeD1 } from "./test/fake-d1"

const H = 3_600_000
const DAY = 24 * H

describe("getStats", () => {
  const { db, DB, counter } = fakeD1()
  for (const f of readdirSync("migrations").sort()) db.exec(readFileSync(join("migrations", f), "utf8"))
  const env = { DB, VIEWER: { person: "me", userId: null } } as unknown as Env
  const thisWeek = weekStart(Date.now())
  const card = db.prepare(
    `INSERT INTO cards (project_id, type, ask, why, default_action, default_at, kind, effort, status, answer, created_at, answered_at, updated_at)
     VALUES (?, ?, 'a', 'w', 'd', 0, ?, 'tap', ?, ?, ?, ?, ?)`,
  )
  db.exec(`INSERT INTO projects (id, name, created_at, last_activity_at) VALUES ('p', 'Alpha', 1, 1), ('q', 'Beta', 1, 1)`)
  // This week: answered after 1h, 3h (project p, ideas) and 8h (q, design); picked_up counts as answered.
  card.run("p", "question", "ideas", "answered", "{}", thisWeek + 1, thisWeek + 1 + H, 0)
  card.run("p", "offer", "ideas", "picked_up", "{}", thisWeek + 1, thisWeek + 1 + 3 * H, 0)
  card.run("q", "approval", "design", "answered", "{}", thisWeek + 1, thisWeek + 1 + 8 * H, 0)
  // Last week: one answered, one task done, one task the user could not do (not counted), one declined, one defaulted.
  const lw = thisWeek - 3 * DAY
  card.run("q", "question", "design", "answered", "{}", lw, lw + 2 * H, 0)
  card.run("p", "task", "only_you", "answered", '{"choice":"Done"}', lw, lw + H, 0)
  card.run("p", "task", "only_you", "answered", `{"choice":"Can't do"}`, lw, lw + H, 0)
  card.run("p", "question", "ideas", "declined", null, lw, lw + H, 0)
  card.run("p", "question", "ideas", "defaulted", null, lw, null, lw + H)
  // Far outside the 12-week window.
  card.run("p", "question", "ideas", "answered", "{}", 1000, 2000, 0)
  db.exec(`INSERT INTO feedback_threads (id, project_id, title, created_at, updated_at) VALUES (1, 'p', 't', 1, 1)`)
  const item = db.prepare(`INSERT INTO feedback_items (thread_id, author, body, created_at, updated_at) VALUES (1, ?, 'x', ?, ?)`)
  item.run("me", thisWeek + 5, 0)
  item.run("me", lw, 0)
  item.run("me", lw + 1, 0)
  item.run("agent", lw, 0)

  it("counts per week, matching the rows in the database", async () => {
    const s = await getStats(env, 12)
    expect(s.weeks).toHaveLength(12)
    const last = s.weeks[11]
    const prev = s.weeks[10]
    expect(last).toMatchObject({ start: thisWeek, answered: 3, tasks: 0, feedback: 1 })
    expect(prev).toMatchObject({ start: thisWeek - 7 * DAY, answered: 1, tasks: 1, feedback: 2 })
    expect(s.totals).toEqual({ answered: 4, tasks: 1, feedback: 3 })
    expect(s.weeks.slice(0, 10).every((w) => !w.answered && !w.tasks && !w.feedback)).toBe(true)
  })

  it("gives average and median answer time overall, per project and per kind", async () => {
    const { answerTime: t } = await getStats(env, 12)
    // 1h, 3h, 8h, 2h
    expect(t).toMatchObject({ count: 4, avgMs: 3.5 * H, medianMs: 2.5 * H })
    expect(t.byProject).toEqual([
      { id: "p", name: "Alpha", count: 2, avgMs: 2 * H, medianMs: 2 * H },
      { id: "q", name: "Beta", count: 2, avgMs: 5 * H, medianMs: 5 * H },
    ])
    expect(t.byKind.map((k) => [k.id, k.count])).toEqual([["design", 2], ["ideas", 2]])
  })

  it("counts answered, defaulted and declined cards, tasks excluded", async () => {
    expect((await getStats(env, 12)).outcomes).toEqual({ answered: 4, defaulted: 1, declined: 1 })
  })

  it("uses three queries and weeks outside the range are left out", async () => {
    counter.queries = 0
    const s = await getStats(env, 2)
    expect(counter.queries).toBe(3)
    expect(s.weeks).toHaveLength(2)
    expect(s.totals).toEqual({ answered: 4, tasks: 1, feedback: 3 })
  })
})

describe("weekStart", () => {
  it("is Monday 00:00 UTC", () => {
    const d = new Date(weekStart(Date.UTC(2026, 11, 13, 15)))
    expect([d.getUTCDay(), d.getUTCHours(), d.getUTCDate()]).toEqual([1, 0, 7])
  })
})
