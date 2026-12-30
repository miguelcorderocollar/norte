// Walks the whole MCP OAuth flow against a running Norte, the way Claude.ai does:
// discovery, dynamic client registration, sign in, authorize with PKCE, consent, token, then a tool call.
// It also uploads a screenshot with a one-time link (#262). Then it refreshes, revokes the connection, checks the revoked token is refused, and reconnects with
// fewer scopes to check an old token is narrowed.
//
// Usage (local, DEV_MODE=false in .dev.vars, ALLOWED_EMAILS=tester@example.com):
//   npm run dev -- --port 5199 > dev.log 2>&1 &
//   node scripts/mcp-oauth-check.mjs http://localhost:5199 dev.log tester@example.com
//
// The magic link is read from the dev server's log (it's printed when RESEND_API_KEY is empty).
import { execFile } from "node:child_process"
import { createHash, randomBytes } from "node:crypto"
import { readFileSync } from "node:fs"
import { promisify } from "node:util"

const [base = "http://localhost:5173", logFile = "dev.log", email = "tester@example.com"] = process.argv.slice(2)
const redirect = "https://claude.ai/api/mcp/auth_callback" // what Claude.ai registers; the script never fetches it
let failed = 0
const ok = (cond, label, extra = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${label}${cond ? "" : ` ${extra}`}`)
  if (!cond) failed++
}
const b64u = (buf) => Buffer.from(buf).toString("base64url")

// A tiny cookie jar, so the sign-in session carries through.
const jar = new Map()
const cookieHeader = () => [...jar].map(([k, v]) => `${k}=${v}`).join("; ")
const keep = (res) => {
  for (const line of res.headers.getSetCookie?.() ?? []) {
    const [pair] = line.split(";")
    const i = pair.indexOf("=")
    jar.set(pair.slice(0, i), pair.slice(i + 1))
  }
}
const call = async (url, init = {}) => {
  const res = await fetch(url, { redirect: "manual", ...init, headers: { ...(init.headers ?? {}), ...(jar.size ? { cookie: cookieHeader() } : {}) } })
  keep(res)
  return res
}
// A browser gets a 302; a script (node's fetch sends sec-fetch-mode: cors) gets {"redirect":true,"url":…}. Either way: where to go next.
const where = async (res) => res.headers.get("location") ?? (res.headers.get("content-type")?.includes("json") ? ((await res.clone().json().catch(() => null))?.url ?? "") : "")
const json = (o) => ({ method: "POST", headers: { "content-type": "application/json", origin: base }, body: JSON.stringify(o) })

// 1. Discovery
const challenge = await fetch(`${base}/mcp`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: "{}" })
const www = challenge.headers.get("www-authenticate") ?? ""
ok(challenge.status === 401 && www.includes("resource_metadata="), "MCP without a token answers 401 with resource_metadata", www)
const prm = await (await fetch(`${base}/.well-known/oauth-protected-resource/mcp`)).json()
ok(prm.resource === `${base}/mcp` && prm.authorization_servers?.length === 1, "protected-resource metadata", JSON.stringify(prm))
const issuer = new URL(prm.authorization_servers[0])
const asm = await (await fetch(`${issuer.origin}/.well-known/oauth-authorization-server${issuer.pathname}`)).json()
ok(asm.code_challenge_methods_supported?.includes("S256") && asm.registration_endpoint && asm.token_endpoint, "authorization-server metadata (S256, registration, token)")

// 2. Dynamic client registration
const reg = await (await fetch(asm.registration_endpoint, json({ client_name: "Scripted Test App", redirect_uris: [redirect], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], scope: "read write" }))).json()
ok(!!reg.client_id, "client registered", JSON.stringify(reg))

const longName = await fetch(asm.registration_endpoint, json({ client_name: "x".repeat(201), redirect_uris: [redirect], token_endpoint_auth_method: "none" }))
ok(longName.status === 400, "registration refuses a client_name over 200 characters", String(longName.status))

// 3. Authorize without a session sends us to sign in
const verifier = b64u(randomBytes(32))
const q = new URLSearchParams({
  response_type: "code",
  client_id: reg.client_id,
  redirect_uri: redirect,
  scope: "read write",
  state: "xyz",
  code_challenge: b64u(createHash("sha256").update(verifier).digest()),
  code_challenge_method: "S256",
  resource: prm.resource,
})
let res = await call(`${asm.authorization_endpoint}?${q}`)
const toLogin = await where(res)
ok(!toLogin.startsWith(redirect) && new URL(toLogin, base).searchParams.has("sig"), "authorize without a session redirects to sign-in with a signed query", toLogin)
const signedQuery = new URL(toLogin, base).search.slice(1)

// 3b. Someone who isn't allowed gets no link and no session
const before = readFileSync(logFile, "utf8").length
await call(`${base}/api/auth/sign-in/magic-link`, json({ email: "stranger@example.com", callbackURL: "/" }))
await new Promise((r) => setTimeout(r, 500))
ok(!readFileSync(logFile, "utf8").slice(before).includes("stranger@example.com"), "a non-allowed email gets no magic link")

// 4. Sign in (magic link), carrying the oauth query like the web page does
const mark = readFileSync(logFile, "utf8").length
await call(`${base}/api/auth/sign-in/magic-link`, json({ email, callbackURL: `/api/auth/oauth2/authorize?${signedQuery}`, oauth_query: signedQuery }))
let link
for (let i = 0; i < 20 && !link; i++) {
  await new Promise((r) => setTimeout(r, 250))
  link = readFileSync(logFile, "utf8").slice(mark).match(new RegExp(`magic link for ${email.replace(".", "\\.")}: (\\S+)`))?.[1]
}
ok(!!link, "magic link for the allowed email was issued")
res = await call(link)
ok(jar.size > 0, "signed in (session cookie set)")
let next = await where(res)

// 5. Authorize again with a session: the consent screen
if (!next.includes("/oauth/consent")) {
  res = await call(`${asm.authorization_endpoint}?${q}`)
  next = await where(res)
}
ok(next.includes("/oauth/consent"), "authorize with a session asks for consent", next)
const consentQuery = new URL(next, base).search.slice(1)

// 6. Approve
res = await call(`${issuer.origin}/api/auth/oauth2/consent`, json({ accept: true, scope: new URLSearchParams(consentQuery).get("scope"), oauth_query: consentQuery }))
const approved = await res.json()
const cb = new URL(approved.url ?? approved.redirectURI ?? "http://x/")
ok(cb.origin + cb.pathname === redirect && cb.searchParams.get("state") === "xyz" && !!cb.searchParams.get("code"), "consent redirects to the client with a code and the same state", JSON.stringify(approved))

// 7. Token
const tokenRes = await (
  await fetch(asm.token_endpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", code: cb.searchParams.get("code"), redirect_uri: redirect, client_id: reg.client_id, code_verifier: verifier, resource: prm.resource }),
  })
).json()
ok(!!tokenRes.access_token && !!tokenRes.refresh_token, "token exchange gives an access token and a refresh token", JSON.stringify(tokenRes))
ok(String(tokenRes.scope ?? "").split(" ").filter((x) => x !== "offline_access").sort().join(" ") === "read write", "token carries exactly the approved scopes", tokenRes.scope)

// 8. Use it
let sid
const rpc = async (token, method, params, id = 1) => {
  const r = await fetch(`${base}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${token}`, ...(sid ? { "mcp-session-id": sid } : {}) },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  })
  return { status: r.status, body: await r.json().catch(() => null) }
}
const init = await rpc(tokenRes.access_token, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "check", version: "1" } })
ok(init.status === 200 && init.body?.result?.serverInfo?.name === "norte", "initialize with the OAuth token", JSON.stringify(init))
const checkTool = await rpc(tokenRes.access_token, "tools/call", { name: "check", arguments: {} }, 2)
ok(checkTool.status === 200 && !checkTool.body?.result?.isError, "tool in scope (check, read) works", JSON.stringify(checkTool.body).slice(0, 300))
const askTool = await rpc(tokenRes.access_token, "tools/call", { name: "feedback_threads", arguments: {} }, 3)
ok(askTool.body?.result?.isError === true && /\\"feedback\\" scope/.test(JSON.stringify(askTool.body)), "tool out of scope (feedback_threads) is refused with a clear error", JSON.stringify(askTool.body).slice(0, 300))

// 8b. A real screenshot with no key (#262): ask for a link, run the skill's script with it, attach the id, read it back.
const callTool = async (name, args = {}) => (await rpc(tokenRes.access_token, "tools/call", { name, arguments: args }, 4)).body?.result
const sh = promisify(execFile)
const script = new URL("../../skills/norte/scripts/norte-upload.sh", import.meta.url).pathname
const shot = new URL("../public/og.png", import.meta.url).pathname
const noKey = { PATH: process.env.PATH, HOME: "/nonexistent" } // no config to find a key in
const linkReply = (await callTool("upload_link")).content[0].text
const upload = linkReply.match(/--link '([^']+)'/)?.[1]
ok(!!upload, "upload_link gives a link", linkReply)
const imageId = (await sh(script, [shot, "--link", upload], { env: noKey })).stdout.trim()
ok(/^[0-9a-f-]{36}$/.test(imageId), "norte-upload.sh uploads a PNG with it and prints the id", imageId)
const reused = await sh(script, [shot, "--link", upload], { env: noKey }).catch((e) => e)
ok(/refused \(401\).*already used/.test(reused.stderr), "the same link is refused the second time", reused.stderr)
const asked = await callTool("ask", { project: "oauth-check", ask: "Is this screenshot right?", why: "Checks uploads over the sign-in.", default_action: "Nothing", kind: "review", effort: "tap", force: true, attachment_ids: [imageId] })
ok(/1 image attached/.test(asked.content[0].text), "ask attaches it to a card", asked.content[0].text)
const image = (await callTool("get_attachment", { id: imageId })).content[0]
ok(image.type === "image" && Buffer.from(image.data, "base64").length > 1000, "get_attachment reads the image back", JSON.stringify(image).slice(0, 200))
const [, raceUrl, raceToken] = (await callTool("upload_link")).content[0].text.match(/--link '([^#']+)#([^']+)'/)
const send = () => fetch(raceUrl, { method: "POST", headers: { authorization: `Bearer ${raceToken}`, "content-type": "application/octet-stream" }, body: readFileSync(shot) })
const raced = (await Promise.all(Array.from({ length: 8 }, send))).map((r) => r.status)
ok(raced.filter((x) => x === 200).length === 1 && raced.filter((x) => x === 401).length === 7, "eight uploads at once with one link: one gets in", raced.join(" "))
const log = readFileSync(logFile, "utf8")
ok(!log.includes("nup_"), "no upload link in the server's log")

// 9. Refresh
const refreshed = await (
  await fetch(asm.token_endpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: tokenRes.refresh_token, client_id: reg.client_id, resource: prm.resource }),
  })
).json()
ok(!!refreshed.access_token, "refresh token gives a new access token", JSON.stringify(refreshed))

// 10. Connections list and revoke
const conns = await (await call(`${base}/api/connections`)).json()
const mine = conns.find((c) => c.id === reg.client_id)
ok(!!mine && mine.name === "Scripted Test App" && mine.scopes.filter((x) => x !== "offline_access").join() === "read,write" && mine.lastUsedAt, "Settings lists the connection with name, scopes and last used", JSON.stringify(conns))
// Bearer keys still work for CLI agents (the web session creates one, like Settings → Agents does).
const key = (await (await call(`${base}/api/tokens`, json({ name: "oauth-check" }))).json()).token
const viaKey = await rpc(key, "tools/call", { name: "feedback_threads", arguments: {} }, 5)
ok(viaKey.status === 200 && !viaKey.body?.result?.isError, "a bearer key still works, with every scope", JSON.stringify(viaKey.body).slice(0, 200))
const keyId = (await (await call(`${base}/api/tokens`)).json()).find((t) => t.name === "oauth-check")?.id
if (keyId) await call(`${base}/api/tokens/${keyId}`, { method: "DELETE", headers: { origin: base } })

const del = await call(`${base}/api/connections/${reg.client_id}`, { method: "DELETE", headers: { origin: base } })
ok((await del.json()).ok === true, "revoke")
const after = await rpc(refreshed.access_token, "tools/call", { name: "check", arguments: {} }, 4)
ok(after.status === 401, "the revoked access token is refused at once", JSON.stringify(after))
const refreshAfter = await fetch(asm.token_endpoint, {
  method: "POST",
  headers: { "content-type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshed.refresh_token, client_id: reg.client_id, resource: prm.resource }),
})
ok(refreshAfter.status >= 400, "the revoked refresh token is refused", String(refreshAfter.status))
ok(!(await (await call(`${base}/api/connections`)).json()).some((c) => c.id === reg.client_id), "the connection is gone from the list")

// 11. Reconnect with fewer scopes: the old token (read + write) is narrowed to what's granted now (read)
res = await call(`${asm.authorization_endpoint}?${q}`)
const again = await where(res)
const againQuery = new URL(again, base).search.slice(1)
res = await call(`${issuer.origin}/api/auth/oauth2/consent`, json({ accept: true, scope: "read offline_access", oauth_query: againQuery }))
ok(!!(await res.json()).url, "reconnected with read only")
const oldRead = await rpc(refreshed.access_token, "tools/call", { name: "check", arguments: {} }, 6)
ok(oldRead.status === 200 && !oldRead.body?.result?.isError, "the old token still reads after the reconnect", JSON.stringify(oldRead.body).slice(0, 200))
const oldWrite = await rpc(refreshed.access_token, "tools/call", { name: "ask", arguments: { project: "oauth-check", ask: "Should this work?", why: "testing", default_action: "nothing", kind: "ideas", effort: "tap" } }, 7)
ok(oldWrite.body?.result?.isError === true && /\\"write\\" scope/.test(JSON.stringify(oldWrite.body)), "the old token can't write any more: the reconnect narrowed it", JSON.stringify(oldWrite.body).slice(0, 200))
await call(`${base}/api/connections/${reg.client_id}`, { method: "DELETE", headers: { origin: base } })

console.log(failed ? `\n${failed} check(s) failed` : "\nAll checks passed")
process.exit(failed ? 1 : 0)
