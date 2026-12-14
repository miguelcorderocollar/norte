#!/usr/bin/env node
// Screenshots of app pages, for agents. Headless system Chromium through playwright-core: nothing to download.
//
//   npm run shot -- /cards /notes/3                       390px, light and dark, into $TMPDIR/norte-shots
//   npm run shot -- /cards --width 390,1280 --dark --out ./shots
//   npm run shot -- /cards/35 --reset --do "click:text=Add a note" --do "fill:textarea::Hello" --keyboard 336
//
// It reuses this checkout's server from `npm run dev:up`, or starts one and stops it at the end (--keep leaves
// it up). The browser and any server it started are always closed: on success, on error, on Ctrl-C and on timeout.
//
// Options
//   --width 390,1280     widths (below 768 is a phone: touch, mobile viewport)     --height <px>  (844 phone, 900 desktop)
//   --light | --dark     one theme (default both)                                  --scale 2      device pixel ratio (default 1)
//   --out <dir>          where PNGs go                                             --full         full-page screenshots
//   --url <base>         use this server instead                                   --seed | --reset   seed first (--reset wipes)
//   --keyboard <px>      fake phone keyboard: shrinks visualViewport while a text field has focus
//   --mic                fake microphone (Chromium's test tone), permission granted; --mic-file <wav> for your own audio
//   --net slow|3g|offline  throttle after the page loads (offline: the app's offline mode)
//   --wait <ms|selector> extra wait after load      --timeout <s>  give up after this long (default 120)
//   --step-timeout <s>   how long a step waits for its element (default 5)
//   --welcome            let the first-visit welcome tour show (it is turned off for shots otherwise)
//   --do <step>          repeatable, run in order after load:
//       click:<sel>  fill:<sel>::<text>  type:<text>  press:<key>  focus:<sel>  hover:<sel>
//       wait:<ms|sel>  goto:<path>  scroll:<px|sel>  resize:<width>  eval:<js>  shot:<name>
//       freeze:<ms|off>  hold every animation and transition at <ms> into its run (also ones that start later),
//                        so a shot can show the middle of a motion: freeze:0, click, freeze:120, shot
//     <sel> is a Playwright selector (css, text=Answer, role=button[name="Filters"]); steps use the first visible match.
//     With no shot: step, one screenshot is taken after the steps.
import { existsSync, mkdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { execFileSync } from "node:child_process"
import { chromium } from "playwright-core"
import { findServer, seed, startServer, stopServer } from "./dev.mjs"

const { values: o, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    width: { type: "string", default: "390" },
    height: { type: "string" },
    light: { type: "boolean" },
    dark: { type: "boolean" },
    scale: { type: "string", default: "1" },
    out: {
      type: "string",
      default: join(process.env.TMPDIR || tmpdir(), "norte-shots"),
    },
    full: { type: "boolean" },
    url: { type: "string" },
    seed: { type: "boolean" },
    reset: { type: "boolean" },
    keep: { type: "boolean" },
    welcome: { type: "boolean" },
    keyboard: { type: "string" },
    mic: { type: "boolean" },
    "mic-file": { type: "string" },
    net: { type: "string" },
    wait: { type: "string" },
    timeout: { type: "string", default: "120" },
    "step-timeout": { type: "string", default: "5" },
    do: { type: "string", multiple: true, default: [] },
    help: { type: "boolean", short: "h" },
  },
})
if (o.help) {
  console.log(
    "Usage: npm run shot -- <path…> [--width 390,1280] [--light|--dark] [--do step]… (see the top of scripts/shot.mjs)"
  )
  process.exit(0)
}

const NETS = {
  slow: {
    offline: false,
    latency: 2000,
    downloadThroughput: 50_000,
    uploadThroughput: 50_000,
  },
  "3g": {
    offline: false,
    latency: 560,
    downloadThroughput: 180_000,
    uploadThroughput: 84_000,
  },
}
if (o.net && !NETS[o.net] && o.net !== "offline")
  fail(`--net is slow, 3g or offline, not "${o.net}"`)

let browser = null
let started = null
let cleaning = null
function cleanup() {
  cleaning ??= (async () => {
    await browser?.close().catch(() => {})
    if (started && !o.keep) await stopServer(started)
  })()
  return cleaning
}
function fail(msg) {
  console.error(msg)
  process.exit(2)
}
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"])
  process.on(sig, () => cleanup().then(() => process.exit(130)))
const hardStop = setTimeout(
  () => {
    console.error(`Timed out after ${o.timeout}s; closing everything.`)
    cleanup().then(() => process.exit(124))
  },
  Number(o.timeout) * 1000
)

function chromiumPath() {
  for (const p of [
    process.env.CHROMIUM_PATH,
    "/usr/lib/chromium/chromium",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
  ])
    if (p && existsSync(p)) return p
  try {
    return execFileSync("which", ["chromium"], { encoding: "utf8" }).trim()
  } catch {
    fail("No Chromium found. Set CHROMIUM_PATH.")
  }
}

