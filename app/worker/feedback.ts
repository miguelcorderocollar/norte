import { attachToInsertedTarget, loadAttachments } from "./attachments"
import { isNoteTag, type FeedbackComment, type FeedbackItem, type FeedbackStatus, type FeedbackThread, type NoteTag } from "@shared/model"
import { linkIdentity, mergeLinks, readLinks, type Link } from "@shared/links"
import { upsertProject } from "./cards"
import { VISIBLE_ITEMS, VISIBLE_THREADS } from "./access"
import { me, type Env } from "./env"
import { projectRef } from "./project-slug"
import { eventStmt, type Actor, type EventOpts } from "./events"
import { loadRelations } from "./relations"
import { fallbackTitle } from "./titles"
import { isPending, now, parseJson, PENDING_MS } from "./util"

type Row = Record<string, unknown>

/**
 * A quick note that is still being routed sits in the Inbox in the database, but nothing lists it there:
 * it shows up once, in the thread it is filed to (or in the Inbox if routing finds no place, or was lost).
 */
const notFiling = () => `NOT (i.routing IS 'pending' AND i.created_at > ${Math.floor(now()) - PENDING_MS})`

const threadSelect = () => `SELECT t.*, p.name AS project_name,
  (SELECT COUNT(*) FROM feedback_items i WHERE i.deleted_at IS NULL AND i.thread_id = t.id AND ${notFiling()}) AS item_count,
  (SELECT COUNT(*) FROM feedback_items i WHERE i.deleted_at IS NULL AND i.thread_id = t.id AND i.status IN ('addressed', 'wont_do')) AS done_count,
  (SELECT COUNT(*) FROM feedback_items i WHERE i.deleted_at IS NULL AND i.thread_id = t.id AND i.status = 'in_progress') AS in_progress_count,
  (SELECT COUNT(*) FROM feedback_items i WHERE i.deleted_at IS NULL AND i.thread_id = t.id AND i.status = 'addressed' AND i.updated_at > ${Math.floor(now()) - 7 * 24 * 3600 * 1000}) AS addressed_week_count,
  (SELECT COUNT(*) FROM feedback_items i WHERE i.deleted_at IS NULL AND i.thread_id = t.id AND i.author = 'me' AND i.seen_by_agent_at IS NULL AND ${notFiling()})
    + (SELECT COUNT(*) FROM feedback_comments m JOIN feedback_items i ON i.id = m.item_id WHERE i.deleted_at IS NULL AND i.thread_id = t.id AND m.author = 'me' AND m.seen_by_agent_at IS NULL) AS unseen_by_agent,
  (SELECT COUNT(*) FROM feedback_items i WHERE i.deleted_at IS NULL AND i.thread_id = t.id AND i.author = 'agent' AND i.seen_by_me_at IS NULL)
    + (SELECT COUNT(*) FROM feedback_comments m JOIN feedback_items i ON i.id = m.item_id WHERE i.deleted_at IS NULL AND i.thread_id = t.id AND m.author = 'agent' AND m.seen_by_me_at IS NULL) AS unseen_by_me
  FROM feedback_threads t LEFT JOIN projects p ON p.id = t.project_id`

function rowToThread(r: Row): FeedbackThread {
  return {
    id: r.id as number,
    projectId: (r.project_id as string) ?? null,
    projectName: (r.project_name as string) ?? null,
    title: r.title as string,
    description: (r.description as string) ?? null,
    status: r.status as FeedbackThread["status"],
    isInbox: r.is_inbox === 1,
    isGeneral: r.is_general === 1,
    createdAt: r.created_at as number,
    updatedAt: r.updated_at as number,
    itemCount: (r.item_count as number) ?? 0,
    doneCount: (r.done_count as number) ?? 0,
    inProgressCount: (r.in_progress_count as number) ?? 0,
    addressedWeekCount: (r.addressed_week_count as number) ?? 0,
    unseenByAgent: (r.unseen_by_agent as number) ?? 0,
    unseenByMe: (r.unseen_by_me as number) ?? 0,
  }
}

