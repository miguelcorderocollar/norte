import { MCP_SCOPE_IDS } from "@shared/model"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { describe, expect, it } from "vitest"
import { answerCard, updateCardByAgent } from "./cards"
import type { Env } from "./env"
import { BATCH_MAX, buildServer } from "./mcp"
import { fakeD1 } from "./test/fake-d1"

async function setup(extra = 0) {
  const { db, DB, counter } = fakeD1()
  for (const f of readdirSync("migrations").sort()) db.exec(readFileSync(join("migrations", f), "utf8"))
  db.exec(`INSERT INTO projects (id, name, created_at, last_activity_at) VALUES ('p', 'P', 1, 1)`)
  const soon = Date.now() + 100000
  for (const id of [1, 2, 3, ...Array.from({ length: extra }, (_, i) => 100 + i)]) {
    db.prepare(
      `INSERT INTO cards (id, project_id, type, ask, why, default_action, default_at, kind, effort, status, created_at, updated_at)
       VALUES (?, 'p', 'question', ?, 'w', 'do it', ?, 'ideas', 'tap', 'waiting', 1, 1)`,
    ).run(id, `Card ${id}?`, soon)
  }
  db.exec(`INSERT INTO feedback_threads (id, project_id, title, created_at, updated_at) VALUES (1, 'p', 'T', 1, 1)`)
  for (const id of [1, 2, 3, ...Array.from({ length: extra }, (_, i) => 100 + i)]) {
    db.prepare(`INSERT INTO feedback_items (id, thread_id, author, body, status, created_at, updated_at) VALUES (?, 1, 'me', 'item', 'new', 1, 1)`).run(id)
  }
  const env = { DB, VIEWER: { person: "me", userId: null } } as unknown as Env
  const server = buildServer(env, { name: "test", scopes: new Set(MCP_SCOPE_IDS) }, { waitUntil() {} } as unknown as ExecutionContext)
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: "t", version: "1" })
  await Promise.all([server.connect(a), client.connect(b)])
  const call = async (name: string, args: Record<string, unknown>) => {
    const r = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean }
    return { text: r.content[0].text, isError: !!r.isError }
  }
  return { db, env, call, counter }
}

describe("ack", () => {
  it("acks several cards in one call, with a shared default note", async () => {
    const { db, env, call } = await setup()
    await answerCard(env, 1, { choice: "Yes", via: "tap" })
    await answerCard(env, 2, { text: "later", via: "tap" })
    const r = await call("ack", { cards: [{ card_id: 1 }, { card_id: 2, what_i_did: "Parked it" }], what_i_did: "Done" })
    expect(r.isError).toBe(false)
    expect(r.text).toContain("2 of 2 done")
    expect(db.prepare(`SELECT id, status, pickup_note FROM cards WHERE id IN (1,2) ORDER BY id`).all()).toEqual([
      { id: 1, status: "picked_up", pickup_note: "Done" },
      { id: 2, status: "picked_up", pickup_note: "Parked it" },
    ])
  })

  it("reports a bad id and a missing note per item without failing the rest", async () => {
    const { db, env, call } = await setup()
    await answerCard(env, 1, { choice: "Yes", via: "tap" })
    const r = await call("ack", { cards: [{ card_id: 999, what_i_did: "x y z" }, { card_id: 1, what_i_did: "Did it" }, { card_id: 2 }] })
    expect(r.isError).toBe(false)
    expect(r.text).toContain("1 of 3 done, 2 failed")
    expect(r.text).toContain("#999: not found.")
    expect(r.text).toContain("#2: not acked")
    expect(db.prepare(`SELECT status FROM cards WHERE id = 1`).get()).toEqual({ status: "picked_up" })
  })

  it("still takes a single card, and errors when every item fails", async () => {
    const { env, call } = await setup()
    await answerCard(env, 1, { choice: "Yes", via: "tap" })
    expect((await call("ack", { card_id: 1, what_i_did: "Did it" })).text).toContain("#1 marked picked up.")
    const bad = await call("ack", { card_id: 999, what_i_did: "Did it" })
    expect(bad).toMatchObject({ isError: true })
    expect((await call("ack", {})).isError).toBe(true)
  })
})