/** A stand-in for the on-screen keyboard: visualViewport shrinks while a text field has focus, like Android Chrome. */
function fakeKeyboard(kb) {
  let open = false
  let box = null
  const vv = new EventTarget()
  const def = (k, get) =>
    Object.defineProperty(vv, k, { get, enumerable: true })
  def("height", () => window.innerHeight - (open ? kb : 0))
  def("width", () => window.innerWidth)
  def("scale", () => 1)
  for (const k of ["offsetTop", "offsetLeft"]) def(k, () => 0)
  def("pageTop", () => window.scrollY)
  def("pageLeft", () => window.scrollX)
  Object.defineProperty(window, "visualViewport", {
    value: vv,
    configurable: true,
  })
  const typing = (el) =>
    !!el &&
    (el.isContentEditable ||
      el.tagName === "TEXTAREA" ||
      el.tagName === "SELECT" ||
      (el.tagName === "INPUT" &&
        !/^(button|checkbox|radio|submit|reset|range|file|color|image)$/.test(
          el.type
        )))
  const set = (v) => {
    if (v === open) return
    open = v
    if (!box) {
      box = document.createElement("div")
      box.setAttribute("aria-hidden", "true")
      box.textContent = "keyboard"
      box.style.cssText = `position:fixed;left:0;right:0;bottom:0;height:${kb}px;background:#9ca3af;color:#fff;font:14px sans-serif;display:flex;align-items:center;justify-content:center;z-index:2147483647;pointer-events:none`
      document.documentElement.append(box)
    }
    box.style.display = open ? "flex" : "none"
    vv.dispatchEvent(new Event("resize"))
  }
  document.addEventListener("focusin", (e) => set(typing(e.target)))
  document.addEventListener("focusout", () =>
    setTimeout(() => set(typing(document.activeElement)), 0)
  )
  window.__keyboard = set
}

const slug = (p) =>
  p.replace(/^\/+|\/+$/g, "").replace(/[^a-z0-9]+/gi, "-") || "home"
const isSel = (s) => !/^\d+$/.test(s)

