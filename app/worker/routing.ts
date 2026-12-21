import { cleanSourceTitle, normalizeSourceUrl } from "@shared/source"
import { ensureGeneralThread } from "./cards"
import { VISIBLE_PROJECTS, VISIBLE_THREADS } from "./access"
import { me, type Env } from "./env"
import { projectRef } from "./project-slug"
import { eventStmt } from "./events"
import { addItem } from "./feedback"
import { autoTitleItem } from "./titles"
import { isPending, now } from "./util"

/** Same cheap model as the titles. One place to change it if routing needs a better one. */
export const ROUTE_MODEL = "anthropic/claude-haiku-5.5"
/** Below this the model isn't sure: the note stays in the Inbox where the user can see it. */
export const MIN_CONFIDENCE = 0.6

export const ROUTE_PROMPT = `You file feedback notes for Norte, a phone app where the user leaves feedback for coding agents.
You get one note (often a voice note typed out, so it can ramble) and the user's projects, each with a description and its open feedback threads.
Pick the project the note is about. If one of that project's threads clearly fits the note, pick it too; otherwise leave the thread out and the note goes to the project's General thread.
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

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/**
 * The one project the note names, if it names exactly one ("this is for Cancha…"). Matches the project's name or
 * its id (slug) as a whole word, ignoring case and accents. Several different projects, or none: null, and the model decides.
 */
export function projectNamedIn(body: string, projects: RouteProject[]) {
  const text = plain(body)
  const hits = projects.filter((p) =>
    [p.name, p.id].some((n) => {
      const w = plain(n).trim()
      return w.length >= 3 && new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(w)}(?![\\p{L}\\p{N}])`, "u").test(text)
    }),
  )
  return hits.length === 1 ? hits[0] : null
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
        max_tokens: 100,
        temperature: 0,
        // See titles.ts: with thinking on, a small max_tokens leaves no answer. Routing is a lookup, not a puzzle.
        reasoning: { enabled: false },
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
    const data = (await res.json()) as { choices?: { message?: { content?: string | null }; finish_reason?: string }[] }
    const raw = data.choices?.[0]?.message?.content ?? ""
    const choice = parseRoute(raw, projects)
    // Never log the note or the model's text: only that it failed, and why.
    if (!choice) console.warn(`routing: no usable answer from the model (finish_reason ${data.choices?.[0]?.finish_reason ?? "unknown"}, ${raw ? "text did not name a known project" : "empty"})`)
    return choice
  } catch (e) {
    console.warn("routing failed:", e instanceof Error ? e.message : e)
    return null
  }
}

/** The "Inbox" thread, made the first time it's needed. A place for notes that aren't filed yet or couldn't be. */
export async function inboxThreadId(env: Env) {
  const find = () => env.DB.prepare(`SELECT id FROM feedback_threads WHERE person = ? AND is_inbox = 1 ORDER BY id LIMIT 1`).bind(me(env)).first<{ id: number }>()
  const row = await find()
  if (row) return row.id
  const t = now()
  // A unique index allows one Inbox per person: if two notes race, one insert is ignored and both use the other's thread.
  await env.DB.prepare(
    `INSERT OR IGNORE INTO feedback_threads (person, project_id, title, title_source, description, is_inbox, created_at, updated_at) VALUES (?, NULL, 'Inbox', 'manual', ?, 1, ?, ?)`,
  )
    .bind(me(env), "Quick notes that aren't filed yet, or that Norte couldn't place. Move them to a project.", t, t)
    .run()
  return (await find())!.id
}

/**
 * Quick note: into the Inbox at once, marked pending until routed. Returns ids so the screen can follow it.
 * With a clientId a repeat (a retry after a lost response) returns the note already filed: `created` is false.
 */
export async function addQuickItem(env: Env, body: string, clientId?: string, source: { url?: unknown; title?: unknown } = {}, attachments?: string[]) {
  const cid = clientId?.trim().slice(0, 64) || null
  // Client ids are random per device, but only ever match the person's own notes.
  const byClient = () =>
    cid
      ? env.DB.prepare(`SELECT id, thread_id FROM feedback_items WHERE client_id = ? AND thread_id IN ${VISIBLE_THREADS}`).bind(cid, me(env)).first<{ id: number; thread_id: number }>()
      : null
  const existing = await byClient()
  if (existing) return { itemId: existing.id, threadId: existing.thread_id, created: false }
  const threadId = await inboxThreadId(env)
  try {
    // Marked pending and keyed by clientId in the insert itself, so a duplicate fails before anything (or any event) is written.
    const itemId = await addItem(env, threadId, body, "me", undefined, { routing: "pending", clientId: cid, sourceUrl: normalizeSourceUrl(source.url), sourceTitle: cleanSourceTitle(source.title), attachments })
    return { itemId, threadId, created: true }
  } catch (e) {
    // Two copies of the same request raced past the check: keep the first.
    const first = await byClient()
    if (!first) throw e
    return { itemId: first.id, threadId: first.thread_id, created: false }
  }
}

async function loadProjects(env: Env): Promise<RouteProject[]> {
  const { results: ps } = await env.DB.prepare(`SELECT id, name, description FROM projects WHERE id IN ${VISIBLE_PROJECTS} ORDER BY last_activity_at DESC LIMIT 30`)
    .bind(me(env))
    .all<{ id: string; name: string; description: string | null }>()
  const { results: ts } = await env.DB.prepare(
    `SELECT id, project_id, title FROM feedback_threads WHERE project_id IN ${VISIBLE_PROJECTS} AND status = 'open' AND is_inbox = 0 AND is_general = 0 ORDER BY updated_at DESC, id DESC`,
  )
    .bind(me(env))
    .all<{ id: number; project_id: string; title: string }>()
  return ps.map((p) => ({ ...p, threads: ts.filter((t) => t.project_id === p.id).slice(0, 8).map((t) => ({ id: t.id, title: t.title })) }))
}

