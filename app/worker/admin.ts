import { DEFAULT_VOICE_MODEL } from "@shared/voice"
import { isDev, type Env } from "./env"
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
export async function isAdmin(env: Env, session: SignedIn | null): Promise<boolean> {
  if (!session) return isDev(env)
  const admins = list(env.ADMINS)
  if (admins.length) return admins.includes(session.user.email.toLowerCase())
  const owner = await env.DB.prepare(`SELECT id FROM "user" ORDER BY "createdAt" ASC, id ASC LIMIT 1`).first<{ id: string }>()
  return owner?.id === session.user.id
}

/** A settings change only the admin may make: picking any call model but the default. */
export const needsAdmin = (patch: { voiceModel?: unknown }) => patch.voiceModel !== undefined && patch.voiceModel !== DEFAULT_VOICE_MODEL
