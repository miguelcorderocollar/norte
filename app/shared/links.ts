// Links from a card or feedback item to the issues, PRs and pages it leads to.
// Nothing here assumes GitHub: each provider is one small parser, and unknown
// URLs fall back to provider "url". Pure functions, shared by the Worker and the app.

export const LINK_PROVIDERS = ["github", "linear", "url"] as const
export type LinkProvider = (typeof LINK_PROVIDERS)[number]

export const LINK_KINDS = ["issue", "pr", "commit", "other"] as const
export type LinkKind = (typeof LINK_KINDS)[number]

export const LINK_STATES = ["open", "draft", "merged", "closed"] as const
export type LinkState = (typeof LINK_STATES)[number]

/** `merged` only makes sense for a PR; on anything else it reads as closed. `draft` is for a PR that isn't ready. */
export function linkTone(l: Pick<Link, "kind" | "state">): LinkState | undefined {
  if (!l.state) return undefined
  if (l.state === "merged" && l.kind !== "pr") return "closed"
  if (l.state === "draft" && l.kind !== "pr") return "open"
  return l.state
}

export type Link = {
  provider: LinkProvider
  kind: LinkKind
  url: string
  /** The human id: `norte#12`, `ENG-42`, `norte@1a2b3c4`. */
  key?: string
  title?: string
  /** Set by whoever sends the link. Norte doesn't look it up (yet). */
  state?: LinkState
  /** An old stored row whose URL isn't a web URL. Kept so nothing is lost; shown as text, never as a link. */
  invalid?: boolean
}

/** What agents may send: a URL, or a Link with only the url required. Old `{ label, url }` is accepted too. */
export type LinkInput = string | { url: string; title?: string; label?: string; key?: string; state?: LinkState; provider?: LinkProvider; kind?: LinkKind }

/** `scope` keeps same-key targets apart (two repos both have `#12`). Used for identity only, never stored. */
type Parsed = Pick<Link, "provider" | "kind" | "key"> & { scope?: string }
type Parser = (u: URL) => Parsed | null

/** github.com/<owner>/<repo>/issues/<n> · /pull/<n> · /commit/<sha> */
const github: Parser = (u) => {
  if (u.hostname !== "github.com" && u.hostname !== "www.github.com") return null
  const [owner, repo, section, id] = u.pathname.split("/").filter(Boolean)
  if (!owner || !repo) return null
  const scope = `${owner}/${repo}`.toLowerCase()
  // `.../pull/5.patch` and `.../pull/5.diff` are the same PR.
  const num = (id ?? "").replace(/\.(patch|diff)$/, "")
  if (section === "issues" && /^\d+$/.test(num)) return { provider: "github", kind: "issue", key: `${repo}#${num}`, scope }
  if (section === "pull" && /^\d+$/.test(num)) return { provider: "github", kind: "pr", key: `${repo}#${num}`, scope }
  if (section === "commit" && /^[0-9a-f]{7,40}$/i.test(id ?? "")) return { provider: "github", kind: "commit", key: `${repo}@${id.slice(0, 7)}`, scope }
  // A broken or missing id (`/issues/abc`, `/pull/`): don't pretend it's the repo. Keep it as a plain URL.
  if (section === "issues" || section === "pull" || section === "commit") return null
  return { provider: "github", kind: "other", key: `${owner}/${repo}`, scope }
}

/** linear.app/<team>/issue/<KEY>[/slug] */
const linear: Parser = (u) => {
  if (u.hostname !== "linear.app") return null
  const parts = u.pathname.split("/").filter(Boolean)
  const i = parts.indexOf("issue")
  const key = i > 0 ? parts[i + 1] : undefined
  if (key && /^[A-Za-z][A-Za-z0-9]*-\d+$/.test(key)) return { provider: "linear", kind: "issue", key: key.toUpperCase() }
  return { provider: "linear", kind: "other" }
}

/** Add a provider by adding a parser here (and an icon in the app). */
export const PARSERS: Parser[] = [github, linear]

function toUrl(raw: string): URL | null {
  try {
    const u = new URL(raw.trim())
    return u.protocol === "https:" || u.protocol === "http:" ? u : null
  } catch {
    return null
  }
}

/** Turn a URL into a Link, or null if it isn't a web URL. Unknown sites become provider "url". */
export function parseLink(raw: string): Link | null {
  const u = toUrl(raw)
  if (!u) return null
  for (const parse of PARSERS) {
    const hit = parse(u)
    if (hit) {
      const { scope: _scope, ...rest } = hit
      return { ...rest, url: u.toString() }
    }
  }
  return { provider: "url", kind: "other", url: u.toString() }
}

