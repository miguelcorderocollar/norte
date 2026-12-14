import type { Env } from "./env"

/** What the MCP route reads from an OAuth access token. */
export type AccessClaims = { azp?: unknown; sub?: unknown; scope?: unknown; [claim: string]: unknown }

/** Better Auth's issuer for its own tokens: the base URL plus its base path (`/api/auth`). */
export const authIssuer = (env: Env, origin: string) => `${(env.BETTER_AUTH_URL || origin).replace(/\/+$/, "")}/api/auth`

/** What the quick check found: the claims, a refusal it can answer itself, or null for "ask Better Auth". */
export type QuickToken = { claims: AccessClaims } | { refuse: "missing" | "expired" } | null

/**
 * The quick check of an MCP OAuth access token (#83), without loading Better Auth.
 *
 * Loading Better Auth (and its OAuth and MCP plugins) costs a new isolate about 40 ms of CPU, four times
 * the free plan's limit, and it was the slow tail of every OAuth-signed MCP call (Claude.ai, ChatGPT). This
 * does what Better Auth's `requireMcpAuth` does for an ordinary bearer token, the case of every such call:
 * 1. The token is a compact JWS signed ES256 by a key in the `jwks` table (by `kid`; keys past their expiry
 *    and Better Auth's 30-day grace period don't count), checked with WebCrypto.
 * 2. `iss` is Better Auth's issuer, `aud` is the MCP resource, `exp` is in the future, `nbf` isn't,
 *    `azp` is there, and `scope` is well formed, as jose and Better Auth check them.
 *
 * It returns claims only when Better Auth would accept the token with the same claims, and a refusal only
 * for the two everyday ones, no token and an expired one, which `mcpChallenge` answers as Better Auth does.
 * Anything else is null: "ask Better Auth", which then accepts it or gives the right 401 or 403. That covers
 * other schemes, DPoP-bound tokens, other algorithms, unknown or rotated keys and bad signatures.
 * oauth-token.test.ts checks both against Better Auth.
 */
export async function quickAccessToken(env: Env, authorization: string | null, o: { issuer: string; audience: string }): Promise<QuickToken> {
  if (!authorization?.trim()) return { refuse: "missing" }
  const m = /^\s*bearer\s+([\w-]+)\.([\w-]+)\.([\w-]+)\s*$/i.exec(authorization)
  if (!m) return null
  const [, h, p, s] = m
  const header = decodeJson(h)
  const payload = decodeJson(p)
  if (!header || !payload) return null
  if (header.alg !== "ES256" || typeof header.kid !== "string" || "crit" in header || "b64" in header) return null
  const claims = claimsCheck(payload, o)
  if (!claims) return null

  const key = await signingKey(env, header.kid)
  if (!key) return null
  const sig = decodeBytes(s)
  if (!sig || sig.length !== 64) return null
  const ok = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, sig, new TextEncoder().encode(`${h}.${p}`)).catch(() => false)
  if (!ok) return null
  if (claims === "expired") return { refuse: "expired" }
  // Better Auth hands the handler the same payload with `client_id` copied from `azp`.
  return { claims: { ...payload, client_id: payload.azp } }
}

/**
 * Better Auth's 401 for a request with no token or an expired one (RFC 9728 `WWW-Authenticate`, JSON-RPC body),
 * which sends the client to sign in or refresh. Same status, headers and body.
 */
export function mcpChallenge(resource: string, scopes: readonly string[], refuse: "missing" | "expired") {
  const url = new URL(resource)
  const message = refuse === "missing" ? "missing authorization header" : "token expired"
  const params = [
    ...(refuse === "expired" ? [`error="invalid_token"`, `error_description="${message}"`] : []),
    `resource_metadata="${url.origin}/.well-known/oauth-protected-resource${url.pathname.replace(/\/$/, "")}"`,
    `scope="${scopes.join(" ")}"`,
  ]
  return new Response(JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }), {
    status: 401,
    headers: { "access-control-expose-headers": "WWW-Authenticate", "content-type": "application/json", "www-authenticate": `Bearer ${params.join(", ")}` },
  })
}

const SCOPE_TOKEN = /^[\x21\x23-\x5b\x5d-\x7e]+$/

