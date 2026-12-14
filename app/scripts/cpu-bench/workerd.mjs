// CPU bench in workerd (#83): runs the built bundle in Miniflare and reads each request's CPU from a
// V8 CPU profile taken over the inspector, so D1 and other I/O waits don't count. "Cold" is the first
// request in a fresh Miniflare (a new isolate in production, which is most of Norte's light traffic).
//
//   npm run build
//   node scripts/cpu-bench/workerd.mjs [bundle dir] [cold runs] [warm runs] > result.json
//
// Profiling adds overhead and this machine isn't Cloudflare's: compare before/after, not absolute values.
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { Miniflare, convertV4MiniflareOptions } from "miniflare"

const ORIGIN = "http://localhost:8787"
const EMAIL = "tester@example.com"
const bundleDir = resolve(process.argv[2] ?? ".cloudflare/output/v1/workers/default/bundle")
const ONLY = process.env.BENCH_ROUTES?.split(",")
const COLD = Number(process.argv[3] ?? 5)
const WARM = Number(process.argv[4] ?? 10)
const persist = mkdtempSync(join(tmpdir(), "norte-workerd-bench-"))
let port = 9400

function makeMf(devMode) {
  port++
  const modules = [{ type: "ESModule", path: join(bundleDir, "index.js") }]
  for (const f of ["assets"].flatMap((d) => listJs(join(bundleDir, d)).map((n) => `${d}/${n}`)))
    modules.push({ type: "ESModule", path: join(bundleDir, f), contents: readFileSync(join(bundleDir, f)) })
  const mf = new Miniflare({
    ...convertV4MiniflareOptions({
      name: "norte",
      modules,
      modulesRoot: bundleDir,
      compatibilityDate: "2026-11-01",
      compatibilityFlags: ["nodejs_compat"],
      d1Databases: { DB: "bench" },
      bindings: {
        BETTER_AUTH_SECRET: "bench-secret-bench-secret-bench-secret-0123",
        ALLOWED_EMAILS: EMAIL,
        ALLOWED_GITHUB: "someone",
        EMAIL_FROM: "Norte <norte@example.com>",
        DEV_MODE: devMode ? "true" : "false",
      },
      inspectorPort: port,
      handleStructuredLogs: (l) => onLog(l.message + "\n"),
    }),
    resourcePersistencePath: persist,
  })
  return { mf, port }
}

function listJs(dir) {
  try {
    return readdirSync(dir).filter((n) => n.endsWith(".js"))
  } catch {
    return []
  }
}

let logBuf = ""
const onLog = (s) => (logBuf += s)

// ---------- inspector ----------

async function inspector(port) {
  let url
  for (let i = 0; i < 50 && !url; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
      url = list.find((t) => t.id.includes("norte"))?.webSocketDebuggerUrl ?? list[0]?.webSocketDebuggerUrl
    } catch {
      await new Promise((r) => setTimeout(r, 100))
    }
  }
  const ws = new WebSocket(url.replace("localhost", "127.0.0.1"))
  await new Promise((r, j) => ((ws.onopen = r), (ws.onerror = j)))
  let id = 0
  const pending = new Map()
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data)
    if (m.id && pending.has(m.id)) pending.get(m.id)(m)
  }
  const send = (method, params = {}) =>
    new Promise((r) => {
      const i = ++id
      pending.set(i, r)
      ws.send(JSON.stringify({ id: i, method, params }))
    })
  await send("Profiler.enable")
  await send("Profiler.setSamplingInterval", { interval: 100 })
  return {
    start: () => send("Profiler.start"),
    stop: async () => (await send("Profiler.stop")).result.profile,
    close: () => ws.close(),
  }
}

/** CPU ms in a profile: every sample except idle time. */
function cpuMs(profile) {
  const idle = new Set(profile.nodes.filter((n) => n.callFrame.functionName === "(idle)").map((n) => n.id))
  let us = 0
  for (let i = 0; i < profile.samples.length; i++) if (!idle.has(profile.samples[i])) us += profile.timeDeltas[i + 1] ?? 0
  return us / 1000
}

// ---------- setup ----------

