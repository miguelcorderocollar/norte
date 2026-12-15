import { VISIBLE_PROJECTS } from "./access"
import { me, type Env } from "./env"
import { now } from "./util"

export const ICON_MAX_BYTES = 64 * 1024
export const ICON_TYPES = ["image/png", "image/webp", "image/jpeg", "image/svg+xml"] as const
export type IconType = (typeof ICON_TYPES)[number]

const startsWith = (b: Uint8Array, sig: number[], at = 0) => sig.every((x, i) => b[at + i] === x)

/** What the bytes really are, from their first bytes (never from the declared type). null: not an allowed image. */
export function sniffIcon(b: Uint8Array): IconType | null {
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png"
  if (startsWith(b, [0xff, 0xd8, 0xff])) return "image/jpeg"
  if (startsWith(b, [0x52, 0x49, 0x46, 0x46]) && startsWith(b, [0x57, 0x45, 0x42, 0x50], 8)) return "image/webp"
  let s: string
  try {
    s = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(b)
  } catch {
    return null
  }
  // An SVG document: optional BOM, XML declaration, comments and doctype, then <svg. HTML and anything else fails.
  return /^\uFEFF?\s*(<\?xml[^>]*\?>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE\s+svg[^>]*>\s*)?<svg[\s>]/i.test(s) ? "image/svg+xml" : null
}

const ALIAS: Record<string, IconType> = { "image/jpg": "image/jpeg", "image/svg": "image/svg+xml" }

/** Check an uploaded image. Returns the real type, or a message the user or an agent can act on. */
export function checkIcon(bytes: Uint8Array, declared?: string | null): { ok: true; type: IconType } | { ok: false; error: string } {
  if (!bytes.length) return { ok: false, error: "The image is empty." }
  if (bytes.length > ICON_MAX_BYTES) return { ok: false, error: `The image is ${Math.ceil(bytes.length / 1024)} KB; the limit is ${ICON_MAX_BYTES / 1024} KB. Use a smaller square image.` }
  const type = sniffIcon(bytes)
  if (!type) return { ok: false, error: "Use a PNG, WebP, JPEG or SVG image." }
  const d = declared?.split(";")[0].trim().toLowerCase()
  const declaredType = d ? (ALIAS[d] ?? d) : null
  if (declaredType && declaredType !== type) return { ok: false, error: `The content type says ${declaredType} but the bytes are ${type}.` }
  return { ok: true, type }
}

export function decodeBase64(data: string): Uint8Array | null {
  const clean = data.replace(/^data:[^,]*,/, "").replace(/\s+/g, "")
  // Don't decode something far over the limit.
  if (clean.length > Math.ceil((ICON_MAX_BYTES * 4) / 3) + 8) return new Uint8Array(ICON_MAX_BYTES + 1)
  try {
    const bin = atob(clean.replace(/-/g, "+").replace(/_/g, "/"))
    return Uint8Array.from(bin, (c) => c.charCodeAt(0))
  } catch {
    return null
  }
}

export function iconUrl(id: string, v: number | null): string | null {
  return v == null ? null : `/api/projects/${encodeURIComponent(id)}/icon?v=${v}`
}

const toBytes = (v: unknown): Uint8Array => {
  if (v instanceof Uint8Array) return v
  if (v instanceof ArrayBuffer) return new Uint8Array(v)
  return Uint8Array.from(v as ArrayLike<number>)
}

/** The image for a project this person can see, or null. Changing it is for the owner only. */
export async function getProjectIcon(env: Env, id: string): Promise<{ data: Uint8Array; contentType: string } | null> {
  const r = await env.DB.prepare(
    `SELECT i.data, i.content_type FROM project_icons i JOIN projects p ON p.id = i.project_id WHERE p.id = ? AND p.id IN ${VISIBLE_PROJECTS}`,
  )
    .bind(id, me(env))
    .first<{ data: unknown; content_type: string }>()
  return r ? { data: toBytes(r.data), contentType: r.content_type } : null
}

// A fresh `v` every time, even for two saves in one millisecond.
let last = 0
const stamp = () => (last = Math.max(now(), last + 1))

/** Write the bytes only if the project still points at this save's `v`, so a later save can never be overwritten by an earlier one. */
const put = (env: Env, id: string, bytes: Uint8Array, type: IconType, t: number) =>
  env.DB.prepare(
    `INSERT INTO project_icons (project_id, data, content_type, updated_at)
     SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM projects WHERE id = ? AND person = ? AND icon_image_at = ?)
     ON CONFLICT(project_id) DO UPDATE SET data = excluded.data, content_type = excluded.content_type, updated_at = excluded.updated_at`,
  ).bind(id, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), type, t, id, me(env), t)

/** App: The user's upload. From now on agents can't change the image. Returns the new `v`, or null for an unknown project. */
export async function setIconFromApp(env: Env, id: string, bytes: Uint8Array, type: IconType): Promise<number | null> {
  const t = stamp()
  // One batch (one transaction): the owner flag, the new `v` and the bytes land together or not at all.
  const [r] = await env.DB.batch([
    env.DB.prepare(`UPDATE projects SET icon_image_at = ?, icon_owner_at = ? WHERE id = ? AND person = ?`).bind(t, t, id, me(env)),
    put(env, id, bytes, type, t),
  ])
  return r.meta.changes ? t : null
}

/** App: The user removes the image. Agents still can't set one afterwards. */
export async function removeIconFromApp(env: Env, id: string): Promise<boolean> {
  const t = stamp()
  const r = await env.DB.prepare(`UPDATE projects SET icon_image_at = NULL, icon_owner_at = ? WHERE id = ? AND person = ?`).bind(t, id, me(env)).run()
  if (!r.meta.changes) return false
  await env.DB.prepare(`DELETE FROM project_icons WHERE project_id = ?`).bind(id).run()
  return true
}

export const ICON_OWNER_REFUSAL = "The user has set or removed this project's image in the app; ask with a card to change it."

/** MCP: set or replace the image while the user hasn't uploaded or removed one. One guarded UPDATE, so their save wins. */
export async function setIconFromAgent(env: Env, id: string, bytes: Uint8Array, type: IconType): Promise<"set" | "refused" | "not_found"> {
  const t = stamp()
  // One batch (one transaction), and the bytes are written only if this save's `v` is still current,
  // so an upload from the app at the same moment always wins.
  const [r] = await env.DB.batch([
    env.DB.prepare(`UPDATE projects SET icon_image_at = ? WHERE id = ? AND person = ? AND icon_owner_at IS NULL`).bind(t, id, me(env)),
    put(env, id, bytes, type, t),
  ])
  if (r.meta.changes) return "set"
  const exists = await env.DB.prepare(`SELECT 1 AS x FROM projects WHERE id = ? AND person = ?`).bind(id, me(env)).first()
  return exists ? "refused" : "not_found"
}