describe("feedback_status", () => {
  it("sets several statuses with links and notes in one call", async () => {
    const { db, call } = await setup()
    const r = await call("feedback_status", {
      items: [
        { item_id: 1, status: "addressed", note: "Shipped", link: "https://github.com/o/r/pull/5", link_state: "merged" },
        { item_id: 2, status: "in_progress" },
      ],
    })
    expect(r.text).toContain("2 of 2 done")
    expect(r.text).toContain("Item 1 → addressed.")
    expect(db.prepare(`SELECT id, status, status_note FROM feedback_items ORDER BY id`).all()).toEqual([
      { id: 1, status: "addressed", status_note: "Shipped" },
      { id: 2, status: "in_progress", status_note: null },
      { id: 3, status: "new", status_note: null },
    ])
    expect((db.prepare(`SELECT links FROM feedback_items WHERE id = 1`).get() as { links: string }).links).toContain("pull/5")
  })

  it("lets agents set draft as a link state", async () => {
    const { db, call } = await setup()
    const r = await call("feedback_status", { items: [{ item_id: 1, status: "in_progress", link: "https://github.com/o/r/pull/6", link_state: "draft" }] })
    expect(r.text).toContain("r#6 (draft)")
    expect((db.prepare(`SELECT links FROM feedback_items WHERE id = 1`).get() as { links: string }).links).toContain('"state":"draft"')
  })

  it("reports a bad id and a bad link per item and applies the rest", async () => {
    const { db, call } = await setup()
    const r = await call("feedback_status", {
      items: [
        { item_id: 404, status: "seen" },
        { item_id: 1, status: "addressed", link: "not a url" },
        { item_id: 3, status: "wont_do", note: "No" },
      ],
    })
    expect(r.isError).toBe(false)
    expect(r.text).toContain("1 of 3 done, 2 failed")
    expect(r.text).toContain("Item 404: not found.")
    expect(r.text).toContain("Item 1: not changed")
    expect(db.prepare(`SELECT id, status FROM feedback_items ORDER BY id`).all()).toEqual([
      { id: 1, status: "new" },
      { id: 2, status: "new" },
      { id: 3, status: "wont_do" },
    ])
  })

  it("keeps the single-item call working, and errors on an unknown id", async () => {
    const { call } = await setup()
    expect((await call("feedback_status", { item_id: 2, status: "seen" })).text).toBe("Item 2 → seen.")
    expect(await call("feedback_status", { item_id: 404, status: "seen" })).toMatchObject({ isError: true })
  })
})

describe("update_card", () => {
  it("fixes the ask, why and details while waiting, and logs the change", async () => {
    const { db, call } = await setup()
    const r = await call("update_card", { card_id: 1, ask: "Ship it Friday?", why: "Better reason", details: "More" })
    expect(r.text).toContain("Ship it Friday?")
    expect(db.prepare(`SELECT ask, why, details FROM cards WHERE id = 1`).get()).toEqual({ ask: "Ship it Friday?", why: "Better reason", details: "More" })
    expect(db.prepare(`SELECT body FROM card_events WHERE type = 'retitled'`).all()).toEqual([{ body: 'Ask changed from "Card 1?" to "Ship it Friday?"' }])
  })

  it("leaves the ask alone once the card is answered", async () => {
    const { db, env, call } = await setup()
    await answerCard(env, 1, { choice: "Yes", via: "tap" })
    const r = await call("update_card", { card_id: 1, ask: "A new title?" })
    expect(r.text).toContain("Ask not changed")
    expect(db.prepare(`SELECT ask FROM cards WHERE id = 1`).get()).toEqual({ ask: "Card 1?" })
    expect(db.prepare(`SELECT COUNT(*) n FROM card_events WHERE type = 'retitled'`).get()).toEqual({ n: 0 })
  })
})

describe("compact", () => {
  it("check gives one line per answer", async () => {
    const { env, call } = await setup()
    await answerCard(env, 1, { choice: "Yes", text: "go ahead", via: "tap" })
    await answerCard(env, 2, { text: "later", via: "tap" })
    const r = await call("check", { project: "p", compact: true })
    expect(r.text).toContain(`#1 [p] Card 1? → chose "Yes" and said "go ahead"`)
    expect(r.text).toContain(`#2 [p] Card 2? → said "later"`)
    expect(r.text).not.toContain("Why:")
    expect((await call("check", { project: "p" })).text).toContain("Why: w")
  })

  it("list_cards gives one line per card", async () => {
    const { call } = await setup()
    const r = await call("list_cards", { project: "p", compact: true })
    expect(r.text.split("\n")).toHaveLength(3)
    expect(r.text).toContain("#1 [p] Card 1? → Waiting on the user")
  })
})

