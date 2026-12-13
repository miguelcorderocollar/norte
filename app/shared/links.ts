// Links from a card or feedback item to the issues, PRs and pages it leads to.
// Nothing here assumes GitHub: each provider is one small parser, and unknown
// URLs fall back to provider "url". Pure functions, shared by the Worker and the app.

export const LINK_PROVIDERS = ["github", "linear", "url"] as const
export type LinkProvider = (typeof LINK_PROVIDERS)[number]

export const LINK_KINDS = ["issue", "pr", "commit", "other"] as const
export type LinkKind = (typeof LINK_KINDS)[number]

export const LINK_STATES = ["open", "merged", "closed"] as const
export type LinkState = (typeof LINK_STATES)[number]

export type Link = {
  provider: LinkProvider
  kind: LinkKind
  url: string
  /** The human id: `norte#12`, `ENG-42`, `norte@1a2b3c4`. */
  key?: string
  title?: string
  /** Set by whoever sends the link. Norte doesn't look it up (yet). */
  state?: LinkState
}

/** What agents may send: a URL, or a Link with only the url required. Old `{ label, url }` is accepted too. */
export type LinkInput = string | { url: string; title?: string; label?: string; key?: string; state?: LinkState; provider?: LinkProvider; kind?: LinkKind }

type Parsed = Pick<Link, "provider" | "kind" | "key">
type Parser = (u: URL) => Parsed | null

/** github.com/<owner>/<repo>/issues/<n> · /pull/<n> · /commit/<sha> */
const github: Parser = (u) => {
  if (u.hostname !== "github.com" && u.hostname !== "www.github.com") return null
  const [owner, repo, section, id] = u.pathname.split("/").filter(Boolean)
  if (!owner || !repo) return null
  if (section === "issues" && /^\d+$/.test(id ?? "")) return { provider: "github", kind: "issue", key: `${repo}#${id}` }
  if (section === "pull" && /^\d+$/.test(id ?? "")) return { provider: "github", kind: "pr", key: `${repo}#${id}` }
  if (section === "commit" && /^[0-9a-f]{7,40}$/i.test(id ?? "")) return { provider: "github", kind: "commit", key: `${repo}@${id.slice(0, 7)}` }
  return { provider: "github", kind: "other", key: `${owner}/${repo}` }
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
    if (hit) return { ...hit, url: u.toString() }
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
    key: base.key ?? str(i.key),
    ...(title ? { title } : {}),
    ...(state ? { state } : {}),
  }
}

export function normalizeLinks(input: unknown): Link[] {
  return Array.isArray(input) ? input.map(normalizeLink).filter((l): l is Link => !!l) : []
}

/** Add links to a list. Same URL: the newer title and state win, nothing is duplicated. */
export function mergeLinks(existing: Link[], added: Link[]): Link[] {
  const out = [...existing]
  for (const l of added) {
    const at = out.findIndex((x) => x.url === l.url)
    if (at === -1) out.push(l)
    else out[at] = { ...out[at], ...l }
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
