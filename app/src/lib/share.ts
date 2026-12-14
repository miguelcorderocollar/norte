import { cleanSourceTitle, normalizeSourceUrl } from "@shared/source"

/** What the phone's share sheet hands over, as one note. Chrome puts the page title in `title`, the words in `text`, and often the link in either `text` or `url`. */
export type Shared = { text: string; image: boolean; /** The page shared from, kept as fields next to the text (#157). */ url?: string; title?: string }

export function parseShare(search: string): Shared {
  const q = new URLSearchParams(search)
  const parts: string[] = []
  for (const key of ["title", "text", "url"]) {
    const v = q.get(key)?.trim()
    if (v) parts.push(v)
  }
  // Drop anything the other parts already contain (a link repeated in `text`, a title repeated as text).
  const unique = parts.filter((p, i) => !parts.some((o, j) => j !== i && (o.includes(p) && (o.length > p.length || j < i))))
  const out: Shared = { text: unique.join("\n"), image: ["image", "images", "file", "files"].some((k) => q.has(k)) }
  // The link is the `url` param, or the first link in the text (Chrome often puts it there).
  const url = normalizeSourceUrl(q.get("url")) ?? normalizeSourceUrl(/https?:\/\/[^\s<>"']+/.exec(`${q.get("text") ?? ""} ${q.get("title") ?? ""}`)?.[0])
  if (url) {
    out.url = url
    const title = cleanSourceTitle(q.get("title"))
    if (title && title !== q.get("url")?.trim()) out.title = title
  }
  return out
}

/**
 * A share made while signed out waits on the device during sign-in (#148). Putting the whole text in the
 * sign-in callback URL makes it as long as the text, and GitHub or the magic link can refuse or cut it.
 * localStorage, not sessionStorage: the magic link opens in a new tab.
 */
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">

const PREFIX = "norte.share."
/** The magic link works for 10 minutes; GitHub is quicker. After this the text is dropped. */
const KEEP_MS = 60 * 60 * 1000
const ID = /^[a-z0-9]{8,16}$/

const local = (): Store | null => {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

const sameSearch = (raw: string | null, search: string) => {
  try {
    return (JSON.parse(raw ?? "null") as { search?: unknown } | null)?.search === search
  } catch {
    return false
  }
}

/** Saves the shared query and returns the short path to come back to, or null when there's nowhere to keep it. */
export function stashShare(search: string, store: Store | null = local(), now = Date.now()): string | null {
  if (!store) return null
  try {
    // One waiting share at a time, and nothing old left behind. Asking twice (GitHub, then a link) keeps the same id,
    // so either way back finds it.
    for (let i = store.length - 1; i >= 0; i--) {
      const k = store.key(i)
      if (!k?.startsWith(PREFIX)) continue
      const id = k.slice(PREFIX.length)
      if (ID.test(id) && readShare(`?s=${id}`, store, now).text && sameSearch(store.getItem(k), search)) return `/share?s=${id}`
      store.removeItem(k)
    }
    const id = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(36).padStart(2, "0")).join("")
    store.setItem(PREFIX + id, JSON.stringify({ search, at: now }))
    return `/share?s=${id}`
  } catch {
    return null
  }
}

/** The share on this page: from the URL, or the one stashed before sign-in. Stored data is only ever shown as text. */
export function readShare(search: string, store: Store | null = local(), now = Date.now()): Shared {
  const id = new URLSearchParams(search).get("s")
  if (id === null) return parseShare(search)
  if (!store || !ID.test(id)) return { text: "", image: false }
  try {
    const saved: unknown = JSON.parse(store.getItem(PREFIX + id) ?? "null")
    if (!saved || typeof saved !== "object") return { text: "", image: false }
    const { search: s, at } = saved as { search?: unknown; at?: unknown }
    if (typeof s !== "string" || typeof at !== "number" || now - at > KEEP_MS) return { text: "", image: false }
    return parseShare(s)
  } catch {
    return { text: "", image: false }
  }
}

/** Forgets a stashed share once it's been shown. */
export function dropShare(search: string, store: Store | null = local()) {
  const id = new URLSearchParams(search).get("s")
  if (!store || !id || !ID.test(id)) return
  try {
    store.removeItem(PREFIX + id)
  } catch {
    // nothing to clean
  }
}
