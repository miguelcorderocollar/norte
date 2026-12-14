import { DEFAULT_SETTINGS } from "@shared/model"
import { DEFAULT_VOICE_MODEL } from "@shared/voice"
import { isDev, OWNER_PERSON, type Env } from "./env"
import type { SignedIn } from "./session"

const list = (v?: string) =>
  (v ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)

/**
 * Who is Norte's admin (#167). Admins can pick the Full call model; everyone else on the allow-list can't.
 * - `ADMINS` (a secret, comma-separated emails): the signed-in person's email must be on it.
 * - Unset: the owner, the first person who ever signed in (the oldest `user` row). That's whoever set Norte up,
 *   and someone added to the allow-list later never becomes admin by accident.
 * GitHub logins aren't accepted: Better Auth stores GitHub's numeric id and display name, not the login.
 * Local dev without a session is admin, like the rest of dev mode.
 */
export async function isAdmin(env: Env, session: Pick<SignedIn, "user"> | null): Promise<boolean> {
  if (!session) return isDev(env)
  const admins = list(env.ADMINS)
  if (admins.length) return admins.includes(session.user.email.toLowerCase())
  const owner = await env.DB.prepare(`SELECT id FROM "user" ORDER BY "createdAt" ASC, id ASC LIMIT 1`).first<{ id: string }>()
  return owner?.id === session.user.id
}

/**
 * Why a settings change is the admin's to make, or null. Calls spend the admin's OpenAI key (#88): only they pick
 * the Full model (#167) or a daily limit above the default.
 */
export function needsAdmin(patch: { voiceModel?: unknown; voiceDailyMinutes?: unknown }): string | null {
  if (patch.voiceModel !== undefined && patch.voiceModel !== DEFAULT_VOICE_MODEL) return "Only the admin can pick the Full call model."
  if (typeof patch.voiceDailyMinutes === "number" && patch.voiceDailyMinutes > DEFAULT_SETTINGS.voiceDailyMinutes)
    return `Only the admin can allow more than ${DEFAULT_SETTINGS.voiceDailyMinutes} minutes of calls a day.`
  return null
}

/** Whether a person key (an agent's key or connection acts as one) is the admin's. Local dev without users: the owner is. */
export async function isAdminPerson(env: Env, person: string): Promise<boolean> {
  const row = await env.DB.prepare(`SELECT user_id, email FROM persons WHERE person = ?`).bind(person).first<{ user_id: string; email: string }>()
  if (!row) return isDev(env) && person === OWNER_PERSON
  return isAdmin(env, { user: { id: row.user_id, email: row.email, name: "", image: null } })
}
