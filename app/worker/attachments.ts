import type { Attachment, AttachmentTarget, AttachmentType } from "@shared/model"
import { MAX_FILE_BYTES, MAX_PER_TARGET, dailyLimitError, quotaRefusal, readQuota, takeUpload, uploadsEnabled } from "./attachments-quota"
import { me, type Env } from "./env"
import { now } from "./util"

/**
 * Images on notes, comments, cards and answers (#91). The bytes are in the private R2 bucket; D1 has the
 * index. The only way in or out is this Worker: no public bucket, no S3 tokens, no presigned URLs.
 *
 * R2 calls, all of them: one `put` per upload, one `get` per read that the edge cache doesn't have, and
 * `delete` (free) for clean-up. Never `list`, `head` or multipart (see docs/RUNNING.md, "Cost guard").
 */

const startsWith = (b: Uint8Array, sig: number[], at = 0) => sig.every((x, i) => b[at + i] === x)
const u16be = (b: Uint8Array, i: number) => (b[i] << 8) | b[i + 1]
const u16le = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8)
const u24le = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16)

export type ImageInfo = { type: AttachmentType; width: number | null; height: number | null }

/** What the bytes are, from their first bytes (never the declared type), and the size in pixels when the header says. null: not PNG, JPEG, WebP or GIF. */
export function imageInfo(b: Uint8Array): ImageInfo | null {
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    const dims = b.length >= 24 && startsWith(b, [0x49, 0x48, 0x44, 0x52], 12)
    const w = dims ? ((b[16] << 24) >>> 0) + (b[17] << 16) + (b[18] << 8) + b[19] : null
    const h = dims ? ((b[20] << 24) >>> 0) + (b[21] << 16) + (b[22] << 8) + b[23] : null
    return { type: "image/png", width: w, height: h }
  }
  if (startsWith(b, [0x47, 0x49, 0x46, 0x38]) && (b[4] === 0x37 || b[4] === 0x39) && b[5] === 0x61) {
    return { type: "image/gif", width: b.length >= 10 ? u16le(b, 6) : null, height: b.length >= 10 ? u16le(b, 8) : null }
  }
  if (startsWith(b, [0x52, 0x49, 0x46, 0x46]) && startsWith(b, [0x57, 0x45, 0x42, 0x50], 8)) {
    let w: number | null = null
    let h: number | null = null
    if (b.length >= 30 && startsWith(b, [0x56, 0x50, 0x38, 0x20], 12)) {
      w = u16le(b, 26) & 0x3fff
      h = u16le(b, 28) & 0x3fff
    } else if (b.length >= 25 && startsWith(b, [0x56, 0x50, 0x38, 0x4c], 12)) {
      w = 1 + (((b[22] & 0x3f) << 8) | b[21])
      h = 1 + (((b[24] & 0x0f) << 10) | (b[23] << 2) | ((b[22] & 0xc0) >> 6))
    } else if (b.length >= 30 && startsWith(b, [0x56, 0x50, 0x38, 0x58], 12)) {
      w = 1 + u24le(b, 24)
      h = 1 + u24le(b, 27)
    }
    return { type: "image/webp", width: w, height: h }
  }
  if (startsWith(b, [0xff, 0xd8, 0xff])) {
    // Walk the segments to the first frame header (SOFn), which holds the size.
    let i = 2
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) break
      const m = b[i + 1]
      if (m === 0xff) {
        i++
        continue
      }
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) {
        i += 2
        continue
      }
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { type: "image/jpeg", height: u16be(b, i + 5), width: u16be(b, i + 7) }
      if (m === 0xd9 || m === 0xda) break
      i += 2 + u16be(b, i + 2)
    }
    return { type: "image/jpeg", width: null, height: null }
  }
  return null
}

const ALIAS: Record<string, string> = { "image/jpg": "image/jpeg" }

/** Check an image before anything is counted or stored. Returns the real type and size, or a message to act on. */
export function checkImage(bytes: Uint8Array, declared?: string | null): { ok: true; info: ImageInfo } | { ok: false; status: 400 | 413 | 415; error: string } {
  if (!bytes.length) return { ok: false, status: 400, error: "The image is empty." }
  if (bytes.length > MAX_FILE_BYTES) return { ok: false, status: 413, error: `That image is over ${MAX_FILE_BYTES / 1024 / 1024} MB, the limit for one file.` }
  const info = imageInfo(bytes)
  if (!info) return { ok: false, status: 415, error: "Use a PNG, JPEG, WebP or GIF image." }
  const d = declared?.split(";")[0].trim().toLowerCase()
  const declaredType = d && d !== "application/octet-stream" ? (ALIAS[d] ?? d) : null
  if (declaredType && declaredType !== info.type) return { ok: false, status: 415, error: `The content type says ${declaredType} but the bytes are ${info.type}.` }
  return { ok: true, info }
}