// D1 counts a \`batch()\` as one query against the per-invocation limit (50 on the free plan), so the
// limit is about round trips (\`counter.calls\`), not statements.
describe("batch limits", () => {
  const ids = (n: number) => Array.from({ length: n }, (_, i) => 100 + i)

  it("acks the largest batch under D1's per-request query limit", async () => {
    const { call, counter, env } = await setup(BATCH_MAX)
    for (const id of ids(BATCH_MAX)) await answerCard(env, id, { choice: "Yes", via: "tap" })
    counter.calls = 0
    const r = await call("ack", { cards: ids(BATCH_MAX).map((card_id) => ({ card_id, what_i_did: "Did it" })) })
    expect(r.text).toContain(`${BATCH_MAX} of ${BATCH_MAX} done`)
    expect(counter.calls).toBeLessThan(45)
  })

  it("sets the largest feedback batch, with links, under the query limit", async () => {
    const { call, counter, db } = await setup(BATCH_MAX)
    counter.calls = 0
    const r = await call("feedback_status", {
      items: ids(BATCH_MAX).map((item_id) => ({ item_id, status: "addressed", note: "ok", link: `https://github.com/o/r/pull/${item_id}` })),
    })
    expect(r.text).toContain(`${BATCH_MAX} of ${BATCH_MAX} done`)
    expect(counter.calls).toBeLessThan(45)
    expect(db.prepare(`SELECT COUNT(*) n FROM feedback_items WHERE status = 'addressed'`).get()).toEqual({ n: BATCH_MAX })
  })

  it("refuses more than the cap and changes nothing", async () => {
    const { call, db } = await setup(BATCH_MAX + 1)
    const r = await call("feedback_status", { items: ids(BATCH_MAX + 1).map((item_id) => ({ item_id, status: "seen" })) })
    expect(r.isError).toBe(true)
    expect(db.prepare(`SELECT COUNT(*) n FROM feedback_items WHERE status = 'seen'`).get()).toEqual({ n: 0 })
  })

  it("errors when a single item is half given next to items", async () => {
    const { call, db } = await setup()
    const r = await call("feedback_status", { item_id: 1, items: [{ item_id: 2, status: "seen" }] })
    expect(r.isError).toBe(true)
    expect(db.prepare(`SELECT COUNT(*) n FROM feedback_items WHERE status = 'seen'`).get()).toEqual({ n: 0 })
  })
})

describe("update_card after an answer", () => {
  it("leaves ask, why and details as the user saw them (the status check is in the SQL)", async () => {
    const { db, env } = await setup()
    await answerCard(env, 1, { choice: "Yes", via: "tap" })
    await updateCardByAgent(env, 1, { ask: "New?", why: "New why", details: "New details", note: "n" }, "a")
    expect(db.prepare(`SELECT ask, why, details FROM cards WHERE id = 1`).get()).toEqual({ ask: "Card 1?", why: "w", details: null })
    expect(db.prepare(`SELECT COUNT(*) n FROM card_events WHERE type = 'retitled'`).get()).toEqual({ n: 0 })
  })
})

