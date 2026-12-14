// Remakes the promo page's pictures (docs/promo-page.md): real screens of the seeded app, light and dark.
// Needs the seeded dev server (`npm run dev:up -- --reset`) and `cwebp`. Usage: node scripts/promo-shots.mjs
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

const SCREENS = { focus: "/focus", cards: "/cards", home: "/", notes: "/notes/3" }
// The file name `shot` gives each path.
const shotName = (path) => (path === "/" ? "home" : path.slice(1).replaceAll("/", "-"))

const app = resolve(import.meta.dirname, "..")
const out = join(app, "public", "promo")
const tmp = mkdtempSync(join(tmpdir(), "norte-promo-"))
mkdirSync(out, { recursive: true })
try {
  execFileSync("node", ["scripts/shot.mjs", ...Object.values(SCREENS), "--width", "390", "--scale", "2", "--out", tmp], { cwd: app, stdio: "inherit" })
  for (const [name, path] of Object.entries(SCREENS))
    for (const theme of ["light", "dark"]) {
      const to = join(out, `${name}-${theme}.webp`)
      execFileSync("cwebp", ["-quiet", "-q", "82", join(tmp, `${shotName(path)}-390-${theme}.png`), "-o", to])
      console.log(to)
    }
} finally {
  rmSync(tmp, { recursive: true, force: true })
}
