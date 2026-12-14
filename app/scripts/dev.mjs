#!/usr/bin/env node
// This checkout's dev server, for agents: start it once in the background, reuse it, stop it.
//
//   node scripts/dev.mjs up [--seed | --reset]   start (or reuse) a server on a free port; prints its URL
//   node scripts/dev.mjs seed [--reset]          seed the running server (--reset wipes cards and notes first)
//   node scripts/dev.mjs status                  print the URL, or nothing and exit 1
//   node scripts/dev.mjs down                    stop it, with every process it started
//
// State lives in node_modules/.cache/norte-dev/<port>.json, so each worktree has its own server. A server
// started for one run (by shot.mjs) records its owner's PID; any later call stops it if that owner is gone,
// so a killed script can't leave a dev server behind.
import { spawn } from "node:child_process"
import {
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { createServer } from "node:net"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

export const APP = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const STATE = join(APP, "node_modules/.cache/norte-dev")
const READY_PATH = "/api/signin-options"

const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function answers(url, ms = 1500) {
  try {
    const r = await fetch(url + READY_PATH, { signal: AbortSignal.timeout(ms) })
    return r.ok
  } catch {
    return false
  }
}

function states() {
  let files = []
  try {
    files = readdirSync(STATE).filter((f) => f.endsWith(".json"))
  } catch {
    return []
  }
  return files.flatMap((f) => {
    try {
      return [
        {
          ...JSON.parse(readFileSync(join(STATE, f), "utf8")),
          file: join(STATE, f),
        },
      ]
    } catch {
      rmSync(join(STATE, f), { force: true })
      return []
    }
  })
}

/** Stop a server and everything it spawned (vite runs workerd as a child, in the same process group). */
export async function stopServer(s, { keepLog = false } = {}) {
  if (alive(s.pid)) {
    try {
      process.kill(-s.pid, "SIGTERM")
    } catch {
      /* already gone */
    }
    for (let i = 0; i < 30 && alive(s.pid); i++) await sleep(100)
    try {
      process.kill(-s.pid, "SIGKILL")
    } catch {
      /* stopped */
    }
  }
  rmSync(s.file, { force: true })
  if (!keepLog) rmSync(s.log, { force: true })
}

/** Stop servers whose owner died, and forget servers that are gone. */
export async function sweep() {
  for (const s of states()) {
    if (!alive(s.pid)) rmSync(s.file, { force: true })
    else if (s.owner && !alive(s.owner)) await stopServer(s)
  }
}

/** This checkout's long-lived server (from `up`), if it answers. */
export async function findServer() {
  await sweep()
  for (const s of states()) if (!s.owner && (await answers(s.url))) return s
  return null
}

const freePort = () =>
  new Promise((ok, fail) => {
    const srv = createServer()
    srv.unref()
    srv.on("error", fail)
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address()
      srv.close(() => ok(port))
    })
  })

/**
 * Start a dev server on a free port and wait until the API answers (migrations run on that first request).
 * `owner`: the PID that will stop it; without one it stays up until `down`.
 */
export async function startServer({ owner } = {}) {
  mkdirSync(STATE, { recursive: true })
  const port = await freePort()
  const url = `http://localhost:${port}`
  const log = join(STATE, `${port}.log`)
  const out = openSync(log, "w")
  const child = spawn(
    process.execPath,
    [
      join(APP, "node_modules/vite/bin/vite.js"),
      "--port",
      String(port),
      "--strictPort",
    ],
    {
      cwd: APP,
      detached: true, // its own process group, so stopServer reaches workerd too
      stdio: ["ignore", out, out],
      env: { ...process.env, BROWSER: "none" },
    }
  )
  child.unref()
  const s = {
    pid: child.pid,
    port,
    url,
    log,
    owner: owner ?? null,
    startedAt: new Date().toISOString(),
    file: join(STATE, `${port}.json`),
  }
  writeFileSync(s.file, JSON.stringify(s))
  for (let i = 0; i < 120; i++) {
    if (await answers(url)) return s
    if (!alive(child.pid)) break
    await sleep(500)
  }
  await stopServer(s, { keepLog: true })
  throw new Error(`The dev server didn't answer within 60s. Log: ${log}`)
}

export async function seed(url, reset = false) {
  const r = await fetch(`${url}/api/dev/seed${reset ? "?reset=1" : ""}`, {
    method: "POST",
  })
  const body = await r.json().catch(() => ({}))
  if (!r.ok)
    throw new Error(`Seeding failed (${r.status}): ${JSON.stringify(body)}`)
  return body
}

async function cli() {
  const [cmd = "status", ...rest] = process.argv.slice(2)
  const reset = rest.includes("--reset")
  const printSeed = (r) => {
    if (r.skipped)
      console.log(`Seed skipped: ${r.reason} Use --reset to start over.`)
    else
      console.log(
        "Seeded. Paths worth opening:\n" +
          Object.entries(r.paths ?? {})
            .map(([k, v]) => `  ${k.padEnd(14)} ${v}`)
            .join("\n")
      )
  }
  if (cmd === "up") {
    let s = await findServer()
    if (s) console.log(`Reusing ${s.url} (pid ${s.pid}).`)
    else {
      s = await startServer()
      console.log(
        `Started ${s.url} (pid ${s.pid}). Log: ${s.log}. Stop it with: npm run dev:down`
      )
    }
    if (reset || rest.includes("--seed")) printSeed(await seed(s.url, reset))
  } else if (cmd === "seed") {
    const s = await findServer()
    const url = s?.url ?? "http://localhost:5173"
    if (!s && !(await answers(url)))
      throw new Error(
        "No dev server for this checkout. Start one: npm run dev:up"
      )
    if (!s)
      console.log(
        `Seeding ${url} (not started by dev:up; it may belong to another checkout).`
      )
    printSeed(await seed(url, reset))
  } else if (cmd === "status") {
    const s = await findServer()
    if (!s) process.exit(1)
    console.log(`${s.url} (pid ${s.pid}, since ${s.startedAt}). Log: ${s.log}`)
  } else if (cmd === "down") {
    await sweep()
    const all = states().filter((s) => !s.owner)
    for (const s of all) await stopServer(s)
    console.log(
      all.length
        ? `Stopped ${all.map((s) => s.url).join(", ")}.`
        : "No dev server was running for this checkout."
    )
  } else {
    console.error(
      "Usage: node scripts/dev.mjs up [--seed|--reset] | seed [--reset] | status | down"
    )
    process.exit(2)
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  cli().catch((e) => {
    console.error(e.message)
    process.exit(1)
  })
}
