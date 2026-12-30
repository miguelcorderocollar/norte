import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { MCP_SCOPE_IDS } from "@shared/model"
import { addContext, answerCard, askCard, getCard, getEvents, getProject, parseProjectPatch, reopenCardByAgent, requestMoreInfo, undoAnswer, updateCardByAgent, updateProjectSettings, type AskInput } from "./cards"
import type { Env } from "./env"
import { buildServer } from "./mcp"
import { runScheduler } from "./notify"
import { fakeD1 } from "./test/fake-d1"

// Going ahead without an answer is opt-in per project (#264).
const DAY = 86_400_000
const START = Date.parse("2027-01-04T10:00:00Z")
beforeEach(() => void vi.useFakeTimers({ now: START, toFake: ["Date"] }))
afterEach(() => void vi.useRealTimers())
const later = (days: number) => vi.setSystemTime(Date.now() + days * DAY)

function setup() {
  const { db, DB } = fakeD1()
  for (const f of readdirSync("migrations").sort()) db.exec(readFileSync(join("migrations", f), "utf8"))
  const env = { DB, VIEWER: { person: "me", userId: null } } as unknown as Env
  const ask = async (over: Partial<AskInput> = {}) => {
    const r = await askCard(env, { project: "p", type: "question", ask: "Which colour?", why: "w", defaultAction: "Use blue.", defaultInDays: 3, kind: "design", effort: "tap", force: true, ...over })
    if (r.outcome !== "created") throw new Error(r.outcome)
    return r.card.id
  }
  const status = async (id: number) => (await getCard(env, id))!.status
  const tick = async () => (await runScheduler(env)).defaulted
  const turn = (on: boolean) => updateProjectSettings(env, "p", { applyDefaults: on })
  const call = async (name: string, args: Record<string, unknown>) => {
    const server = buildServer(env, { name: "test", scopes: new Set(MCP_SCOPE_IDS) }, { waitUntil() {} } as unknown as ExecutionContext)
    const [a, b] = InMemoryTransport.createLinkedPair()
    const client = new Client({ name: "t", version: "1" })
    await Promise.all([server.connect(a), client.connect(b)])
    const r = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean }
    return { text: r.content[0].text, isError: !!r.isError, instructions: client.getInstructions() ?? "" }
  }
  return { db, env, ask, status, tick, turn, call }
}

describe("off (the default)", () => {
  it("a card waits however long it takes, and shows no date", async () => {
    const { env, ask, status, tick } = setup()
    const id = await ask()
    later(400)
    expect(await tick()).toBe(0)
    expect(await status(id)).toBe("waiting")
    expect((await getCard(env, id))!.defaultAt).toBeNull()
  })

  it("covers projects and overdue cards from before the setting", async () => {
    const { db, status, tick } = setup()
    db.exec(`INSERT INTO projects (id, name, created_at, last_activity_at) VALUES ('old', 'Old', 1, 1)`)
    // What the Worker before this one writes: no default_wait_ms.
    db.exec(`INSERT INTO cards (id, project_id, type, ask, why, default_action, default_at, kind, effort, status, created_at, updated_at) VALUES (9, 'old', 'question', 'a', 'w', 'd', 5, 'ideas', 'tap', 'waiting', 1, 1)`)
    expect(await tick()).toBe(0)
    expect(await status(9)).toBe("waiting")
  })
})

describe("on", () => {
  it("applies the default on its date, as before", async () => {
    const { env, ask, status, tick, turn } = setup()
    await ask()
    await turn(true)
    const id = await ask()
    expect((await getCard(env, id))!.defaultAt).toBe(START + 3 * DAY)
    later(2.9)
    expect(await tick()).toBe(0)
    later(0.2)
    await tick()
    expect(await status(id)).toBe("defaulted")
    expect((await getEvents(env, id)).map((e) => e.type)).toEqual(["asked", "defaulted"])
  })

  it("only in the project that has it on", async () => {
    const { ask, status, tick, turn } = setup()
    const here = await ask()
    const there = await ask({ project: "other" })
    await turn(true)
    later(4)
    expect(await tick()).toBe(1)
    expect([await status(here), await status(there)]).toEqual(["defaulted", "waiting"])
  })
})

