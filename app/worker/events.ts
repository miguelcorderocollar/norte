import { CHANGE_KINDS, type ChangeEvent, type ChangeKind, type ChangesPage } from "@shared/model"
import { VISIBLE_PROJECTS } from "./access"
import { me, type Env } from "./env"
import { projectRef } from "./project-slug"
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
  const binds: unknown[] = [me(env)]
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
/** At most this many `kind` filters per call. Each takes two bound values, and D1 allows 100 per query. */
export const KINDS_MAX = 20

const PREFIXES = ["card", "note", "thread"]

/**
 * Check `kind` filters: each one a known kind (`card.answered`) or a whole group (`card`, `note`, `thread`),
 * at most KINDS_MAX. Returns the list, or an error message.
 */
export function parseKinds(v: string[] | undefined): { ok: true; kinds?: string[] } | { ok: false; error: string } {
  if (!v?.length) return { ok: true }
  const kinds = [...new Set(v)]
  if (kinds.length > KINDS_MAX) return { ok: false, error: `Send at most ${KINDS_MAX} kinds.` }
  const bad = kinds.filter((k) => !PREFIXES.includes(k) && !(CHANGE_KINDS as readonly string[]).includes(k))
  if (bad.length) return { ok: false, error: `Unknown kind: ${bad.join(", ")}. Use card, note, thread or one of ${CHANGE_KINDS.join(", ")}.` }
  return { ok: true, kinds }
}

/**
 * The log's oldest and newest event ids, as SQL to join in, so bounds come with the page in one query.
 * The whole log, not one person's: since #88 a person also follows events in projects shared with them.
 */
const BOUNDS = `(SELECT MIN(id) AS lo, MAX(id) AS hi FROM events)`

/**
 * The events a person may see (#88): those in projects they can see, and their own outside any project (the Inbox).
 * Two bound values: the person, twice.
 */
const VISIBLE_EVENT = `(e.project_id IN ${VISIBLE_PROJECTS} OR (e.project_id IS NULL AND e.person = ?))`

/**
 * A cursor we can't follow: newer than the newest event (not ours, e.g. from another database) or older than
 * the pruned log (events after it are gone). 0 is always fine: "from the start".
 */
const stale = (after: number, lo: number | null, hi: number | null) => after > (hi ?? 0) || (after > 0 && lo !== null && after < lo - 1)

/**
 * What happened after a cursor, oldest first, for this person. One indexed query (#83), which also brings the
 * log's bounds, so a stale cursor comes back as `reset` instead of silent gaps.
 * `after` null means "from now on": no events, just the current cursor. `cursor` is what to send next time;
 * `more` says another page is waiting.
 */
export async function listChanges(
  env: Env,
  opts: { after: number | null; limit?: number; project?: string; kinds?: string[] },
): Promise<ChangesPage> {
  if (opts.after === null) {
    const r = await env.DB.prepare(`SELECT COALESCE(MAX(id), 0) AS id FROM events`).first<{ id: number }>()
    return { events: [], cursor: r?.id ?? 0, more: false }
  }
  const limit = Math.min(Math.max(Math.floor(opts.limit ?? CHANGES_LIMIT), 1), CHANGES_MAX)
  const on = [`e.id > ?`, VISIBLE_EVENT]
  const binds: unknown[] = [opts.after, me(env), me(env)]
  if (opts.project) {
    on.push(`e.project_id = ${projectRef()}`)
    binds.push(opts.project)
  }
  if (opts.kinds?.length) {
    // `card` matches every card.* kind; `card.answered` only that one.
    on.push(`(${opts.kinds.map(() => `(e.kind = ? OR e.kind LIKE ?)`).join(" OR ")})`)
    for (const k of opts.kinds) binds.push(k, `${k}.%`)
  }
  // The bounds row LEFT JOINs the page: with no matching events there is still one row, with the bounds and null ids.
  const { results } = await env.DB.prepare(
    `SELECT e.id, e.kind, e.subject_id, e.project_id, e.actor, e.at, b.lo, b.hi FROM ${BOUNDS} b
     LEFT JOIN events e ON ${on.join(" AND ")} ORDER BY e.id LIMIT ?`,
  )
    .bind(...binds, limit + 1)
    .all<EventRow & { lo: number | null; hi: number | null }>()
  const { lo, hi } = results[0] ?? { lo: null, hi: null }
  if (stale(opts.after, lo, hi)) return { events: [], cursor: hi ?? 0, more: false, reset: true }
  const rows = results.filter((r) => r.id !== null)
  const more = rows.length > limit
  const events = rows.slice(0, limit).map(rowToEvent)
  return { events, cursor: events.at(-1)?.id ?? opts.after, more }
}

