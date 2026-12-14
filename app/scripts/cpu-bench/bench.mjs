// CPU bench for the Worker (#83). Runs the built bundle in Node against a node:sqlite D1 stand-in,
// and reports per-route time with D1 subtracted (in production D1 is I/O, not Worker CPU).
//
//   npm run build
//   node scripts/cpu-bench/bench.mjs all [bundle] [cold runs] [warm runs]
//
// "Cold" is the first request in a fresh process (a new isolate in production: most of Norte's traffic,
// because it's light). "Warm" is the median of later requests in the same process.
// Numbers are relative: this machine isn't Cloudflare's, and Node isn't workerd. Compare before/after only.
import { spawnSync } from "node:child_process"
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { timedD1 } from "./d1.mjs"

const ORIGIN = "http://localhost:8787"
const EMAIL = "tester@example.com"
const DEFAULT_BUNDLE = ".cloudflare/output/v1/workers/default/bundle/index.js"

const baseEnv = (DB) => ({
  DB,
  BETTER_AUTH_SECRET: "bench-secret-bench-secret-bench-secret-0123",
  ALLOWED_EMAILS: EMAIL,
  ALLOWED_GITHUB: "someone",
  EMAIL_FROM: "Norte <norte@example.com>",
  DEV_MODE: "false",
})

function ctx() {
  const pending = []
  return { pending, waitUntil: (p) => pending.push(Promise.resolve(p).catch(() => {})), passThroughOnException() {}, props: {} }
}

const load = async (bundle) => (await import(pathToFileURL(resolve(bundle)).href)).default

// ---------- setup: a database with data, a signed-in session and an agent key ----------

async function setup(bundle, dir) {
  const { DB } = timedD1(join(dir, "db.sqlite"))
  const worker = await load(bundle)
  const call = async (path, init = {}, env = baseEnv(DB)) => {
    const c = ctx()
    const res = await worker.fetch(new Request(ORIGIN + path, init), env, c)
    await Promise.all(c.pending)
    return res
  }
  // Seed (dev only), then sign in with a magic link like the phone does.
  await call("/api/dev/seed?reset=1", { method: "POST" }, { ...baseEnv(DB), DEV_MODE: "true" })
  let link = ""
  const log = console.log
  console.log = (...a) => {
    const m = String(a[0]).match(/magic link for .*?: (\S+)/)
    if (m) link = m[1]
    else log(...a)
  }
  await call("/api/auth/sign-in/magic-link", { method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGIN }, body: JSON.stringify({ email: EMAIL, callbackURL: "/" }) })
  console.log = log
  if (!link) throw new Error("no magic link")
  const verify = await call(new URL(link).pathname + new URL(link).search, { redirect: "manual" })
  const cookies = verify.headers.getSetCookie().map((c) => c.split(";")[0])
  const cookie = cookies.join("; ")
  const tokenOnly = cookies.filter((c) => c.includes("session_token")).join("; ")
  if (!tokenOnly) throw new Error("no session cookie")
  const key = (await (await call("/api/tokens", { method: "POST", headers: { Cookie: cookie, "Content-Type": "application/json" }, body: JSON.stringify({ name: "bench" }) })).json()).token

  // More cards, closer to production's size: 150 waiting cards across a few projects.
  for (let i = 0; i < 150; i++) {
    await mcp(call, key, "tools/call", {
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
    })
  }
  const cards = await (await call("/api/cards?status=waiting&limit=500", { headers: { Cookie: cookie } })).json()
  const threads = await (await call("/api/feedback", { headers: { Cookie: cookie } })).json()
  const state = { cookie, tokenOnly, key, waiting: cards.map((c) => c.id), threadId: (threads[0]?.thread ?? threads[0])?.id }
  writeFileSync(join(dir, "state.json"), JSON.stringify(state))
  return state
}

let rpcId = 1
function mcp(call, key, method, params) {
  return call("/mcp", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: rpcId++, method, params }),
  })
}