describe("switching", () => {
  it("on: cards already waiting get their whole wait from that moment", async () => {
    const { db, env, ask, status, tick, turn } = setup()
    const id = await ask()
    const old = await ask({ defaultInDays: 5 })
    db.prepare(`UPDATE cards SET default_wait_ms = NULL WHERE id = ?`).run(old) // asked before the column existed
    later(100)
    await turn(true)
    expect(await tick()).toBe(0)
    expect((await getCard(env, id))!.defaultAt).toBe(START + 103 * DAY)
    expect((await getCard(env, old))!.defaultAt).toBe(START + 105 * DAY)
    later(3.1)
    expect(await tick()).toBe(1)
    expect([await status(id), await status(old)]).toEqual(["defaulted", "waiting"])
  })

  it("saving other settings, or on again, doesn't restart the wait; a new wait time doesn't move cards", async () => {
    const { env, ask, turn } = setup()
    const id = await ask()
    later(10)
    await turn(true)
    const at = (await getCard(env, id))!.defaultAt
    later(1)
    await turn(true)
    await updateProjectSettings(env, "p", { muted: true, defaultWaitDays: 0.01 })
    expect((await getCard(env, id))!.defaultAt).toBe(at)
  })

  it("off: stops defaults for cards already waiting, and on again starts over", async () => {
    const { ask, status, tick, turn } = setup()
    await ask({ project: "p" })
    await turn(true)
    const id = await ask()
    later(2)
    await turn(false)
    later(20)
    expect(await tick()).toBe(0)
    await turn(true)
    later(2.9)
    expect(await tick()).toBe(0)
    later(0.2)
    await tick()
    expect(await status(id)).toBe("defaulted")
  })

  it("off: cards that already went with their default keep their history", async () => {
    const { env, ask, status, tick, turn } = setup()
    const id = await ask()
    await turn(true)
    later(4)
    await tick()
    await turn(false)
    expect(await status(id)).toBe("defaulted")
    expect((await getCard(env, id))!.defaultAction).toBe("Use blue.")
    expect((await getEvents(env, id)).at(-1)!.type).toBe("defaulted")
  })

  it("never fires at once after a reopen, more context, an undo or a first plan", async () => {
    const { env, ask, tick, turn } = setup()
    const [reopened, context, undone, plan] = [await ask(), await ask(), await ask(), await ask({ defaultAction: undefined })]
    await turn(true)
    await answerCard(env, reopened, { choice: "x", via: "tap" })
    await answerCard(env, undone, { choice: "x", via: "tap" })
    await requestMoreInfo(env, context, "why?")
    later(50)
    expect(await tick()).toBe(0) // the card without a plan has nothing to go ahead with
    await reopenCardByAgent(env, reopened, "again", 2, "a")
    await addContext(env, context, { answer: "because" }, "a")
    await undoAnswer(env, undone)
    await updateCardByAgent(env, plan, { defaultAction: "Use red." }, "a")
    expect(await tick()).toBe(0)
    const left = async (id: number) => ((await getCard(env, id))!.defaultAt! - Date.now()) / DAY
    expect([await left(reopened), await left(context), await left(undone), await left(plan)]).toEqual([2, 1, 1 / 24, 3])
  })
})

/** The scheduler's statements in the Worker before 0034, word for word. */
const oldScheduler = (db: ReturnType<typeof setup>["db"], t: number) => {
  db.prepare(`INSERT INTO card_events (card_id, at, actor, actor_name, type, body)
       SELECT id, ?, 'norte', NULL, 'defaulted', ? FROM cards WHERE status = 'waiting' AND default_at <= ?`).run(t, "No answer by the date, so the agent's default applies.", t)
  db.prepare(`INSERT INTO events (person, project_id, kind, subject_id, actor, at)
       SELECT person, project_id, 'card.defaulted', id, 'norte', ? FROM cards WHERE status = 'waiting' AND default_at <= ?`).run(t, t)
  return db.prepare(`UPDATE cards SET status = 'defaulted', delivered_at = NULL, updated_at = ? WHERE status = 'waiting' AND default_at <= ?`).run(t, t).changes
}

describe("the Worker before this one, on the new schema (a deploy or a rollback)", () => {
  it("can't default a card where the setting is off, and leaves no trace; where it's on it still can", async () => {
    const { db, env, ask, status } = setup()
    const off = await ask()
    const on = await ask({ project: "other" })
    await updateProjectSettings(env, "other", { applyDefaults: true })
    later(10)
    const count = () => db.prepare(`SELECT (SELECT COUNT(*) FROM card_events) + (SELECT COUNT(*) FROM events) AS n`).get() as { n: number }
    const before = count().n
    expect(Number(oldScheduler(db, Date.now()))).toBe(1)
    expect([await status(off), await status(on)]).toEqual(["waiting", "defaulted"])
    expect(count().n).toBe(before + 2)
    expect((await getEvents(env, off)).map((e) => e.type)).toEqual(["asked"])
    // Answering is untouched.
    await answerCard(env, off, { choice: "x", via: "tap" })
    expect(await status(off)).toBe("answered")
    expect((await getEvents(env, off)).map((e) => e.type)).toEqual(["asked", "answered"])
  })
})

