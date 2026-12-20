import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { PRIORITIES } from "@shared/model"
import { askCard, getCard, listCards, setPriority, updateCardByAgent } from "./cards"
import type { Env } from "./env"
import { cardText, priorityLine } from "./mcp"
import { fakeD1 } from "./test/fake-d1"

function setup() {
  const { db, DB } = fakeD1()
  for (const f of readdirSync("migrations").sort()) db.exec(readFileSync(join("migrations", f), "utf8"))
  return { db, env: { DB, VIEWER: { person: "me", userId: null } } as unknown as Env }
}
const base = { project: "p", type: "question" as const, why: "w", defaultAction: "d", kind: "ideas" as const, effort: "minute" as const, force: true }
const ask = async (env: Env, text: string, extra: Partial<Parameters<typeof askCard>[1]> = {}) => {
  const r = await askCard(env, { ...base, ask: text, ...extra })
  if (r.outcome !== "created") throw new Error(r.outcome)
  return r.card
}

describe("card priority", () => {
  it("has three levels, normal by default", async () => {
    expect(PRIORITIES.map((p) => p.id)).toEqual(["high", "normal", "low"])
    const { env } = setup()
    expect((await ask(env, "Plain card")).priority).toBe("normal")
  })

  it("is set on ask, changed on update, and read back", async () => {
    const { env } = setup()
    const c = await ask(env, "Needs a look", { priority: "high" })
    expect(c.priority).toBe("high")
    const u = await updateCardByAgent(env, c.id, { priority: "low" }, "agent")
    expect(u?.priority).toBe("low")
    expect((await getCard(env, c.id))?.priority).toBe("low")
    // An update that doesn't mention it leaves it alone.
    expect((await updateCardByAgent(env, c.id, { why: "new" }, "agent"))?.priority).toBe("low")
  })

  it("shows in the text agents read (check, list_cards, get_card)", async () => {
    const { env } = setup()
    const hi = await ask(env, "Urgent-ish", { priority: "high" })
    const plain = await ask(env, "Plain")
    expect(cardText(hi)).toContain("high priority")
    expect(cardText(hi, true)).toContain("high priority")
    expect(cardText(plain)).not.toContain("priority")
  })

  it("lets the user change it and logs it", async () => {
    const { db, env } = setup()
    const c = await ask(env, "A card")
    expect((await setPriority(env, c.id, "high"))?.priority).toBe("high")
    expect(db.prepare(`SELECT body FROM card_events WHERE type = 'priority'`).all()).toEqual([{ body: "normal → high" }])
  })

  it("orders focus by blocking, then priority, then effort", async () => {
    const { env } = setup()
    const normal = await ask(env, "Normal tap", { effort: "tap" })
    const low = await ask(env, "Low tap", { effort: "tap", priority: "low" })
    const high = await ask(env, "High think", { effort: "think", priority: "high" })
    const highTap = await ask(env, "High tap", { effort: "tap", priority: "high" })
    const blockingLow = await ask(env, "Blocking low think", { effort: "think", priority: "low", blocking: true })
    const ids = (await listCards(env, { status: ["waiting"], order: "focus" })).map((c) => c.id)
    expect(ids).toEqual([blockingLow.id, highTap.id, high.id, normal.id, low.id])
  })

  it("filters by priority", async () => {
    const { env } = setup()
    await ask(env, "One")
    const hi = await ask(env, "Two", { priority: "high" })
    const lo = await ask(env, "Three", { priority: "low" })
    const got = await listCards(env, { priority: ["high", "low"], order: "focus" })
    expect(got.map((c) => c.id)).toEqual([hi.id, lo.id])
  })

  it("states the level in the ask reply, and nudges when it was left at normal (#253)", () => {
    expect(priorityLine("normal")).toBe("Priority: normal. Set high with update_card if waiting has a real cost (a deadline, money, work waiting).")
    expect(priorityLine("high")).toBe("Priority: high.")
    expect(priorityLine("low")).toBe("Priority: low.")
  })
})
