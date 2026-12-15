import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { askCard, getCard, getEvents } from "./cards"
import { asPerson, type Env } from "./env"
import { addItem, createThread, getThread, setItemStatus } from "./feedback"
import { addRelation, loadRelations, parseTarget, removeRelation, withRelations } from "./relations"
import { MARK_CLOSE, MARK_OPEN } from "@shared/model"
import { search } from "./search"
import { fakeD1 } from "./test/fake-d1"

function setup(skip?: string) {
  const f = fakeD1()
  for (const m of readdirSync("migrations").sort()) if (m !== skip) f.db.exec(readFileSync(join("migrations", m), "utf8"))
  return { ...f, env: { DB: f.DB, VIEWER: { person: "me", userId: null } } as unknown as Env }
}
const base = { project: "p", type: "question" as const, why: "w", defaultAction: "d", kind: "ideas" as const, effort: "minute" as const }
async function ask(env: Env, text: string, extra: Partial<Parameters<typeof askCard>[1]> = {}) {
  const r = await askCard(env, { ...base, force: !extra.follows, ask: text, ...extra })
  if (r.outcome !== "created") throw new Error(r.outcome)
  return r
}
async function item(env: Env, body = "A note") {
  const t = await createThread(env, { title: "T" })
  return { threadId: t.thread.id, id: await addItem(env, t.thread.id, body, "me") }
}

describe("relations", () => {
  it("parses norte targets", () => {
    expect(parseTarget("card:12")).toEqual({ type: "card", id: 12 })
    expect(parseTarget("Feedback: 7")).toEqual({ type: "feedback", id: 7 })
    expect(parseTarget("https://x.dev/card:1")).toBeNull()
  })

  it("a second round follows the old card and both sides show the chain", async () => {
    const { env } = setup()
    const first = (await ask(env, "Pick a colour")).card
    // The same words again would normally fold into the old card; a second round does not.
    const second = (await ask(env, "Pick a colour", { follows: first.id })).card
    expect(second.id).not.toBe(first.id)
    const a = await getCard(env, first.id)
    const b = await getCard(env, second.id)
    expect(b!.relations).toMatchObject([{ kind: "follows", direction: "out", other: { type: "card", id: first.id, label: "Pick a colour" } }])
    expect(a!.relations).toMatchObject([{ kind: "follows", direction: "in", other: { type: "card", id: second.id } }])
    expect((await getEvents(env, second.id)).some((e) => e.type === "linked")).toBe(true)
  })

  it("a card made from feedback shows on the item, many both ways", async () => {
    const { env } = setup()
    const i1 = await item(env, "one")
    const i2 = await item(env, "two")
    const c1 = (await ask(env, "First", { fromFeedback: [i1.id, i2.id] })).card
    const c2 = (await ask(env, "Second", { fromFeedback: [i1.id] })).card
    expect((await getCard(env, c1.id))!.relations.map((r) => r.other.id).sort()).toEqual([i1.id, i2.id].sort())
    const t = await getThread(env, i1.threadId)
    const rel = t!.items.find((i) => i.id === i1.id)!.relations
    expect(rel.map((r) => [r.kind, r.direction, r.other.id]).sort()).toEqual([["from_feedback", "in", c1.id], ["from_feedback", "in", c2.id]].sort())
  })

  it("reports a missing target and still creates the card", async () => {
    const { env } = setup()
    const r = await ask(env, "Lonely", { follows: 999, fromFeedback: [888] })
    expect(r.relationErrors).toHaveLength(2)
    expect((await getCard(env, r.card.id))!.relations).toEqual([])
  })

  it("addRelation is idempotent, validates kinds, and related has no direction", async () => {
    const { env } = setup()
    const a = (await ask(env, "A one")).card
    const b = (await ask(env, "B two completely")).card
    const f = await item(env)
    const ca = { type: "card" as const, id: a.id }
    const cb = { type: "card" as const, id: b.id }
    expect(await addRelation(env, ca, cb, "related")).toMatchObject({ ok: true, created: true })
    expect(await addRelation(env, cb, ca, "related")).toMatchObject({ ok: true, created: false })
    expect(await addRelation(env, ca, cb, "follows")).toMatchObject({ ok: true, created: true })
    expect(await addRelation(env, ca, cb, "follows")).toMatchObject({ ok: true, created: false })
    expect(await addRelation(env, ca, { type: "feedback", id: f.id }, "follows")).toMatchObject({ ok: false })
    expect(await addRelation(env, ca, ca, "related")).toMatchObject({ ok: false })
    // from_feedback accepts the feedback item first and swaps.
    expect(await addRelation(env, { type: "feedback", id: f.id }, ca, "from_feedback")).toMatchObject({ ok: true, from: ca, to: { type: "feedback", id: f.id } })
  })

  it("loads relations for many cards in one query", async () => {
    const { env, counter } = setup()
    const cards = []
    for (let i = 0; i < 4; i++) cards.push((await ask(env, `Card number ${i} about ${"x".repeat(i)}${i}`)).card)
    await addRelation(env, { type: "card", id: cards[1].id }, { type: "card", id: cards[0].id }, "follows")
    counter.queries = 0
    await withRelations(env, cards)
    expect(counter.queries).toBe(1)
    expect(cards[0].relations).toHaveLength(1)
    const f = await item(env)
    counter.queries = 0
    await getThread(env, f.threadId)
    expect(counter.queries).toBeLessThanOrEqual(5)
  })

  it("loads relations for long lists in chunks, without duplicates across chunks", async () => {
    const { env, counter } = setup()
    const a = (await ask(env, "First card in a long list")).card
    const b = (await ask(env, "Second card in a long list")).card
    await addRelation(env, { type: "card", id: b.id }, { type: "card", id: a.id }, "follows")
    // 60 ids would need 122 bound parameters in one statement, over D1's limit.
    const list = Array.from({ length: 60 }, (_, i) => ({ id: 1000 + i, relations: [] as typeof a.relations }))
    list[0] = { id: a.id, relations: [] }
    list[50] = { id: b.id, relations: [] }
    counter.queries = 0
    await withRelations(env, list)
    expect(counter.queries).toBe(2)
    expect(list[0].relations).toHaveLength(1)
    expect(list[50].relations).toHaveLength(1)
  })
})