async function run() {
  const paths = positionals.length ? positionals : ["/"]
  const widths = o.width.split(",").map(Number)
  const themes = o.light ? ["light"] : o.dark ? ["dark"] : ["light", "dark"]
  const out = resolve(o.out)
  mkdirSync(out, { recursive: true })

  // Find the browser before starting a server, so a missing Chromium can't leave a server behind.
  const executablePath = chromiumPath()
  let base = o.url?.replace(/\/$/, "")
  if (!base) {
    const s = await findServer()
    if (s) base = s.url
    else {
      process.stdout.write("Starting a dev server… ")
      started = await startServer({ owner: o.keep ? undefined : process.pid })
      base = started.url
      console.log(
        `${base}${o.keep ? " (kept; stop it with npm run dev:down)" : ""}`
      )
    }
  }
  if (o.seed || o.reset) await seed(base, !!o.reset)

  const args = []
  if (o.mic || o["mic-file"])
    args.push(
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream"
    )
  if (o["mic-file"])
    args.push(`--use-file-for-fake-audio-capture=${resolve(o["mic-file"])}`)
  // Signals are ours: cleanup closes the browser and then the dev server, in that order.
  browser = await chromium.launch({
    executablePath,
    headless: true,
    args,
    handleSIGINT: false,
    handleSIGTERM: false,
    handleSIGHUP: false,
  })

  const problems = []
  let shots = 0
  for (const path of paths)
    for (const width of widths)
      for (const theme of themes) {
        const phone = width < 768
        const ctx = await browser.newContext({
          viewport: { width, height: Number(o.height ?? (phone ? 844 : 900)) },
          deviceScaleFactor: Number(o.scale),
          isMobile: phone,
          hasTouch: phone,
          colorScheme: theme,
          permissions: o.mic || o["mic-file"] ? ["microphone"] : [],
        })
        if (o.keyboard)
          await ctx.addInitScript(fakeKeyboard, Number(o.keyboard))
        // The first-visit welcome tour would cover every shot. --welcome lets it show.
        if (!o.welcome)
          await ctx.addInitScript(() => {
            try {
              localStorage.setItem("norte.welcome", "off")
            } catch {
              // No storage: the tour may show.
            }
          })
        const page = await ctx.newPage()
        page.setDefaultTimeout(Number(o["step-timeout"]) * 1000)
        page.setDefaultNavigationTimeout(30_000)
        const el = (sel) => page.locator(sel).filter({ visible: true }).first()
        const label = `${path} ${width} ${theme}`
        const errors = []
        page.on("pageerror", (e) => errors.push(`page error: ${e.message}`))
        page.on("console", (m) => {
          // Offline, failed requests are the point, not a problem.
          if (
            m.type() === "error" &&
            !(
              o.net === "offline" &&
              m.text().startsWith("Failed to load resource")
            )
          )
            errors.push(`console: ${m.text().slice(0, 300)}`)
        })
        const name = (extra) =>
          join(
            out,
            `${slug(path)}-${width}-${theme}${extra ? `-${slug(extra)}` : ""}.png`
          )
        let frozen = false
        const shoot = async (extra) => {
          const file = name(extra)
          const opts = {
            path: file,
            fullPage: !!o.full,
            // Playwright finishes every animation before a shot. A freeze: step wants them where it put them.
            animations: frozen ? "allow" : "disabled",
            timeout: 15_000,
          }
          // A dev server that just re-bundled a dependency reloads the page once; try again after it settles.
          await page.screenshot(opts).catch(async () => {
            await settle()
            await page.screenshot(opts)
          })
          const wide = await page.evaluate(
            () => document.documentElement.scrollWidth > window.innerWidth
          )
          shots++
          console.log(`${file}${wide ? "  ⚠ wider than the screen" : ""}`)
          if (wide)
            problems.push(
              `${label}${extra ? ` (${extra})` : ""}: page is wider than the screen`
            )
        }
        const settle = async () => {
          await page
            .waitForLoadState("networkidle", { timeout: 3000 })
            .catch(() => {})
          await page.evaluate(() => document.fonts?.ready).catch(() => {})
          await page.waitForTimeout(250)
        }
        try {
          await page.goto(base + path, { waitUntil: "load" })
          await settle()
          if (o.wait)
            await (isSel(o.wait)
              ? page.waitForSelector(o.wait)
              : page.waitForTimeout(Number(o.wait)))
          if (o.net === "offline") await ctx.setOffline(true)
          else if (o.net)
            await (
              await ctx.newCDPSession(page)
            ).send("Network.emulateNetworkConditions", NETS[o.net])
          let shotStep = false
          for (const step of o.do) {
            const i = step.indexOf(":")
            const [verb, arg] =
              i < 0 ? [step, ""] : [step.slice(0, i), step.slice(i + 1)]
            if (verb === "click") await el(arg).click()
            else if (verb === "fill") {
              const [sel, ...text] = arg.split("::")
              await el(sel).fill(text.join("::"))
            } else if (verb === "type") await page.keyboard.type(arg)
            else if (verb === "press") await page.keyboard.press(arg)
            else if (verb === "focus") await el(arg).focus()
            else if (verb === "hover") await el(arg).hover()
            else if (verb === "wait")
              await (isSel(arg)
                ? page.waitForSelector(arg)
                : page.waitForTimeout(Number(arg)))
            else if (verb === "goto") {
              await page.goto(base + arg, { waitUntil: "load" })
              await settle()
            } else if (verb === "scroll")
              await (isSel(arg)
                ? el(arg).scrollIntoViewIfNeeded()
                : page.evaluate((y) => window.scrollTo(0, y), Number(arg)))
            else if (verb === "resize")
              await page.setViewportSize({
                width: Number(arg),
                height: page.viewportSize().height
              })
            else if (verb === "eval")
              console.log(
                `eval ${label}:`,
                JSON.stringify(await page.evaluate(arg))
              )
            else if (verb === "freeze") {
              // Hold every animation and transition at <ms> into its run, also ones that start later, so a
              // shot shows the middle of a motion. freeze:off lets them run again.
              frozen = arg !== "off"
              await page.evaluate((ms) => {
                window.__freezeAt = ms
                if (ms === null)
                  return document.getAnimations().forEach((a) => a.play())
                if (window.__freezing) return
                window.__freezing = true
                const tick = () => {
                  if (window.__freezeAt !== null)
                    for (const a of document.getAnimations()) {
                      a.pause()
                      a.currentTime = window.__freezeAt
                    }
                  requestAnimationFrame(tick)
                }
                tick()
              }, frozen ? Number(arg) : null)
            } else if (verb === "shot") {
              shotStep = true
              await page.waitForTimeout(150)
              await shoot(arg || "step")
            } else throw new Error(`Unknown step "${step}"`)
            if (verb !== "wait" && verb !== "shot" && verb !== "eval")
              await page.waitForTimeout(150)
          }
          if (!shotStep) await shoot()
        } catch (e) {
          problems.push(`${label}: ${e.message.split("\n")[0]}`)
          await shoot("failed").catch(() => {})
        }
        for (const e of new Set(errors)) problems.push(`${label}: ${e}`)
        await ctx.close()
      }
  console.log(`${shots} screenshot${shots === 1 ? "" : "s"} in ${out}`)
  if (problems.length) {
    console.log(`\nProblems:\n${problems.map((p) => `  ${p}`).join("\n")}`)
    process.exitCode = 1
  }
}

try {
  await run()
} catch (e) {
  if (!cleaning) console.error(e.message.split("\n")[0])
  process.exitCode = 1
} finally {
  await cleanup()
  clearTimeout(hardStop)
}
