// Exports the icon PNGs, favicon.ico, social images and prototype screenshots.
// Run: PLAYWRIGHT_DIR=/path/with/node_modules node design/brand/export.mjs
// Needs playwright-core in PLAYWRIGHT_DIR and Chromium at /usr/bin/chromium (or CHROMIUM=/path).
// Build first: python3 design/brand/build-logo.py && node design/prototypes/final/build.mjs
import { createRequire } from "node:module"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const require = createRequire(join(process.env.PLAYWRIGHT_DIR ?? process.cwd(), "x.js"))
const { chromium } = require("playwright-core")
const icons = join(here, "icons"), socialDir = join(here, "social"), shots = join(here, "..", "prototypes", "screenshots")
for (const d of [icons, socialDir, shots]) mkdirSync(d, { recursive: true })

const MARK = readFileSync(join(here, "mark-light.svg"), "utf8").match(/ d="([^"]+)"/)[1]
const TILE = "#101416", LIGHT = "#66C7E8", SEA = "#0B6A8C"
// App icon: ink tile, light-blue mark. `pad` is the share of the tile left empty on each side.
const tile = (rx, pad) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="${rx}" fill="${TILE}"/><path fill="${LIGHT}" transform="translate(${512 * pad} ${512 * pad}) scale(${(512 * (1 - 2 * pad)) / 100})" d="${MARK}"/></svg>`
// Favicon: the bare mark; it follows the browser's colour scheme.
const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><style>path{fill:${SEA}}@media(prefers-color-scheme:dark){path{fill:${LIGHT}}}</style><path d="${MARK}"/></svg>\n`
writeFileSync(join(icons, "favicon.svg"), favicon)
writeFileSync(join(icons, "icon.svg"), tile(112, 0.2) + "\n")

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium" })
const png = async (svg, size, file, bg = "transparent") => {
  const page = await browser.newPage({ viewport: { width: size, height: size } })
  await page.setContent(`<body style="margin:0;background:${bg}">${svg.replace("<svg ", `<svg width="${size}" height="${size}" style="display:block" `)}</body>`)
  const buf = await page.screenshot({ path: join(icons, file), omitBackground: bg === "transparent" })
  await page.close()
  return buf
}
const bare = (c) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path fill="${c}" d="${MARK}"/></svg>`
await png(tile(112, 0.2), 512, "icon-512.png")
await png(tile(112, 0.2), 192, "icon-192.png")
await png(tile(0, 0.2), 512, "icon-maskable-512.png")
await png(tile(0, 0.2), 192, "icon-maskable-192.png")
await png(tile(0, 0.17), 180, "apple-touch-icon.png")
// Push notification badge: Android shows only the shape, so it is white on clear.
await png(bare("#FFFFFF"), 96, "badge-96.png")
const f32 = await png(bare(SEA), 32, "favicon-32.png")
const f16 = await png(bare(SEA), 16, "favicon-16.png")
const f48 = await png(bare(SEA), 48, "favicon-48.png")

// favicon.ico: PNG entries at 16, 32 and 48.
const entries = [[16, f16], [32, f32], [48, f48]]
const head = Buffer.alloc(6 + 16 * entries.length)
head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(entries.length, 4)
let offset = head.length
entries.forEach(([s, b], i) => {
  const o = 6 + 16 * i
  head.writeUInt8(s, o); head.writeUInt8(s, o + 1); head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6)
  head.writeUInt32LE(b.length, o + 8); head.writeUInt32LE(offset, o + 12)
  offset += b.length
})
writeFileSync(join(icons, "favicon.ico"), Buffer.concat([head, ...entries.map((e) => e[1])]))

// Social images and screenshots, from the final prototype page.
const final = "file://" + join(here, "..", "prototypes", "final.html")
for (const theme of ["light", "dark"]) {
  const page = await browser.newPage({ viewport: { width: 1320, height: 900 } })
  await page.goto(`${final}?theme=${theme}`)
  await page.evaluate(() => document.fonts.ready)
  for (const id of ["logo", "colour", "type", "components", "phones-a", "phones-b", "dodont"])
    await page.locator(`#${id}`).screenshot({ path: join(shots, `final-${id}-${theme}.png`) })
  await page.screenshot({ path: join(shots, `final-page-${theme}.png`), fullPage: true })
  if (theme === "light") {
    await page.locator("#social").screenshot({ path: join(socialDir, "og.png") })
    await page.locator("#social-square").screenshot({ path: join(socialDir, "social-square.png") })
  }
  await page.close()
}
// Phone-width check of the page itself.
const m = await browser.newPage({ viewport: { width: 390, height: 844 } })
await m.goto(final); await m.evaluate(() => document.fonts.ready)
await m.screenshot({ path: join(shots, "final-390-light.png") })
await browser.close()
console.log("exported icons, social images and screenshots")
