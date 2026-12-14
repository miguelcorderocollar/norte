#!/usr/bin/env node
// The checks that matter, one after another (never in parallel: agents share one machine), with timings.
//
//   npm run check              types (app, configs and worker in one incremental tsc -b), lint (cached), all tests
//   npm run check -- --quick   only the tests touched by changes since origin/main
//   npm run gate               everything, plus the production build: run before a PR
//
// Every step runs even if one fails, so one run shows every problem. Exit 1 if any failed.
import { spawnSync } from "node:child_process"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const APP = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const quick = process.argv.includes("--quick")
const build = process.argv.includes("--build")
const bin = (name) => resolve(APP, "node_modules/.bin", name)

const steps = [
  ["types", bin("tsc"), ["-b"]],
  [
    "lint",
    bin("eslint"),
    [
      ".",
      "--cache",
      "--cache-location",
      "node_modules/.cache/eslint/",
      "--concurrency",
      "auto",
    ],
  ],
  [
    "tests",
    bin("vitest"),
    [
      "run",
      ...(quick ? ["--changed", "origin/main", "--passWithNoTests"] : []),
    ],
  ],
  ...(build ? [["build", bin("vite"), ["build"]]] : []),
]

let failed = 0
const total = Date.now()
for (const [name, cmd, args] of steps) {
  const t = Date.now()
  const r = spawnSync(cmd, args, {
    cwd: APP,
    encoding: "utf8",
    env: { ...process.env, FORCE_COLOR: "0", NO_COLOR: "1" },
    maxBuffer: 64 * 1024 * 1024,
  })
  const secs = ((Date.now() - t) / 1000).toFixed(1)
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}`.replace(/\x1b\[[0-9;]*m/g, "").trim()
  if (r.status === 0) {
    const summary =
      name === "tests"
        ? out.match(/Tests\s+(.+)/)?.[1]?.trim()
        : name === "lint"
          ? out.match(/✖ .*/)?.[0]
          : ""
    console.log(
      `✓ ${name.padEnd(6)} ${secs.padStart(5)}s${summary ? `  ${summary}` : ""}`
    )
  } else {
    failed++
    const lines = out.split("\n")
    console.log(
      `✗ ${name.padEnd(6)} ${secs.padStart(5)}s\n${lines.slice(-200).join("\n")}\n`
    )
  }
}
console.log(
  `${failed ? `${failed} failed` : "All passed"} in ${((Date.now() - total) / 1000).toFixed(1)}s`
)
process.exit(failed ? 1 : 0)
