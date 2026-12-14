import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { addCardLink, addContext, askCard, getCard, getEvents, parseProjectPatch, requestMoreInfo, setPriority, updateCardByAgent } from "./cards"
import type { Env } from "./env"
import { fakeD1 } from "./test/fake-d1"
import { parseLink } from "@shared/links"

function setup() {
  const { db, DB } = fakeD1()
  for (const f of readdirSync("migrations").sort()) db.exec(readFileSync(join("migrations", f), "utf8"))
  return { env: { DB, VIEWER: { person: "me", userId: null } } as unknown as Env }
}
const base = { project: "p", type: "question" as const, why: "w", defaultAction: "d", kind: "ideas" as const, effort: "minute" as const, force: true }
const ask = async (env: Env, text: string, extra: Partial<Parameters<typeof askCard>[1]> = {}) => {
  const r = await askCard(env, { ...base, ask: text, ...extra })
  if (r.outcome !== "created") throw new Error(r.outcome)
  return r.card
}
const events = async (env: Env, id: number, type: string) => (await getEvents(env, id)).filter((e) => e.type === type)

describe("addContext", () => {
  it("answers the open question and puts the card back to waiting", async () => {
    const { env } = setup()
    const c = await ask(env, "Pick one", { choices: ["A", "B"], recommended: "A" })
    await requestMoreInfo(env, c.id, "Why?")
    const r = await addContext(env, c.id, { answer: "Because." }, "agent")
    expect(r?.status).toBe("waiting")
    expect(r?.followups[0]).toMatchObject({ q: "Why?", a: "Because." })
    expect(r?.recommended).toBe("A")
  })
  it("clears the old pick when new choices no longer include it", async () => {
    const { env } = setup()
    const c = await ask(env, "Pick one", { choices: ["A", "B"], recommended: "A" })
    const r = await addContext(env, c.id, { answer: "Changed.", choices: ["B", "C"] }, "agent")
    expect(r?.choices).toEqual(["B", "C"])
    expect(r?.recommended).toBeNull()
    expect((await events(env, c.id, "context_added"))[0].body).toContain("Pick cleared")
  })
  it("keeps the pick when it is still a choice, and replaces it when sent", async () => {
    const { env } = setup()
    const c = await ask(env, "Pick one", { choices: ["A", "B"], recommended: "A" })
    expect((await addContext(env, c.id, { answer: "Added C.", choices: ["A", "B", "C"] }, "agent"))?.recommended).toBe("A")
    expect((await addContext(env, c.id, { answer: "Now C.", recommended: "C" }, "agent"))?.recommended).toBe("C")
  })
  it("clears the pick when sent empty", async () => {
    const { env } = setup()
    const c = await ask(env, "Pick one", { choices: ["A", "B"], recommended: "A" })
    expect((await addContext(env, c.id, { answer: "No pick now.", recommended: "" }, "agent"))?.recommended).toBeNull()
  })
})

describe("links on cards", () => {
  it("linking the same thing twice logs one event", async () => {
    const { env } = setup()
    const c = await ask(env, "Link me")
    const pr = parseLink("https://github.com/o/r/pull/5")!
    await addCardLink(env, c.id, pr, "agent")
    await addCardLink(env, c.id, parseLink("https://github.com/o/r/pull/5/files")!, "agent")
    expect(await events(env, c.id, "linked")).toHaveLength(1)
    // New info (a state) is a real change.
    await addCardLink(env, c.id, { ...pr, state: "merged" }, "agent")
    expect(await events(env, c.id, "linked")).toHaveLength(2)
  })
})

describe("priority follow-ups", () => {
  it("update_card ignores priority on a card that is no longer waiting", async () => {
    const { env } = setup()
    const c = await ask(env, "Old")
    await env.DB.prepare(`UPDATE cards SET status = 'answered' WHERE id = ?`).bind(c.id).run()
    expect((await updateCardByAgent(env, c.id, { priority: "high", note: "x" }, "agent"))?.priority).toBe("normal")
  })
  it("setPriority bumps updated_at", async () => {
    const { env } = setup()
    const c = await ask(env, "Bump")
    await env.DB.prepare(`UPDATE cards SET updated_at = 1 WHERE id = ?`).bind(c.id).run()
    expect((await setPriority(env, c.id, "high"))?.updatedAt).toBeGreaterThan(1)
  })
  it("a near-duplicate that raises priority logs an event", async () => {
    const { env } = setup()
    const c = await ask(env, "Should we ship the new login page today?")
    const r = await askCard(env, { ...base, force: false, ask: "Should we ship the new login page today?", priority: "high" })
    expect(r.outcome).toBe("merged")
    expect((await getCard(env, c.id))?.priority).toBe("high")
    expect(await events(env, c.id, "priority")).toHaveLength(1)
  })
})

describe("ask's duplicate check (#83: titles first, then the one card)", () => {
  it("returns the whole declined or answered card, and the closest match", async () => {
    const { env } = setup()
    const no = await ask(env, "Should we add dark mode to the settings page?", { details: "Long details", choices: ["Yes", "No"] })
    await env.DB.prepare(`UPDATE cards SET status = 'declined', decline_reason = 'Not now' WHERE id = ?`).bind(no.id).run()
    await ask(env, "Something else entirely about billing")
    const r = await askCard(env, { ...base, force: false, ask: "Should we add dark mode to the settings page?" })
    expect(r.outcome).toBe("declined_before")
    if (r.outcome !== "declined_before") return
    expect(r.card).toMatchObject({ id: no.id, details: "Long details", choices: ["Yes", "No"], declineReason: "Not now", projectName: "p" })

    const yes = await ask(env, "Use Postgres for the analytics store?")
    await ask(env, "Use Postgres for the analytics store or something?")
    await env.DB.prepare(`UPDATE cards SET status = 'answered' WHERE id = ?`).bind(yes.id).run()
    const again = await askCard(env, { ...base, force: false, ask: "Use Postgres for the analytics store?" })
    expect(again.outcome).toBe("answered_before")
    if (again.outcome === "answered_before") expect(again.card.id).toBe(yes.id)
  })
})

describe("project PATCH body", () => {
  it("accepts good fields", () => {
    expect(parseProjectPatch({ guidelines: "Be brief", stage: "live", interrupt: false })).toMatchObject({ ok: true })
  })
  it("rejects wrong types and long guidelines", () => {
    expect(parseProjectPatch({ guidelines: 5 })).toMatchObject({ ok: false })
    expect(parseProjectPatch({ guidelines: "x".repeat(4001) })).toMatchObject({ ok: false })
    expect(parseProjectPatch({ stage: "weird" })).toMatchObject({ ok: false })
    expect(parseProjectPatch({ interrupt: "yes" })).toMatchObject({ ok: false })
    expect(parseProjectPatch(null)).toMatchObject({ ok: false })
  })
})
