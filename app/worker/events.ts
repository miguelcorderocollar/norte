import type { ChangeEvent, ChangeKind, ChangesPage } from "@shared/model"
import { PERSON, type Env } from "./env"
import { now } from "./util"

/**
 * The event log (#153): one row per card or note change, written in the same `DB.batch` as the change,
 * so the log and the data can't drift. The id is the cursor for `/api/changes` and MCP `check since`.
 */

export type Actor = ChangeEvent["actor"]

/** Events older than this are pruned by the scheduler. A client further behind reloads everything. */
export const EVENTS_KEEP_MS = 30 * 86_400_000

/** The project an event belongs to, looked up in SQL from the subject so no extra read is needed. */
const PROJECT_OF = {
  card: `(SELECT project_id FROM cards WHERE id = s.id)`,
  note: `(SELECT t.project_id FROM feedback_items i JOIN feedback_threads t ON t.id = i.thread_id WHERE i.id = s.id)`,
  thread: `(SELECT project_id FROM feedback_threads WHERE id = s.id)`,
} as const

export type EventOpts = {
  actor: Actor
  /** The project, when the caller already knows it. Left out, it's looked up from the subject. */
  project?: string | null
  /**
   * Only write the event if the statement just before it in the batch changed a row (SQLite `changes()`).
   * For guarded updates ("only if still waiting"). It must come right after that statement.
   */
  ifChanged?: boolean
  /** Only write the event if this SQL condition holds (with its own bound values), e.g. "some row was marked seen". */
  when?: { sql: string; binds: unknown[] }
  at?: number
}

/**
 * A statement that logs one event; put it in the same `env.DB.batch` as the change it records.
 * `subject: "last"` takes the id of the row the statement just before it inserted (`last_insert_rowid()`).
 */
export function eventStmt(env: Env, kind: ChangeKind, subject: number | "last", opts: EventOpts) {
  const type = kind.slice(0, kind.indexOf(".")) as keyof typeof PROJECT_OF
  const project = opts.project !== undefined ? "?" : PROJECT_OF[type]
  const sql = `INSERT INTO events (person, project_id, kind, subject_id, actor, at)
    SELECT ?, ${project}, ?, s.id, ?, ? FROM (SELECT ${subject === "last" ? "last_insert_rowid()" : "?"} AS id) s`
  const conds = [opts.ifChanged && "changes() > 0", opts.when && `(${opts.when.sql})`].filter(Boolean)
  const binds: unknown[] = [PERSON]
  if (opts.project !== undefined) binds.push(opts.project)
  binds.push(kind, opts.actor, opts.at ?? now())
  if (subject !== "last") binds.push(subject)
  if (opts.when) binds.push(...opts.when.binds)
  return env.DB.prepare(conds.length ? `${sql} WHERE ${conds.join(" AND ")}` : sql).bind(...binds)
}

/** Drop events past `EVENTS_KEEP_MS`. One statement, for the scheduler's batch. */
export const pruneEventsStmt = (env: Env, t = now()) => env.DB.prepare(`DELETE FROM events WHERE at < ?`).bind(t - EVENTS_KEEP_MS)

type EventRow = { id: number; kind: string; subject_id: number; project_id: string | null; actor: string; at: number }

const rowToEvent = (r: EventRow): ChangeEvent => ({
  id: r.id,
  kind: r.kind as ChangeEvent["kind"],
  subjectId: r.subject_id,
  projectId: r.project_id,
  actor: r.actor as Actor,
  at: r.at,
})

export const CHANGES_LIMIT = 100
export const CHANGES_MAX = 500

/**
 * What happened after a cursor, oldest first, for this person. One indexed query (#83).
 * `after` null means "from now on": no events, just the current cursor. `cursor` is what to send next time;
 * `more` says another page is waiting.
 */
