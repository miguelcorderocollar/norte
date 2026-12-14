import { me, type Env } from "./env"

/**
 * Who may see what (#88). A project is visible to its owner (`projects.person`) and its members
 * (`project_members`); its cards, notes threads, notes and events go with it. Threads outside a project
 * (the Inbox) belong to their `person`. The views live in migrations/0029_users_roles.sql.
 *
 * Each fragment takes exactly one bound value: the person (`me(env)`).
 */

/** Project ids the person can see. */
export const VISIBLE_PROJECTS = `(SELECT project_id FROM project_access WHERE person = ?)`

/** Thread ids the person can see. */
export const VISIBLE_THREADS = `(SELECT thread_id FROM thread_access WHERE person = ?)`

/** Note (feedback item) ids the person can see. */
export const VISIBLE_ITEMS = `(SELECT id FROM feedback_items WHERE thread_id IN ${VISIBLE_THREADS})`

/** The person's role on a project: owner, member, or null when they can't see it. */
export async function projectRole(env: Env, projectId: string): Promise<"owner" | "member" | null> {
  const r = await env.DB.prepare(`SELECT role FROM project_access WHERE project_id = ? AND person = ? ORDER BY role = 'owner' DESC LIMIT 1`)
    .bind(projectId, me(env))
    .first<{ role: "owner" | "member" }>()
  return r?.role ?? null
}

export async function canSeeCard(env: Env, cardId: number) {
  return !!(await env.DB.prepare(`SELECT 1 AS x FROM cards WHERE id = ? AND project_id IN ${VISIBLE_PROJECTS}`).bind(cardId, me(env)).first())
}

export async function canSeeThread(env: Env, threadId: number) {
  return !!(await env.DB.prepare(`SELECT 1 AS x FROM thread_access WHERE thread_id = ? AND person = ?`).bind(threadId, me(env)).first())
}

/** A note the person can see (deleted ones too: restoring needs them). */
export async function canSeeItem(env: Env, itemId: number) {
  return !!(await env.DB.prepare(`SELECT 1 AS x FROM feedback_items WHERE id = ? AND thread_id IN ${VISIBLE_THREADS}`).bind(itemId, me(env)).first())
}

/** The person key for a user: 'me' for the legacy owner, else the user id. */
export async function personOfUser(env: Env, userId: string): Promise<string> {
  const r = await env.DB.prepare(`SELECT person FROM people WHERE user_id = ?`).bind(userId).first<{ person: string }>()
  return r?.person ?? userId
}
