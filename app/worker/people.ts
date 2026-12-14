import type { Invite, Member, Person } from "@shared/model"
import { projectRole } from "./access"
import { OWNER_PERSON, me, type Env } from "./env"
import { now } from "./util"

/**
 * People, invites and shared projects (#88).
 * - The admin invites by email or GitHub login, and can remove someone (sessions, agent keys and app connections go with them).
 * - A project's owner shares it with people who have signed in; members see and answer its cards and notes.
 */

const list = (v?: string) =>
  (v ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)

/** Admins by the same rule as worker/admin.ts: the ADMINS emails, or else the oldest user. */
function adminRule(env: Env, oldest: string | null) {
  const admins = list(env.ADMINS)
  return (u: { userId: string; email: string }) => (admins.length ? admins.includes(u.email.toLowerCase()) : u.userId === oldest)
}

export async function listPeople(env: Env): Promise<Person[]> {
  const { results } = await env.DB.prepare(`SELECT user_id, person, name, email, image, created_at FROM persons ORDER BY created_at ASC, user_id ASC`).all<{
    user_id: string
    person: string
    name: string
    email: string
    image: string | null
    created_at: string | number
  }>()
  const isAdmin = adminRule(env, results[0]?.user_id ?? null)
  const self = me(env)
  const allowed = list(env.ALLOWED_EMAILS)
  const allowedGithub = list(env.ALLOWED_GITHUB)
  // GitHub logins on the allowlist that belong to someone here (the login is remembered at sign-in).
  const githubAllowed = new Set<string>()
  if (allowedGithub.length) {
    const { results: gh } = await env.DB.prepare(
      `SELECT a.userId AS user_id, g.login FROM account a JOIN github_logins g ON g.account_id = a.accountId WHERE a.providerId = 'github'`,
    ).all<{ user_id: string; login: string }>()
    for (const g of gh) if (allowedGithub.includes(g.login.toLowerCase())) githubAllowed.add(g.user_id)
  }
  return results.map((r) => ({
    userId: r.user_id,
    name: r.name,
    email: r.email,
    image: r.image ?? null,
    joinedAt: new Date(r.created_at).getTime() || 0,
    admin: isAdmin({ userId: r.user_id, email: r.email }),
    you: r.person === self,
    onAllowList: allowed.includes(r.email.toLowerCase()) || githubAllowed.has(r.user_id),
  }))
}

