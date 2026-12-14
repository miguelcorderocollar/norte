export const now = () => Date.now()

export function parseJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== "string" || value === "") return fallback
  try {
    return JSON.parse(value) as T
  } catch {
    return fallback
  }
}

export function slugify(input: string) {
  // NFKD changes nothing in printable ASCII, and the first `normalize` in an isolate loads Unicode tables (about 1 ms, #83).
  const plain = !/[^ -~]/.test(input)
  return (
    (plain ? input.toLowerCase() : input.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, ""))
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "inbox"
  )
}

const STOP = new Set(
  "the a an and or to of for in on at is are be we i you it this that should do does with from by as use using can could would will my your our which what when how about into than then there their it's i'd i'll".split(
    " ",
  ),
)

function words(text: string) {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9áéíóúñü ]+/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 2 && !STOP.has(w)),
  )
}

/** Jaccard similarity of meaningful words. Cheap duplicate detection for v0. */
export function similarity(a: string, b: string) {
  const A = words(a)
  const B = words(b)
  if (A.size === 0 || B.size === 0) return 0
  let inter = 0
  for (const w of A) if (B.has(w)) inter++
  return inter / (A.size + B.size - inter)
}

export function base64url(bytes: ArrayBuffer | Uint8Array) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  let s = ""
  for (let i = 0; i < arr.length; i++) s += String.fromCharCode(arr[i])
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

export function base64(bytes: ArrayBuffer) {
  const arr = new Uint8Array(bytes)
  let s = ""
  const chunk = 0x8000
  for (let i = 0; i < arr.length; i += chunk) {
    s += String.fromCharCode(...arr.subarray(i, i + chunk))
  }
  return btoa(s)
}

export async function sha256Hex(text: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("")
}

/** One formatter per time zone and isolate: building one costs far more than using it (#83). */
const formatters = new Map<string, Intl.DateTimeFormat>()

function formatter(timeZone: string) {
  let f = formatters.get(timeZone)
  if (!f) {
    f = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      weekday: "short",
      hourCycle: "h23",
    })
    formatters.set(timeZone, f)
  }
  return f
}

/** Local date/time parts in a time zone, e.g. { date: "2026-12-13", hhmm: "19:05", weekday: 0 }. */
export function localParts(ms: number, timeZone: string) {
  const parts = formatter(timeZone).formatToParts(new Date(ms))
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ""
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"))
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    hhmm: `${get("hour")}:${get("minute")}`,
    weekday,
  }
}

export const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number)
  return (h || 0) * 60 + (m || 0)
}

/** True if hhmm is inside [start, end), handling ranges that cross midnight. */
export function inRange(hhmm: string, start: string, end: string) {
  const t = toMinutes(hhmm)
  const s = toMinutes(start)
  const e = toMinutes(end)
  return s <= e ? t >= s && t < e : t >= s || t < e
}

/**
 * A quick note still "pending" after this long is treated as unrouted (the background work was lost) and shows in the Inbox.
 * Background work gets about 30 seconds after the response, so nothing is still routing by then.
 */
export const PENDING_MS = 45_000
export const isPending = (routing: string | null, createdAt: number) => routing === "pending" && now() - createdAt < PENDING_MS