export async function listThreads(env: Env, opts: { projectId?: string; status?: string } = {}) {
  const where = [`t.id IN ${VISIBLE_THREADS}`]
  const binds: unknown[] = [me(env)]
  if (opts.projectId) {
    where.push(`t.project_id = ${projectRef()}`)
    binds.push(opts.projectId)
  }
  if (opts.status) {
    where.push(`t.status = ?`)
    binds.push(opts.status)
  }
  const { results } = await env.DB.prepare(`${threadSelect()} WHERE ${where.join(" AND ")} ORDER BY t.status = 'closed', t.is_inbox DESC, t.is_general DESC, t.updated_at DESC`)
    .bind(...binds)
    .all()
  return results.map(rowToThread)
}

export async function getThread(env: Env, id: number) {
  const r = await env.DB.prepare(`${threadSelect()} WHERE t.id = ? AND t.id IN ${VISIBLE_THREADS}`).bind(id, me(env)).first()
  if (!r) return null
  const thread = rowToThread(r)
  const { results: items } = await env.DB.prepare(`SELECT i.* FROM feedback_items i WHERE i.thread_id = ? AND i.deleted_at IS NULL AND ${notFiling()} ORDER BY i.created_at, i.id`)
    .bind(id)
    .all()
  const { results: comments } = await env.DB.prepare(
    `SELECT m.* FROM feedback_comments m JOIN feedback_items i ON i.id = m.item_id WHERE i.thread_id = ? AND i.deleted_at IS NULL ORDER BY m.created_at, m.id`,
  )
    .bind(id)
    .all()
  const [rels, files] = await Promise.all([
    loadRelations(env, "feedback", items.map((i) => i.id as number)),
    loadAttachments(env, [
      { type: "feedback_item", ids: items.map((i) => i.id as number) },
      { type: "feedback_comment", ids: comments.map((m) => m.id as number) },
    ]),
  ])
  const byItem = new Map<number, FeedbackComment[]>()
  for (const m of comments) {
    const c: FeedbackComment = {
      id: m.id as number,
      itemId: m.item_id as number,
      author: m.author as "me" | "agent",
      authorName: (m.author_name as string) ?? null,
      body: m.body as string,
      seenByAgentAt: (m.seen_by_agent_at as number) ?? null,
      seenByMeAt: (m.seen_by_me_at as number) ?? null,
      createdAt: m.created_at as number,
      attachments: files.get(`feedback_comment:${m.id}`) ?? [],
    }
    byItem.set(c.itemId, [...(byItem.get(c.itemId) ?? []), c])
  }
  const list: FeedbackItem[] = items.map((i) => ({
    id: i.id as number,
    threadId: i.thread_id as number,
    author: i.author as "me" | "agent",
    authorName: (i.author_name as string) ?? null,
    body: i.body as string,
    title: (i.title as string) || fallbackTitle(i.body as string),
    titleSource: ((i.title_source as string) ?? "fallback") as FeedbackItem["titleSource"],
    tag: isNoteTag(i.tag) ? i.tag : null,
    tagSource: isNoteTag(i.tag) ? ((i.tag_source as string) === "manual" ? "manual" : "auto") : null,
    status: i.status as FeedbackStatus,
    filing: isPending((i.routing as string) ?? null, i.created_at as number),
    seenByAgentAt: (i.seen_by_agent_at as number) ?? null,
    seenByMeAt: (i.seen_by_me_at as number) ?? null,
    createdAt: i.created_at as number,
    updatedAt: i.updated_at as number,
    comments: byItem.get(i.id as number) ?? [],
    links: readLinks(parseJson<unknown>(i.links, [])),
    relations: rels.get(i.id as number) ?? [],
    attachments: files.get(`feedback_item:${i.id}`) ?? [],
    statusNote: (i.status_note as string) ?? null,
    statusNoteAt: (i.status_note_at as number) ?? null,
    sourceUrl: (i.source_url as string) ?? null,
    sourceTitle: (i.source_title as string) ?? null,
  }))
  return { thread, items: list }
}