export async function listInvites(env: Env): Promise<Invite[]> {
  const { results } = await env.DB.prepare(`SELECT id, email, github, created_at, accepted_at FROM invites ORDER BY created_at DESC`).all<{
    id: number
    email: string | null
    github: string | null
    created_at: number
    accepted_at: number | null
  }>()
  return results.map((r) => ({ id: r.id, email: r.email, github: r.github, createdAt: r.created_at, acceptedAt: r.accepted_at }))
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const GITHUB = /^[a-z\d](?:[a-z\d-]{0,38})$/i

/** Check what the admin typed: an email, or a GitHub login (with or without @). */
export function parseInvite(body: unknown): { ok: true; email: string | null; github: string | null } | { ok: false; error: string } {
  const b = (body ?? {}) as { email?: unknown; github?: unknown }
  const email = typeof b.email === "string" ? b.email.trim().toLowerCase() : ""
  const github = typeof b.github === "string" ? b.github.trim().replace(/^@/, "").toLowerCase() : ""
  if (!!email === !!github) return { ok: false, error: "Send an email or a GitHub login." }
  if (email && (!EMAIL.test(email) || email.length > 254)) return { ok: false, error: "That doesn't look like an email address." }
  if (github && !GITHUB.test(github)) return { ok: false, error: "That doesn't look like a GitHub login." }
  return { ok: true, email: email || null, github: github || null }
}

/** Adds an invite. Inviting the same address or login twice keeps the first one. Returns it and whether it's new. */
export async function createInvite(env: Env, input: { email: string | null; github: string | null }) {
  const r = await env.DB.prepare(`INSERT OR IGNORE INTO invites (email, github, invited_by, created_at) VALUES (?, ?, ?, ?)`)
    .bind(input.email, input.github, me(env), now())
    .run()
  const row = await env.DB.prepare(`SELECT id FROM invites WHERE ${input.email ? "email = ?" : "github = ?"}`)
    .bind(input.email ?? input.github)
    .first<{ id: number }>()
  return { id: row!.id, created: (r.meta.changes ?? 0) > 0 }
}

/** Takes an invite back. Someone who already signed in stays until they're removed. */
export async function deleteInvite(env: Env, id: number) {
  const r = await env.DB.prepare(`DELETE FROM invites WHERE id = ?`).bind(id).run()
  return (r.meta.changes ?? 0) > 0
}

/** May this email sign in by magic link? The ALLOWED_EMAILS list, or an invite. */
export async function emailInvited(env: Env, email: string) {
  const e = email.trim().toLowerCase()
  if (list(env.ALLOWED_EMAILS).includes(e)) return true
  return !!(await env.DB.prepare(`SELECT 1 AS x FROM invites WHERE email = ?`).bind(e).first())
}

/**
 * May this GitHub login sign in? The ALLOWED_GITHUB list, or an invite. An invite is tied to GitHub's account id
 * the first time it's used: if the login is later renamed and someone else takes it, the invite doesn't let them in,
 * and removing the person takes the invite with them. The login is remembered so People can show who is still on
 * ALLOWED_GITHUB.
 */
export async function githubInvited(env: Env, login: string, accountId: string) {
  const l = login.trim().toLowerCase()
  const t = now()
  const remember = env.DB.prepare(`INSERT OR REPLACE INTO github_logins (account_id, login, seen_at) VALUES (?, ?, ?)`).bind(accountId, l, t)
  if (list(env.ALLOWED_GITHUB).includes(l)) {
    await remember.run()
    return true
  }
  const [r] = await env.DB.batch([
    env.DB.prepare(
      `UPDATE invites SET accepted_at = COALESCE(accepted_at, ?), account_id = COALESCE(account_id, ?) WHERE github = ? AND (account_id IS NULL OR account_id = ?)`,
    ).bind(t, accountId, l, accountId),
    remember,
  ])
  return (r.meta.changes ?? 0) > 0
}

/**
 * On a database with no users yet (a fresh install, local dev), the first person to sign up owns what dev mode
 * made as 'me'. Production got its owner from the migration. The unique index keeps it to one.
 */
export async function claimOwner(env: Env, userId: string) {
  await env.DB.prepare(
    `INSERT OR IGNORE INTO people (user_id, person, created_at) SELECT ?, 'me', ? WHERE NOT EXISTS (SELECT 1 FROM "user" WHERE id != ?)`,
  )
    .bind(userId, now(), userId)
    .run()
}

/** Marks an email invite as used once its person exists. */
export async function markEmailInviteUsed(env: Env, email: string) {
  await env.DB.prepare(`UPDATE invites SET accepted_at = ? WHERE email = ? AND accepted_at IS NULL`).bind(now(), email.trim().toLowerCase()).run()
}

/**
 * Removes someone: their invites, sessions, sign-in accounts, app connections, agent keys and devices, their
 * shares, then the user row. One batch, so it's all or nothing. Their projects, cards and notes stay in the
 * database, unseen (nothing is deleted); the admin can't be removed, and nor can you remove yourself.
 */
export async function removePerson(env: Env, userId: string): Promise<{ ok: true; stillAllowed: boolean } | { ok: false; status: 400 | 404; error: string }> {
  const people = await listPeople(env)
  const p = people.find((x) => x.userId === userId)
  if (!p) return { ok: false, status: 404, error: "Not found" }
  if (p.you) return { ok: false, status: 400, error: "You can't remove yourself." }
  if (p.admin) return { ok: false, status: 400, error: "An admin can't be removed here. Take them off ADMINS first." }
  const person = (await env.DB.prepare(`SELECT person FROM persons WHERE user_id = ?`).bind(userId).first<{ person: string }>())!.person
  // The original owner holds every row from before #88 (and agents still write for them as Miguel).
  if (person === OWNER_PERSON) return { ok: false, status: 400, error: "The original owner can't be removed." }
  if (person === me(env)) return { ok: false, status: 400, error: "You can't remove yourself." }
  const t = now()
  await env.DB.batch([
    env.DB.prepare(
      `DELETE FROM invites WHERE email = ? OR account_id IN (SELECT accountId FROM account WHERE userId = ? AND providerId = 'github')`,
    ).bind(p.email.toLowerCase(), userId),
    env.DB.prepare(`UPDATE tokens SET revoked_at = ? WHERE person = ? AND revoked_at IS NULL`).bind(t, person),
    env.DB.prepare(`DELETE FROM push_subscriptions WHERE person = ?`).bind(person),
    // Their settings go too, so the scheduler stops working through them.
    env.DB.prepare(`DELETE FROM settings WHERE person = ?`).bind(person),
    env.DB.prepare(`DELETE FROM card_notified WHERE person = ?`).bind(person),
    env.DB.prepare(`DELETE FROM github_logins WHERE account_id IN (SELECT accountId FROM account WHERE userId = ? AND providerId = 'github')`).bind(userId),
    env.DB.prepare(`DELETE FROM project_members WHERE person = ?`).bind(person),
    env.DB.prepare(`DELETE FROM oauthAccessToken WHERE userId = ?`).bind(userId),
    env.DB.prepare(`DELETE FROM oauthRefreshToken WHERE userId = ?`).bind(userId),
    env.DB.prepare(`DELETE FROM oauthConsent WHERE userId = ?`).bind(userId),
    env.DB.prepare(`DELETE FROM "session" WHERE userId = ?`).bind(userId),
    env.DB.prepare(`DELETE FROM account WHERE userId = ?`).bind(userId),
    env.DB.prepare(`DELETE FROM "user" WHERE id = ?`).bind(userId),
  ])
  return { ok: true, stillAllowed: p.onAllowList }
}

// ---------- shared projects ----------

/** The owner and members of a project the person can see, owner first. Null when they can't see it. */
export async function listMembers(env: Env, projectId: string): Promise<Member[] | null> {
  if (!(await projectRole(env, projectId))) return null
  const { results } = await env.DB.prepare(
    `SELECT a.person, a.role, ps.name, ps.email, ps.image FROM project_access a LEFT JOIN persons ps ON ps.person = a.person
      WHERE a.project_id = ? ORDER BY a.role = 'owner' DESC, ps.name`,
  )
    .bind(projectId)
    .all<{ person: string; role: "owner" | "member"; name: string | null; email: string | null; image: string | null }>()
  const self = me(env)
  return results.map((r) => ({ person: r.person, role: r.role, name: r.name ?? "Removed person", email: r.email, image: r.image ?? null, you: r.person === self }))
}

/** The owner shares a project with someone who has signed in, by their email. */
export async function shareProject(env: Env, projectId: string, email: string): Promise<{ ok: true } | { ok: false; status: 400 | 403 | 404; error: string }> {
  const role = await projectRole(env, projectId)
  if (!role) return { ok: false, status: 404, error: "Not found" }
  if (role !== "owner") return { ok: false, status: 403, error: "Only the project's owner can share it." }
  const target = await env.DB.prepare(`SELECT person FROM persons WHERE lower(email) = ?`).bind(email.trim().toLowerCase()).first<{ person: string }>()
  if (!target) return { ok: false, status: 404, error: "No one with that email has signed in to Norte yet. Invite them first." }
  if (target.person === me(env)) return { ok: false, status: 400, error: "That's you: you own this project." }
  await env.DB.prepare(`INSERT OR IGNORE INTO project_members (project_id, person, added_by, created_at) VALUES (?, ?, ?, ?)`)
    .bind(projectId, target.person, me(env), now())
    .run()
  return { ok: true }
}

/** The owner takes someone off a project, or a member leaves it. */
export async function unshareProject(env: Env, projectId: string, person: string): Promise<{ ok: true } | { ok: false; status: 403 | 404; error: string }> {
  const role = await projectRole(env, projectId)
  if (!role) return { ok: false, status: 404, error: "Not found" }
  if (role !== "owner" && person !== me(env)) return { ok: false, status: 403, error: "Only the project's owner can do that." }
  const r = await env.DB.prepare(`DELETE FROM project_members WHERE project_id = ? AND person = ?`).bind(projectId, person).run()
  return (r.meta.changes ?? 0) > 0 ? { ok: true } : { ok: false, status: 404, error: "Not found" }
}
