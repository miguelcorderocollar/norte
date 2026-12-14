import type { Env } from "./env"

/** What the app's API needs to know about who's signed in. */
export type SignedIn = {
  session: { id: string; userId: string; expiresAt: Date }
  user: { id: string; name: string; email: string; image: string | null }
  /** The key on this person's rows (#88): 'me' for the legacy owner, else the user id. */
  person: string
}

/** Session lifetime and refresh age. auth.ts gives the same numbers to Better Auth. */
export const SESSION_EXPIRES_IN = 60 * 60 * 24 * 90 // 90 days: it's your phone
export const SESSION_UPDATE_AGE = 60 * 60 * 24

const TOKEN_COOKIE = "better-auth.session_token"
const DONT_REMEMBER_COOKIE = "better-auth.dont_remember"
const SECURE = "__Secure-"

/**
 * The session check for the app's API (#83), without building Better Auth.
 *
 * Building Better Auth and its plugins is most of a cold request's CPU, and on Norte's light traffic most
 * requests are cold. This does what Better Auth's `getSession` does for an ordinary signed-in request, on
 * every request, with nothing cached between requests except the imported HMAC key:
 * 1. Read the signed session cookie and verify its HMAC-SHA256 signature with BETTER_AUTH_SECRET.
 * 2. Look the token up in the `session` table (D1, every request) and check it hasn't expired.
 * So signing out or deleting a session row takes effect on the next request. (Better Auth's own
 * five-minute cookie cache isn't used here, so revocation is faster than before, not slower.)
 *
 * It returns `undefined` ("ask Better Auth") whenever Better Auth would do more than read: the session
 * is expired (it deletes the row), due for its daily refresh, set to "don't remember me", or the cookie
 * is under the other name variant. A missing cookie or a bad signature is `null`, as with Better Auth.
 */
export async function readSession(env: Env, headers: Headers, baseURL: string): Promise<SignedIn | null | undefined> {
  const raw = headers.get("cookie")
  if (!raw) return null
  const cookies = parseCookies(raw)
  const secure = baseURL.startsWith("https://")
  const name = (secure ? SECURE : "") + TOKEN_COOKIE
  const value = cookies.get(name)
  if (!value) return cookies.has(secure ? TOKEN_COOKIE : SECURE + TOKEN_COOKIE) ? undefined : null
  if (cookies.has((secure ? SECURE : "") + DONT_REMEMBER_COOKIE)) return undefined

  // Only BETTER_AUTH_SECRET is supported. If secret rotation (BETTER_AUTH_SECRETS) is ever set up, teach this check
  // the new first secret too, or every API request will get 401 (it fails closed).
  const token = await verifySigned(value, env.BETTER_AUTH_SECRET)
  if (!token) return null

  const row = await env.DB.prepare(
    `SELECT s.id, s.userId, s.expiresAt, u.name, u.email, u.image, COALESCE(pp.person, u.id) AS person
       FROM "session" s JOIN "user" u ON u.id = s.userId LEFT JOIN people pp ON pp.user_id = u.id WHERE s.token = ?`,
  )
    .bind(token)
    .first<{ id: string; userId: string; expiresAt: string | number; name: string; email: string; image: string | null; person: string }>()
  if (!row) return null
  const expiresAt = new Date(row.expiresAt)
  const t = Date.now()
  if (!Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= t) return undefined
  if (expiresAt.getTime() - SESSION_EXPIRES_IN * 1000 + SESSION_UPDATE_AGE * 1000 <= t) return undefined
  return {
    session: { id: row.id, userId: row.userId, expiresAt },
    user: { id: row.userId, name: row.name, email: row.email, image: row.image ?? null },
    person: row.person,
  }
}

/** Cookie header parsing as better-call does it: first value wins, quotes stripped, %-decoded. */
export function parseCookies(header: string) {
  const out = new Map<string, string>()
  let i = 0
  while (i < header.length) {
    const eq = header.indexOf("=", i)
    if (eq === -1) break
    let end = header.indexOf(";", i)
    if (end === -1) end = header.length
    else if (end < eq) {
      i = header.lastIndexOf(";", eq - 1) + 1
      continue
    }
    const key = header.slice(i, eq).trim()
    if (!out.has(key)) {
      let val = header.slice(eq + 1, end).trim()
      if (val.codePointAt(0) === 34) val = val.slice(1, -1)
      try {
        if (val.includes("%")) val = decodeURIComponent(val)
      } catch {
        // keep it as it is
      }
      out.set(key, val)
    }
    i = end + 1
  }
  return out
}

/** The HMAC key for one secret. Importing it is CPU; verifying still happens on every request. */
let hmacKey: { secret: string; key: Promise<CryptoKey> } | null = null

function keyFor(secret: string) {
  if (hmacKey?.secret !== secret) {
    const key = crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"])
    hmacKey = { secret, key }
    key.catch(() => {
      if (hmacKey?.key === key) hmacKey = null
    })
  }
  return hmacKey.key
}

/** `value.signature` signed like better-call's signed cookies (base64 HMAC-SHA256). The value, or null. */
export async function verifySigned(cookie: string, secret: string): Promise<string | null> {
  if (!secret) return null
  const dot = cookie.lastIndexOf(".")
  if (dot < 1) return null
  const value = cookie.slice(0, dot)
  const signature = cookie.slice(dot + 1)
  if (signature.length !== 44 || !signature.endsWith("=")) return null
  let sig: Uint8Array
  try {
    sig = Uint8Array.from(atob(signature), (ch) => ch.charCodeAt(0))
  } catch {
    return null
  }
  const ok = await crypto.subtle.verify("HMAC", await keyFor(secret), sig, new TextEncoder().encode(value))
  return ok ? value : null
}
