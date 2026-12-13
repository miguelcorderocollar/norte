// Copies the brand icons and the social card into app/public.
// The files are made from the SVG sources by design/brand/export.mjs (see docs/brand.md). Run that first, then: npm run brand
import { copyFileSync, mkdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const app = join(dirname(fileURLToPath(import.meta.url)), "..")
const brand = join(app, "..", "design", "brand")
const pub = join(app, "public")
mkdirSync(join(pub, "icons"), { recursive: true })

const files = [
  ["icons/favicon.svg", "favicon.svg"],
  ["icons/favicon.ico", "favicon.ico"],
  ["icons/icon.svg", "icon.svg"],
  ["icons/favicon-16.png", "icons/favicon-16.png"],
  ["icons/favicon-32.png", "icons/favicon-32.png"],
  ["icons/apple-touch-icon.png", "icons/apple-touch-icon.png"],
  ["icons/icon-192.png", "icons/icon-192.png"],
  ["icons/icon-512.png", "icons/icon-512.png"],
  ["icons/icon-maskable-192.png", "icons/icon-maskable-192.png"],
  ["icons/icon-maskable-512.png", "icons/icon-maskable-512.png"],
  ["icons/badge-96.png", "icons/badge-96.png"],
  ["social/og.png", "og.png"],
]
for (const [from, to] of files) copyFileSync(join(brand, from), join(pub, to))
console.log(`copied ${files.length} brand files into app/public`)