/** A member tried to move a note out of a project someone else owns. */
export class MoveRefusedError extends Error {
  constructor() {
    super("This note is in a project shared with you, so it can only move to another thread of the same project.")
  }
}

/**
 * Move a note to a thread; with only a project, to that project's General thread.
 * Returns null when the note or the place isn't found; throws MoveRefusedError for a move out of someone else's project.
 */
export async function moveItem(
  env: Env,
  itemId: number,
  to: { threadId: number } | { projectId: string },
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- kept so callers and tests keep their argument order
  _doFetch: typeof fetch = fetch,
  opts: { onlyIfPending?: boolean; byAgent?: boolean } = {},
) {
  // The router moves only pending notes; a move without that guard is the user's.
  const actor = opts.onlyIfPending ? "norte" : opts.byAgent ? "agent" : "me"
  const person = me(env)
  const item = await env.DB.prepare(
    `SELECT i.body, i.thread_id, i.routing, t.project_id, p.person AS owner FROM feedback_items i JOIN feedback_threads t ON t.id = i.thread_id
     LEFT JOIN projects p ON p.id = t.project_id WHERE i.id = ? AND i.thread_id IN ${VISIBLE_THREADS}`,
  )
    .bind(itemId, person)
    .first<{ body: string; thread_id: number; routing: string | null; project_id: string | null; owner: string | null }>()
  if (!item) return null
  // The router only moves a note that's still waiting for it: a manual Move in the meantime wins. Check before making any thread.
  if (opts.onlyIfPending && item.routing !== "pending") return null
  // A member of a shared project can move its notes between its threads, but not out of it (#88).
  const keepIn = item.project_id && item.owner !== person ? item.project_id : null
  let threadId: number
  if ("threadId" in to) {
    const th = await env.DB.prepare(`SELECT a.thread_id AS id, t.project_id FROM thread_access a JOIN feedback_threads t ON t.id = a.thread_id WHERE a.thread_id = ? AND a.person = ?`)
      .bind(to.threadId, person)
      .first<{ id: number; project_id: string | null }>()
    if (!th) return null
    if (keepIn && th.project_id !== keepIn) throw new MoveRefusedError()
    threadId = th.id
  } else {
    // A note for a project (no thread named) goes to its General thread.
    const proj = await env.DB.prepare(`SELECT id FROM projects WHERE id = ${projectRef()} AND id IN ${VISIBLE_PROJECTS}`).bind(to.projectId, person).first<{ id: string }>()
    if (!proj) return null
    if (keepIn && proj.id !== keepIn) throw new MoveRefusedError()
    threadId = await ensureGeneralThread(env, proj.id)
  }
  const t = now()
  const [moved] = await env.DB.batch([
    env.DB.prepare(`UPDATE feedback_items SET thread_id = ?, routing = NULL, updated_at = ? WHERE id = ?${opts.onlyIfPending ? ` AND routing = 'pending'` : ""}`).bind(threadId, t, itemId),
    eventStmt(env, "note.moved", itemId, { actor, at: t, ifChanged: true }),
    env.DB.prepare(`UPDATE feedback_threads SET updated_at = ? WHERE id IN (?, ?) AND changes() > 0`).bind(t, threadId, item.thread_id),
  ])
  if (!moved.meta.changes) return null // Lost a race with a manual Move.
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
    // Naming a project settles it, with no model needed. The model still looks at that project's threads, if it can.
    const named = projectNamedIn(item.body, projects)
    let choice = await chooseRoute(env, item.body, named ? [named] : projects, doFetch)
    if (named && !(choice && choice.confidence >= MIN_CONFIDENCE && choice.projectId === named.id)) choice = { projectId: named.id, threadId: null, confidence: 1 }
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
  console.warn("routing: note left in the Inbox")
  // Not placed: leave it in the Inbox.
  await env.DB.batch([
    env.DB.prepare(`UPDATE feedback_items SET routing = NULL WHERE id = ? AND routing = 'pending'`).bind(itemId),
    eventStmt(env, "note.filed", itemId, { actor: "norte", ifChanged: true }),
  ]).catch(() => {})
  await autoTitleItem(env, itemId, doFetch)
  return null
}

/** Leave a quick note in the Inbox without asking the model (over the daily allowance), so the toast stops waiting. */
export async function clearPendingRoute(env: Env, itemId: number) {
  await env.DB.batch([
    env.DB.prepare(`UPDATE feedback_items SET routing = NULL WHERE id = ? AND routing = 'pending'`).bind(itemId),
    eventStmt(env, "note.filed", itemId, { actor: "norte", ifChanged: true }),
  ])
}

/** Where a note is now: the quick-send toast polls this until `pending` is false. */
export async function itemPlacement(env: Env, itemId: number) {
  const r = await env.DB.prepare(
    `SELECT i.id, i.thread_id, i.routing, i.created_at, t.title AS thread_title, t.is_inbox, t.project_id, p.name AS project_name
     FROM feedback_items i JOIN feedback_threads t ON t.id = i.thread_id LEFT JOIN projects p ON p.id = t.project_id WHERE i.id = ? AND t.id IN ${VISIBLE_THREADS}`,
  )
    .bind(itemId, me(env))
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
