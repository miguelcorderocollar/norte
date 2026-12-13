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
    const source = readFileSync("worker/mcp.ts", "utf8")
    const registered = [...source.matchAll(/registerTool\(\s*"([a-z_]+)"/g)].map((m) => m[1])
    expect(registered.length).toBeGreaterThan(10)
    expect(registered.sort()).toEqual(Object.keys(TOOL_SCOPE).sort())
    for (const scope of Object.values(TOOL_SCOPE)) expect(MCP_SCOPE_IDS).toContain(scope)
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