export async function createThread(
  env: Env,
  input: { title?: string; description?: string; project?: string },
) {
  const t = now()
  const projectId = input.project ? (await upsertProject(env, { project: input.project })).id : null
  const typed = input.title?.trim() ?? ""
  const description = input.description?.trim() || null
  const [res] = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO feedback_threads (person, project_id, title, title_source, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).bind(me(env), projectId, typed || fallbackTitle(description ?? ""), typed ? "manual" : "fallback", description, t, t),
    eventStmt(env, "thread.created", "last", { actor: "me", project: projectId, at: t }),
  ])
  return (await getThread(env, res.meta.last_row_id as number))!
}

export async function updateThread(env: Env, id: number, patch: { title?: string; description?: string; status?: "open" | "closed" }) {
  const cur = await getThread(env, id)
  if (!cur) return null
  // General stays open: it's where a project's notes land.
  if (cur.thread.isGeneral && patch.status === "closed") patch = { ...patch, status: undefined }
  const renamed = patch.title !== undefined && patch.title.trim() !== "" && patch.title !== cur.thread.title
  const t = now()
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE feedback_threads SET title = ?, title_source = CASE WHEN ? THEN 'manual' ELSE title_source END, description = ?, status = ?, updated_at = ? WHERE id = ?`,
    ).bind(renamed ? patch.title!.trim() : cur.thread.title, renamed ? 1 : 0, patch.description ?? cur.thread.description, patch.status ?? cur.thread.status, t, id),
    eventStmt(env, "thread.updated", id, { actor: "me", project: cur.thread.projectId, at: t }),
  ])
  return getThread(env, id)
}

const touchThreadStmt = (env: Env, id: number, t = now()) => env.DB.prepare(`UPDATE feedback_threads SET updated_at = ? WHERE id = ?`).bind(t, id)

/**
 * Add a note to a thread, with its event and the thread touch in one batch.
 * `routing` and `clientId` are for quick notes: a repeated clientId fails the insert (unique index), so nothing is written.
 */
export async function addItem(
  env: Env,
  threadId: number,
  body: string,
  author: "me" | "agent",
  authorName?: string,
  quick: { routing?: "pending"; clientId?: string | null; sourceUrl?: string | null; sourceTitle?: string | null; attachments?: string[] } = {},
) {
  const t = now()
  const [res] = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO feedback_items (thread_id, author, author_name, body, title, title_source, status, seen_by_agent_at, seen_by_me_at, routing, client_id, source_url, source_title, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'fallback', 'new', ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      threadId,
      author,
      authorName ?? null,
      body.trim(),
      fallbackTitle(body),
      author === "agent" ? t : null,
      author === "me" ? t : null,
      quick.routing ?? null,
      quick.clientId ?? null,
      quick.sourceUrl ?? null,
      quick.sourceTitle ?? null,
      t,
      t,
    ),
    ...attachToInsertedTarget(env, quick.attachments ?? [], "feedback_item"),
    eventStmt(env, "note.added", "last", { actor: author, at: t }),
    touchThreadStmt(env, threadId, t),
  ])
  return res.meta.last_row_id as number
}

/** Add one link to a feedback item without touching its text or status. Returns the link as stored (merged), or null if the item doesn't exist. */
export async function addItemLink(env: Env, itemId: number, link: Link) {
  const row = await env.DB.prepare(`SELECT links, thread_id FROM feedback_items WHERE id = ? AND deleted_at IS NULL AND thread_id IN ${VISIBLE_THREADS}`)
    .bind(itemId, me(env))
    .first<{ links: string; thread_id: number }>()
  if (!row) return null
  const links = mergeLinks(readLinks(parseJson<unknown>(row.links, [])), [link])
  const t = now()
  await env.DB.batch([
    env.DB.prepare(`UPDATE feedback_items SET links = ?, updated_at = ? WHERE id = ?`).bind(JSON.stringify(links), t, itemId),
    eventStmt(env, "note.linked", itemId, { actor: "agent", at: t }),
    touchThreadStmt(env, row.thread_id, t),
  ])
  return links.find((x) => linkIdentity(x) === linkIdentity(link)) ?? link
}

/**
 * Set the status (and optionally a link) of several items cheaply: one read for all of them, one atomic
 * batch per item, one thread touch per thread. A throw on one item is reported for that item only.
 */
export async function setItemStatuses(
  env: Env,
  items: { id: number; status: FeedbackStatus; note?: string; link?: Link | null }[],
) {
  const ids = [...new Set(items.map((i) => i.id))]
  const { results } = await env.DB.prepare(
    `SELECT id, links, thread_id FROM feedback_items WHERE deleted_at IS NULL AND id IN (${ids.map(() => "?").join(",")}) AND thread_id IN ${VISIBLE_THREADS}`,
  )
    .bind(...ids, me(env))
    .all<{ id: number; links: string; thread_id: number }>()
  const rows = new Map(results.map((r) => [r.id, { links: readLinks(parseJson<unknown>(r.links, [])), threadId: r.thread_id }]))
  const out: { id: number; ok: boolean; error?: string; link?: Link }[] = []
  const threads = new Set<number>()
  for (const it of items) {
    const row = rows.get(it.id)
    if (!row) {
      out.push({ id: it.id, ok: false, error: "not found" })
      continue
    }
    const t = now()
    const note = it.note?.trim() || null
    try {
      const stmts = [
        env.DB.prepare(`UPDATE feedback_items SET status = ?, status_note = ?, status_note_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL`).bind(it.status, note, note ? t : null, t, it.id),
        // Right after the status update: logged only if it applied (a note deleted since the read gets none).
        eventStmt(env, "note.status", it.id, { actor: "agent", at: t, ifChanged: true }),
      ]
      let stored: Link | undefined
      let links = row.links
      if (it.link) {
        links = mergeLinks(row.links, [it.link])
        stored = links.find((x) => linkIdentity(x) === linkIdentity(it.link!)) ?? it.link
        stmts.push(env.DB.prepare(`UPDATE feedback_items SET links = ?, updated_at = ? WHERE id = ?`).bind(JSON.stringify(links), t, it.id))
      }
      await env.DB.batch(stmts)
      row.links = links
      threads.add(row.threadId)
      out.push({ id: it.id, ok: true, link: stored })
    } catch (e) {
      out.push({ id: it.id, ok: false, error: e instanceof Error ? e.message : String(e) })
    }
  }
  if (threads.size) await env.DB.batch([...threads].map((id) => env.DB.prepare(`UPDATE feedback_threads SET updated_at = ? WHERE id = ?`).bind(now(), id)))
  return out
}

/** New text: a title the user typed stays; any other title goes back to the fallback until the model retitles it. */
export async function editItem(env: Env, itemId: number, body: string) {
  const t = now()
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE feedback_items SET body = ?, seen_by_agent_at = NULL, updated_at = ?,
         title = CASE WHEN title_source = 'manual' THEN title ELSE ? END,
         title_source = coalesce(CASE WHEN title_source = 'manual' THEN 'manual' END, 'fallback')
       WHERE id = ? AND author = 'me' AND thread_id IN ${VISIBLE_THREADS}`,
    ).bind(body.trim(), t, fallbackTitle(body), itemId, me(env)),
    eventStmt(env, "note.edited", itemId, { actor: "me", at: t, ifChanged: true }),
  ])
}