export async function listChanges(
  env: Env,
  opts: { after: number | null; limit?: number; project?: string; kinds?: string[] },
): Promise<ChangesPage> {
  if (opts.after === null) {
    const r = await env.DB.prepare(`SELECT COALESCE(MAX(id), 0) AS id FROM events WHERE person = ?`).bind(PERSON).first<{ id: number }>()
    return { events: [], cursor: r?.id ?? 0, more: false }
  }
  const limit = Math.min(Math.max(Math.floor(opts.limit ?? CHANGES_LIMIT), 1), CHANGES_MAX)
  const where = [`person = ?`, `id > ?`]
  const binds: unknown[] = [PERSON, opts.after]
  if (opts.project) {
    where.push(`project_id = ?`)
    binds.push(opts.project)
  }
  if (opts.kinds?.length) {
    // `card` matches every card.* kind; `card.answered` only that one.
    where.push(`(${opts.kinds.map(() => `(kind = ? OR kind LIKE ?)`).join(" OR ")})`)
    for (const k of opts.kinds) binds.push(k, `${k}.%`)
  }
  const { results } = await env.DB.prepare(`SELECT id, kind, subject_id, project_id, actor, at FROM events WHERE ${where.join(" AND ")} ORDER BY id LIMIT ?`)
    .bind(...binds, limit + 1)
    .all<EventRow>()
  const more = results.length > limit
  const events = results.slice(0, limit).map(rowToEvent)
  return { events, cursor: events.at(-1)?.id ?? opts.after, more }
}

/** Parse a cursor from a query string or tool input: a whole number ≥ 0, or null when absent. */
export function parseCursor(v: unknown): number | null | "bad" {
  if (v === undefined || v === null || v === "") return null
  const n = typeof v === "number" ? v : Number(v)
  return Number.isInteger(n) && n >= 0 ? n : "bad"
}

export type AgentChange = ChangeEvent & { title: string | null }

/** How many changes `check since` lists at most; the rest come with the next call. */
export const AGENT_CHANGES_LIMIT = 30

/**
 * Changes for MCP `check since`: like `listChanges`, with the card ask or note title, and without
 * `card.delivered` (an agent's own pickups are noise to agents). One round trip: the page and the
 * newest id go in one batch, so the cursor moves past anything filtered out.
 * `notes: false` leaves out note and thread events (a connection without the feedback scope).
 */
export async function changesForAgent(env: Env, opts: { after: number | null; project?: string; notes: boolean }) {
  const top = env.DB.prepare(`SELECT COALESCE(MAX(id), 0) AS id FROM events WHERE person = ?`).bind(PERSON)
  if (opts.after === null) {
    const r = await top.first<{ id: number }>()
    return { changes: [] as AgentChange[], cursor: r?.id ?? 0, more: false }
  }
  const where = [`e.person = ?`, `e.id > ?`, `e.kind != 'card.delivered'`]
  const binds: unknown[] = [PERSON, opts.after]
  if (opts.project) {
    where.push(`e.project_id = ?`)
    binds.push(opts.project)
  }
  if (!opts.notes) where.push(`e.kind LIKE 'card.%'`)
  const [page, max] = await env.DB.batch<Record<string, unknown>>([
    env.DB.prepare(
      `SELECT e.id, e.kind, e.subject_id, e.project_id, e.actor, e.at,
         CASE WHEN e.kind LIKE 'card.%' THEN c.ask
              WHEN e.kind LIKE 'note.%' AND i.deleted_at IS NULL THEN COALESCE(i.title, substr(i.body, 1, 80))
              WHEN e.kind LIKE 'thread.%' THEN t.title END AS title
       FROM events e
       LEFT JOIN cards c ON e.kind LIKE 'card.%' AND c.id = e.subject_id
       LEFT JOIN feedback_items i ON e.kind LIKE 'note.%' AND i.id = e.subject_id
       LEFT JOIN feedback_threads t ON e.kind LIKE 'thread.%' AND t.id = e.subject_id
       WHERE ${where.join(" AND ")} ORDER BY e.id LIMIT ?`,
    ).bind(...binds, AGENT_CHANGES_LIMIT + 1),
    top,
  ])
  const rows = (page.results ?? []) as (EventRow & { title: string | null })[]
  const more = rows.length > AGENT_CHANGES_LIMIT
  const changes = rows.slice(0, AGENT_CHANGES_LIMIT).map((r) => ({ ...rowToEvent(r), title: r.title ?? null }))
  const newest = ((max.results?.[0] as { id?: number } | undefined)?.id ?? 0) as number
  return { changes, cursor: more ? changes.at(-1)!.id : Math.max(newest, opts.after), more }
}
