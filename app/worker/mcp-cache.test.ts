import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js"
import { beforeEach, describe, expect, it } from "vitest"
import type { Env } from "./env"
import { TOOL_SCOPE } from "@shared/model"
import { buildServer, handleMcp, resetMcpCaches } from "./mcp"
import { fakeD1 } from "./test/fake-d1"

type Res = { isError?: boolean; content: { text: string }[] }

async function connect(env: Env, name: string, scopes: string[]) {
  const server = buildServer(env, { name, scopes: new Set(scopes) }, { waitUntil() {} } as unknown as ExecutionContext)
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: "t", version: "1" })
  await Promise.all([server.connect(a), client.connect(b)])
  return { server, client }
}

function db() {
  const { db, DB } = fakeD1()
  for (const f of readdirSync("migrations").sort()) db.exec(readFileSync(join("migrations", f), "utf8"))
  return { DB, VIEWER: { person: "me", userId: null } } as unknown as Env
}

const registered = (server: unknown) => (server as { _registeredTools: Record<string, { inputSchema?: unknown; handler: unknown }> })._registeredTools

describe("MCP per-isolate caches (#83)", () => {
  beforeEach(() => resetMcpCaches())

  it("lists the same tools from the cache as the SDK computes fresh", async () => {
    const fresh = await (await connect({} as Env, "a", ["read"])).client.listTools()
    // Second server, other caller and scopes: served from the cache.
    const cached = await (await connect({} as Env, "b", ["read", "write", "feedback"])).client.listTools()
    expect(cached).toEqual(fresh)
    expect(fresh.tools.find((t) => t.name === "ask")?.inputSchema.required).toEqual(expect.arrayContaining(["project", "ask", "why", "default_action", "kind", "effort"]))
  })

  it("shares schemas between requests but not handlers", async () => {
    const one = registered((await connect({} as Env, "a", ["read"])).server)
    const two = registered((await connect({} as Env, "b", ["read"])).server)
    expect(two.ask.inputSchema).toBe(one.ask.inputSchema)
    expect(two.ask.handler).not.toBe(one.ask.handler)
  })

  it("keeps each request's caller and scopes, whatever ran before", async () => {
    const env = db()
    const reader = await connect(env, "reader-app", ["read"])
    const writer = await connect(env, "laptop", ["read", "write", "feedback"])
    const ask = { project: "p", ask: "Ship it?", why: "because", default_action: "ship", kind: "ideas", effort: "tap" }
    const refused = (await reader.client.callTool({ name: "ask", arguments: ask })) as Res
    expect(refused.isError).toBe(true)
    expect(refused.content[0].text).toContain('"write" scope')
    const created = (await writer.client.callTool({ name: "ask", arguments: ask })) as Res
    expect(created.isError).toBeFalsy()
    const id = Number(created.content[0].text.match(/#(\d+)/)![1])
    // The card records the machine of the server that created it, not the one built first.
    const card = (await writer.client.callTool({ name: "get_card", arguments: { card_id: id } })) as Res
    expect(card.content[0].text).toContain("laptop")
    expect(card.content[0].text).not.toContain("reader-app")
    // And the reader is still refused after the writer's server was built.
    expect(((await reader.client.callTool({ name: "ask", arguments: { ...ask, ask: "Again?" } })) as Res).isError).toBe(true)
  })

  it("validates input with the cached schema", async () => {
    const { client } = await connect(db(), "laptop", ["read", "write", "feedback"])
    await client.listTools()
    const res = (await client.callTool({ name: "ask", arguments: { project: "p", ask: "x", why: "y", default_action: "z", kind: "nope", effort: "tap" } })) as Res
    expect(res.isError).toBe(true)
    expect(res.content[0].text).toMatch(/kind|Invalid/i)
  })
})

describe("one tool per tools/call (#83)", () => {
  beforeEach(() => resetMcpCaches())
  const ctx = { waitUntil() {} } as unknown as ExecutionContext
  const client = { name: "laptop", scopes: new Set(["read", "write", "feedback"]) }
  const post = (env: Env, body: unknown) =>
    handleMcp(
      new Request("http://localhost/mcp", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: JSON.stringify(body) }),
      env,
      client,
      ctx,
    ).then((r) => r.json() as Promise<{ result?: { tools?: { name: string }[]; content?: { text: string }[]; isError?: boolean }; error?: { message: string } }>)
  const call = (name: string, args: unknown, id = 1) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } })

  it("registers only the called tool", () => {
    const tools = registered(buildServer({} as Env, client, ctx, "check"))
    expect(Object.keys(tools)).toEqual(["check"])
  })

  it("answers initialize with one tool exactly as with every tool", async () => {
    const env = db()
    const init = { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } }
    const quick = await post(env, init)
    const server = buildServer(env, client, ctx)
    expect(Object.keys(registered(server)).length).toBe(Object.keys(TOOL_SCOPE).length)
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
    await server.connect(transport)
    const full = await transport.handleRequest(new Request("http://localhost/mcp", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: JSON.stringify(init) }))
    expect(quick).toEqual(await full.json())
    expect(JSON.stringify(quick)).toContain('"tools"')
  })

  it("answers the call, and a later tools/list still lists every tool", async () => {
    const env = db()
    const res = await post(env, call("check", { compact: true }))
    expect(res.result?.content?.[0].text).toContain("Nothing new from the user")
    const list = await post(env, { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} })
    expect(list.result?.tools?.map((t) => t.name).sort()).toEqual(Object.keys(TOOL_SCOPE).sort())
  })

  it("keeps the SDK's answers for unknown tools and batches", async () => {
    const env = db()
    const unknown = await post(env, call("no_such_tool", {}))
    expect(JSON.stringify(unknown)).toMatch(/no_such_tool not found/)
    const batch = (await post(env, [call("check", {}, 1), call("projects", {}, 2)])) as unknown as { result: { content: { text: string }[] } }[]
    expect(batch).toHaveLength(2)
    expect(batch.every((r) => r.result.content[0].text.length > 0)).toBe(true)
  })

  it("set_project's icon works on the one-tool path, validated by the cached schema", async () => {
    const env = db()
    const png = btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0))
    expect(Object.keys(registered(buildServer(env, client, ctx, "set_project")))).toEqual(["set_project"])
    const ok = await post(env, call("set_project", { project: "p", name: "P", icon: { data: png, content_type: "image/png" } }))
    expect(ok.result?.content?.[0].text).toContain("Set the project image")
    // A type outside the enum fails the zod schema (cached once per isolate), before the handler runs.
    const bad = await post(env, call("set_project", { project: "q", icon: { data: png, content_type: "text/html" } }, 2))
    expect(bad.result?.isError).toBe(true)
    expect(bad.result?.content?.[0].text).toMatch(/content_type|Invalid/i)
    const list = await post(env, { jsonrpc: "2.0", id: 3, method: "tools/list", params: {} })
    const sp = list.result?.tools?.find((t) => t.name === "set_project") as unknown as { inputSchema: { properties: Record<string, unknown> } }
    expect(sp.inputSchema.properties.icon).toBeTruthy()
  })
})
