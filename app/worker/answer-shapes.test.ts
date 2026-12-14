import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { answerCard, getCard } from "./cards"
import type { Env } from "./env"
import { fakeD1 } from "./test/fake-d1"

// What agents get back for the three ways of answering: a choice, own words only, and both.
describe("answering a card", () => {
  it("keeps a choice, own text, and both", async () => {
    const { db, DB } = fakeD1()
    for (const f of readdirSync("migrations").sort()) db.exec(readFileSync(join("migrations", f), "utf8"))
    db.exec(`INSERT INTO projects (id, name, created_at, last_activity_at) VALUES ('p', 'P', 1, 1)`)
    for (const id of [1, 2, 3]) {
      db.prepare(
        `INSERT INTO cards (id, project_id, type, ask, why, default_action, default_at, kind, effort, status, created_at, updated_at, choices)
         VALUES (?, 'p', 'question', 'Which?', 'w', 'do it', ?, 'ideas', 'tap', 'waiting', 1, 1, '["A","B"]')`,
      ).run(id, Date.now() + 100000)
    }
    const env = { DB, VIEWER: { person: "me", userId: null } } as unknown as Env
    await answerCard(env, 1, { choice: "A", via: "tap" })
    await answerCard(env, 2, { text: "Neither: C", via: "text" })
    await answerCard(env, 3, { choice: "B", text: "after the release", via: "text" })
    expect((await getCard(env, 1))!.answer).toMatchObject({ choice: "A" })
    const own = (await getCard(env, 2))!.answer!
    expect(own.text).toBe("Neither: C")
    expect(own.choice).toBeUndefined()
    expect((await getCard(env, 3))!.answer).toMatchObject({ choice: "B", text: "after the release" })
  })
})