/** The user sets a title by hand and it sticks. An empty title hands it back to the model. Returns true if the model should retitle. */
export async function setItemTitle(env: Env, itemId: number, title: string) {
  const t = title.trim()
  if (t) {
    await env.DB.batch([
      env.DB.prepare(`UPDATE feedback_items SET title = ?, title_source = 'manual' WHERE id = ? AND thread_id IN ${VISIBLE_THREADS}`).bind(t.slice(0, 120), itemId, me(env)),
      eventStmt(env, "note.titled", itemId, { actor: "me", ifChanged: true }),
    ])
    return false
  }
  const row = await env.DB.prepare(`SELECT body FROM feedback_items WHERE id = ? AND thread_id IN ${VISIBLE_THREADS}`).bind(itemId, me(env)).first<{ body: string }>()
  if (!row) return false
  await env.DB.batch([
    env.DB.prepare(`UPDATE feedback_items SET title = ?, title_source = 'fallback' WHERE id = ?`).bind(fallbackTitle(row.body), itemId),
    eventStmt(env, "note.titled", itemId, { actor: "me", ifChanged: true }),
  ])
  return true
}

/** Adds a comment. False when the note doesn't exist or was deleted, so nothing lands on a note the user removed. */
/** Adds a comment and returns its id, or null when the note isn't there (or isn't the person's to see). */
export async function addComment(env: Env, itemId: number, body: string, author: "me" | "agent", authorName?: string): Promise<number | null> {
  const t = now()
  const item = await env.DB.prepare(`SELECT thread_id FROM feedback_items WHERE id = ? AND deleted_at IS NULL AND thread_id IN ${VISIBLE_THREADS}`)
    .bind(itemId, me(env))
    .first<{ thread_id: number }>()
  if (!item) return null
  const [res] = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO feedback_comments (item_id, author, author_name, body, seen_by_agent_at, seen_by_me_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).bind(itemId, author, authorName ?? null, body.trim(), author === "agent" ? t : null, author === "me" ? t : null, t),
    env.DB.prepare(`UPDATE feedback_items SET updated_at = ? WHERE id = ?`).bind(t, itemId),
    touchThreadStmt(env, item.thread_id, t),
    eventStmt(env, "note.commented", itemId, { actor: author, at: t }),
  ])
  return res.meta.last_row_id as number
}