/** Parse a cursor from a query string or tool input: a whole number ≥ 0, or null when absent. */
export function parseCursor(v: unknown): number | null | "bad" {
  if (v === undefined || v === null || v === "") return null
  const n = typeof v === "number" ? v : Number(v)
  return Number.isInteger(n) && n >= 0 ? n : "bad"
}

/** `byName`: the person who did it, when that's a member of a shared project rather than its owner (#88). */
export type AgentChange = ChangeEvent & { title: string | null; byName: string | null }

/** How many changes `check since` lists at most; the rest come with the next call. */
export const AGENT_CHANGES_LIMIT = 30

/**
 * Changes for MCP `check since`: like `listChanges`, with the card ask or note title, and without
 * `card.delivered` (an agent's own pickups are noise to agents). One round trip: the page and the
 * newest id go in one batch, so the cursor moves past anything filtered out.
 * `notes: false` leaves out note and thread events (a connection without the feedback scope).
 */
export async function changesForAgent(env: Env, opts: { after: number | null; project?: string; notes: boolean }) {
  const top = env.DB.prepare(`SELECT MIN(id) AS lo, MAX(id) AS hi FROM events`)
  if (opts.after === null) {
    const r = await top.first<{ hi: number | null }>()
    return { changes: [] as AgentChange[], cursor: r?.hi ?? 0, more: false, reset: false }
  }
  const where = [`e.id > ?`, VISIBLE_EVENT, `e.kind != 'card.delivered'`]
  const binds: unknown[] = [opts.after, me(env), me(env)]
  if (opts.project) {
    where.push(`e.project_id = ${projectRef()}`)
    binds.push(opts.project)
  }
  if (!opts.notes) where.push(`e.kind LIKE 'card.%'`)
  const [page, max] = await env.DB.batch<Record<string, unknown>>([
    env.DB.prepare(
      `SELECT e.id, e.kind, e.subject_id, e.project_id, e.actor, e.at,
         CASE WHEN e.kind LIKE 'card.%' THEN c.ask
              WHEN e.kind LIKE 'note.%' AND i.deleted_at IS NULL THEN COALESCE(i.title, substr(i.body, 1, 80))
              WHEN e.kind LIKE 'thread.%' THEN t.title END AS title,
         CASE WHEN e.actor = 'me' AND e.project_id IS NOT NULL AND e.person IS NOT (SELECT person FROM projects WHERE id = e.project_id)
              THEN (SELECT name FROM persons WHERE person = e.person) END AS by_name
       FROM events e
       LEFT JOIN cards c ON e.kind LIKE 'card.%' AND c.id = e.subject_id
       LEFT JOIN feedback_items i ON e.kind LIKE 'note.%' AND i.id = e.subject_id
       LEFT JOIN feedback_threads t ON e.kind LIKE 'thread.%' AND t.id = e.subject_id
       WHERE ${where.join(" AND ")} ORDER BY e.id LIMIT ?`,
    ).bind(...binds, AGENT_CHANGES_LIMIT + 1),
    top,
  ])
  const { lo, hi } = ((max.results?.[0] ?? {}) as { lo?: number | null; hi?: number | null })
  if (stale(opts.after, lo ?? null, hi ?? null)) return { changes: [] as AgentChange[], cursor: hi ?? 0, more: false, reset: true }
  const rows = (page.results ?? []) as (EventRow & { title: string | null; by_name: string | null })[]
  const more = rows.length > AGENT_CHANGES_LIMIT
  const changes = rows.slice(0, AGENT_CHANGES_LIMIT).map((r) => ({ ...rowToEvent(r), title: r.title ?? null, byName: r.by_name ?? null }))
  return { changes, cursor: more ? changes.at(-1)!.id : Math.max(hi ?? 0, opts.after), more, reset: false }
}
