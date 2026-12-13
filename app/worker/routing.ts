import { PERSON, type Env } from "./env"
import { addItem } from "./feedback"
import { autoTitleItem, fallbackTitle, generateTitle } from "./titles"
import { isPending, now } from "./util"

/** Same cheap model as the titles. One place to change it if routing needs a better one. */
export const ROUTE_MODEL = "anthropic/claude-haiku-5.5"
/** Below this the model isn't sure: the note stays in the Inbox where Miguel can see it. */
export const MIN_CONFIDENCE = 0.6

export const ROUTE_PROMPT = `You file feedback notes for Norte, a phone app where Miguel leaves feedback for coding agents.
You get one note (often a voice note typed out, so it can ramble) and Miguel's projects, each with a description and its open feedback threads.
Pick the project the note is about. If one of that project's threads clearly fits the note, pick it too; otherwise leave the thread out.
Reply with JSON only: {"project": "<project id>", "thread": <thread id or null>, "confidence": <0 to 1>}
If the note doesn't clearly belong to one project, or is about Norte in general with no project that fits, use {"project": null, "thread": null, "confidence": 0}.
Never invent ids. Use the note's own context; don't guess from one ambiguous word.`

export type RouteProject = { id: string; name: string; description: string | null; threads: { id: number; title: string }[] }
export type RouteChoice = { projectId: string; threadId: number | null; confidence: number }

/** Pull the model's JSON answer out and check it only names projects and threads we gave it. */
export function parseRoute(raw: string, projects: RouteProject[]): RouteChoice | null {
  const m = raw.match(/\{[\s\S]*\}/)
  if (!m) return null
  let j: { project?: unknown; thread?: unknown; confidence?: unknown }
  try {
    j = JSON.parse(m[0])
  } catch {
    return null
  }
  const project = projects.find((p) => p.id === j.project)
  if (!project) return null
  const thread = project.threads.find((t) => t.id === j.thread)
  const c = typeof j.confidence === "number" ? j.confidence : Number(j.confidence)
  return { projectId: project.id, threadId: thread?.id ?? null, confidence: Number.isFinite(c) ? Math.min(Math.max(c, 0), 1) : 0 }
}

/** Long descriptions and titles would blow up the prompt (30 projects x 8 threads), so they are cut. */
export const MAX_DESCRIPTION = 200
export const MAX_THREAD_TITLE = 80
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)

export function routePrompt(body: string, projects: RouteProject[]) {
  const list = projects
    .map(
      (p) =>
        `- id: ${p.id} · ${clip(p.name, 60)}${p.description ? ` — ${clip(p.description, MAX_DESCRIPTION)}` : ""}\n  open threads: ${p.threads.length ? p.threads.map((t) => `#${t.id} "${clip(t.title, MAX_THREAD_TITLE)}"`).join(", ") : "none"}`,
    )
    .join("\n")
  return `Projects:\n${list}\n\nNote:\n${body.slice(0, 4000)}`
}

