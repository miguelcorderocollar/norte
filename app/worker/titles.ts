import type { Env } from "./env"
import { eventStmt } from "./events"
import { now } from "./util"

/** The one place to change the model. Chosen for price and quality from OpenRouter's catalog (see docs/DECISIONS.md). */
export const TITLE_MODEL = "anthropic/claude-haiku-5.5"

export const TITLE_PROMPT = `You write short titles for Norte, a phone app where the user leaves feedback for coding agents.
You get the thread title and one feedback note (often a voice note that was typed out, so it can ramble).
Reply with the title only: at most 8 words, plain words, sentence case, no quotes, no trailing full stop.
Say what the note is about or asks for. Use the note's own language.`

export type TitleSource = "fallback" | "auto" | "manual"

/** The first words of the text, used until the model answers (or if it never does). */
export function fallbackTitle(text: string, maxWords = 8) {
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean)
  if (!words.length) return "Untitled"
  const cut = words.slice(0, maxWords).join(" ")
  return words.length > maxWords ? `${cut}…` : cut
}

/** Tidy what the model returned: one line, no quotes or final stop, at most about 8 words. */
export function cleanTitle(raw: string) {
  const line = raw.split("\n").find((l) => l.trim()) ?? ""
  const t = line.replace(/^(title:\s*)/i, "").replace(/^["'“”‘’`*#\s]+|["'“”‘’`*\s]+$/g, "").replace(/[.。]+$/, "").trim()
  const words = t.split(/\s+/).filter(Boolean)
  if (!words.length) return null
  return words.slice(0, 10).join(" ").slice(0, 100)
}

/** Ask the model for a title. Returns null (and logs) on any failure, so callers keep the fallback. Never throws. */
export async function generateTitle(env: Env, input: { threadTitle?: string | null; body: string }, doFetch: typeof fetch = fetch) {
  if (!env.OPENROUTER_API_KEY) return null
  try {
    const res = await doFetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.OPENROUTER_API_KEY}`, "Content-Type": "application/json", "X-Title": "Norte" },
      body: JSON.stringify({
        model: TITLE_MODEL,
        max_tokens: 100,
        temperature: 0.2,
        // Haiku 5.5 thinks by default and a small max_tokens is eaten by the thinking, leaving no answer (content: null). A title needs no thinking.
        reasoning: { enabled: false },
        messages: [
          { role: "system", content: TITLE_PROMPT },
          { role: "user", content: `Thread: ${input.threadTitle ?? "(none)"}\n\nNote:\n${input.body.slice(0, 4000)}` },
        ],
      }),
    })
    if (!res.ok) {
      console.warn(`auto-title failed (${res.status}): ${(await res.text()).slice(0, 200)}`)
      return null
    }
    const data = (await res.json()) as { choices?: { message?: { content?: string | null }; finish_reason?: string }[] }
    const title = cleanTitle(data.choices?.[0]?.message?.content ?? "")
    if (!title) console.warn(`auto-title: the model sent no text (finish_reason ${data.choices?.[0]?.finish_reason ?? "unknown"})`)
    return title
  } catch (e) {
    console.warn("auto-title failed:", e instanceof Error ? e.message : e)
    return null
  }
}

/**
 * Title one item with the model. Only replaces a title that is still the fallback and only if the body hasn't
 * changed meanwhile, so a manual title or a newer edit always wins.
 */
export async function autoTitleItem(env: Env, itemId: number, doFetch: typeof fetch = fetch) {
  const row = await env.DB.prepare(
    `SELECT i.body, i.title_source, t.title AS thread_title FROM feedback_items i JOIN feedback_threads t ON t.id = i.thread_id WHERE i.id = ?`,
  )
    .bind(itemId)
    .first<{ body: string; title_source: string | null; thread_title: string }>()
  if (!row || row.title_source === "manual") return false
  const title = await generateTitle(env, { threadTitle: row.thread_title, body: row.body }, doFetch)
  if (!title) return false
  const [res] = await env.DB.batch([
    env.DB.prepare(`UPDATE feedback_items SET title = ?, title_source = 'auto' WHERE id = ? AND body = ? AND coalesce(title_source, 'fallback') != 'manual'`).bind(title, itemId, row.body),
    eventStmt(env, "note.titled", itemId, { actor: "norte", ifChanged: true }),
  ])
  return res.meta.changes > 0
}

/** Same for a thread that was started with no title. */
export async function autoTitleThread(env: Env, threadId: number, doFetch: typeof fetch = fetch) {
  const row = await env.DB.prepare(`SELECT description, title, title_source FROM feedback_threads WHERE id = ?`)
    .bind(threadId)
    .first<{ description: string | null; title: string; title_source: string }>()
  if (!row || row.title_source !== "fallback" || !row.description) return false
  const title = await generateTitle(env, { body: row.description }, doFetch)
  if (!title) return false
  const t = now()
  const [res] = await env.DB.batch([
    env.DB.prepare(`UPDATE feedback_threads SET title = ?, title_source = 'auto', updated_at = ? WHERE id = ? AND title_source = 'fallback'`).bind(title, t, threadId),
    eventStmt(env, "thread.updated", threadId, { actor: "norte", at: t, ifChanged: true }),
  ])
  return res.meta.changes > 0
}

/**
 * Backfill: title up to `limit` items (after id `after`) that have no title or only the fallback.
 * Call again with `next` until it is null. Each item costs one model call and about three D1 queries,
 * so keep `limit` small (free plan: 50 D1 queries per request).
 */
export async function backfillTitles(env: Env, opts: { limit?: number; after?: number } = {}, doFetch: typeof fetch = fetch) {
  const limit = Math.min(Math.max(opts.limit ?? 10, 1), 15)
  const { results } = await env.DB.prepare(
    `SELECT id, body FROM feedback_items WHERE (title_source IS NULL OR title_source = 'fallback') AND id > ? ORDER BY id LIMIT ?`,
  )
    .bind(opts.after ?? 0, limit)
    .all<{ id: number; body: string }>()
  let titled = 0
  const failed: number[] = []
  const fill = []
  for (const r of results) {
    if (await autoTitleItem(env, r.id, doFetch)) titled++
    else {
      failed.push(r.id)
      // Make sure it has at least the fallback so the list shows something.
      fill.push(env.DB.prepare(`UPDATE feedback_items SET title = coalesce(title, ?), title_source = coalesce(title_source, 'fallback') WHERE id = ?`).bind(fallbackTitle(r.body), r.id))
    }
  }
  if (fill.length) await env.DB.batch(fill)
  return { titled, failed, next: results.length === limit ? results[results.length - 1].id : null }
}