// ---------- routes ----------

const ROUTES = {
  me: (s) => ({ path: "/api/me", headers: { Cookie: s.cookie } }),
  home: (s) => ({ path: "/api/home", headers: { Cookie: s.cookie } }),
  "home (no cookie cache)": (s) => ({ path: "/api/home", headers: { Cookie: s.tokenOnly } }),
  cards: (s) => ({ path: "/api/cards?status=waiting,needs_info&order=focus", headers: { Cookie: s.cookie } }),
  "card answer": (s, i) => ({
    path: `/api/cards/${s.waiting[i]}/answer`,
    method: "POST",
    headers: { Cookie: s.cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ choice: "Agent does A", via: "text" }),
  }),
  feedback: (s) => ({ path: "/api/feedback", headers: { Cookie: s.cookie } }),
  "feedback thread": (s) => ({ path: `/api/feedback/${s.threadId}`, headers: { Cookie: s.cookie } }),
  search: (s) => ({ path: "/api/search?q=push", headers: { Cookie: s.cookie } }),
  "mcp initialize": (s) => rpc(s, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "bench", version: "1" } }),
  "mcp tools/list": (s) => rpc(s, "tools/list", {}),
  "mcp check": (s) => rpc(s, "tools/call", { name: "check", arguments: { project: "norte", compact: true } }),
  "mcp ask": (s, i) =>
    rpc(s, "tools/call", {
      name: "ask",
      arguments: { project: "norte", ask: `Bench ask ${i} ${Math.random()}`, why: "Bench.", default_action: "Agent goes on.", kind: "direction", effort: "tap", force: true },
    }),
  // Without force: the duplicate check runs, as for most real asks.
  "mcp ask (dedupe)": (s) => rpc(s, "tools/call", { name: "ask", arguments: { project: "norte", ask: `Plan ${words()}?`, why: "Bench.", default_action: "Agent goes on.", kind: "direction", effort: "tap" } }),
  "mcp ack": (s, i) => rpc(s, "tools/call", { name: "ack", arguments: { card_id: s.waiting[s.waiting.length - 1 - i], what_i_did: "Bench ack." } }),
  cron: () => ({ cron: true }),
}