/** "ok", "expired" (everything else holds, as jose checks `exp` last), or null. */
function claimsCheck(c: Record<string, unknown>, o: { issuer: string; audience: string }): "ok" | "expired" | null {
  const now = Math.floor(Date.now() / 1000)
  const num = (v: unknown) => typeof v === "number" && Number.isFinite(v)
  if (c.iss !== o.issuer) return null
  if (!(c.aud === o.audience || (Array.isArray(c.aud) && c.aud.includes(o.audience)))) return null
  if (typeof c.azp !== "string" || !c.azp || typeof c.sub !== "string") return null
  if (c.iat !== undefined && !num(c.iat)) return null
  if (c.nbf !== undefined && (!num(c.nbf) || (c.nbf as number) > now)) return null
  if (!num(c.exp)) return null
  if ((c.exp as number) <= now) return "expired"
  // A DPoP-bound token needs its proof checked: Better Auth does that.
  if ("cnf" in c) return null
  if (c.scope !== undefined && (typeof c.scope !== "string" || !c.scope || c.scope.split(" ").some((t) => !SCOPE_TOKEN.test(t)))) return null
  return "ok"
}

// ---------- signing keys ----------

/** Better Auth's defaults: its key set is trusted for 5 minutes, and an expired key verifies for 30 more days. */
const KEYS_TTL_MS = 5 * 60 * 1000
const KEY_GRACE_MS = 30 * 24 * 60 * 60 * 1000
/** A token with a `kid` this isolate hasn't seen re-reads the table at most this often (a new key after rotation). */
const REREAD_MS = 30 * 1000

type KeyRow = { id: string; publicKey: string; alg: string | null; crv: string | null; expiresAt: string | number | null }
let keySet: { at: number; rows: Map<string, KeyRow>; imported: Map<string, Promise<CryptoKey | null>> } | null = null

/** Read once per isolate for five minutes, so most calls don't touch D1 for it. Tests reset it. */
export function resetKeyCache() {
  keySet = null
}

async function signingKey(env: Env, kid: string): Promise<CryptoKey | null> {
  const t = Date.now()
  if (!keySet || t - keySet.at >= KEYS_TTL_MS || (!keySet.rows.has(kid) && t - keySet.at >= REREAD_MS)) {
    const { results } = await env.DB.prepare(`SELECT id, publicKey, alg, crv, expiresAt FROM jwks`).all<KeyRow>()
    keySet = { at: t, rows: new Map(results.map((r) => [r.id, r])), imported: new Map() }
  }
  const row = keySet.rows.get(kid)
  if (!row || !live(row.expiresAt, t)) return null
  let key = keySet.imported.get(kid)
  if (!key) keySet.imported.set(kid, (key = importKey(row)))
  return key
}

/** A key with no expiry, or one still inside the grace period. An expiry that doesn't parse: ask Better Auth. */
function live(expiresAt: KeyRow["expiresAt"], t: number) {
  if (expiresAt === null || expiresAt === undefined || expiresAt === "") return true
  const n = typeof expiresAt === "number" ? expiresAt : /^\s*\d+(\.\d+)?\s*$/.test(expiresAt) ? Number(expiresAt) : Date.parse(expiresAt)
  return Number.isFinite(n) && n + KEY_GRACE_MS > t
}

async function importKey(row: KeyRow): Promise<CryptoKey | null> {
  try {
    const jwk = JSON.parse(row.publicKey) as JsonWebKey & { use?: string }
    const alg = row.alg ?? (jwk.crv === "P-256" ? "ES256" : null)
    if (alg !== "ES256" || jwk.kty !== "EC" || jwk.crv !== "P-256" || (jwk.use !== undefined && jwk.use !== "sig")) return null
    if (jwk.alg !== undefined && jwk.alg !== "ES256") return null
    return await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y }, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"])
  } catch {
    return null
  }
}

// ---------- base64url ----------

function decodeBytes(s: string): Uint8Array | null {
  try {
    const b = atob(s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "="))
    return Uint8Array.from(b, (ch) => ch.charCodeAt(0))
  } catch {
    return null
  }
}

function decodeJson(s: string): Record<string, unknown> | null {
  const bytes = decodeBytes(s)
  if (!bytes) return null
  try {
    const v: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes))
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null
  } catch {
    return null
  }
}