async function setup() {
  const { mf } = makeMf(true)
  const call = (path, init) => mf.dispatchFetch(ORIGIN + path, init)
  await (await call("/api/dev/seed?reset=1", { method: "POST" })).text()
  logBuf = ""
  await (await call("/api/auth/sign-in/magic-link", { method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGIN }, body: JSON.stringify({ email: EMAIL, callbackURL: "/" }) })).text()
  for (let i = 0; i < 30 && !/magic link for/.test(logBuf); i++) await new Promise((r) => setTimeout(r, 100))
  const link = logBuf.match(/magic link for .*?: (\S+)/)[1]
  const verify = await call(new URL(link).pathname + new URL(link).search, { redirect: "manual" })
  const cookies = verify.headers.getSetCookie().map((c) => c.split(";")[0])
  const cookie = cookies.join("; ")
  const tokenOnly = cookies.filter((c) => c.includes("session_token")).join("; ")
  const key = (await (await call("/api/tokens", { method: "POST", headers: { Cookie: cookie, "Content-Type": "application/json" }, body: JSON.stringify({ name: "bench" }) })).json()).token
  for (let i = 0; i < 150; i++) {
    const r = await call("/mcp", rpcInit(key, "tools/call", {
      name: "ask",
      arguments: {
        project: ["norte", "cancha", "site"][i % 3],
        ask: `Bench question number ${i}: should the agent pick option A or B?`,
        why: "A bench card. It is here so list and home queries see a realistic amount of data.",
        details: "Some details. ".repeat(20),
        choices: ["Agent does A", "Agent does B"],
        recommended: "Agent does A",
        default_action: "Agent does A.",
        kind: "direction",
        effort: "tap",
        force: true,
      },
    }))
    await r.text()
  }
  const cards = await (await call("/api/cards?status=waiting&limit=500", { headers: { Cookie: cookie } })).json()
  const threads = await (await call("/api/feedback", { headers: { Cookie: cookie } })).json()
  const oauth = await oauthToken(call, cookie)
  await mf.dispose()
  return { cookie, tokenOnly, key, oauth, waiting: cards.map((c) => c.id), threadId: (threads[0]?.thread ?? threads[0])?.id }
}

