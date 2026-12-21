import { MARK_CLOSE, MARK_OPEN, type SearchHit, type SearchResults, type SearchType } from "@shared/model"
import { normalizeSourceUrl } from "@shared/source"
import { me, type Env } from "./env"
import { projectRef } from "./project-slug"

export type SearchFilter = {
  q: string
  type?: SearchType[]
  project?: string
  status?: string[]
  /** Notes with this tag (bug, idea, ui, task, question). */
  tag?: string
  /** Cards with this priority. */
  priority?: string
  /** Cards of this kind (direction, architecture, …). */
  cardKind?: string
  /** Created at or after this time, and before this time (ms). */
  after?: number
  before?: number
  /** Notes shared from this page. Any form of the link matches. */
  url?: string
  /** Hits kept per group. */
  limit?: number
}

/** True when a search has something to narrow by besides words. */
export const hasFilter = (f: SearchFilter) => !!(f.tag || f.priority || f.cardKind || f.after !== undefined || f.before !== undefined || f.url || f.project || f.status?.length)

/**
 * Turn what someone typed into a safe FTS5 query: every word must match (as a whole word),
 * and the word being typed matches as a prefix. Punctuation is dropped, so no input can
 * break the query syntax.
 */
export function ftsQuery(q: string) {
  const words = (q.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).slice(0, 8)
  if (!words.length) return null
  const typing = !/\s$/.test(q)
  return words.map((w, i) => `"${w}"${typing && i === words.length - 1 ? "*" : ""}`).join(" ")
}

type Row = Record<string, unknown>
const CANDIDATES = 300

const kindType: Record<string, SearchType> = { project: "project", card: "card", thread: "feedback", item: "feedback", comment: "feedback" }

