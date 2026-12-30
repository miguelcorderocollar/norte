import { readFileSync } from "node:fs"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { describe, expect, it } from "vitest"
import { MCP_SCOPE_IDS, TOOL_SCOPE } from "@shared/model"
import type { Env } from "./env"
import { buildServer } from "./mcp"

async function connect(scopes: string[]) {
  const server = buildServer({} as Env, { name: "test app", scopes: new Set(scopes) }, {} as ExecutionContext)
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: "t", version: "1" })
  await Promise.all([server.connect(a), client.connect(b)])
  return client
}

describe("MCP scopes (#85)", () => {
  it("gives every registered tool a scope, and every scope entry a tool", async () => {
    const registered = (await (await connect([])).listTools()).tools.map((t) => t.name)
    expect(registered.length).toBeGreaterThan(10)
    expect(registered.sort()).toEqual(Object.keys(TOOL_SCOPE).sort())
    for (const scope of Object.values(TOOL_SCOPE).flat()) expect(MCP_SCOPE_IDS).toContain(scope)
  })

  it("refuses a tool the connection has no scope for, naming the scope", async () => {
    const client = await connect(["read"])
    const res = (await client.callTool({ name: "ask", arguments: { project: "p", ask: "Ship it?", why: "because", default_action: "ship", kind: "ideas", effort: "tap" } })) as { isError?: boolean; content: { text: string }[] }
    expect(res.isError).toBe(true)
    expect(res.content[0].text).toContain('"write" scope')
    const fb = (await client.callTool({ name: "feedback_threads", arguments: {} })) as { isError?: boolean; content: { text: string }[] }
    expect(fb.isError).toBe(true)
    expect(fb.content[0].text).toContain('"feedback" scope')
  })

  it("lets a tool through when the scope is held", async () => {
    const client = await connect(["read", "write", "feedback"])
    // `projects` needs read. With no database the handler fails, which is past the scope check.
    const res = (await client.callTool({ name: "projects", arguments: {} }).catch((e: Error) => ({ isError: true, content: [{ text: e.message }] }))) as { content: { text: string }[] }
    expect(res.content[0].text).not.toContain("scope")
  })
})

// ---------- feedback stays behind its own scope ----------

import { readdirSync } from "node:fs"
import { join } from "node:path"
import { addItem, createThread } from "./feedback"
import { fakeD1 } from "./test/fake-d1"

async function withData(scopes: string[]) {
  const { db, DB } = fakeD1()
  for (const f of readdirSync("migrations").sort()) db.exec(readFileSync(join("migrations", f), "utf8"))
  const env = { DB, VIEWER: { person: "me", userId: null } } as unknown as Env
  const full = await connectWith(env, ["read", "write", "feedback"])
  // A first card creates project "p"; the thread then belongs to it, so it shows in that project's footer.
  await full.callTool({ name: "ask", arguments: { project: "p", ask: "Set things up?", why: "needed", default_action: "skip", kind: "ideas", effort: "tap" } })
  const { thread } = await createThread(env, { title: "Zebra thread", project: "p" })
  const itemId = await addItem(env, thread.id, "zebra feedback text", "me")
  const ask = (await full.callTool({ name: "ask", arguments: { project: "p", ask: "Pick a zebra?", why: "needed", default_action: "skip", kind: "ideas", effort: "tap", from_feedback: [itemId] } })) as Res
  return { env, itemId, client: await connectWith(env, scopes), ask }
}
type Res = { isError?: boolean; content: { text: string }[] }
async function connectWith(env: Env, scopes: string[]) {
  const server = buildServer(env, { name: "app", scopes: new Set(scopes) }, { waitUntil() {} } as unknown as ExecutionContext)
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: "t", version: "1" })
  await Promise.all([server.connect(a), client.connect(b)])
  return client
}
const text = (r: unknown) => (r as Res).content.map((c) => c.text).join("\n")