describe("linking from the app", () => {
  it("ties a card and a note, and two notes, from either side; both screens get an event; a link can go", async () => {
    const { env, db } = setup()
    const card = (await ask(env, "Pick a colour")).card
    const a = await item(env, "one")
    const b = await item(env, "two")
    expect(await addRelation(env, { type: "feedback", id: a.id }, { type: "card", id: card.id }, "related", { actor: "me" })).toMatchObject({ ok: true, created: true })
    expect(await addRelation(env, { type: "feedback", id: a.id }, { type: "feedback", id: b.id }, "related", { actor: "me" })).toMatchObject({ ok: true, created: true })
    // The same pair the other way round is the same link.
    expect(await addRelation(env, { type: "feedback", id: b.id }, { type: "feedback", id: a.id }, "related", { actor: "me" })).toMatchObject({ ok: true, created: false })
    expect((await getCard(env, card.id))!.relations).toMatchObject([{ kind: "related", other: { type: "feedback", id: a.id } }])
    const noteA = (await getThread(env, a.threadId))!.items[0]
    expect(noteA.relations.map((r) => `${r.other.type}:${r.other.id}`).sort()).toEqual([`card:${card.id}`, `feedback:${b.id}`].sort())
    expect((await getThread(env, b.threadId))!.items[0].relations).toHaveLength(1)
    const events = db.prepare(`SELECT kind, subject_id FROM events WHERE actor = 'me' AND kind LIKE '%.linked'`).all() as { kind: string; subject_id: number }[]
    expect(events).toHaveLength(4)
    expect(events.filter((e) => e.kind === "card.linked").map((e) => e.subject_id)).toEqual([card.id])

    const cardLink = (await getCard(env, card.id))!.relations[0]
    expect(await removeRelation(env, cardLink.id)).toBe(true)
    expect(await removeRelation(env, cardLink.id)).toBe(false)
    expect((await getCard(env, card.id))!.relations).toEqual([])
    expect((await getThread(env, a.threadId))!.items[0].relations).toHaveLength(1)
  })
})

