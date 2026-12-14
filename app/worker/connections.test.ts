import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { effectiveScopes, listConnections, revokeConnection, sweepUnusedClients, verifyConnection } from "./connections"
import type { Env } from "./env"
import { fakeD1 } from "./test/fake-d1"

function setup() {
  const { db, DB } = fakeD1()
  for (const f of readdirSync("migrations").sort()) db.exec(readFileSync(join("migrations", f), "utf8"))
  db.exec(`INSERT INTO "user" (id, name, email, emailVerified, createdAt, updatedAt) VALUES ('u1', 'Me', 'me@example.com', 1, '2026-01-01', '2026-01-01')`)
  const client = (id: string, name: string, createdAt = new Date().toISOString()) =>
    db.prepare(`INSERT INTO "oauthClient" (id, clientId, name, redirectUris, createdAt) VALUES (?, ?, ?, '["https://x/cb"]', ?)`).run(id, id, name, createdAt)
  const consent = (clientId: string, scopes: string) =>
    db.prepare(`INSERT INTO "oauthConsent" (id, clientId, userId, scopes, createdAt, updatedAt) VALUES (?, ?, 'u1', ?, '2026-12-01T10:00:00.000Z', '2026-12-01T10:00:00.000Z')`).run(`c-${clientId}`, clientId, scopes)
  return { db, env: { DB, VIEWER: { person: "me", userId: null } } as unknown as Env, client, consent }
}

describe("connected apps (#85)", () => {
  it("lists approved apps with scopes, whichever way Better Auth stored them", async () => {
    const { env, client, consent } = setup()
    client("a", "Claude")
    client("b", "ChatGPT")
    client("c", "Never approved")
    consent("a", '["read","write","offline_access"]')
    consent("b", "read feedback")
    const list = await listConnections(env)
    expect(list.map((c) => c.name).sort()).toEqual(["ChatGPT", "Claude"])
    expect(list.find((c) => c.name === "Claude")).toMatchObject({ scopes: ["read", "write", "offline_access"], lastUsedAt: null, connectedAt: Date.parse("2026-12-01T10:00:00.000Z") })
    expect(list.find((c) => c.name === "ChatGPT")?.scopes).toEqual(["read", "feedback"])
  })

  it("verifies a live connection, records last used once a minute, and refuses after revoke", async () => {
    const { env, db, client, consent } = setup()
    client("a", "Claude")
    consent("a", "read")
    expect(await verifyConnection(env, "a", "u1")).toEqual({ name: "Claude", scopes: ["read"], person: "u1" })
    const first = (db.prepare(`SELECT last_used_at t FROM mcp_client_use WHERE client_id = 'a'`).get() as { t: number }).t
    await verifyConnection(env, "a", "u1")
    expect((db.prepare(`SELECT last_used_at t FROM mcp_client_use WHERE client_id = 'a'`).get() as { t: number }).t).toBe(first)
    expect((await listConnections(env))[0].lastUsedAt).toBe(first)

    expect(await verifyConnection(env, "a", "someone-else")).toBeNull()
    expect(await revokeConnection(env, "a")).toBe(true)
    expect(await verifyConnection(env, "a", "u1")).toBeNull()
    expect(await listConnections(env)).toEqual([])
    expect(await revokeConnection(env, "a")).toBe(false)
  })

  it("revoking removes that app's tokens and leaves other apps alone", async () => {
    const { env, db, client, consent } = setup()
    client("a", "Claude")
    client("b", "ChatGPT")
    consent("a", "read")
    consent("b", "read")
    for (const id of ["a", "b"]) {
      db.prepare(`INSERT INTO "oauthRefreshToken" (id, token, clientId, userId, expiresAt, createdAt, scopes) VALUES (?, ?, ?, 'u1', '2027-01-01', '2026-12-01', 'read')`).run(`r-${id}`, `rt-${id}`, id)
      db.prepare(`INSERT INTO "oauthAccessToken" (id, token, clientId, userId, expiresAt, createdAt, scopes) VALUES (?, ?, ?, 'u1', '2027-01-01', '2026-12-01', 'read')`).run(`t-${id}`, `at-${id}`, id)
    }
    await revokeConnection(env, "a")
    expect(db.prepare(`SELECT clientId FROM "oauthRefreshToken"`).all()).toEqual([{ clientId: "b" }])
    expect(db.prepare(`SELECT clientId FROM "oauthAccessToken"`).all()).toEqual([{ clientId: "b" }])
    expect((await verifyConnection(env, "b", "u1"))?.name).toBe("ChatGPT")
  })

  it("sweeps clients that registered but were never approved, after a day", async () => {
    const { env, db, client, consent } = setup()
    client("old-unused", "Spam", "2026-01-01T00:00:00.000Z")
    client("old-used", "Claude", "2026-01-01T00:00:00.000Z")
    client("fresh", "Just registered")
    consent("old-used", "read")
    expect(await sweepUnusedClients(env)).toBe(1)
    expect((db.prepare(`SELECT clientId FROM "oauthClient" ORDER BY clientId`).all() as { clientId: string }[]).map((r) => r.clientId)).toEqual(["fresh", "old-used"])
  })

  it("doesn't sweep a revoked app, even one that never made a call", async () => {
    const { env, db, client, consent } = setup()
    client("revoked-unused", "Approved, never called", "2026-01-01T00:00:00.000Z")
    client("revoked-used", "Used then revoked", "2026-01-01T00:00:00.000Z")
    client("never", "Never approved", "2026-01-01T00:00:00.000Z")
    consent("revoked-unused", "read")
    consent("revoked-used", "read")
    await verifyConnection(env, "revoked-used", "u1")
    await revokeConnection(env, "revoked-unused")
    await revokeConnection(env, "revoked-used")
    expect(await revokeConnection(env, "no-such-client")).toBe(false)
    expect(await sweepUnusedClients(env)).toBe(1)
    expect((db.prepare(`SELECT clientId FROM "oauthClient" ORDER BY clientId`).all() as { clientId: string }[]).map((r) => r.clientId)).toEqual(["revoked-unused", "revoked-used"])
    // Last used starts over when the app connects again.
    consent("revoked-used", "read")
    expect((await listConnections(env))[0].lastUsedAt).toBeNull()
    await verifyConnection(env, "revoked-used", "u1")
    expect((await listConnections(env))[0].lastUsedAt).not.toBeNull()
  })

  it("narrows an old token to the scopes of a reconnect with fewer scopes", async () => {
    const { env, client, consent } = setup()
    client("a", "Claude")
    consent("a", '["read","write","feedback","offline_access"]')
    // The token Claude got first. It keeps this claim until it expires.
    const oldToken = "read write feedback offline_access"
    expect(effectiveScopes(oldToken, (await verifyConnection(env, "a", "u1"))!.scopes)).toEqual(new Set(["read", "write", "feedback", "offline_access"]))
    await revokeConnection(env, "a")
    consent("a", '["read","offline_access"]')
    const now = effectiveScopes(oldToken, (await verifyConnection(env, "a", "u1"))!.scopes)
    expect(now).toEqual(new Set(["read", "offline_access"]))
    expect(now.has("feedback")).toBe(false)
    expect(now.has("write")).toBe(false)
  })

  it("never grants a scope the token didn't carry", () => {
    expect(effectiveScopes("read", ["read", "write", "feedback"])).toEqual(new Set(["read"]))
    expect(effectiveScopes(undefined, ["read"])).toEqual(new Set())
  })
})