describe("feedback scope (#85)", () => {
  it("setup: the card was made and tied to the feedback item", async () => {
    const { ask } = await withData(["read"])
    expect(ask.isError).toBeFalsy()
    // Left at the default, the reply says so and how to raise it (#253).
    expect(text(ask)).toContain("Priority: normal. Set high with update_card")
  })

  it("check shows new feedback only with the feedback scope", async () => {
    const { client } = await withData(["read"])
    expect(text(await client.callTool({ name: "check", arguments: {} }))).not.toMatch(/feedback|zebra thread/i)
    const fb = await withData(["read", "feedback"])
    expect(text(await fb.client.callTool({ name: "check", arguments: {} }))).toMatch(/New notes|New feedback/)
  })

  it("search leaves feedback out without the scope, and finds it with the scope", async () => {
    const { client } = await withData(["read"])
    expect(text(await client.callTool({ name: "search", arguments: { query: "zebra" } }))).not.toMatch(/feedback|zebra thread|zebra feedback/i)
    expect(text(await client.callTool({ name: "search", arguments: { query: "zebra", type: ["feedback"] } }))).toContain("Nothing found")
    const fb = await withData(["read", "feedback"])
    expect(text(await fb.client.callTool({ name: "search", arguments: { query: "zebra" } }))).toContain("Feedback")
  })

  it("a card doesn't show its feedback relation without the scope", async () => {
    const { client } = await withData(["read"])
    expect(text(await client.callTool({ name: "get_card", arguments: { card_id: 2 } }))).not.toMatch(/feedback item|zebra feedback|zebra thread/i)
    const fb = await withData(["read", "feedback"])
    expect(text(await fb.client.callTool({ name: "get_card", arguments: { card_id: 2 } }))).toMatch(/feedback item/)
  })

  it("the 📬 footer on write results doesn't mention feedback without the scope", async () => {
    const { client } = await withData(["write"])
    const r = await client.callTool({ name: "ask", arguments: { project: "p", ask: "Another one?", why: "needed", default_action: "skip", kind: "ideas", effort: "tap" } })
    expect(text(r)).not.toMatch(/feedback/i)
    const fb = await withData(["write", "feedback"])
    const r2 = await fb.client.callTool({ name: "ask", arguments: { project: "p", ask: "Another one?", why: "needed", default_action: "skip", kind: "ideas", effort: "tap" } })
    expect(text(r2)).toMatch(/new feedback/i)
  })

  it("link and ask refuse feedback items without the scope", async () => {
    const { client, itemId } = await withData(["read", "write"])
    for (const args of [{ feedback_item_id: itemId, url: "https://github.com/a/b/issues/1" }, { card_id: 2, url: `feedback:${itemId}` }]) {
      const r = (await client.callTool({ name: "link", arguments: args })) as Res
      expect(r.isError).toBe(true)
      expect(text(r)).toContain('"feedback" scope')
    }
    const a = (await client.callTool({ name: "ask", arguments: { project: "p", ask: "From a note?", why: "needed", default_action: "skip", kind: "ideas", effort: "tap", from_feedback: [itemId] } })) as Res
    expect(a.isError).toBe(true)
    const ok = await withData(["read", "write", "feedback"])
    const linked = (await ok.client.callTool({ name: "link", arguments: { feedback_item_id: ok.itemId, url: "https://github.com/a/b/issues/1" } })) as Res
    expect(linked.isError).toBeFalsy()
  })

  it("narrowed scopes refuse feedback tools even for an old token (reconnect with read only)", async () => {
    // index.ts hands buildServer effectiveScopes(token, consent): an old full token after a read-only reconnect.
    const { effectiveScopes } = await import("./connections")
    const { client } = await withData([...effectiveScopes("read write feedback offline_access", ["read", "offline_access"])])
    const r = (await client.callTool({ name: "feedback_threads", arguments: {} })) as Res
    expect(r.isError).toBe(true)
    expect(text(r)).toContain('"feedback" scope')
    expect(((await client.callTool({ name: "ask", arguments: { project: "p", ask: "One more?", why: "needed", default_action: "skip", kind: "ideas", effort: "tap" } })) as Res).isError).toBe(true)
    expect(((await client.callTool({ name: "check", arguments: {} })) as Res).isError).toBeFalsy()
  })

  it("write without read confirms with the number and doesn't print the card", async () => {
    const { client, env } = await withData(["write"])
    const r = (await client.callTool({ name: "update_card", arguments: { card_id: 2, details: "more" } })) as Res
    expect(text(r)).toBe("Updated #2.")
    // An answered card that matches: the reply names it but doesn't show the user's answer.
    const { answerCard } = await import("./cards")
    await answerCard(env, 2, { text: "secret answer", via: "text" })
    const dup = (await client.callTool({ name: "ask", arguments: { project: "p", ask: "Pick a zebra?", why: "needed", default_action: "skip", kind: "ideas", effort: "tap" } })) as Res
    expect(text(dup)).toContain('#2 (reading it needs the "read" scope)')
    expect(text(dup)).not.toContain("secret answer")
  })
})