/**
 * Agent changes an item's status. The note is kept on the item as one muted line, not posted as a comment (#77).
 * A status change without a note clears the old note, so a stale one never sits next to a new status.
 */
export async function setItemStatus(env: Env, itemId: number, status: FeedbackStatus, by: "me" | "agent", note?: string) {
  const t = now()
  const text = note?.trim() || null
  if (by === "agent") {
    const [res] = await env.DB.batch([
      env.DB.prepare(`UPDATE feedback_items SET status = ?, status_note = ?, status_note_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL AND thread_id IN ${VISIBLE_THREADS}`).bind(
        status,
        text,
        text ? t : null,
        t,
        itemId,
        me(env),
      ),
      eventStmt(env, "note.status", itemId, { actor: "agent", at: t, ifChanged: true }),
    ])
    return res.meta.changes > 0
  }
  // The user's note goes on as a comment, in the same batch. Each statement after the update runs only if the
  // one before it wrote a row, so a deleted note gets neither. One event: the status change. As before #153,
  // only a comment moves the thread up the list; a bare status change doesn't.
  const stmts = [
    env.DB.prepare(`UPDATE feedback_items SET status = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL AND thread_id IN ${VISIBLE_THREADS}`).bind(status, t, itemId, me(env)),
    eventStmt(env, "note.status", itemId, { actor: "me", at: t, ifChanged: true }),
  ]
  if (text) {
    stmts.push(
      env.DB.prepare(`INSERT INTO feedback_comments (item_id, author, author_name, body, seen_by_agent_at, seen_by_me_at, created_at) SELECT ?, 'me', NULL, ?, NULL, ?, ? WHERE changes() > 0`).bind(itemId, text, t, t),
      env.DB.prepare(`UPDATE feedback_threads SET updated_at = ? WHERE id = (SELECT thread_id FROM feedback_items WHERE id = ?) AND changes() > 0`).bind(t, itemId),
    )
  }
  const [res] = await env.DB.batch(stmts)
  return res.meta.changes > 0
}

/**
 * Mark the other side's items and comments in a thread as seen, with one `thread.seen` event if anything changed.
 * `seenCol`/`author` pick the side: the agent marks the user's (`me`) notes, the user marks the agents'.
 */