/** Ask the model. Null on any failure or when it isn't sure of a project. Never throws. */
export async function chooseRoute(env: Env, body: string, projects: RouteProject[], doFetch: typeof fetch = fetch) {
  if (!env.OPENROUTER_API_KEY || !projects.length) return null
  try {
    const res = await doFetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.OPENROUTER_API_KEY}`, "Content-Type": "application/json", "X-Title": "Norte" },
      body: JSON.stringify({
        model: ROUTE_MODEL,
        max_tokens: 60,
        temperature: 0,
        messages: [
          { role: "system", content: ROUTE_PROMPT },
          { role: "user", content: routePrompt(body, projects) },
        ],
      }),
    })
    if (!res.ok) {
      console.warn(`routing failed (${res.status}): ${(await res.text()).slice(0, 200)}`)
      return null
    }
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] }
    return parseRoute(data.choices?.[0]?.message?.content ?? "", projects)
  } catch (e) {
    console.warn("routing failed:", e instanceof Error ? e.message : e)
    return null
  }
}

/** The "Inbox" thread, made the first time it's needed. A place for notes that aren't filed yet or couldn't be. */
export async function inboxThreadId(env: Env) {
  const find = () => env.DB.prepare(`SELECT id FROM feedback_threads WHERE person = ? AND is_inbox = 1 ORDER BY id LIMIT 1`).bind(PERSON).first<{ id: number }>()
  const row = await find()
  if (row) return row.id
  const t = now()
  // A unique index allows one Inbox per person: if two notes race, one insert is ignored and both use the other's thread.
  await env.DB.prepare(
    `INSERT OR IGNORE INTO feedback_threads (person, project_id, title, title_source, description, is_inbox, created_at, updated_at) VALUES (?, NULL, 'Inbox', 'manual', ?, 1, ?, ?)`,
  )
    .bind(PERSON, "Quick notes that aren't filed yet, or that Norte couldn't place. Move them to a project.", t, t)
    .run()
  return (await find())!.id
}

/**
 * Quick note: into the Inbox at once, marked pending until routed. Returns ids so the screen can follow it.
 * With a clientId a repeat (a retry after a lost response) returns the note already filed: `created` is false.
 */
export async function addQuickItem(env: Env, body: string, clientId?: string) {
  const cid = clientId?.trim().slice(0, 64) || null
  const existing = cid ? await env.DB.prepare(`SELECT id, thread_id FROM feedback_items WHERE client_id = ?`).bind(cid).first<{ id: number; thread_id: number }>() : null
  if (existing) return { itemId: existing.id, threadId: existing.thread_id, created: false }
  const threadId = await inboxThreadId(env)
  const itemId = await addItem(env, threadId, body, "me")
  try {
    await env.DB.prepare(`UPDATE feedback_items SET routing = 'pending', client_id = ? WHERE id = ?`).bind(cid, itemId).run()
  } catch (e) {
    // Two copies of the same request raced past the check: keep the first.
    const first = cid ? await env.DB.prepare(`SELECT id, thread_id FROM feedback_items WHERE client_id = ?`).bind(cid).first<{ id: number; thread_id: number }>() : null
    if (!first) throw e
    await env.DB.prepare(`DELETE FROM feedback_items WHERE id = ?`).bind(itemId).run()
    return { itemId: first.id, threadId: first.thread_id, created: false }
  }
  return { itemId, threadId, created: true }
}

async function loadProjects(env: Env): Promise<RouteProject[]> {
  const { results: ps } = await env.DB.prepare(`SELECT id, name, description FROM projects WHERE person = ? ORDER BY last_activity_at DESC LIMIT 30`)
    .bind(PERSON)
    .all<{ id: string; name: string; description: string | null }>()
  const { results: ts } = await env.DB.prepare(
    `SELECT id, project_id, title FROM feedback_threads WHERE person = ? AND status = 'open' AND is_inbox = 0 AND project_id IS NOT NULL ORDER BY updated_at DESC, id DESC`,
  )
    .bind(PERSON)
    .all<{ id: number; project_id: string; title: string }>()
  return ps.map((p) => ({ ...p, threads: ts.filter((t) => t.project_id === p.id).slice(0, 8).map((t) => ({ id: t.id, title: t.title })) }))
}

/** Move a note to a thread; with only a project, the project's latest open thread, or a new one if it has none. */
export async function moveItem(
  env: Env,
  itemId: number,
  to: { threadId: number } | { projectId: string },
  doFetch: typeof fetch = fetch,
  opts: { onlyIfPending?: boolean } = {},
) {
  const item = await env.DB.prepare(`SELECT body, thread_id, routing FROM feedback_items WHERE id = ?`).bind(itemId).first<{ body: string; thread_id: number; routing: string | null }>()
  if (!item) return null
  // The router only moves a note that's still waiting for it: a manual Move in the meantime wins. Check before making any thread.
  if (opts.onlyIfPending && item.routing !== "pending") return null
  let threadId: number
  let created = false
  if ("threadId" in to) {
    const th = await env.DB.prepare(`SELECT id FROM feedback_threads WHERE id = ? AND person = ?`).bind(to.threadId, PERSON).first<{ id: number }>()
    if (!th) return null
    threadId = th.id
  } else {
    const latest = await env.DB.prepare(
      `SELECT id FROM feedback_threads WHERE person = ? AND project_id = ? AND status = 'open' AND is_inbox = 0 ORDER BY updated_at DESC, id DESC LIMIT 1`,
    )
      .bind(PERSON, to.projectId)
      .first<{ id: number }>()
    if (latest) threadId = latest.id
    else {
      const proj = await env.DB.prepare(`SELECT id FROM projects WHERE id = ? AND person = ?`).bind(to.projectId, PERSON).first<{ id: string }>()
      if (!proj) return null
      // The project has no thread yet: start one, titled from the note.
      const title = (await generateTitle(env, { body: item.body }, doFetch)) ?? fallbackTitle(item.body)
      const t = now()
      // Only if the project still has no open thread: two moves racing don't make two (insert-or-select).
      const res = await env.DB.prepare(
        `INSERT INTO feedback_threads (person, project_id, title, title_source, created_at, updated_at)
         SELECT ?1, ?2, ?3, 'auto', ?4, ?4 WHERE NOT EXISTS (SELECT 1 FROM feedback_threads WHERE person = ?1 AND project_id = ?2 AND status = 'open' AND is_inbox = 0)`,
      )
        .bind(PERSON, proj.id, title, t)
        .run()
      if (res.meta.changes) {
        threadId = res.meta.last_row_id as number
        created = true
      } else {
        threadId = (await env.DB.prepare(`SELECT id FROM feedback_threads WHERE person = ? AND project_id = ? AND status = 'open' AND is_inbox = 0 ORDER BY updated_at DESC, id DESC LIMIT 1`).bind(PERSON, proj.id).first<{ id: number }>())!.id
      }
    }
  }
  const t = now()
  const moved = await env.DB.prepare(
    `UPDATE feedback_items SET thread_id = ?, routing = NULL, updated_at = ? WHERE id = ?${opts.onlyIfPending ? ` AND routing = 'pending'` : ""}`,
  )
    .bind(threadId, t, itemId)
    .run()
  if (!moved.meta.changes) {
    // Lost a race with a manual Move: don't leave the empty thread we just made.
    if (created) await env.DB.prepare(`DELETE FROM feedback_threads WHERE id = ?`).bind(threadId).run()
    return null
  }
  await env.DB.prepare(`UPDATE feedback_threads SET updated_at = ? WHERE id IN (?, ?)`).bind(t, threadId, item.thread_id).run()
  return threadId
}

/**
 * Background work for a quick note: ask the model where it goes, move it, then title it.
 * Whatever happens the note ends up somewhere visible: the project's thread, or it stays in the Inbox.
 */
export async function routeQuickItem(env: Env, itemId: number, doFetch: typeof fetch = fetch) {
  try {
    const item = await env.DB.prepare(`SELECT body, routing FROM feedback_items WHERE id = ?`).bind(itemId).first<{ body: string; routing: string | null }>()
    if (!item || item.routing !== "pending") return null
    const projects = await loadProjects(env)
    const choice = await chooseRoute(env, item.body, projects, doFetch)
    if (choice && choice.confidence >= MIN_CONFIDENCE) {
      const to = choice.threadId ? { threadId: choice.threadId } : { projectId: choice.projectId }
      if (await moveItem(env, itemId, to, doFetch, { onlyIfPending: true })) {
        await autoTitleItem(env, itemId, doFetch)
        return choice
      }
    }
  } catch (e) {
    console.warn("routing failed:", e instanceof Error ? e.message : e)
  }
  // Not placed: leave it in the Inbox.
  await env.DB.prepare(`UPDATE feedback_items SET routing = NULL WHERE id = ? AND routing = 'pending'`).bind(itemId).run().catch(() => {})
  await autoTitleItem(env, itemId, doFetch)
  return null
}

/** Where a note is now: the quick-send toast polls this until `pending` is false. */
export async function itemPlacement(env: Env, itemId: number) {
  const r = await env.DB.prepare(
    `SELECT i.id, i.thread_id, i.routing, i.created_at, t.title AS thread_title, t.is_inbox, t.project_id, p.name AS project_name
     FROM feedback_items i JOIN feedback_threads t ON t.id = i.thread_id LEFT JOIN projects p ON p.id = t.project_id WHERE i.id = ? AND t.person = ?`,
  )
    .bind(itemId, PERSON)
    .first<{ id: number; thread_id: number; routing: string | null; created_at: number; thread_title: string; is_inbox: number; project_id: string | null; project_name: string | null }>()
  if (!r) return null
  return {
    itemId: r.id,
    threadId: r.thread_id,
    threadTitle: r.thread_title,
    projectId: r.project_id,
    projectName: r.project_name,
    inbox: r.is_inbox === 1,
    pending: isPending(r.routing, r.created_at),
  }
}
