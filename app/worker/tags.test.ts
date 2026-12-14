import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it, vi } from "vitest"
import type { Env } from "./env"
import { addItem, createThread, editItem, getThread, setItemTag } from "./feedback"
import { fakeD1 } from "./test/fake-d1"
import { autoTagItem, backfillTags, jevTag, pickTag, TAG_MODEL, TAG_URL } from "./tags"

function setup(key: string | undefined = "test-key") {
  const { db, DB } = fakeD1()
  for (const f of readdirSync("migrations").sort()) db.exec(readFileSync(join("migrations", f), "utf8"))
  return { env: { DB, VIEWER: { person: "me", userId: null }, OPENROUTER_API_KEY: key } as unknown as Env }
}
/** A mocked Jev: one Choice answer named "tag". */
const jev = (choice: string, p: number, ok = true) =>
  vi.fn(async () => new Response(JSON.stringify({ answers: { tag: { type: "choice", choice, probabilities: { [choice === "ui" ? "bug" : "ui"]: 1 - p, [choice]: p }, confidence: p } } }), { status: ok ? 200 : 500 })) as unknown as typeof fetch
const item = async (env: Env, body = "The answer button is broken on iPhone") => {
  const t = await createThread(env, { title: "T" })
  return { threadId: t.thread.id, id: await addItem(env, t.thread.id, body, "me") }
}
const first = async (env: Env, threadId: number) => (await getThread(env, threadId))!.items[0]

describe("note tags", () => {
  it("picks the tag only when Jev is sure enough (0.6)", () => {
    expect(pickTag({ type: "choice", choice: "bug", probabilities: { bug: 0.84 } })).toEqual({ tag: "bug", confidence: 0.84 })
    expect(pickTag({ type: "choice", choice: "bug", probabilities: { bug: 0.59 } })).toBeNull()
    expect(pickTag({ type: "choice", choice: "bug", probabilities: { bug: 0.6 } })?.tag).toBe("bug")
    expect(pickTag({ type: "refusal" })).toBeNull()
    expect(pickTag({ type: "choice", choice: "nonsense", probabilities: { nonsense: 1 } })).toBeNull()
    expect(pickTag(undefined)).toBeNull()
  })

  it("calls Jev on the decisions API with the OpenRouter key and the five tags", async () => {
    const { env } = setup()
    const f = jev("bug", 0.9)
    expect((await jevTag(env, "it crashes", f))?.tag).toBe("bug")
    const [url, init] = (f as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0]
    expect(url).toBe(TAG_URL)
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer test-key")
    const body = JSON.parse(init.body as string)
    expect(body.model).toBe(TAG_MODEL)
    expect(body.questions.tag.type).toBe("choice")
    expect(Object.keys(body.questions.tag.criteria)).toEqual(["bug", "idea", "ui", "task", "question"])
  })

  it("tags a new note, and a confident guess shows on the item as auto", async () => {
    const { env } = setup()
    const { id, threadId } = await item(env)
    expect((await first(env, threadId)).tag).toBeNull()
    expect(await autoTagItem(env, id, jev("bug", 0.9))).toBe(true)
    const i = await first(env, threadId)
    expect(i.tag).toBe("bug")
    expect(i.tagSource).toBe("auto")
  })

  it("leaves the note untagged below 0.6, on errors, offline, and with no key", async () => {
    const { env } = setup()
    const { id, threadId } = await item(env)
    expect(await autoTagItem(env, id, jev("bug", 0.55))).toBe(false)
    expect(await autoTagItem(env, id, jev("bug", 0.9, false))).toBe(false)
    expect(await autoTagItem(env, id, vi.fn(async () => { throw new Error("offline") }) as unknown as typeof fetch)).toBe(false)
    const noKey = { ...env, OPENROUTER_API_KEY: undefined } as Env
    expect(await jevTag(noKey, "x", jev("bug", 0.9))).toBeNull()
    expect((await first(env, threadId)).tag).toBeNull()
  })

  it("a manual tag always wins, and so does a manual clear", async () => {
    const { env } = setup()
    const { id, threadId } = await item(env)
    await setItemTag(env, id, "idea")
    expect(await autoTagItem(env, id, jev("bug", 0.95))).toBe(false)
    expect((await first(env, threadId)).tag).toBe("idea")
    await setItemTag(env, id, null)
    expect(await autoTagItem(env, id, jev("bug", 0.95))).toBe(false)
    const i = await first(env, threadId)
    expect(i.tag).toBeNull()
    expect(i.tagSource).toBeNull()
  })

  it("a changed body is retagged, but a model answer for an old body is dropped", async () => {
    const { env } = setup()
    const { id, threadId } = await item(env)
    await autoTagItem(env, id, jev("bug", 0.9))
    await editItem(env, id, "Add a dark mode please")
    expect(await autoTagItem(env, id, jev("idea", 0.8))).toBe(true)
    expect((await first(env, threadId)).tag).toBe("idea")
    // The body changes while Jev is thinking: the stale answer is not written.
    const slow = vi.fn(async () => {
      await editItem(env, id, "Something else entirely")
      return new Response(JSON.stringify({ answers: { tag: { type: "choice", choice: "task", probabilities: { task: 0.9 } } } }))
    }) as unknown as typeof fetch
    expect(await autoTagItem(env, id, slow)).toBe(false)
    expect((await first(env, threadId)).tag).toBe("idea")
  })

  it("does not tag an agent's note", async () => {
    const { env } = setup()
    const t = await createThread(env, { title: "T" })
    const id = await addItem(env, t.thread.id, "I fixed the bug", "agent", "claude")
    expect(await autoTagItem(env, id, jev("bug", 0.9))).toBe(false)
  })

  it("backfill tags untagged notes, skips manual ones, and pages with next", async () => {
    const { env } = setup()
    const t = await createThread(env, { title: "T" })
    const a = await addItem(env, t.thread.id, "one", "me")
    const b = await addItem(env, t.thread.id, "two", "me")
    const c = await addItem(env, t.thread.id, "three", "me")
    await setItemTag(env, b, null)
    const r = await backfillTags(env, { limit: 15 }, jev("task", 0.9))
    expect(r).toEqual({ tagged: 2, untagged: [], next: null })
    const items = (await getThread(env, t.thread.id))!.items
    expect(items.find((i) => i.id === a)?.tag).toBe("task")
    expect(items.find((i) => i.id === b)?.tag).toBeNull()
    expect(items.find((i) => i.id === c)?.tag).toBe("task")
    // Nothing left to do on a second run.
    expect((await backfillTags(env, {}, jev("bug", 0.9))).tagged).toBe(0)
  })
})