describe("what agents are told", () => {
  it("a card that defaulted earlier isn't an instruction once the setting is off", async () => {
    const { db, env, ask, tick, turn, call } = setup()
    // Defaulted before 0034, in a project that never had it on.
    db.exec(`INSERT INTO projects (id, name, created_at, last_activity_at) VALUES ('old', 'Old', 1, 1)`)
    db.exec(`INSERT INTO cards (id, project_id, type, ask, why, default_action, default_at, kind, effort, status, created_at, updated_at) VALUES (90, 'old', 'question', 'Old one?', 'w', 'Use blue.', 5, 'ideas', 'tap', 'defaulted', 1, 1)`)
    // Defaulted while on, then switched off.
    await ask({ ask: "First" })
    await turn(true)
    const id = await ask()
    later(4)
    await tick()
    const texts = async (project: string, card: number) => {
      const out = []
      for (const compact of [false, true]) {
        db.exec(`UPDATE cards SET delivered_at = NULL`)
        out.push((await call("check", { project, compact })).text, (await call("list_cards", { project, status: ["defaulted"], compact })).text)
      }
      return [...out, (await call("get_card", { card_id: card })).text]
    }
    for (const t of await texts("p", id)) expect(t).toMatch(/Go ahead with the default: Use blue|no answer, default: Use blue/)
    await turn(false)
    for (const t of [...(await texts("p", id)), ...(await texts("old", 90))]) {
      expect(t).toContain("default no longer applies")
      expect(t).not.toMatch(/Go ahead with the default|no answer, default:/)
    }
    expect((await getCard(env, id))!.status).toBe("defaulted")
  })

  it("a near-duplicate ask gets the same line about no answer", async () => {
    const { call, turn } = setup()
    const args = { project: "p", ask: "Which colour for the header?", why: "It shows.", kind: "design", effort: "minute", default_action: "Agent picks blue.", default_in_days: 2 }
    await call("ask", args)
    const off = (await call("ask", args)).text
    expect(off).toContain("already waiting")
    expect(off).toContain("no answer is not a yes")
    await turn(true)
    expect((await call("ask", args)).text).toContain("the default applies: Agent picks blue.")
  })

  const card = { project: "p", ask: "Which colour?", why: "It shows everywhere.", kind: "design", effort: "minute" }

  it("off: ask works with or without default_action, and says to keep waiting", async () => {
    const { env, call } = setup()
    const bare = await call("ask", card)
    expect(bare.isError).toBe(false)
    expect(bare.text).toContain("no answer is not a yes")
    expect((await getCard(env, 1))!.defaultAction).toBeNull()
    const old = await call("ask", { ...card, ask: "Something else entirely?", default_action: "Agent picks blue.", default_in_days: 2 })
    expect(old.isError).toBe(false)
    expect(old.text).not.toContain("the default applies")
    expect((await call("get_card", { card_id: 2 })).text).toContain("not to be started without an answer: Agent picks blue.")
    expect(old.instructions).toContain("No answer means still waiting")
    expect((await call("check", { project: "p" })).text).toContain("No answer means still waiting")
    expect((await call("check", { project: "p" })).text).toContain("Leave those things undone")
    expect((await call("projects", {})).text).toContain("No answer means still waiting")
  })

  it("on: says the date and the default, and needs default_action", async () => {
    const { db, call, ask, turn } = setup()
    await ask({ ask: "First" })
    expect((await call("check", { project: "p" })).text).toContain("still waiting")
    await turn(true)
    // Shown again, because it changed.
    expect((await call("check", { project: "p" })).text).toContain("go ahead with its default_action")
    expect((await call("projects", {})).text).toContain("go ahead with its default_action")
    const n = () => (db.prepare(`SELECT COUNT(*) n FROM cards`).get() as { n: number }).n
    const before = n()
    const bare = await call("ask", card)
    expect(bare).toMatchObject({ isError: true })
    expect(bare.text).toContain("send it again with default_action")
    expect(n()).toBe(before)
    expect((await call("ask", { ...card, default_action: "Agent picks blue.", default_in_days: 2 })).text).toContain("If nobody answers by 2027-01-06 10:00 UTC, the default applies: Agent picks blue.")
  })

  it("an agent can't turn it on: the try is refused, and nothing else in the call is saved", async () => {
    const { env, ask, call } = setup()
    await ask()
    for (const key of ["applyDefaults", "apply_defaults", "default_wait_days", "go_ahead_if_no_answer", "allow_merge", "spend_cap_usd"]) {
      const r = await call("set_project", { project: "p", name: "Renamed", [key]: true })
      expect(r).toMatchObject({ isError: true })
      expect(r.text).toContain("only the user")
    }
    expect(await getProject(env, "p")).toMatchObject({ applyDefaults: false, name: "p" })
    expect((await call("set_project", { project: "p", name: "Renamed", agent: "x", default_branch: "main" })).isError).toBe(false)
  })

  it("the app's setting must be true or false", () => {
    expect(parseProjectPatch({ applyDefaults: true })).toEqual({ ok: true, patch: { applyDefaults: true } })
    expect(parseProjectPatch({ applyDefaults: 1 }).ok).toBe(false)
  })
})
