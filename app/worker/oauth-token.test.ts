import { SignJWT, exportJWK, generateKeyPair, type JWK } from "jose"
import { verifyAccessTokenRequest } from "better-auth/oauth2"
import { beforeEach, describe, expect, it } from "vitest"
import type { Env } from "./env"
import { MCP_SCOPE_IDS } from "@shared/model"
import { authIssuer, mcpChallenge, quickAccessToken, resetKeyCache } from "./oauth-token"
import { fakeD1 } from "./test/fake-d1"

const ORIGIN = "https://norte.example.com"
const ISS = `${ORIGIN}/api/auth`
const AUD = `${ORIGIN}/mcp`

async function setup() {
  const { db, DB, counter } = fakeD1()
  db.exec(`create table "jwks" ("id" text not null primary key, "publicKey" text not null, "privateKey" text not null, "createdAt" date not null, "expiresAt" date, "alg" text, "crv" text)`)
  const add = async (id: string, o: { alg?: "ES256" | "EdDSA"; expiresAt?: string | null } = {}) => {
    const alg = o.alg ?? "ES256"
    const pair = await generateKeyPair(alg, { extractable: true, ...(alg === "EdDSA" ? { crv: "Ed25519" } : {}) })
    const pub = await exportJWK(pair.publicKey)
    db.prepare(`INSERT INTO jwks (id, publicKey, privateKey, createdAt, expiresAt, alg, crv) VALUES (?, ?, 'x', ?, ?, ?, ?)`).run(id, JSON.stringify(pub), new Date().toISOString(), o.expiresAt ?? null, alg, pub.crv ?? null)
    return { privateKey: pair.privateKey, pub }
  }
  const env = { DB } as unknown as Env
  // The key set as Better Auth's `/jwks` serves it: alg, the public key, kid = id, expired keys past the grace period left out.
  const jwks = () => {
    const rows = db.prepare(`SELECT * FROM jwks`).all() as { id: string; publicKey: string; alg: string; expiresAt: string | null }[]
    const keys = rows.filter((r) => !r.expiresAt || Date.parse(r.expiresAt) + 30 * 86400_000 > Date.now()).map((r) => ({ alg: r.alg, ...(JSON.parse(r.publicKey) as JWK), kid: r.id }))
    return { keys }
  }
  return { env, add, jwks, counter }
}

type Claims = Record<string, unknown>
/** The claims the quick check accepts, or null for anything else. */
const quickAccessClaims = async (env: Env, auth: string | null, o: { issuer: string; audience: string }) => {
  const r = await quickAccessToken(env, auth, o)
  return r && "claims" in r ? r.claims : null
}
const now = () => Math.floor(Date.now() / 1000)
const base = (): Claims => ({ iss: ISS, aud: AUD, azp: "client-1", sub: "user-1", scope: "read write", iat: now(), exp: now() + 3600 })

async function sign(key: CryptoKey, claims: Claims, header: Record<string, unknown> = { alg: "ES256", kid: "k1", typ: "JWT" }) {
  const crit = Array.isArray(header.crit) ? Object.fromEntries(header.crit.map((k: string) => [k, true])) : undefined
  return new SignJWT(claims).setProtectedHeader(header as { alg: string }).sign(key, crit ? { crit } : undefined)
}

/** Better Auth's own answer for the same request, as `requireMcpAuth` sets it up. */
async function betterAuth(jwks: () => unknown, authorization: string, dpop?: string) {
  try {
    return await verifyAccessTokenRequest(
      { authorizationHeader: authorization, dpopProofJwt: dpop ?? null, method: "POST", url: AUD },
      { verifyOptions: { requiredClaims: ["azp"], issuer: ISS, audience: AUD }, jwksFetch: async () => jwks() as never },
    )
  } catch {
    return null
  }
}

