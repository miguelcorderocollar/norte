import { describe, expect, it } from "vitest"
import type { Env } from "./env"
import { fakeD1 } from "./test/fake-d1"
import worker from "./index"

// Every route the app uses still reaches its handler with LinearRouter (#83): params, wildcards,
// the /api sub-app and its middleware, and the 404 for anything else.
describe("routing", () => {
  const { DB } = fakeD1()
  const env = { DB, VIEWER: { person: "me", userId: null }, DEV_MODE: "true", DEV_MCP_TOKEN: "dev-token", BETTER_AUTH_SECRET: `routes-${"x".repeat(32)}`, ALLOWED_GITHUB: "someone", EMAIL_FROM: "x <x@example.com>" } as unknown as Env
  const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await worker.fetch(
      new Request(`http://localhost:5173${path}`, { method, headers: { "Content-Type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }),
      env,
      ctx,
    )
    return { status: res.status, body: await res.text() }
  }

  it("reaches each handler", async () => {
    expect((await call("POST", "/api/dev/seed?reset=1")).status).toBe(200)
    const cards = JSON.parse((await call("GET", "/api/cards?status=waiting")).body) as { id: number; projectId: string }[]
    const id = cards[0].id
    const threads = JSON.parse((await call("GET", "/api/feedback")).body) as { id: number }[]
    const ok: [string, string, unknown?][] = [
      ["GET", "/api/signin-options"],
      ["GET", "/api/me"],
      ["GET", "/api/home"],
      ["GET", `/api/cards/${id}`],
      ["POST", `/api/cards/${id}/priority`, { priority: "high" }],
      ["GET", "/api/search?q=norte"],
      ["GET", "/api/projects"],
      ["GET", `/api/projects/${cards[0].projectId}`],
      ["GET", `/api/feedback/${threads[0].id}`],
      ["POST", `/api/feedback/${threads[0].id}/seen`],
      ["GET", "/api/settings"],
      ["GET", "/api/tokens"],
      ["GET", "/api/connections"],
      ["GET", "/api/stats"],
      ["GET", "/api/notifications/latest"],
      ["GET", "/api/voice/usage"],
      ["GET", "/api/voice/calls"],
      ["POST", "/api/dev/tick"],
    ]
    for (const [method, path, body] of ok) expect([method, path, (await call(method, path, body)).status]).toEqual([method, path, 200])
    expect((await call("GET", "/api/cards/999999")).body).toContain("Not found")
    expect((await call("GET", "/api/nope")).status).toBe(404)
    expect((await call("GET", "/nope")).status).toBe(404)
  })

  it("serves MCP and Better Auth's routes", async () => {
    const mcp = await call("POST", "/mcp", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "projects", arguments: {} } }, {
      Authorization: "Bearer dev-token",
      Accept: "application/json, text/event-stream",
    })
    expect(mcp.status).toBe(200)
    expect(mcp.body).toContain('"result"')
    expect((await call("GET", "/.well-known/oauth-protected-resource/mcp")).status).toBe(200)
    expect((await call("GET", "/api/auth/ok")).status).toBe(200)
    // No key: the 401 that starts an MCP client's OAuth sign-in.
    expect((await call("POST", "/mcp", { jsonrpc: "2.0", id: 1, method: "tools/list" }, { Accept: "application/json, text/event-stream" })).status).toBe(401)
  })
})