export async function search(env: Env, f: SearchFilter): Promise<SearchResults> {
  const out: SearchResults = { q: f.q, projects: [], cards: [], feedback: [] }
  const hasWords = f.q.trim() !== ""
  const match = hasWords ? ftsQuery(f.q) : null
  // Words that hold no letters or digits find nothing. No words at all lists by filter, newest first.
  if (hasWords ? !match : !hasFilter(f)) return out
  // A link filter that isn't a link can't match anything.
  const url = f.url ? normalizeSourceUrl(f.url) : null
  if (f.url && !url) return out

  // 1. Best candidates from the index. bm25 weights: title counts 6x the body.
  // Every filter runs inside the query, so a narrow filter on a broad query still finds its hits.
  // One query either way; `search_meta` scopes by person and carries what each filter needs.
  const binds: unknown[] = match ? [MARK_OPEN, MARK_CLOSE, match, CANDIDATES] : [CANDIDATES]
  // Without words, only cards and notes are listed (not every thread, comment and project).
  const listKinds: Record<SearchType, string[]> = { project: ["project"], card: ["card"], feedback: ["item"] }
  const kinds = match
    ? f.type?.length
      ? Object.keys(kindType).filter((k) => f.type!.includes(kindType[k]))
      : null
    : f.type?.length
      ? f.type.flatMap((t) => listKinds[t])
      : ["card", "item"]
  // What the person can see (#88): rows in projects they own or that are shared with them, and their own outside projects.
  const who = binds.push(me(env))
  const meta: string[] = [`(project_id IN (SELECT project_id FROM project_access WHERE person = ?${who}) OR (project_id IS NULL AND person = ?${who}))`]
  if (kinds) meta.push(`kind IN (SELECT value FROM json_each(?${binds.push(JSON.stringify(kinds))}))`)
  if (f.project) meta.push(`project_id = ${projectRef(`?${binds.push(f.project)}`)}`)
  if (f.status?.length) meta.push(`status IN (SELECT value FROM json_each(?${binds.push(JSON.stringify(f.status))}))`)
  if (f.tag) meta.push(`tag = ?${binds.push(f.tag)}`)
  if (f.priority) meta.push(`priority = ?${binds.push(f.priority)}`)
  if (f.cardKind) meta.push(`card_kind = ?${binds.push(f.cardKind)}`)
  if (f.after !== undefined) meta.push(`at >= ?${binds.push(f.after)}`)
  if (f.before !== undefined) meta.push(`at < ?${binds.push(f.before)}`)
  if (url) meta.push(`source_url = ?${binds.push(url)}`)
  const sql = match
    ? `SELECT kind, ref, parent,
              bm25(search_index, 0, 0, 0, 6, 1) AS rank,
              highlight(search_index, 3, ?1, ?2) AS title,
              snippet(search_index, 4, ?1, ?2, '…', 16) AS snip
       FROM search_index WHERE search_index MATCH ?3 AND (kind, ref) IN (SELECT kind, ref FROM search_meta WHERE ${meta.join(" AND ")}) ORDER BY rank LIMIT ?4`
    : `SELECT kind, ref, '' AS parent, 0 AS rank, '' AS title, '' AS snip FROM search_meta WHERE ${meta.join(" AND ")} ORDER BY at DESC LIMIT ?1`
  const { results: hits } = await env.DB.prepare(sql)
    .bind(...binds)
    .all<{ kind: string; ref: string; parent: string; rank: number; title: string; snip: string }>()
  if (!hits.length) return out

  // 2. Look up what each hit points at: its project, status, parents. One query per kind.
  const idsOf = (kind: string) => JSON.stringify(hits.filter((h) => h.kind === kind).map((h) => (kind === "project" ? h.ref : Number(h.ref))))
  const [projects, cards, threads, items, comments] = await Promise.all([
    byIds(env, `SELECT p.id, p.name, p.last_activity_at AS at FROM projects p WHERE p.id IN (SELECT project_id FROM project_access WHERE person = ?2) AND p.id IN (SELECT value FROM json_each(?1))`, idsOf("project")),
    byIds(
      env,
      `SELECT c.id, c.ask, c.status, c.project_id, p.name AS project_name, c.updated_at AS at FROM cards c JOIN projects p ON p.id = c.project_id
       WHERE c.project_id IN (SELECT project_id FROM project_access WHERE person = ?2) AND c.id IN (SELECT value FROM json_each(?1))`,
      idsOf("card"),
    ),
    byIds(env, THREAD, idsOf("thread")),
    byIds(env, `${ITEM} WHERE i.id IN (SELECT value FROM json_each(?1)) AND t.id IN (SELECT thread_id FROM thread_access WHERE person = ?2) AND i.deleted_at IS NULL`, idsOf("item")),
    byIds(env, `${COMMENT} WHERE m.id IN (SELECT value FROM json_each(?1)) AND t.id IN (SELECT thread_id FROM thread_access WHERE person = ?2) AND i.deleted_at IS NULL`, idsOf("comment")),
  ])

  for (const h of hits) {
    const type = kindType[h.kind]
    let hit: SearchHit | null = null
    // An item's own title is indexed too: show it in front of the snippet.
    const snippet = h.kind === "item" && h.title ? `${h.title} · ${h.snip.trim()}` : h.snip.trim()
    const base = { type, snippet, threadId: null, itemId: null, tag: null, sourceUrl: null, sourceTitle: null }
    if (h.kind === "project") {
      const r = projects.get(h.ref)
      if (r) hit = { ...base, kind: "project", id: h.ref, title: h.title, projectId: h.ref, projectName: r.name as string, status: null, updatedAt: r.at as number }
    } else if (h.kind === "card") {
      const r = cards.get(h.ref)
      if (r)
        hit = { ...base, kind: "card", id: Number(h.ref), title: match ? h.title : (r.ask as string), projectId: r.project_id as string, projectName: r.project_name as string, status: r.status as string, updatedAt: r.at as number }
    } else if (h.kind === "thread") {
      const r = threads.get(h.ref)
      if (r) hit = { ...base, kind: "thread", id: Number(h.ref), title: h.title, projectId: r.project_id as string | null, projectName: r.project_name as string | null, status: r.status as string, threadId: Number(h.ref), updatedAt: r.at as number }
    } else {
      const r = (h.kind === "item" ? items : comments).get(h.ref)
      if (r)
        hit = {
          ...base,
          // Listed without words, a note shows its own title and the start of its text.
          snippet: !match && h.kind === "item" ? [r.item_title, clip(r.body as string)].filter(Boolean).join(" · ") : snippet,
          tag: (r.tag as string | null) ?? null,
          sourceUrl: (r.source_url as string | null) ?? null,
          sourceTitle: (r.source_title as string | null) ?? null,
          kind: h.kind as "item" | "comment",
          id: Number(h.ref),
          title: r.thread_title as string,
          projectId: r.project_id as string | null,
          projectName: r.project_name as string | null,
          status: r.status as string,
          threadId: r.thread_id as number,
          itemId: h.kind === "item" ? Number(h.ref) : (r.item_id as number),
          updatedAt: r.at as number,
        }
    }
    if (!hit) continue
    const group = hit.type === "project" ? out.projects : hit.type === "card" ? out.cards : out.feedback
    if (group.length < (f.limit ?? 8)) group.push(hit)
  }
  return out
}

const clip = (t: string) => (t.length > 160 ? `${t.slice(0, 160).trimEnd()}…` : t)

const THREAD = `SELECT t.id, t.title AS thread_title, t.id AS thread_id, t.status, t.project_id, p.name AS project_name, t.updated_at AS at
  FROM feedback_threads t LEFT JOIN projects p ON p.id = t.project_id WHERE t.id IN (SELECT value FROM json_each(?1)) AND t.id IN (SELECT thread_id FROM thread_access WHERE person = ?2)`
const ITEM = `SELECT i.id, i.status, i.tag, i.source_url, i.source_title, i.title AS item_title, i.body, i.thread_id, t.title AS thread_title, t.project_id, p.name AS project_name, i.updated_at AS at
  FROM feedback_items i JOIN feedback_threads t ON t.id = i.thread_id LEFT JOIN projects p ON p.id = t.project_id`
const COMMENT = `SELECT m.id, m.item_id, i.status, i.thread_id, t.title AS thread_title, t.project_id, p.name AS project_name, m.created_at AS at
  FROM feedback_comments m JOIN feedback_items i ON i.id = m.item_id JOIN feedback_threads t ON t.id = i.thread_id LEFT JOIN projects p ON p.id = t.project_id`

/** Run a lookup for a JSON list of ids (`?1`) and the person (`?2`, what they can see); skip when the list is empty. */
async function byIds(env: Env, sql: string, ids: string) {
  const map = new Map<string, Row>()
  if (ids === "[]") return map
  const { results } = await env.DB.prepare(sql).bind(ids, me(env)).all<Row>()
  for (const r of results) map.set(String(r.id), r)
  return map
}
