// Relations between Norte things (#77): card to card, card to feedback item. One table, one query per page.
import { RELATION_KINDS, type Relation, type RelationKind, type RelationRef } from "@shared/model"
import { VISIBLE_PROJECTS, VISIBLE_THREADS } from "./access"
import { me, type Env } from "./env"
import { eventStmt } from "./events"
import { now } from "./util"

type Row = Record<string, unknown>

/** `card:12` or `feedback:7` (also `#12` for a card). Anything else is not a Norte target. */
export function parseTarget(raw: string): RelationRef | null {
  const m = /^\s*(card|feedback)\s*[:#]\s*#?(\d+)\s*$/i.exec(raw)
  if (m) return { type: m[1].toLowerCase() as RelationRef["type"], id: Number(m[2]) }
  return null
}

const SELECT = `SELECT r.*, fc.ask AS fc_ask, fc.status AS fc_status, tc.ask AS tc_ask, tc.status AS tc_status,
    ff.title AS ff_title, ff.status AS ff_status, ff.thread_id AS ff_thread, tf.title AS tf_title, tf.status AS tf_status, tf.thread_id AS tf_thread,
    ff.deleted_at AS ff_deleted, tf.deleted_at AS tf_deleted
  FROM relations r
  LEFT JOIN cards fc ON r.from_type = 'card' AND fc.id = r.from_id
  LEFT JOIN cards tc ON r.to_type = 'card' AND tc.id = r.to_id
  LEFT JOIN feedback_items ff ON r.from_type = 'feedback' AND ff.id = r.from_id
  LEFT JOIN feedback_items tf ON r.to_type = 'feedback' AND tf.id = r.to_id`

function side(r: Row, prefix: "from" | "to") {
  const type = r[`${prefix}_type`] as RelationRef["type"]
  const p = prefix === "from" ? "f" : "t"
  return type === "card"
    ? { type, id: r[`${prefix}_id`] as number, label: (r[`${p}c_ask`] as string) ?? "Removed card", status: (r[`${p}c_status`] as string) ?? "" }
    : {
        type,
        id: r[`${prefix}_id`] as number,
        label: (r[`${p}f_title`] as string) ?? "Removed note",
        status: (r[`${p}f_status`] as string) ?? "",
        threadId: (r[`${p}f_thread`] as number) ?? undefined,
      }
}

const RELATION_CHUNK = 40

/** One side of a relation the person can see (#88): two bound values, the person twice. */
const sideVisible = (side: "from" | "to") =>
  `((r.${side}_type = 'card' AND r.${side}_id IN (SELECT id FROM cards WHERE project_id IN ${VISIBLE_PROJECTS}))
    OR (r.${side}_type = 'feedback' AND r.${side}_id IN (SELECT id FROM feedback_items WHERE thread_id IN ${VISIBLE_THREADS})))`

/** Relations for many things of one type (one query per 40 ids), as each one sees them. */
export async function loadRelations(env: Env, type: RelationRef["type"], ids: number[]): Promise<Map<number, Relation[]>> {
  const out = new Map<number, Relation[]>()
  if (!ids.length) return out
  // D1 caps bound parameters per statement (about 100), and each id binds twice.
  // Both sides must be visible: a card shared with someone doesn't show what it's tied to in a project they can't see.
  const person = me(env)
  const results: Record<string, unknown>[] = []
  for (let i = 0; i < ids.length; i += RELATION_CHUNK) {
    const chunk = ids.slice(i, i + RELATION_CHUNK)
    const ph = chunk.map(() => "?").join(",")
    const res = await env.DB.prepare(
      `${SELECT} WHERE ${sideVisible("from")} AND ${sideVisible("to")} AND ((r.from_type = ? AND r.from_id IN (${ph})) OR (r.to_type = ? AND r.to_id IN (${ph}))) ORDER BY r.id`,
    )
      .bind(person, person, person, person, type, ...chunk, type, ...chunk)
      .all()
    results.push(...res.results)
  }
  const seen = new Set<number>()
  const mine = new Set(ids)
  const push = (id: number, rel: Relation) => out.set(id, [...(out.get(id) ?? []), rel])
  for (const r of results) {
    // A relation between two ids in different chunks comes back twice.
    if (seen.has(r.id as number)) continue
    seen.add(r.id as number)
    // A note that was deleted from the app drops out of the relation lists on both sides.
    if ((r.from_type === "feedback" && r.ff_deleted) || (r.to_type === "feedback" && r.tf_deleted)) continue
    const kind = r.kind as RelationKind
    if (r.from_type === type && mine.has(r.from_id as number)) push(r.from_id as number, { id: r.id as number, kind, direction: "out", other: side(r, "to") })
    if (r.to_type === type && mine.has(r.to_id as number)) push(r.to_id as number, { id: r.id as number, kind, direction: "in", other: side(r, "from") })
  }
  return out
}

/** Fill `relations` on cards already loaded (one query). */
export async function withRelations<T extends { id: number; relations: Relation[] }>(env: Env, cards: T[]): Promise<T[]> {
  const map = await loadRelations(env, "card", cards.map((c) => c.id))
  for (const c of cards) c.relations = map.get(c.id) ?? []
  return cards
}

async function exists(env: Env, ref: RelationRef) {
  const sql =
    ref.type === "card"
      ? `SELECT id FROM cards WHERE id = ? AND project_id IN ${VISIBLE_PROJECTS}`
      : `SELECT i.id FROM feedback_items i WHERE i.id = ? AND i.thread_id IN ${VISIBLE_THREADS} AND i.deleted_at IS NULL`
  return !!(await env.DB.prepare(sql).bind(ref.id, me(env)).first())
}

export type RelateResult = { ok: true; created: boolean; kind: RelationKind; from: RelationRef; to: RelationRef } | { ok: false; error: string }

/**
 * Tie two things together. Direction is fixed by the kind:
 * follows: new card → earlier card; from_feedback: card → feedback item; related: as given.
 * `from_feedback` accepts the two the other way round and swaps them.
 */
export async function addRelation(env: Env, a: RelationRef, b: RelationRef, kind: RelationKind, opts: { by?: string; actor?: "agent" | "me" } = {}): Promise<RelateResult> {
  if (!RELATION_KINDS.includes(kind)) return { ok: false, error: `kind must be one of ${RELATION_KINDS.join(", ")}.` }
  let from = a
  let to = b
  if (kind === "from_feedback") {
    if (a.type === "feedback" && b.type === "card") [from, to] = [b, a]
    if (from.type !== "card" || to.type !== "feedback") return { ok: false, error: "from_feedback ties a card to a feedback item." }
  }
  if (kind === "follows" && (from.type !== "card" || to.type !== "card")) return { ok: false, error: "follows ties two cards." }
  if (from.type === to.type && from.id === to.id) return { ok: false, error: "A thing can't be related to itself." }
  for (const ref of [from, to]) if (!(await exists(env, ref))) return { ok: false, error: `${ref.type === "card" ? "Card" : "Feedback item"} ${ref.id} not found.` }
  if (kind === "related") {
    // Related has no direction: the same pair the other way round is the same relation.
    const dup = await env.DB.prepare(
      `SELECT id FROM relations WHERE kind = 'related' AND ((from_type = ? AND from_id = ? AND to_type = ? AND to_id = ?) OR (from_type = ? AND from_id = ? AND to_type = ? AND to_id = ?))`,
    )
      .bind(from.type, from.id, to.type, to.id, to.type, to.id, from.type, from.id)
      .first()
    if (dup) return { ok: true, created: false, kind, from, to }
  }
  const t = now()
  const stmts = [
    env.DB.prepare(`INSERT OR IGNORE INTO relations (person, kind, from_type, from_id, to_type, to_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`).bind(
      me(env),
      kind,
      from.type,
      from.id,
      to.type,
      to.id,
      t,
    ),
  ]
  // Each row below runs only if the one before it inserted a row, so a relation that already existed logs nothing.
  if (from.type === "card" && opts.by !== undefined) {
    const label = (x: RelationRef) => (x.type === "card" ? `card #${x.id}` : `feedback item ${x.id}`)
    const body = `${kind === "follows" ? "Follows" : kind === "from_feedback" ? "From" : "Related to"} ${label(to)}`
    stmts.push(
      env.DB.prepare(`INSERT INTO card_events (card_id, at, actor, actor_name, type, body) SELECT ?, ?, 'agent', ?, 'linked', ? WHERE changes() > 0`).bind(from.id, t, opts.by || null, body),
    )
  }
  stmts.push(eventStmt(env, from.type === "card" ? "card.linked" : "note.linked", from.id, { actor: opts.actor ?? "agent", at: t, ifChanged: true }))
  // Linked from the app: the other side shows the new chip too, so its screen has to refresh as well (an agent's link logs one event, as before).
  if (opts.actor === "me") stmts.push(eventStmt(env, to.type === "card" ? "card.linked" : "note.linked", to.id, { actor: opts.actor ?? "agent", at: t, ifChanged: true }))
  const [res] = await env.DB.batch(stmts)
  return { ok: true, created: (res.meta.changes ?? 0) > 0, kind, from, to }
}

/**
 * Take a relation away (from either side). Only one the person can see (both sides visible, as in
 * loadRelations), so nobody can untie things in a project that isn't shared with them (#88).
 * Both sides get a change event so their screens refresh.
 */
export async function removeRelation(env: Env, id: number): Promise<boolean> {
  const person = me(env)
  const row = await env.DB.prepare(`SELECT r.from_type, r.from_id, r.to_type, r.to_id FROM relations r WHERE r.id = ? AND ${sideVisible("from")} AND ${sideVisible("to")}`)
    .bind(id, person, person, person, person)
    .first<Row>()
  if (!row) return false
  const t = now()
  const kind = (type: unknown) => (type === "card" ? "card.linked" : "note.linked")
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM relations WHERE id = ?`).bind(id),
    eventStmt(env, kind(row.from_type), row.from_id as number, { actor: "me", at: t, ifChanged: true }),
    eventStmt(env, kind(row.to_type), row.to_id as number, { actor: "me", at: t, ifChanged: true }),
  ])
  return true
}