/** Base64 (or a data: URL) to bytes. Something far over the size limit isn't decoded: it comes back one byte too big. */
export function decodeImageBase64(data: string): Uint8Array | null {
  const clean = data.replace(/^data:[^,]*,/, "").replace(/\s+/g, "")
  if (clean.length > Math.ceil((MAX_FILE_BYTES * 4) / 3) + 8) return new Uint8Array(MAX_FILE_BYTES + 1)
  try {
    const bin = atob(clean.replace(/-/g, "+").replace(/_/g, "/"))
    return Uint8Array.from(bin, (c) => c.charCodeAt(0))
  } catch {
    return null
  }
}

export const attachmentPath = (id: string) => `/api/attachments/${id}`

type Row = Record<string, unknown>
export function rowToAttachment(r: Row): Attachment {
  return {
    id: r.id as string,
    target: (r.target_type as AttachmentTarget) ?? null,
    contentType: r.content_type as string,
    size: r.size as number,
    width: (r.width as number) ?? null,
    height: (r.height as number) ?? null,
    createdBy: r.created_by as "me" | "agent",
    createdByName: (r.created_by_name as string) ?? null,
    createdAt: r.created_at as number,
    url: attachmentPath(r.id as string),
  }
}

export type UploadResult = { ok: true; attachment: Attachment } | { ok: false; status: 400 | 413 | 415 | 429 | 502 | 503 | 507; error: string }

export const UPLOADS_OFF = "Attachments are turned off right now. Images already sent can still be viewed."

/**
 * Store one image, not yet attached to anything (only its uploader can see it until it is).
 * Order: kill switch, size and type, then every cap from D1, then count the upload, then the one R2 put,
 * then the row. Nothing reaches R2 unless every check passed.
 */