describe("quick OAuth access token check (#83)", () => {
  beforeEach(() => resetKeyCache())

  it("uses Better Auth's issuer", async () => {
    const { getAuth } = await import("./auth")
    const { env } = await setup()
    for (const [url, origin] of [["", ORIGIN], ["https://norte.example.com/", "http://localhost:8787"], ["", "http://localhost:5173"]] as const) {
      const e = { ...env, BETTER_AUTH_URL: url, BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-0123" } as Env
      const ctx = await getAuth(e, origin).$context
      expect(authIssuer(e, origin)).toBe(ctx.baseURL)
    }
  })

  it("accepts an ordinary token with the claims Better Auth gives, and reads the keys once", async () => {
    const { env, add, jwks, counter } = await setup()
    const { privateKey } = await add("k1")
    const token = await sign(privateKey, base())
    const quick = await quickAccessClaims(env, `Bearer ${token}`, { issuer: ISS, audience: AUD })
    const slow = await betterAuth(jwks, `Bearer ${token}`)
    expect(quick).not.toBeNull()
    expect(quick).toEqual(slow)
    const before = counter.queries
    expect(await quickAccessClaims(env, `bearer  ${token} `, { issuer: ISS, audience: AUD })).not.toBeNull()
    expect(counter.queries).toBe(before)
  })

  it("never accepts what Better Auth refuses, and leaves the unusual cases to it", async () => {
    const { env, add, jwks } = await setup()
    const { privateKey } = await add("k1")
    const other = await add("k2")
    const ed = await add("k3", { alg: "EdDSA" })
    const old = await add("k4", { expiresAt: new Date(Date.now() - 31 * 86400_000).toISOString() })
    const graced = await add("k5", { expiresAt: new Date(Date.now() - 86400_000).toISOString() })
    const ok = await sign(privateKey, base())
    const cases: Record<string, { auth: string; dpop?: string; quick: boolean }> = {
      ordinary: { auth: `Bearer ${ok}`, quick: true },
      "key in its grace period": { auth: `Bearer ${await sign(graced.privateKey, base(), { alg: "ES256", kid: "k5" })}`, quick: true },
      "audience in a list": { auth: `Bearer ${await sign(privateKey, { ...base(), aud: ["x", AUD] })}`, quick: true },
      "no scope claim": { auth: `Bearer ${await sign(privateKey, { ...base(), scope: undefined })}`, quick: true },
      "no header": { auth: "", quick: false },
      "other scheme": { auth: `Basic ${ok}`, quick: false },
      "DPoP scheme": { auth: `DPoP ${ok}`, quick: false },
      expired: { auth: `Bearer ${await sign(privateKey, { ...base(), exp: now() - 1 })}`, quick: false },
      "not yet valid": { auth: `Bearer ${await sign(privateKey, { ...base(), nbf: now() + 600 })}`, quick: false },
      "wrong issuer": { auth: `Bearer ${await sign(privateKey, { ...base(), iss: "https://evil.example.com/api/auth" })}`, quick: false },
      "wrong audience": { auth: `Bearer ${await sign(privateKey, { ...base(), aud: "https://norte.example.com/other" })}`, quick: false },
      "no azp": { auth: `Bearer ${await sign(privateKey, { ...base(), azp: undefined })}`, quick: false },
      "bad scope": { auth: `Bearer ${await sign(privateKey, { ...base(), scope: "read  write" })}`, quick: false },
      "DPoP-bound": { auth: `Bearer ${await sign(privateKey, { ...base(), cnf: { jkt: "abc" } })}`, quick: false },
      "signed by another key": { auth: `Bearer ${await sign(other.privateKey, base())}`, quick: false },
      "unknown kid": { auth: `Bearer ${await sign(privateKey, base(), { alg: "ES256", kid: "nope" })}`, quick: false },
      "EdDSA key": { auth: `Bearer ${await sign(ed.privateKey, base(), { alg: "EdDSA", kid: "k3" })}`, quick: false },
      "key past its grace period": { auth: `Bearer ${await sign(old.privateKey, base(), { alg: "ES256", kid: "k4" })}`, quick: false },
      "crit header": { auth: `Bearer ${await sign(privateKey, base(), { alg: "ES256", kid: "k1", crit: ["x-norte"], "x-norte": 1 })}`, quick: false },
      "tampered payload": { auth: `Bearer ${ok.split(".")[0]}.${btoa(JSON.stringify({ ...base(), sub: "user-2" })).replace(/=+$/, "")}.${ok.split(".")[2]}`, quick: false },
      "not a JWT": { auth: "Bearer nrt_abc123", quick: false },
    }
    for (const [name, c] of Object.entries(cases)) {
      const quick = await quickAccessClaims(env, c.auth || null, { issuer: ISS, audience: AUD })
      expect(quick !== null, name).toBe(c.quick)
      // Whatever the quick check accepts, Better Auth accepts with the same claims.
      if (quick) expect(await betterAuth(jwks, c.auth), name).toEqual(quick)
    }
  })

  it("finds a key added after the key set was read", async () => {
    const { env, add } = await setup()
    await add("k1")
    expect(await quickAccessClaims(env, `Bearer ${await sign((await add("k0")).privateKey, base(), { alg: "ES256", kid: "k0" })}`, { issuer: ISS, audience: AUD })).not.toBeNull()
    const later = await add("k9")
    const token = await sign(later.privateKey, base(), { alg: "ES256", kid: "k9" })
    // Read within the last 30 seconds: left to Better Auth rather than read again.
    expect(await quickAccessClaims(env, `Bearer ${token}`, { issuer: ISS, audience: AUD })).toBeNull()
    resetKeyCache()
    expect(await quickAccessClaims(env, `Bearer ${token}`, { issuer: ISS, audience: AUD })).not.toBeNull()
  })

  it("answers no token and an expired token with Better Auth's own 401", async () => {
    const { readdirSync, readFileSync } = await import("node:fs")
    const { join } = await import("node:path")
    const { getAuth, requireMcpAuth } = await import("./auth")
    const { db, DB } = fakeD1()
    for (const f of readdirSync("migrations").sort()) db.exec(readFileSync(join("migrations", f), "utf8"))
    const pair = await generateKeyPair("ES256", { extractable: true })
    db.prepare(`INSERT INTO jwks (id, publicKey, privateKey, createdAt, alg, crv) VALUES ('k1', ?, 'x', ?, 'ES256', 'P-256')`).run(JSON.stringify(await exportJWK(pair.publicKey)), new Date().toISOString())
    const expired = await sign(pair.privateKey, { ...base(), exp: now() - 5 })
    const nbfLater = await sign(pair.privateKey, { ...base(), exp: now() - 5, nbf: now() + 60 })
    const show = async (r: Response) => ({ status: r.status, headers: Object.fromEntries([...r.headers].sort()), body: await r.text() })
    for (const url of ["", "https://norte.example.com"]) {
      const env = { DB, BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-0123", BETTER_AUTH_URL: url } as unknown as Env
      const origin = url || "http://localhost:8787"
      const resource = `${new URL(url || origin).origin}/mcp`
      const guard = requireMcpAuth(getAuth(env, origin), async () => new Response("ok"), { resource, challengeScopes: MCP_SCOPE_IDS })
      const o = { issuer: authIssuer(env, origin), audience: resource }
      for (const [name, auth, want] of [
        ["no header", null, "missing"],
        ["blank header", "  ", "missing"],
        ["expired", `Bearer ${expired}`, "expired"],
        ["expired, not yet valid", `Bearer ${nbfLater}`, null],
        ["garbage", "Bearer garbage", null],
      ] as const) {
        if (!url) continue // the tokens carry ISS, which is this BETTER_AUTH_URL; without it only "no token" is compared, below
        resetKeyCache()
        const quick = await quickAccessToken(env, auth, o)
        expect(quick && "refuse" in quick ? quick.refuse : null, name).toBe(want)
        if (!want) continue
        const slow = await guard(new Request(`${origin}/mcp`, { method: "POST", headers: auth === null ? {} : { authorization: auth } }))
        expect(await show(mcpChallenge(resource, MCP_SCOPE_IDS, want)), name).toEqual(await show(slow))
      }
      const slow = await guard(new Request(`${origin}/mcp`, { method: "POST" }))
      expect(await show(mcpChallenge(resource, MCP_SCOPE_IDS, "missing")), url).toEqual(await show(slow))
    }
  })
})