/** An OAuth access token for /mcp, the way Claude.ai gets one: register, authorize with PKCE, consent, token. */
async function oauthToken(call, cookie) {
  const redirect = "https://claude.ai/api/mcp/auth_callback"
  const post = (body) => ({ method: "POST", headers: { "content-type": "application/json", origin: ORIGIN, cookie }, body: JSON.stringify(body) })
  const where = async (res) => res.headers.get("location") ?? (await res.json().catch(() => ({}))).url ?? ""
  const reg = await (await call("/api/auth/oauth2/register", post({ client_name: "Bench", redirect_uris: [redirect], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], scope: "read write" }))).json()
  const verifier = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url")
  const challenge = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))).toString("base64url")
  const resource = `${ORIGIN}/mcp`
  const q = new URLSearchParams({ response_type: "code", client_id: reg.client_id, redirect_uri: redirect, scope: "read write", state: "s", code_challenge: challenge, code_challenge_method: "S256", resource })
  const consent = await where(await call(`/api/auth/oauth2/authorize?${q}`, { headers: { cookie }, redirect: "manual" }))
  const consentQuery = new URL(consent, ORIGIN).search.slice(1)
  const approved = await (await call("/api/auth/oauth2/consent", post({ accept: true, scope: new URLSearchParams(consentQuery).get("scope"), oauth_query: consentQuery }))).json()
  const code = new URL(approved.url ?? approved.redirectURI).searchParams.get("code")
  const body = new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: redirect, client_id: reg.client_id, code_verifier: verifier, resource })
  const tok = await (await call("/api/auth/oauth2/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body })).json()
  if (!tok.access_token) throw new Error(`no OAuth token: ${JSON.stringify(tok)}`)
  return tok.access_token
}

const rpcInit = (key, method, params) => ({
  method: "POST",
  headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
})

let used = 0
const ROUTES = {
  me: (s) => ["/api/me", { headers: { Cookie: s.cookie } }],
  home: (s) => ["/api/home", { headers: { Cookie: s.cookie } }],
  "home (no cookie cache)": (s) => ["/api/home", { headers: { Cookie: s.tokenOnly } }],
  cards: (s) => ["/api/cards?status=waiting,needs_info&order=focus", { headers: { Cookie: s.cookie } }],
  "card answer": (s) => [
    `/api/cards/${s.waiting[used++]}/answer`,
    { method: "POST", headers: { Cookie: s.cookie, "Content-Type": "application/json" }, body: JSON.stringify({ choice: "Agent does A", via: "text" }) },
  ],
  feedback: (s) => ["/api/feedback", { headers: { Cookie: s.cookie } }],
  "feedback thread": (s) => [`/api/feedback/${s.threadId}`, { headers: { Cookie: s.cookie } }],
  search: (s) => ["/api/search?q=push", { headers: { Cookie: s.cookie } }],
  "mcp initialize": (s) => ["/mcp", rpcInit(s.key, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "bench", version: "1" } })],
  "mcp tools/list": (s) => ["/mcp", rpcInit(s.key, "tools/list", {})],
  "mcp check": (s) => ["/mcp", rpcInit(s.key, "tools/call", { name: "check", arguments: { project: "norte", compact: true } })],
  "mcp ask": (s) => [
    "/mcp",
    rpcInit(s.key, "tools/call", {
      name: "ask",
      arguments: { project: "norte", ask: `Bench ask ${Math.random()}`, why: "Bench.", default_action: "Agent goes on.", kind: "direction", effort: "tap", force: true },
    }),
  ],
  // Without force: the duplicate check runs, as for most real asks.
  "mcp ask (dedupe)": (s) => ["/mcp", rpcInit(s.key, "tools/call", { name: "ask", arguments: { project: "norte", ask: `Plan ${words()}?`, why: "Bench.", default_action: "Agent goes on.", kind: "direction", effort: "tap" } })],
  "mcp oauth check": (s) => ["/mcp", rpcInit(s.oauth, "tools/call", { name: "check", arguments: { project: "norte", compact: true } })],
  "mcp no token (401)": () => ["/mcp", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: "{}" }],
  "oauth metadata": () => ["/.well-known/oauth-protected-resource/mcp", {}],
  "oauth server metadata": () => ["/.well-known/oauth-authorization-server/api/auth", {}],
  "mcp ack": (s) => ["/mcp", rpcInit(s.key, "tools/call", { name: "ack", arguments: { card_id: s.waiting[s.waiting.length - 1 - used++], what_i_did: "Bench ack." } })],
  cron: () => ["/cdn-cgi/handler/scheduled?cron=*/15+*+*+*+*", {}],
}

/** Three random words, so each ask is new and the duplicate check finds nothing. */
const words = () => Array.from({ length: 3 }, () => Math.random().toString(36).slice(2, 8)).join(" ")

const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)]

async function main() {
  const s = await setup()
  const rows = []
  for (const route of Object.keys(ROUTES).filter((r) => !ONLY || ONLY.includes(r))) {
    const cold = []
    const warm = []
    for (let k = 0; k < COLD; k++) {
      const { mf, port } = makeMf(false)
      await mf.ready
      const prof = await inspector(port)
      for (let i = 0; i <= (k === 0 ? WARM : 0); i++) {
        const [path, init] = ROUTES[route](s)
        await prof.start()
        const res = route === "cron" ? await mf.getWorker().then((w) => w.scheduled({ cron: "*/15 * * * *" })) : await mf.dispatchFetch(ORIGIN + path, init)
        if (res?.text) {
          await res.text()
          if (res.status >= 400 && !route.includes("(401)")) throw new Error(`${route}: ${res.status}`)
        }
        const profile = await prof.stop()
        if (process.env.BENCH_PROF && k === 0 && i === 0) writeFileSync(`${process.env.BENCH_PROF}/${route.replace(/\W+/g, "-")}.cpuprofile`, JSON.stringify(profile))
        const ms = cpuMs(profile)
        if (i === 0) cold.push(ms)
        else warm.push(ms)
      }
      prof.close()
      await mf.dispose()
    }
    rows.push({ route, cold: median(cold), warm: warm.length ? median(warm) : null })
    console.error(`${route.padEnd(26)}${median(cold).toFixed(1).padEnd(10)}${warm.length ? median(warm).toFixed(2) : ""}`)
  }
  console.log(JSON.stringify(rows, null, 2))
}

await main()
