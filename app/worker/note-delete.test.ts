import { describe, expect, it } from "vitest"
import { homeSummary } from "./cards"
import type { Env } from "./env"
import { addComment, addItem, createThread, getThread, listThreads } from "./feedback"
import { search } from "./search"
import { getStats } from "./stats"
import { fakeD1 } from "./test/fake-d1"
import worker from "./index"

// Deleting a note from the app hides it everywhere and Undo brings it back (#140).
// The worker migrates once per process (isMigrated), so every test shares one database and uses its own thread.
let shared: ReturnType<typeof build> | undefined
function setup() {
  return (shared ??= build())
}
function build() {
  const { db, DB } = fakeD1()
  const env = { DB, VIEWER: { person: "me", userId: null }, DEV_MODE: "true", DEV_MCP_TOKEN: "dev-token", BETTER_AUTH_SECRET: `del-${"x".repeat(32)}`, ALLOWED_GITHUB: "someone", EMAIL_FROM: "x <x@example.com>" } as unknown as Env
  const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await worker.fetch(
      new Request(`http://localhost:5173${path}`, { method, headers: { "Content-Type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }),
      env,
      ctx,
    )
    const text = await res.text()
    return { status: res.status, body: text }
  }
  const ready = () => call("GET", "/api/me")
  const mcpRead = async (threadId: number) =>
    (
      await call(
        "POST",
        "/mcp",
        { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "feedback_read", arguments: { thread_id: threadId, mark_seen: false } } },
        { Authorization: "Bearer dev-token", Accept: "application/json, text/event-stream" },
      )
    ).body
  return { db, env, call, mcpRead, ready }
}

async function seed(env: Env) {
  const t = await createThread(env, { title: "Wishes" })
  const keep = await addItem(env, t.thread.id, "keep zebrafish note", "me")
  const gone = await addItem(env, t.thread.id, "delete quokka note", "me")
  await addComment(env, gone, "quokka comment", "agent", "Agent")
  const agentNote = await addItem(env, t.thread.id, "agent narwhal note", "agent", "Agent")
  return { threadId: t.thread.id, keep, gone, agentNote }
}

describe("deleting a note", () => {
  it("hides it in the thread, counts, search, stats, home badge and MCP read", async () => {
    const { env, call, mcpRead, ready } = setup()
    await ready()
    const { threadId, gone, agentNote } = await seed(env)
    expect((await getThread(env, threadId))!.items).toHaveLength(3)
    expect((await search(env, { q: "quokka" })).feedback.length).toBeGreaterThan(0)
    expect(await mcpRead(threadId)).toContain("quokka")
    const statsBefore = (await getStats(env, 4)).totals.feedback
    const before = (await homeSummary(env)).feedbackUnseenByMe
    expect(before).toBeGreaterThanOrEqual(2) // agent note + agent comment

    expect(JSON.parse((await call("DELETE", `/api/feedback/items/${gone}`)).body)).toEqual({ ok: true })
    expect(JSON.parse((await call("DELETE", `/api/feedback/items/${agentNote}`)).body)).toEqual({ ok: true })

    const t = (await getThread(env, threadId))!
    expect(t.items.map((i) => i.body)).toEqual(["keep zebrafish note"])
    expect(t.thread.itemCount).toBe(1)
    expect(t.thread.unseenByAgent).toBe(1)
    expect(t.thread.unseenByMe).toBe(0)
    expect((await listThreads(env)).find((x) => x.id === threadId)!.itemCount).toBe(1)
    const found = await search(env, { q: "quokka OR narwhal OR zebrafish" })
    expect(found.feedback.map((h) => h.itemId)).not.toContain(gone)
    expect(found.feedback.map((h) => h.itemId)).not.toContain(agentNote)
    const read = await mcpRead(threadId)
    expect(read).toContain("zebrafish")
    expect(read).not.toContain("quokka")
    expect(read).not.toContain("narwhal")
    expect((await homeSummary(env)).feedbackUnseenByMe).toBe(before - 2)
    expect((await getStats(env, 4)).totals.feedback).toBe(statsBefore - 1)
  })

  it("undo brings the note back with its comments", async () => {
    const { env, call, mcpRead, ready } = setup()
    await ready()
    const { threadId, gone } = await seed(env)
    await call("DELETE", `/api/feedback/items/${gone}`)
    expect(JSON.parse((await call("POST", `/api/feedback/items/${gone}/restore`)).body)).toEqual({ ok: true })
    const item = (await getThread(env, threadId))!.items.find((i) => i.id === gone)!
    expect(item.comments.map((c) => c.body)).toEqual(["quokka comment"])
    expect(await mcpRead(threadId)).toContain("quokka")
    expect((await search(env, { q: "quokka" })).feedback.some((h) => h.itemId === gone)).toBe(true)
  })

  it("takes no replies or status changes once deleted, so Undo brings back only what the user saw", async () => {
    const { env, call, ready } = setup()
    await ready()
    const { threadId, gone } = await seed(env)
    await call("DELETE", `/api/feedback/items/${gone}`)
    expect(await addComment(env, gone, "late agent reply", "agent", "bot")).toBeNull()
    const { setItemStatus } = await import("./feedback")
    expect(await setItemStatus(env, gone, "addressed", "agent")).toBe(false)
    await call("POST", `/api/feedback/items/${gone}/restore`)
    const back = (await getThread(env, threadId))!.items.find((i) => i.id === gone)!
    expect(back.comments.map((c) => c.body)).not.toContain("late agent reply")
    expect(back.status).not.toBe("addressed")
  })

  it("is scoped to the user's threads and cannot touch missing notes", async () => {
    const { env, db, call, ready } = setup()
    await ready()
    const { threadId, gone } = await seed(env)
    db.exec(`UPDATE feedback_threads SET person = 'someone-else' WHERE id = ${threadId}`)
    expect(JSON.parse((await call("DELETE", `/api/feedback/items/${gone}`)).body)).toEqual({ ok: false })
    expect(db.prepare(`SELECT deleted_at FROM feedback_items WHERE id = ?`).get(gone)).toEqual({ deleted_at: null })
    expect(JSON.parse((await call("DELETE", "/api/feedback/items/99999")).body)).toEqual({ ok: false })
    expect(JSON.parse((await call("POST", `/api/feedback/items/${gone}/restore`)).body)).toEqual({ ok: false })
  })

  it("agents have no delete tool", async () => {
    const { call, ready } = setup()
    await ready()
    const r = await call(
      "POST",
      "/mcp",
      { jsonrpc: "2.0", id: 1, method: "tools/list" },
      { Authorization: "Bearer dev-token", Accept: "application/json, text/event-stream" },
    )
    expect(r.body).toContain("feedback_read")
    expect(r.body).not.toMatch(/"name":"[a-z_]*(delete|remove|restore)[a-z_]*"/)
  })
})