describe("who can link what (#88, #176)", () => {
  /** Two people: "me" owns project mine, "ann" owns project hers, "bob" is a member of hers. Each project has a card and a note. */
  async function twoPeople() {
    const { env, db } = setup()
    for (const [id, person, word] of [["mine", "me", "mango"], ["hers", "ann", "papaya"]] as const) {
      db.exec(`INSERT INTO projects (id, person, name, created_at, last_activity_at) VALUES ('${id}', '${person}', '${id}', 1, 1)`)
      db.exec(`INSERT INTO cards (project_id, type, ask, why, default_action, default_at, kind, effort, status, created_at, updated_at) VALUES ('${id}', 'question', 'Card ${word}', 'w', 'd', 1, 'ideas', 'tap', 'waiting', 1, 1)`)
      db.exec(`INSERT INTO feedback_threads (person, project_id, title, created_at, updated_at) VALUES ('${person}', '${id}', 'T ${word}', 1, 1)`)
      db.exec(`INSERT INTO feedback_items (thread_id, author, body, title, created_at, updated_at) VALUES ((SELECT max(id) FROM feedback_threads), 'me', 'Note ${word}', 'Note ${word}', 1, 1)`)
    }
    db.exec(`INSERT INTO project_members (project_id, person, added_by, created_at) VALUES ('hers', 'bob', 'ann', 1)`)
    const id = (sql: string) => (db.prepare(sql).get() as { id: number }).id
    const mine = { card: { type: "card" as const, id: id(`SELECT id FROM cards WHERE project_id = 'mine'`) }, note: { type: "feedback" as const, id: id(`SELECT i.id FROM feedback_items i JOIN feedback_threads t ON t.id = i.thread_id WHERE t.project_id = 'mine'`) } }
    const hers = { card: { type: "card" as const, id: id(`SELECT id FROM cards WHERE project_id = 'hers'`) }, note: { type: "feedback" as const, id: id(`SELECT i.id FROM feedback_items i JOIN feedback_threads t ON t.id = i.thread_id WHERE t.project_id = 'hers'`) } }
    const as = (person: string) => asPerson(env, { person, userId: null })
    return { env, db, mine, hers, as }
  }

  it("addRelation refuses a card or note in a project the person can't see, on either end", async () => {
    const { env, as, mine, hers } = await twoPeople()
    const me = as("me")
    for (const [a, b] of [[mine.card, hers.card], [hers.note, mine.card], [mine.note, hers.note], [hers.card, mine.note]]) {
      expect(await addRelation(me, a, b, "related", { actor: "me" })).toMatchObject({ ok: false })
    }
    expect(await addRelation(me, mine.card, mine.note, "related", { actor: "me" })).toMatchObject({ ok: true, created: true })
    // Nothing leaked into the other person's data.
    expect((await loadRelations(as("ann"), "card", [hers.card.id])).get(hers.card.id)).toBeUndefined()
    expect(env).toBeTruthy()
  })

  it("loadRelations hides a link whose other end the person can't see, even when it exists", async () => {
    const { db, as, mine, hers } = await twoPeople()
    // A link made by hand (as an old row or a since-removed share could leave): mine ↔ hers.
    db.exec(`INSERT INTO relations (person, kind, from_type, from_id, to_type, to_id, created_at) VALUES ('me', 'related', 'card', ${mine.card.id}, 'card', ${hers.card.id}, 1)`)
    expect((await loadRelations(as("me"), "card", [mine.card.id])).get(mine.card.id)).toBeUndefined()
    expect((await loadRelations(as("ann"), "card", [hers.card.id])).get(hers.card.id)).toBeUndefined()
    // Once the person is a member of both projects, it shows.
    db.exec(`INSERT INTO project_members (project_id, person, added_by, created_at) VALUES ('hers', 'me', 'ann', 1)`)
    expect((await loadRelations(as("me"), "card", [mine.card.id])).get(mine.card.id)).toMatchObject([{ other: { id: hers.card.id } }])
  })

  it("a member of a shared project can link its cards and notes, and sees them from both sides", async () => {
    const { as, hers } = await twoPeople()
    const bob = as("bob")
    expect(await addRelation(bob, hers.card, hers.note, "related", { actor: "me" })).toMatchObject({ ok: true, created: true })
    expect((await loadRelations(bob, "feedback", [hers.note.id])).get(hers.note.id)).toMatchObject([{ other: { type: "card", id: hers.card.id } }])
    // The owner sees the member's link too; a stranger doesn't.
    expect((await loadRelations(as("ann"), "card", [hers.card.id])).get(hers.card.id)).toHaveLength(1)
    expect((await loadRelations(as("me"), "card", [hers.card.id])).get(hers.card.id)).toBeUndefined()
    expect(await addRelation(as("me"), hers.card, hers.note, "related", { actor: "me" })).toMatchObject({ ok: false })
  })

  it("an agent connection (its person's env) only reaches that person's projects", async () => {
    const { as, mine, hers } = await twoPeople()
    const agent = as("me") // a key or OAuth connection runs as asPerson(env, { person })
    expect(await addRelation(agent, mine.card, hers.card, "follows", { by: "bot" })).toMatchObject({ ok: false })
    expect(await addRelation(agent, mine.card, hers.note, "from_feedback", { by: "bot" })).toMatchObject({ ok: false })
    expect(await addRelation(agent, mine.card, mine.note, "from_feedback", { by: "bot" })).toMatchObject({ ok: true })
  })

  it("the picker's search only offers what the person can see, and members find shared items", async () => {
    const { as } = await twoPeople()
    const titles = async (person: string, q: string) => {
      const r = await search(as(person), { q, type: ["card", "feedback"], limit: 20 })
      return [...r.cards.map((c) => c.title), ...r.feedback.map((f) => f.title)].map((t) => t.split(MARK_OPEN).join("").split(MARK_CLOSE).join(""))
    }
    expect(await titles("me", "mango")).toContain("Card mango")
    expect(await titles("me", "papaya")).toEqual([])
    expect(await titles("ann", "mango")).toEqual([])
    expect(await titles("bob", "papaya")).toContain("Card papaya")
    expect(await titles("bob", "mango")).toEqual([])
    expect(await titles("nobody", "papaya")).toEqual([])
  })
})

