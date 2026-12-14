import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { getCard } from "./cards"
import type { Env } from "./env"
import { seed } from "./seed"
import { getSettings, parseSettings } from "./settings"
import { fakeD1 } from "./test/fake-d1"

// The dev seed is what agents screenshot: every state should be there, and a reset should give the same ids.
describe("dev seed", () => {
  it("covers every card status and is the same after a reset", async () => {
    const { db, DB } = fakeD1()
    for (const f of readdirSync("migrations").sort())
      db.exec(readFileSync(join("migrations", f), "utf8"))
    const env = { DB, VIEWER: { person: "me", userId: null } } as unknown as Env
    const first = await seed(env, true)
    expect(first).toMatchObject({ seeded: true })
    expect(await seed(env)).toMatchObject({ skipped: true })
    const again = await seed(env, true)
    expect(again).toEqual(first)

    // A new person hasn't seen the welcome tour (#200); demo data marks it seen so it doesn't cover screenshots.
    expect(parseSettings(null).welcomeSeen).toBe(false)
    expect((await getSettings(env)).welcomeSeen).toBe(true)

    const paths = (first as { paths: Record<string, string> }).paths
    const status = async (key: string) =>
      (await getCard(env, Number(paths[key].split("/").pop())))?.status
    expect(await status("cardAnswered")).toBe("answered")
    expect(await status("cardPickedUp")).toBe("picked_up")
    expect(await status("cardDeclined")).toBe("declined")
    expect(await status("cardDefaulted")).toBe("defaulted")
    expect(await status("cardWithdrawn")).toBe("withdrawn")
    expect(await status("cardNeedsInfo")).toBe("needs_info")
    expect(await status("cardBlocking")).toBe("waiting")

    const one = <T>(sql: string) => env.DB.prepare(sql).first<T>()
    expect(
      (await one<{ n: number }>(`SELECT COUNT(*) AS n FROM project_icons`))?.n
    ).toBe(2)
    expect(
      (
        await one<{ n: number }>(
          `SELECT COUNT(DISTINCT status) AS n FROM feedback_items`
        )
      )?.n
    ).toBe(5)
    expect(
      (
        await one<{ n: number }>(
          `SELECT COUNT(*) AS n FROM feedback_threads WHERE is_inbox = 1`
        )
      )?.n
    ).toBe(1)
    expect(
      (await one<{ n: number }>(`SELECT COUNT(*) AS n FROM voice_calls`))?.n
    ).toBe(3)
    expect(
      (
        await one<{ n: number }>(
          `SELECT COUNT(*) AS n FROM cards WHERE deferred_until > 0`
        )
      )?.n
    ).toBe(1)
  })
})