describe("feedback_update", () => {
  it("retags and moves notes, logging agent events, per item", async () => {
    const { db, call } = await setup()
    db.exec(`INSERT INTO feedback_threads (id, project_id, title, created_at, updated_at) VALUES (2, 'p', 'Other', 1, 1)`)
    const r = await call("feedback_update", {
      items: [
        { item_id: 1, tag: "bug" },
        { item_id: 2, thread_id: 2, tag: "idea" },
        { item_id: 3, project: "p" },
        { item_id: 999, tag: "ui" },
        { item_id: 1, thread_id: 777 },
        { item_id: 2 },
      ],
    })
    expect(r.isError).toBe(false)
    expect(r.text).toContain("Note 1: tagged bug.")
    expect(r.text).toContain("Note 999: not found")
    expect(r.text).toContain("not moved")
    expect(r.text).toContain("nothing to change")
    expect(db.prepare(`SELECT id, tag, tag_source, thread_id, body FROM feedback_items WHERE id IN (1,2) ORDER BY id`).all()).toEqual([
      { id: 1, tag: "bug", tag_source: "manual", thread_id: 1, body: "item" },
      { id: 2, tag: "idea", tag_source: "manual", thread_id: 2, body: "item" },
    ])
    expect(db.prepare(`SELECT kind, actor FROM events WHERE kind IN ('note.tagged','note.moved') ORDER BY id`).all()).toEqual([
      { kind: "note.tagged", actor: "agent" },
      { kind: "note.tagged", actor: "agent" },
      { kind: "note.moved", actor: "agent" },
      { kind: "note.moved", actor: "agent" },
    ])
    const c = await call("feedback_update", { item_id: 1, tag: "none" })
    expect(c.text).toContain("tag cleared")
    expect(db.prepare(`SELECT tag FROM feedback_items WHERE id = 1`).get()).toEqual({ tag: null })
  })

  it("refuses more than the batch limit and an empty call", async () => {
    const { call } = await setup()
    expect((await call("feedback_update", { items: Array.from({ length: BATCH_MAX + 1 }, (_, i) => ({ item_id: i + 1, tag: "bug" })) })).isError).toBe(true)
    expect((await call("feedback_update", {})).isError).toBe(true)
  })
})

describe("snooze and reopen", () => {
  it("snoozes a waiting card, and clears it", async () => {
    const { db, call } = await setup()
    const r = await call("update_card", { card_id: 1, snooze_until: "tomorrow" })
    expect(r.isError).toBe(false)
    const until = (db.prepare(`SELECT deferred_until AS d FROM cards WHERE id = 1`).get() as { d: number }).d
    expect(until).toBeGreaterThan(Date.now() + 80_000_000)
    expect(db.prepare(`SELECT kind, actor FROM events WHERE kind = 'card.deferred'`).all()).toEqual([{ kind: "card.deferred", actor: "agent" }])
    expect((await call("update_card", { card_id: 1, snooze_until: "none" })).isError).toBe(false)
    expect(db.prepare(`SELECT deferred_until AS d FROM cards WHERE id = 1`).get()).toEqual({ d: null })
    expect((await call("update_card", { card_id: 1, snooze_until: "yesterday" })).isError).toBe(true)
  })

  it("won't snooze a card that is answered", async () => {
    const { env, call } = await setup()
    await answerCard(env, 1, { choice: "Yes", via: "tap" })
    const r = await call("update_card", { card_id: 1, snooze_until: "tomorrow" })
    expect(r.isError).toBe(true)
    expect(r.text).toContain("reopen")
  })

  it("reopens answered, declined and picked-up cards, keeping the answer in history", async () => {
    const { db, env, call } = await setup()
    await answerCard(env, 1, { choice: "Yes", via: "tap" })
    const r = await call("reopen", { card_id: 1, reason: "The migration failed" })
    expect(r.isError).toBe(false)
    expect(db.prepare(`SELECT status, answer, answered_at FROM cards WHERE id = 1`).get()).toEqual({ status: "waiting", answer: null, answered_at: null })
    const ev = db.prepare(`SELECT body FROM card_events WHERE card_id = 1 AND type = 'reopened' AND actor = 'agent'`).all() as { body: string }[]
    expect(ev[0].body).toContain("The migration failed")
    expect(ev[0].body).toContain("Yes")
    expect(db.prepare(`SELECT kind, actor FROM events WHERE kind = 'card.reopened'`).all()).toEqual([{ kind: "card.reopened", actor: "agent" }])
    // Already open: refused, no second event.
    expect((await call("reopen", { card_id: 1, reason: "again please" })).isError).toBe(true)
    await answerCard(env, 2, { choice: "No", via: "tap" })
    await call("ack", { card_id: 2, what_i_did: "Did it" })
    expect((await call("reopen", { card_id: 2, reason: "Needs a second look" })).isError).toBe(false)
    expect((await call("reopen", { card_id: 999, reason: "no such card" })).text).toContain("not found")
  })

  it("won't reopen a withdrawn card", async () => {
    const { call } = await setup()
    await call("withdraw", { card_id: 3, reason: "not needed" })
    expect((await call("reopen", { card_id: 3, reason: "changed my mind" })).isError).toBe(true)
  })
})