/** Accepts a URL, a partial Link, or the old `{ label, url }`. Returns null for anything without a web URL. */
export function normalizeLink(input: unknown): Link | null {
  if (typeof input === "string") return parseLink(input)
  if (!input || typeof input !== "object") return null
  const i = input as Record<string, unknown>
  if (typeof i.url !== "string") return null
  const base = parseLink(i.url)
  if (!base) return null
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined)
  const title = str(i.title) ?? str(i.label)
  const state = LINK_STATES.find((s) => s === i.state)
  const provider = LINK_PROVIDERS.find((p) => p === i.provider)
  const kind = LINK_KINDS.find((k) => k === i.kind)
  return {
    ...base,
    // An explicit provider/kind only wins when the URL itself wasn't recognised.
    provider: base.provider === "url" && provider ? provider : base.provider,
    kind: base.kind === "other" && kind ? kind : base.kind,
    ...((base.key ?? str(i.key)) ? { key: base.key ?? str(i.key) } : {}),
    ...(title ? { title } : {}),
    ...(state ? { state } : {}),
  }
}

export function normalizeLinks(input: unknown): Link[] {
  return Array.isArray(input) ? input.map(normalizeLink).filter((l): l is Link => !!l) : []
}

/** Old stored rows. Valid ones are upgraded; ones with a bad URL are kept as plain, unlinked text instead of dropped. */
export function readLinks(input: unknown): Link[] {
  if (!Array.isArray(input)) return []
  const out: Link[] = []
  for (const raw of input) {
    const l = normalizeLink(raw)
    if (l) {
      out.push(l)
      continue
    }
    const url = typeof raw === "string" ? raw : raw && typeof raw === "object" && typeof (raw as { url?: unknown }).url === "string" ? (raw as { url: string }).url : null
    if (!url?.trim()) continue
    const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>
    const title = [o.title, o.label].find((v): v is string => typeof v === "string" && !!v.trim())?.trim()
    out.push({ provider: "url", kind: "other", url: url.trim(), invalid: true, ...(title ? { title } : {}) })
  }
  return out
}

const TRACKING = /^(utm_|fbclid$|gclid$|ref$|ref_src$)/i

/** What counts as "the same target": provider + kind + key (+ the provider's scope, e.g. owner/repo) when the URL gave us a key, else the tidied URL. */
export function linkIdentity(l: Link): string {
  const u = l.invalid ? null : toUrl(l.url)
  if (u && l.key) {
    for (const parse of PARSERS) {
      const hit = parse(u)
      if (hit?.key && hit.provider === l.provider) return [hit.provider, l.kind, hit.scope ?? "", l.key.toLowerCase()].join("|")
    }
  }
  if (!u) return `raw|${l.url.trim()}`
  for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k)
  u.searchParams.sort()
  const q = u.searchParams.toString()
  // `host` keeps the port: localhost:3000 and localhost:5173 are different pages.
  return `url|${u.host.toLowerCase()}${u.pathname.replace(/\/+$/, "")}${q ? `?${q}` : ""}`
}

const GENERIC = (l: Link) => l.provider === "url" && l.kind === "other"

/**
 * Add links to a list. The same target (see linkIdentity) updates in place, so nothing shows twice,
 * not even within one call. Fields merge: what the new link doesn't say stays as it was.
 * The first URL seen is kept, so a link to a comment or a file doesn't replace the plain one.
 */
export function mergeLinks(existing: Link[], added: Link[]): Link[] {
  const out = [...existing]
  const ids = out.map(linkIdentity)
  for (const l of added) {
    const id = linkIdentity(l)
    const at = ids.indexOf(id)
    if (at === -1) {
      out.push(l)
      ids.push(id)
      continue
    }
    const old = out[at]
    const fresh = Object.fromEntries(Object.entries(l).filter(([, v]) => v !== undefined)) as Partial<Link>
    const keep = GENERIC(l) && !GENERIC(old) ? { provider: old.provider, kind: old.kind } : {}
    out[at] = { ...old, ...fresh, ...keep, url: old.url }
  }
  return out
}

/** Short text for a chip or a line of text: the key, else the title, else the host. */
export function linkLabel(l: Link): string {
  if (l.key) return l.key
  if (l.title) return l.title
  try {
    return new URL(l.url).hostname.replace(/^www\./, "")
  } catch {
    return l.url
  }
}

/** The shortest chip text: no repo name, no state word (the colour says it). `norte#12` → `#12`, `norte@1a2b3c4` → `1a2b3c4`, `ENG-42` stays. */
export function linkChipLabel(l: Link): string {
  if (l.provider === "github" && l.key) {
    const m = /^[^#@]+([#@])(.+)$/.exec(l.key)
    if (m) return m[1] === "#" ? `#${m[2]}` : m[2]
  }
  return linkLabel(l)
}

/** Hover and screen-reader text: the full label and the state. */
export function linkChipTitle(l: Link): string {
  const tone = linkTone(l)
  return [l.key ? linkLabel(l) : null, tone, l.title, l.url].filter(Boolean).join(" · ")
}