describe("feedback status notes", () => {
  it("agent status changes keep a note and add no comment; no note clears the old one", async () => {
    const { env } = setup()
    const f = await item(env)
    await setItemStatus(env, f.id, "in_progress", "agent", "On it in #5", "bot")
    let it = (await getThread(env, f.threadId))!.items[0]
    expect(it.status).toBe("in_progress")
    expect(it.statusNote).toBe("On it in #5")
    expect(it.comments).toHaveLength(0)
    await setItemStatus(env, f.id, "addressed", "agent", undefined, "bot")
    it = (await getThread(env, f.threadId))!.items[0]
    expect(it.statusNote).toBeNull()
    expect(it.comments).toHaveLength(0)
  })
  it("The user's own note is still a comment", async () => {
    const { env } = setup()
    const f = await item(env)
    await setItemStatus(env, f.id, "wont_do", "me", "Not now")
    const it = (await getThread(env, f.threadId))!.items[0]
    expect(it.comments.map((c) => c.body)).toEqual(["Not now"])
  })
})

describe("migration 0018", () => {
  it("moves the latest old status comment into the note and removes those comments", async () => {
    const { env, db } = setup("0018_relations.sql")
    const f = await item(env)
    const ins = (author: string, body: string, t: number) =>
      db.prepare(`INSERT INTO feedback_comments (item_id, author, body, created_at) VALUES (?, ?, ?, ?)`).run(f.id, author, body, t)
    ins("agent", "Status → in progress: Working on it", 1)
    ins("agent", "Status → addressed: Shipped in PR 9", 2)
    ins("agent", "Status → seen", 3)
    ins("agent", "A real reply", 4)
    ins("me", "Thanks", 5)
    db.exec(readFileSync("migrations/0018_relations.sql", "utf8"))
    const it = (await getThread(env, f.threadId))!.items[0]
    expect(it.statusNote).toBeNull() // latest had no note
    expect(it.statusNoteAt).toBe(3)
    expect(it.comments.map((c) => c.body)).toEqual(["A real reply", "Thanks"])
  })
})
