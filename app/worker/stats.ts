import type { AnswerTimeRow, Stats } from "@shared/stats"
import { TASK_DONE } from "@shared/model"
import { VISIBLE_PROJECTS, VISIBLE_THREADS } from "./access"
import { me, type Env } from "./env"
import { now } from "./util"

const DAY = 86_400_000
const WEEK = 7 * DAY

/** Monday 00:00 UTC of the week containing t. (Epoch day 0 was a Thursday, so shift by 3 days.) */
export const weekStart = (t: number) => (Math.floor((t / DAY + 3) / 7) * 7 - 3) * DAY

const median = (xs: number[]) => {
  if (!xs.length) return 0
  const s = [...xs].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)

function rows(groups: Map<string, { name: string; ms: number[] }>): AnswerTimeRow[] {
  return [...groups].map(([id, g]) => ({ id, name: g.name, count: g.ms.length, avgMs: Math.round(avg(g.ms)), medianMs: Math.round(median(g.ms)) })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
}

/** Everything the stats page shows, in three queries (weekly counts, answer times, outcomes). */
export async function getStats(env: Env, weeks = 12): Promise<Stats> {
  const n = Math.min(Math.max(Math.floor(weeks) || 12, 1), 52)
  const first = weekStart(now()) - (n - 1) * WEEK

  // One pass over cards and feedback, bucketed by week in SQL.
  const weekly = await env.DB.prepare(
    `SELECT s, ((t / ${DAY} + 3) / 7) AS w, COUNT(*) AS n FROM (
       SELECT CASE WHEN type = 'task' THEN 'tasks' ELSE 'answered' END AS s, answered_at AS t FROM cards
         WHERE project_id IN ${VISIBLE_PROJECTS} AND answered_at >= ?
           AND ((type = 'task' AND json_extract(answer, '$.choice') = ?) OR (type != 'task' AND status IN ('answered', 'picked_up')))
       UNION ALL
       SELECT 'feedback', i.created_at FROM feedback_items i JOIN feedback_threads t ON t.id = i.thread_id
         WHERE t.id IN ${VISIBLE_THREADS} AND i.deleted_at IS NULL AND i.author = 'me' AND i.created_at >= ?
     ) GROUP BY s, w`,
  )
    .bind(me(env), first, TASK_DONE, me(env), first)
    .all<{ s: "answered" | "tasks" | "feedback"; w: number; n: number }>()

  const buckets = Array.from({ length: n }, (_, i) => ({ start: first + i * WEEK, answered: 0, tasks: 0, feedback: 0 }))
  for (const r of weekly.results) {
    const b = buckets[Math.round((((r.w * 7 - 3) * DAY) - first) / WEEK)]
    if (b) b[r.s] += r.n
  }

  // Asked to answered, for question, offer and approval cards in the window. The median needs the rows, so cap them.
  const times = await env.DB.prepare(
    `SELECT c.project_id AS pid, p.name AS pname, c.kind AS kind, c.answered_at - c.created_at AS ms
       FROM cards c JOIN projects p ON p.id = c.project_id
      WHERE c.project_id IN ${VISIBLE_PROJECTS} AND c.type != 'task' AND c.status IN ('answered', 'picked_up') AND c.answered_at >= ?
      ORDER BY c.answered_at DESC LIMIT 2000`,
  )
    .bind(me(env), first)
    .all<{ pid: string; pname: string; kind: string; ms: number }>()

  const byProject = new Map<string, { name: string; ms: number[] }>()
  const byKind = new Map<string, { name: string; ms: number[] }>()
  const all: number[] = []
  for (const r of times.results) {
    const ms = Math.max(0, r.ms)
    all.push(ms)
    const p = byProject.get(r.pid) ?? { name: r.pname, ms: [] }
    p.ms.push(ms)
    byProject.set(r.pid, p)
    const k = byKind.get(r.kind) ?? { name: r.kind, ms: [] }
    k.ms.push(ms)
    byKind.set(r.kind, k)
  }

  // Cards that closed in the window, by how they ended.
  const ended = await env.DB.prepare(
    `SELECT status, COUNT(*) AS n FROM cards WHERE project_id IN ${VISIBLE_PROJECTS} AND type != 'task' AND status IN ('answered', 'picked_up', 'defaulted', 'declined') AND COALESCE(answered_at, updated_at) >= ? GROUP BY status`,
  )
    .bind(me(env), first)
    .all<{ status: string; n: number }>()
  const out = { answered: 0, defaulted: 0, declined: 0 }
  for (const r of ended.results) {
    if (r.status === "defaulted") out.defaulted += r.n
    else if (r.status === "declined") out.declined += r.n
    else out.answered += r.n
  }

  return {
    weeks: buckets,
    totals: buckets.reduce((t, b) => ({ answered: t.answered + b.answered, tasks: t.tasks + b.tasks, feedback: t.feedback + b.feedback }), { answered: 0, tasks: 0, feedback: 0 }),
    answerTime: { count: all.length, avgMs: Math.round(avg(all)), medianMs: Math.round(median(all)), byProject: rows(byProject), byKind: rows(byKind) },
    outcomes: out,
  }
}
