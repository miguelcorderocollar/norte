import { me, type Env } from "./env"

/**
 * The cost guard for attachments (#91). Cloudflare has no hard spending cap for R2, so Norte is the cap:
 * every limit below sits well inside R2's free tier (10 GB-month of storage, 1M Class A writes and 10M
 * Class B reads a month), and every one is checked here, on the server, before anything is written to R2.
 * The client's own checks are only for a quick message. See docs/RUNNING.md, "Cost guard".
 */

export const MB = 1024 * 1024
export const GB = 1024 * MB

/** All images stored, across everyone. Half the free 10 GB. Counted from D1 (the sizes we stored), never by listing R2. */
export const STORAGE_CAP_BYTES = 5 * GB
/** Uploads a UTC calendar month, across everyone. One upload is one R2 put (Class A); free is 1M a month. */
export const MONTHLY_UPLOADS_CAP = 20_000
/** Uploads a UTC day for the admin. */
export const ADMIN_DAILY_UPLOADS = 200
/** Uploads a UTC day for everyone else. */
export const MEMBER_DAILY_UPLOADS = 30
/** One file, after the phone resized it (about 1600 px, WebP). */
export const MAX_FILE_BYTES = 3 * MB
/** Images on one note, comment, card or answer. */
export const MAX_PER_TARGET = 10

export type QuotaState = {
  /** Bytes stored now, across everyone. */
  storedBytes: number
  /** Uploads this UTC month, across everyone. */
  monthUploads: number
  /** This person's uploads today (UTC). */
  dayUploads: number
}

/** Why an upload must be refused, or null when every cap allows it. Pure, so each limit has a test. */
export function quotaRefusal(s: QuotaState, size: number, admin: boolean): { status: 413 | 429 | 507; error: string } | null {
  if (size > MAX_FILE_BYTES) return { status: 413, error: `That image is ${fmtBytes(size)}; the limit is ${fmtBytes(MAX_FILE_BYTES)}.` }
  if (s.storedBytes + size > STORAGE_CAP_BYTES)
    return { status: 507, error: `Image storage is full (${fmtBytes(s.storedBytes)} of ${fmtBytes(STORAGE_CAP_BYTES)}). Uploads stay off until older images are deleted.` }
  if (s.monthUploads >= MONTHLY_UPLOADS_CAP)
    return { status: 429, error: `Norte has taken ${MONTHLY_UPLOADS_CAP.toLocaleString("en")} uploads this month, its monthly limit. Uploads start again on the 1st (UTC).` }
  if (s.dayUploads >= (admin ? ADMIN_DAILY_UPLOADS : MEMBER_DAILY_UPLOADS)) return { status: 429, error: dailyLimitError(admin) }
  return null
}

/** The same check for several uploads in a row (an agent's `ask` with images): all of them must fit, or none is sent. */
export function quotaRefusalFor(s: QuotaState, sizes: number[], admin: boolean) {
  if (!sizes.length) return null
  const big = sizes.find((n) => n > MAX_FILE_BYTES)
  if (big !== undefined) return quotaRefusal(s, big, admin)
  const k = sizes.length
  const last = sizes[k - 1]
  const before = sizes.slice(0, -1).reduce((a, b) => a + b, 0)
  return quotaRefusal({ storedBytes: s.storedBytes + before, monthUploads: s.monthUploads + k - 1, dayUploads: s.dayUploads + k - 1 }, last, admin)
}

export const dailyLimitError = (admin: boolean) => `That's ${admin ? ADMIN_DAILY_UPLOADS : MEMBER_DAILY_UPLOADS} uploads today, your daily limit. Try again tomorrow (UTC).`

/** "120 MB", "1.5 GB", "800 KB". */
export function fmtBytes(n: number) {
  if (n >= GB) return `${+(n / GB).toFixed(n >= 10 * GB ? 0 : 1)} GB`
  if (n >= MB) return `${Math.round(n / MB)} MB`
  return `${Math.max(1, Math.round(n / 1024))} KB`
}

export const usageDay = (t = Date.now()) => new Date(t).toISOString().slice(0, 10)
/** First day of this UTC month and of the next one, as YYYY-MM-DD: the month is `day >= from AND day < to`. */
export function monthRange(t = Date.now()) {
  const d = new Date(t)
  const from = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1))
  const to = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))
  return { from: usageDay(from.getTime()), to: usageDay(to.getTime()) }
}

/** Kill switch: `ATTACHMENTS_ENABLED` must be "true" (cloudflare.config.ts) and the bucket bound. Viewing works either way. */
export const uploadsEnabled = (env: Env) => env.ATTACHMENTS_ENABLED === "true" && !!env.ATTACHMENTS

/** Storage, this month's uploads and the person's uploads today, in one D1 round trip. */
export async function readQuota(env: Env, t = Date.now()): Promise<QuotaState> {
  const { from, to } = monthRange(t)
  const [stored, month, day] = await env.DB.batch([
    env.DB.prepare(`SELECT COALESCE(SUM(size), 0) AS n FROM attachments`),
    env.DB.prepare(`SELECT COALESCE(SUM(uploads), 0) AS n FROM attachment_usage WHERE day >= ? AND day < ?`).bind(from, to),
    env.DB.prepare(`SELECT COALESCE(SUM(uploads), 0) AS n FROM attachment_usage WHERE person = ? AND day = ?`).bind(me(env), usageDay(t)),
  ])
  const n = (r: D1Result) => Number((r.results?.[0] as { n?: number } | undefined)?.n ?? 0)
  return { storedBytes: n(stored), monthUploads: n(month), dayUploads: n(day) }
}

/**
 * Count one upload before the R2 put, so a put that fails still counts (it may have cost a Class A op).
 * Atomic on the person's daily cap: false when today's uploads are used up (nothing is counted then).
 * The month and storage caps are read just before (readQuota); two uploads racing past them by one is
 * harmless next to the free tier's margin.
 */
export async function takeUpload(env: Env, admin: boolean, t = Date.now()): Promise<boolean> {
  const r = await env.DB.prepare(
    `INSERT INTO attachment_usage (person, day, uploads) VALUES (?, ?, 1) ON CONFLICT (person, day) DO UPDATE SET uploads = uploads + 1 WHERE uploads < ? RETURNING uploads`,
  )
    .bind(me(env), usageDay(t), admin ? ADMIN_DAILY_UPLOADS : MEMBER_DAILY_UPLOADS)
    .first<{ uploads: number }>()
  return !!r
}
