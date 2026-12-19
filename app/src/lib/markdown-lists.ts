const ORDERED = /^\s{0,3}\d{1,9}[.)]\s/
const ITEM = /^\s*(?:[-*+]|\d{1,9}[.)])\s/
const FENCE = /^\s{0,3}(`{3,}|~{3,})/

/**
 * CommonMark lets an ordered list interrupt a paragraph only when it starts at 1,
 * so "Text:\n8. one\n9. two" renders as one paragraph. Put a blank line before such
 * a list. Code fences and lines that continue a list are left alone.
 */
export function splitListsFromText(md: string): string {
  const lines = md.split("\n")
  const out: string[] = []
  let fence: string | null = null
  for (const line of lines) {
    const m = FENCE.exec(line)
    if (fence) {
      if (m && m[1][0] === fence[0] && m[1].length >= fence.length) fence = null
    } else if (m) {
      fence = m[1]
    } else if (ORDERED.test(line)) {
      const prev = out[out.length - 1]
      if (prev !== undefined && prev.trim() !== "" && !ITEM.test(prev)) out.push("")
    }
    out.push(line)
  }
  return out.join("\n")
}