async function markSeen(env: Env, threadId: number, by: Actor, itemIds?: number[]) {
  const t = now()
  const col = by === "me" ? "seen_by_me_at" : "seen_by_agent_at"
  const author = by === "me" ? "agent" : "me"
  const ids = itemIds ?? []
  const filter = ids.length ? `AND id IN (${ids.map(() => "?").join(",")})` : ""
  const itemFilter = ids.length ? `AND item_id IN (${ids.map(() => "?").join(",")})` : ""
  // Only the agent's read moves the user's items from "new" to "seen".
  const status = by === "me" ? "" : `, status = CASE WHEN status = 'new' THEN 'seen' ELSE status END`
  const seen = (when?: EventOpts["when"]) => eventStmt(env, "thread.seen", threadId, { actor: by, at: t, ifChanged: true, when })
  await env.DB.batch([
    // A note still being filed is hidden from reads, so a read mustn't mark it seen either: it would land in its thread already seen.
    env.DB.prepare(`UPDATE feedback_items SET ${col} = ?${status} WHERE thread_id = ? AND author = ? AND ${col} IS NULL ${filter} AND NOT (routing IS 'pending' AND created_at > ?)`).bind(t, threadId, author, ...ids, Math.floor(now()) - PENDING_MS),
    // Logged if the items update marked any...
    seen(),
    env.DB.prepare(
      `UPDATE feedback_comments SET ${col} = ? WHERE author = ? AND ${col} IS NULL AND item_id IN (SELECT id FROM feedback_items WHERE thread_id = ?) ${itemFilter}`,
    ).bind(t, author, threadId, ...ids),
    // ...or else if the comments update did: not twice. The last insert is the event above when there was one.
    seen({ sql: `NOT EXISTS (SELECT 1 FROM events WHERE id = last_insert_rowid() AND kind = 'thread.seen' AND subject_id = ? AND at = ?)`, binds: [threadId, t] }),
  ])
}

/** Agent marks the user's items and comments as seen. Items move from "new" to "seen". */
export async function markSeenByAgent(env: Env, threadId: number, itemIds?: number[]) {
  return markSeen(env, threadId, "agent", itemIds)
}

export async function markSeenByMe(env: Env, threadId: number) {
  return markSeen(env, threadId, "me")
}

export async function feedbackPendingForAgent(env: Env, projectId?: string) {
  const threads = await listThreads(env, { projectId, status: "open" })
  return threads.filter((t) => t.unseenByAgent > 0)
}

/**
 * Delete a note from the app (soft: it keeps its row, comments and links, hidden everywhere, so Undo can bring it back).
 * Scoped to the user's threads. Only the app calls this; there is no MCP tool.
 */
export async function deleteItem(env: Env, itemId: number) {
  return setDeleted(env, itemId, true)
}

export async function restoreItem(env: Env, itemId: number) {
  return setDeleted(env, itemId, false)
}

async function setDeleted(env: Env, itemId: number, deleted: boolean) {
  const item = await env.DB.prepare(`SELECT i.thread_id FROM feedback_items i WHERE i.id = ? AND i.thread_id IN ${VISIBLE_THREADS}`)
    .bind(itemId, me(env))
    .first<{ thread_id: number }>()
  if (!item) return false
  const t = now()
  await env.DB.batch([
    env.DB.prepare(`UPDATE feedback_items SET deleted_at = ? WHERE id = ?`).bind(deleted ? t : null, itemId),
    eventStmt(env, deleted ? "note.deleted" : "note.restored", itemId, { actor: "me", at: t }),
    ...(deleted ? [] : [touchThreadStmt(env, item.thread_id, t)]),
  ])
  return true
}

/** The user sets or clears a note's tag. Either way it is "manual": the model never overwrites it (a clear stays cleared). */
export async function setItemTag(env: Env, itemId: number, tag: NoteTag | null, actor: "me" | "agent" = "me") {
  const [res] = await env.DB.batch([
    env.DB.prepare(`UPDATE feedback_items SET tag = ?, tag_source = 'manual' WHERE id = ? AND deleted_at IS NULL AND id IN ${VISIBLE_ITEMS}`).bind(tag, itemId, me(env)),
    eventStmt(env, "note.tagged", itemId, { actor, ifChanged: true }),
  ])
  return res.meta.changes > 0
}
