import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { answerCard, replayConflict } from "./cards"
import type { Env } from "./env"
import { fakeD1 } from "./test/fake-d1"

function setup() {
  const { db, DB } = fakeD1()
  for (const f of readdirSync("migrations").sort()) db.exec(readFileSync(join("migrations", f), "utf8"))
  db.exec(`INSERT INTO projects (id, name, created_at, last_activity_at) VALUES ('p', 'P', 1, 1)`)
  db.prepare(
    `INSERT INTO cards (id, project_id, type, ask, why, default_action, default_at, kind, effort, status, created_at, updated_at)
     VALUES (1, 'p', 'question', 'Ship it?', 'w', 'do it', ?, 'ideas', 'tap', 'waiting', 1, 1)`,
  ).run(Date.now() + 1000)
  return { db, env: { DB, VIEWER: { person: "me", userId: null } } as unknown as Env }
}

describe("replayConflict", () => {
  it("lets a replay through while the card is open", async () => {
    const { env } = setup()
    expect(await replayConflict(env, 1)).toBeNull()
  })
  it("refuses a replay once the card is answered, withdrawn or picked up", async () => {
    const { db, env } = setup()
    await answerCard(env, 1, { text: "yes", via: "text" })
    expect(await replayConflict(env, 1)).toContain("already answered")
    for (const status of ["withdrawn", "picked_up"]) {
      db.prepare(`UPDATE cards SET status = ? WHERE id = 1`).run(status)
      expect(await replayConflict(env, 1)).toContain(`already ${status.replace("_", " ")}`)
    }
  })
})
