/** Where a shared note came from (#157): a page URL and its title, kept as fields next to the note's own text. */

const TRACKING = /^(utm_[a-z]+|fbclid|gclid|mc_eid|igshid)$/i

/**
 * One form of a link, so the same page matches however it was shared: http(s) only, no fragment or
 * tracking params, no trailing slash. Null when it isn't a link.
 */
export function normalizeSourceUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const s = raw.trim()
  if (!s || s.length > 2000) return null
  let u: URL
  try {
    u = new URL(s)
  } catch {
    return null
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null
  u.hash = ""
  for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k)
  if (u.pathname.length > 1 && u.pathname.endsWith("/")) u.pathname = u.pathname.slice(0, -1)
  return u.href.endsWith("/") && !u.search ? u.href.slice(0, -1) : u.href
}

export const cleanSourceTitle = (raw: unknown): string | null => (typeof raw === "string" && raw.trim() ? raw.trim().slice(0, 300) : null)