function rpc(s, method, params) {
  return {
    path: "/mcp",
    method: "POST",
    headers: { Authorization: `Bearer ${s.key}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  }
}

// ---------- run: one fresh process, one route ----------

async function run(bundle, dir, route, warm) {
  const state = JSON.parse(readFileSync(join(dir, "state.json"), "utf8"))
  const work = mkdtempSync(join(tmpdir(), "norte-bench-run-"))
  copyFileSync(join(dir, "db.sqlite"), join(work, "db.sqlite"))
  const { DB, clock } = timedD1(join(work, "db.sqlite"))
  await warmNode()
  const worker = await load(bundle)
  const prof = process.env.BENCH_PROF ? await profiler() : null
  const profAt = Number(process.env.BENCH_PROF_AT ?? 0)
  const samples = []
  let queries = 0
  for (let i = 0; i <= warm; i++) {
    const r = ROUTES[route](state, i)
    const c = ctx()
    const env = baseEnv(DB)
    const d1Before = clock.ms
    const qBefore = clock.queries
    if (prof && i === profAt) await prof.start()
    const t = performance.now()
    let status = 0
    if (r.cron) {
      await worker.scheduled({ cron: "*/15 * * * *", scheduledTime: Date.now() }, env, c)
      await Promise.all(c.pending)
    } else {
      const res = await worker.fetch(new Request(ORIGIN + r.path, { method: r.method ?? "GET", headers: r.headers, body: r.body }), env, c)
      await res.text()
      await Promise.all(c.pending)
      status = res.status
    }
    const ms = performance.now() - t - (clock.ms - d1Before)
    if (prof && i === profAt) await prof.stop(process.env.BENCH_PROF)
    if (!r.cron && status >= 400) throw new Error(`${route}: HTTP ${status}`)
    samples.push(ms)
    if (i === 0) queries = clock.queries - qBefore
  }
  process.stdout.write(JSON.stringify({ route, cold: samples[0], warm: median(samples.slice(1)), queries }))
}

/**
 * Node loads its fetch classes (undici) and WebCrypto lazily on first use, which workerd doesn't.
 * Touch them before the bundle runs so that cost isn't charged to the first request.
 */
async function warmNode() {
  const req = new Request(ORIGIN + "/x", { method: "POST", headers: { Cookie: "a=b", "Content-Type": "application/json" }, body: "{}" })
  await req.clone().json()
  const res = new Response(JSON.stringify({ a: 1 }), { headers: { "Set-Cookie": "a=b" } })
  res.headers.getSetCookie()
  await res.text()
  Response.json({})
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode("k"), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"])
  await crypto.subtle.sign("HMAC", k, new TextEncoder().encode("x"))
  await crypto.subtle.digest("SHA-256", new TextEncoder().encode("x"))
  const ec = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])
  await crypto.subtle.exportKey("jwk", ec.privateKey)
  new URL(ORIGIN).searchParams.get("a")
  atob(btoa("x"))
}

async function profiler() {
  const { Session } = await import("node:inspector/promises")
  const session = new Session()
  session.connect()
  await session.post("Profiler.enable")
  await session.post("Profiler.setSamplingInterval", { interval: 50 })
  return {
    start: () => session.post("Profiler.start"),
    stop: async (file) => writeFileSync(file, JSON.stringify((await session.post("Profiler.stop")).profile)),
  }
}

/** Three random words, so each ask is new and the duplicate check finds nothing. */
const words = () => Array.from({ length: 3 }, () => Math.random().toString(36).slice(2, 8)).join(" ")

const median = (a) => {
  const s = [...a].sort((x, y) => x - y)
  return s.length ? s[Math.floor(s.length / 2)] : NaN
}

// ---------- all: setup once, then cold runs per route in fresh processes ----------

async function all(bundle, coldRuns, warm) {
  const dir = mkdtempSync(join(tmpdir(), "norte-bench-"))
  await setup(bundle, dir)
  const rows = []
  for (const route of Object.keys(ROUTES)) {
    const colds = []
    const warms = []
    let last
    for (let k = 0; k < coldRuns; k++) {
      const p = spawnSync(process.execPath, [process.argv[1], "run", bundle, dir, route, String(warm)], { encoding: "utf8" })
      if (p.status !== 0) throw new Error(`${route} failed:\n${p.stderr}`)
      const r = JSON.parse(p.stdout.trim().split("\n").pop())
      last = r
      colds.push(r.cold)
      warms.push(r.warm)
    }
    rows.push({ route, cold: median(colds), warm: median(warms), queries: last.queries })
  }
  const pad = (s, n) => String(s).padEnd(n)
  console.log(`bundle ${bundle}: ${(readFileSync(bundle).length / 1024).toFixed(0)} KiB entry`)
  console.log(`${pad("route", 26)}cold ms   warm ms   D1 queries (cold)`)
  for (const r of rows) console.log(`${pad(r.route, 26)}${pad(r.cold.toFixed(1), 10)}${pad(r.warm.toFixed(2), 10)}${r.queries}`)
  if (process.env.BENCH_JSON) writeFileSync(process.env.BENCH_JSON, JSON.stringify(rows, null, 2))
}

const [cmd, ...args] = process.argv.slice(2)
if (cmd === "run") await run(args[0], args[1], args[2], Number(args[3] ?? 20))
else if (cmd === "setup") console.log(await setup(args[0] ?? DEFAULT_BUNDLE, args[1] ?? mkdtempSync(join(tmpdir(), "norte-bench-"))))
else await all(args[0] ?? DEFAULT_BUNDLE, Number(args[1] ?? 5), Number(args[2] ?? 20))
