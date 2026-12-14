import { me, type Env } from "./env"

/**
 * Model calls on the admin's OpenRouter key, capped per day for everyone else (#88): a transcription, or the
 * background work on one note (routing, title and tag together), counts as one. The admin has no cap.
 */
export const MEMBER_AI_DAILY = 100

/** Takes one call from today's allowance. False when someone who isn't the admin has used it all. */
export async function takeAiCall(env: Env, admin: boolean): Promise<boolean> {
  if (admin) return true
  const day = new Date().toISOString().slice(0, 10)
  const r = await env.DB.prepare(
    `INSERT INTO ai_usage (person, day, calls) VALUES (?, ?, 1) ON CONFLICT (person, day) DO UPDATE SET calls = calls + 1 WHERE calls < ? RETURNING calls`,
  )
    .bind(me(env), day, MEMBER_AI_DAILY)
    .first<{ calls: number }>()
  return !!r
}