export async function uploadAttachment(
  env: Env,
  bytes: Uint8Array,
  declaredType: string | null | undefined,
  by: { actor: "me" | "agent"; name?: string | null; admin: boolean },
): Promise<UploadResult> {
  if (!uploadsEnabled(env)) return { ok: false, status: 503, error: UPLOADS_OFF }
  const checked = checkImage(bytes, declaredType)
  if (!checked.ok) return checked
  const refused = quotaRefusal(await readQuota(env), bytes.length, by.admin)
  if (refused) return { ok: false, ...refused }
  if (!(await takeUpload(env, by.admin))) return { ok: false, status: 429, error: dailyLimitError(by.admin) }
  const id = crypto.randomUUID()
  const key = `att/${id}`
  const { type, width, height } = checked.info
  try {
    await env.ATTACHMENTS!.put(key, bytes, { httpMetadata: { contentType: type } })
  } catch (e) {
    console.warn("attachment put failed:", e instanceof Error ? e.message : e)
    return { ok: false, status: 502, error: "The image didn't save. Try again in a minute." }
  }
  const t = now()
  try {
    await env.DB.prepare(
      `INSERT INTO attachments (id, person, target_type, target_id, r2_key, content_type, size, width, height, created_by, created_by_name, created_at) VALUES (?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(id, me(env), key, type, bytes.length, width, height, by.actor, by.name ?? null, t)
      .run()
  } catch (e) {
    await env.ATTACHMENTS!.delete(key).catch(() => {})
    throw e
  }
  return {
    ok: true,
    attachment: { id, target: null, contentType: type, size: bytes.length, width, height, createdBy: by.actor, createdByName: by.name ?? null, createdAt: t, url: attachmentPath(id) },
  }
}

/**
 * Check that the ids are this person's uploads that aren't attached yet, and that the target has room.
 * Run it before writing the note or answer, so a bad id refuses the whole send. Returns an error or null.
 */
export async function checkPending(env: Env, ids: string[], target?: { type: AttachmentTarget; id: number }): Promise<string | null> {
  if (!ids.length) return null
  const unique = [...new Set(ids)]
  if (unique.length !== ids.length) return "The same image is in the list twice."
  if (ids.length > MAX_PER_TARGET) return `At most ${MAX_PER_TARGET} images on one note, comment, card or answer.`
  const [mine, already] = await env.DB.batch([
    env.DB.prepare(`SELECT COUNT(*) AS n FROM attachments WHERE id IN (SELECT value FROM json_each(?)) AND person = ? AND target_type IS NULL`).bind(JSON.stringify(ids), me(env)),
    env.DB.prepare(`SELECT COUNT(*) AS n FROM attachments WHERE target_type = ? AND target_id = ?`).bind(target?.type ?? null, target?.id ?? null),
  ])
  const n = (r: D1Result) => Number((r.results?.[0] as { n?: number } | undefined)?.n ?? 0)
  if (n(mine) !== ids.length) return "An image wasn't found. It may have expired (uploads not sent within a day are removed); add it again."
  if (n(already) + ids.length > MAX_PER_TARGET) return `At most ${MAX_PER_TARGET} images on one note, comment, card or answer.`
  return null
}

/** Attach this person's pending uploads to a note, comment, card or answer. Returns how many were attached. */
export async function attachPending(env: Env, ids: string[], target: { type: AttachmentTarget; id: number }): Promise<number> {
  if (!ids.length) return 0
  const r = await env.DB.prepare(
    `UPDATE attachments SET target_type = ?, target_id = ? WHERE id IN (SELECT value FROM json_each(?)) AND person = ? AND target_type IS NULL
       AND (SELECT COUNT(*) FROM attachments WHERE target_type = ? AND target_id = ?) + ? <= ?`,
  )
    .bind(target.type, target.id, JSON.stringify(ids), me(env), target.type, target.id, ids.length, MAX_PER_TARGET)
    .run()
  return r.meta.changes ?? 0
}

/** Use immediately after inserting a new target in the same D1 batch. Call checkPending before the batch. */
export function attachToInsertedTarget(env: Env, ids: string[], type: AttachmentTarget) {
  return ids.length ? [env.DB.prepare(
    `UPDATE attachments SET target_type = ?, target_id = last_insert_rowid()
     WHERE id IN (SELECT value FROM json_each(?)) AND person = ? AND target_type IS NULL`,
  ).bind(type, JSON.stringify(ids), me(env))] : []
}

/** Delete attachments (rows and objects). R2 deletes are free. Ids only; callers decide what may go. */
export async function deleteAttachments(env: Env, rows: { id: string; r2_key: string }[]) {
  if (!rows.length) return 0
  if (env.ATTACHMENTS) await env.ATTACHMENTS.delete(rows.map((r) => r.r2_key))
  await env.DB.prepare(`DELETE FROM attachments WHERE id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(rows.map((r) => r.id))).run()
  return rows.length
}

/** How long an upload may wait to be attached, and how long a deleted note's images are kept (Undo, restore). */
export const PENDING_KEEP_MS = 24 * 3600 * 1000
export const DELETED_NOTE_KEEP_MS = 30 * 24 * 3600 * 1000

/** Scheduler clean-up: uploads never attached, and images on notes deleted long ago. A few hundred a run at most. */
export async function sweepAttachments(env: Env, t = now()) {
  const { results } = await env.DB.prepare(
    `SELECT id, r2_key FROM attachments WHERE target_type IS NULL AND created_at < ?1
     UNION ALL SELECT a.id, a.r2_key FROM attachments a JOIN feedback_items i ON i.id = a.target_id WHERE a.target_type = 'feedback_item' AND i.deleted_at < ?2
     UNION ALL SELECT a.id, a.r2_key FROM attachments a JOIN feedback_comments m ON m.id = a.target_id JOIN feedback_items i ON i.id = m.item_id WHERE a.target_type = 'feedback_comment' AND i.deleted_at < ?2
     UNION ALL SELECT a.id, a.r2_key FROM attachments a WHERE a.target_type = 'card_comment' AND NOT EXISTS (SELECT 1 FROM card_events e WHERE e.id = a.target_id)
     LIMIT 500`,
  )
    .bind(t - PENDING_KEEP_MS, t - DELETED_NOTE_KEEP_MS)
    .all<{ id: string; r2_key: string }>()
  return deleteAttachments(env, results)
}

/**
 * One attachment, if this person may see it: its uploader while it's pending, otherwise whoever can see
 * the card's project or the note's thread (owner and members of shared projects; the Inbox is its owner's).
 */
export async function visibleAttachment(env: Env, id: string): Promise<(Attachment & { r2Key: string }) | null> {
  const r = await env.DB.prepare(
    `SELECT a.* FROM attachments a WHERE a.id = ?1 AND (
       (a.target_type IS NULL AND a.person = ?2)
       OR (a.target_type IN ('card', 'card_answer') AND EXISTS (SELECT 1 FROM cards c WHERE c.id = a.target_id AND c.project_id IN (SELECT project_id FROM project_access WHERE person = ?2)))
       OR (a.target_type = 'card_comment' AND EXISTS (SELECT 1 FROM card_events e JOIN cards c ON c.id = e.card_id WHERE e.id = a.target_id AND c.project_id IN (SELECT project_id FROM project_access WHERE person = ?2)))
       OR (a.target_type = 'feedback_item' AND EXISTS (SELECT 1 FROM feedback_items i WHERE i.id = a.target_id AND i.thread_id IN (SELECT thread_id FROM thread_access WHERE person = ?2)))
       OR (a.target_type = 'feedback_comment' AND EXISTS (SELECT 1 FROM feedback_comments m JOIN feedback_items i ON i.id = m.item_id WHERE m.id = a.target_id AND i.thread_id IN (SELECT thread_id FROM thread_access WHERE person = ?2)))
     )`,
  )
    .bind(id, me(env))
    .first<Row>()
  return r ? { ...rowToAttachment(r), r2Key: r.r2_key as string } : null
}

/** Attachments of many targets of one or two types, in one query. Callers have already checked access to the targets. */
export async function loadAttachments(env: Env, targets: { type: AttachmentTarget; ids: number[] }[]) {
  const map = new Map<string, Attachment[]>()
  const wanted = targets.filter((t) => t.ids.length)
  if (!wanted.length) return map
  const where = wanted.map(() => `(target_type = ? AND target_id IN (SELECT value FROM json_each(?)))`).join(" OR ")
  const { results } = await env.DB.prepare(`SELECT * FROM attachments WHERE ${where} ORDER BY created_at, rowid`)
    .bind(...wanted.flatMap((t) => [t.type, JSON.stringify(t.ids)]))
    .all<Row>()
  for (const r of results) {
    const k = `${r.target_type}:${r.target_id}`
    map.set(k, [...(map.get(k) ?? []), rowToAttachment(r)])
  }
  return map
}

/** Fill `attachments` on cards (the card's own and the answer's). */
export async function withAttachments<T extends { id: number; attachments: Attachment[] }>(env: Env, cards: T[]): Promise<T[]> {
  const ids = cards.map((c) => c.id)
  const map = await loadAttachments(env, [
    { type: "card", ids },
    { type: "card_answer", ids },
  ])
  for (const c of cards) c.attachments = [...(map.get(`card:${c.id}`) ?? []), ...(map.get(`card_answer:${c.id}`) ?? [])]
  return cards
}

/** The cache key for an attachment's bytes at the edge. A hostname nothing routes to, so no outside request can match it. */
const cacheKey = (id: string) => new Request(`https://attachments.internal/${id}`)
const edgeCache = (): Cache | null => (typeof caches !== "undefined" ? ((caches as unknown as { default?: Cache }).default ?? null) : null)

/**
 * The image bytes, for someone who already passed the access check (`visibleAttachment`). Never call it
 * before that check. The edge cache is tried first, then one R2 `get`, which then fills the cache.
 */
export async function serveAttachment(env: Env, a: Attachment & { r2Key: string }, req: Request, ctx: Pick<ExecutionContext, "waitUntil">): Promise<Response> {
  const etag = `"${a.id}"`
  const headers = {
    "Content-Type": a.contentType,
    "Cache-Control": "private, max-age=31536000, immutable",
    ETag: etag,
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "Content-Disposition": "inline",
  }
  // Images never change, so the phone's copy is always good.
  if (req.headers.get("If-None-Match") === etag) return new Response(null, { status: 304, headers })
  const cache = edgeCache()
  const hit = await cache?.match(cacheKey(a.id)).catch(() => undefined)
  if (hit) return new Response(hit.body, { headers })
  const obj = await env.ATTACHMENTS?.get(a.r2Key)
  if (!obj) return Response.json({ error: "Not found" }, { status: 404 })
  const bytes = await obj.arrayBuffer()
  // The cached copy is public to the cache only: its key can't be reached from outside, and auth always runs before a lookup.
  if (cache) ctx.waitUntil(cache.put(cacheKey(a.id), new Response(bytes, { headers: { "Content-Type": a.contentType, "Cache-Control": "public, max-age=31536000, immutable" } })).catch(() => {}))
  return new Response(bytes, { headers })
}
