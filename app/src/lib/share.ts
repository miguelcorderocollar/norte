/** What the phone's share sheet hands over, as one note. Chrome puts the page title in `title`, the words in `text`, and often the link in either `text` or `url`. */
export type Shared = { text: string; image: boolean }

export function parseShare(search: string): Shared {
  const q = new URLSearchParams(search)
  const parts: string[] = []
  for (const key of ["title", "text", "url"]) {
    const v = q.get(key)?.trim()
    if (v) parts.push(v)
  }
  // Drop anything the other parts already contain (a link repeated in `text`, a title repeated as text).
  const unique = parts.filter((p, i) => !parts.some((o, j) => j !== i && (o.includes(p) && (o.length > p.length || j < i))))
  return { text: unique.join("\n"), image: ["image", "images", "file", "files"].some((k) => q.has(k)) }
}
