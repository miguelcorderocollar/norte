/**
 * In-page text filter that behaves like search: words match from their start (so a half-typed word
 * works), simple endings are ignored (run/running/runs), and case and accents don't matter.
 * The server index uses FTS5 with the porter stemmer; this is a small stand-in for it.
 */
const fold = (x: string) => x.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
const words = (x: string) => fold(x).match(/[\p{L}\p{N}]+/gu) ?? []

/** Drop a common ending: enough to treat run, runs and running as one word. */
export function stem(w: string) {
  if (w.length <= 3) return w
  const s = w.replace(/(ing|ed|es|s)$/, "").replace(/([^aeiou])\1$/, "$1")
  return s.length >= 3 ? s : w
}

/** Every word in `query` matches the start of, or the stem of, some word in `text`. */
export function matchesAll(text: string, query: string) {
  const q = words(query)
  if (!q.length) return true
  const hay = words(text)
  const stems = hay.map(stem)
  return q.every((w) => hay.some((h) => h.startsWith(w)) || stems.includes(stem(w)))
}
