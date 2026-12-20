// Measures WCAG 2.x contrast for every Norte token pair, in light and dark.
// Run: node design/brand/contrast.mjs          (prints Markdown tables; exits 1 if a pair fails)
// Text pairs need 4.5:1. Outlines you need to see to use a control (input, ring) need 3:1 (WCAG 1.4.11).
// `border` is the hairline for dividers and card edges. It is decorative, so it is reported but has no minimum.
import { TOKENS } from "./tokens.mjs"

const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const lum = (hex) => {
  const n = parseInt(hex.slice(1), 16)
  return 0.2126 * lin(((n >> 16) & 255) / 255) + 0.7152 * lin(((n >> 8) & 255) / 255) + 0.0722 * lin((n & 255) / 255)
}
export const ratio = (a, b) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

// [foreground token, background token, minimum (0 = none), use]
const PAIRS = [
  ["foreground", "background", 4.5, "body text"],
  ["card-foreground", "card", 4.5, "text on cards"],
  ["popover-foreground", "popover", 4.5, "text in menus and sheets"],
  ["primary-foreground", "primary", 4.5, "main button label"],
  ["secondary-foreground", "secondary", 4.5, "secondary button label"],
  ["muted-foreground", "background", 4.5, "secondary text on the page"],
  ["muted-foreground", "card", 4.5, "secondary text on cards"],
  ["muted-foreground", "muted", 4.5, "secondary text on muted fills"],
  ["accent-foreground", "accent", 4.5, "selected or hovered item text"],
  ["destructive", "background", 4.5, "holding-up and error text on the page"],
  ["destructive", "card", 4.5, "holding-up and error text on cards"],
  ["primary-foreground", "destructive", 4.5, "label on a destructive button"],
  ["brand", "background", 4.5, "brand text and links on the page"],
  ["brand", "card", 4.5, "brand text and links on cards (agent's pick)"],
  ["brand-foreground", "brand", 4.5, "text on brand fills"],
  ["accent-foreground", "brand-soft", 4.5, "text on soft brand fills"],
  ["state-open", "card", 4.5, "open PR or issue on a link chip"],
  ["state-merged", "card", 4.5, "merged PR on a link chip"],
  ["state-closed", "card", 4.5, "closed PR or issue on a link chip"],
  ["urgent", "background", 4.5, "High priority label on the page"],
  ["urgent", "card", 4.5, "High priority label and bar on cards"],
  ["urgent", "urgent-soft", 4.5, "High priority label on its soft fill"],
  ["sidebar-foreground", "sidebar", 4.5, "sidebar text"],
  ["sidebar-primary-foreground", "sidebar-primary", 4.5, "sidebar active item"],
  ["sidebar-accent-foreground", "sidebar-accent", 4.5, "sidebar hovered item"],
  ["ring", "background", 3, "focus ring on the page"],
  ["ring", "card", 3, "focus ring on cards"],
  ["sidebar-ring", "sidebar", 3, "focus ring in the sidebar"],
  ["input", "background", 3, "field, checkbox and switch outline on the page"],
  ["input", "card", 3, "field, checkbox and switch outline on cards"],
  ["primary", "background", 3, "active tab pill, switch on"],
  ["primary", "card", 3, "selected choice outline"],
  ["chart-1", "card", 3, "chart series 1"],
  ["chart-2", "card", 3, "chart series 2"],
  ["chart-3", "card", 3, "chart series 3"],
  ["chart-4", "card", 3, "chart series 4"],
  ["chart-5", "card", 3, "chart series 5"],
  ["border", "background", 0, "divider and card edge (decorative)"],
  ["sidebar-border", "sidebar", 0, "sidebar divider (decorative)"],
]

let failed = 0
for (const mode of ["light", "dark"]) {
  const t = TOKENS[mode]
  console.log(`\n#### ${mode[0].toUpperCase()}${mode.slice(1)}\n`)
  console.log("| Pair | Colours | Ratio | Min | Result | Use |\n| --- | --- | --- | --- | --- | --- |")
  for (const [f, b, min, use] of PAIRS) {
    const r = ratio(t[f], t[b])
    const ok = min === 0 ? "n/a" : r >= min ? "pass" : "**fail**"
    if (ok === "**fail**") failed++
    console.log(`| ${f} on ${b} | \`${t[f]}\` on \`${t[b]}\` | ${r.toFixed(2)}:1 | ${min ? min + ":1" : "none"} | ${ok} | ${use} |`)
  }
}
console.log(failed ? `\n${failed} pair(s) fail.` : "\nAll pairs with a minimum pass.")
process.exit(failed ? 1 : 0)
