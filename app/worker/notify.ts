import { kindLabel, type Card, type Settings } from "@shared/model"
import { expireDefaults, listCards } from "./cards"
import { PERSON, type Env } from "./env"
import { getSettings } from "./settings"
import { base64url, inRange, localParts, now, toMinutes } from "./util"

// ---------- Web Push (payload-less) ----------
// The push carries no data, so no payload encryption is needed. The service worker
// fetches /api/notifications/latest and shows that. Only VAPID signing is required.

async function vapidJwt(env: Env, audience: string) {
  const jwk = JSON.parse(env.VAPID_PRIVATE_JWK!) as JsonWebKey
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"])
  const enc = (o: object) => base64url(new TextEncoder().encode(JSON.stringify(o)))
  const unsigned = `${enc({ typ: "JWT", alg: "ES256" })}.${enc({
    aud: audience,
    exp: Math.floor(now() / 1000) + 12 * 3600,
    sub: env.VAPID_SUBJECT,
  })}`
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(unsigned))
  return `${unsigned}.${base64url(sig)}`
}

export const pushConfigured = (env: Env) => !!(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_JWK)

async function pushAll(env: Env, urgent: boolean) {
  if (!pushConfigured(env)) return { sent: 0, reason: "VAPID keys not configured" }
  const { results } = await env.DB.prepare(`SELECT id, endpoint FROM push_subscriptions WHERE person = ?`).bind(PERSON).all()
  let sent = 0
  const gone: number[] = []
  for (const s of results) {
    const endpoint = s.endpoint as string
    try {
      const jwt = await vapidJwt(env, new URL(endpoint).origin)
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          Authorization: `vapid t=${jwt}, k=${env.VAPID_PUBLIC_KEY}`,
          TTL: "86400",
          Urgency: urgent ? "high" : "normal",
          "Content-Length": "0",
        },
      })
      if (res.status === 404 || res.status === 410) {
        gone.push(s.id as number)
      } else if (res.ok) sent++
      else console.warn("push failed", res.status, await res.text())
    } catch (e) {
      console.warn("push error", e)
    }
  }
  if (gone.length) {
    await env.DB.prepare(`DELETE FROM push_subscriptions WHERE id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(gone)).run()
  }
  return { sent }
}

async function recordAndPush(
  env: Env,
  n: { kind: string; slot?: string; title: string; body: string; url?: string; cardIds: number[] },
  urgent = false,
) {
  // One batch. card ids go in as one JSON parameter: D1 allows only 100 bound parameters per query.
  const ids = JSON.stringify(n.cardIds)
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO notifications (person, at, kind, slot, title, body, url, card_ids) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(PERSON, now(), n.kind, n.slot ?? null, n.title, n.body, n.url ?? "/", ids),
    env.DB.prepare(`UPDATE cards SET notified_at = ? WHERE id IN (SELECT value FROM json_each(?))`).bind(now(), ids),
  ])
  return pushAll(env, urgent)
}

export async function latestNotification(env: Env) {
  return env.DB.prepare(`SELECT title, body, url, at FROM notifications WHERE person = ? ORDER BY at DESC, id DESC LIMIT 1`)
    .bind(PERSON)
    .first<{ title: string; body: string; url: string; at: number }>()
}

export async function saveSubscription(env: Env, endpoint: string, device?: string) {
  await env.DB.prepare(
    `INSERT INTO push_subscriptions (person, endpoint, device, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET device = excluded.device`,
  )
    .bind(PERSON, endpoint, device ?? null, now())
    .run()
}

export async function removeSubscription(env: Env, endpoint: string) {
  await env.DB.prepare(`DELETE FROM push_subscriptions WHERE endpoint = ?`).bind(endpoint).run()
}

export async function countSubscriptions(env: Env) {
  const r = await env.DB.prepare(`SELECT COUNT(*) AS n FROM push_subscriptions WHERE person = ?`).bind(PERSON).first<{ n: number }>()
  return r?.n ?? 0
}

export function sendTest(env: Env) {
  return recordAndPush(env, { kind: "test", title: "Norte", body: "Notifications work. Nothing else to see.", cardIds: [] })
}

// ---------- what a digest says ----------

/** "2 quick ones and an architecture question", never a raw unread count. */
export function describe(cards: Card[]) {
  const quick = cards.filter((c) => c.effort === "tap").length
  const rest = cards.filter((c) => c.effort !== "tap")
  const byKind = new Map<string, number>()
  for (const c of rest) byKind.set(c.kind, (byKind.get(c.kind) ?? 0) + 1)
  const parts: string[] = []
  if (quick) parts.push(quick === 1 ? "a quick one" : `${quick} quick ones`)
  for (const [kind, n] of [...byKind.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2)) {
    const label = kindLabel(kind).toLowerCase()
    parts.push(n === 1 ? `one on ${label}` : `${n} on ${label}`)
  }
  const blocking = cards.filter((c) => c.blocking).length
  const text = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : (parts[0] ?? "")
  return blocking ? `${text}. ${blocking === 1 ? "One is" : `${blocking} are`} holding work up.` : `${text}.`
}

/** "3 tasks for you": the one line the digest gives tasks. */
export function taskLine(n: number) {
  return n <= 0 ? "" : n === 1 ? "1 task for you." : `${n} tasks for you.`
}

function allowedNow(s: Settings, t: number) {
  const { hhmm, weekday } = localParts(t, s.timezone)
  if (s.quietHours && inRange(hhmm, s.quietHours.start, s.quietHours.end)) return false
  if (s.windows.length === 0) return true
  return s.windows.some((w) => (w.days.length === 0 || w.days.includes(weekday)) && inRange(hhmm, w.start, w.end))
}

/** Called right after a card is created: "every card" mode, or an interrupt for blocking work. */
export async function notifyOnAsk(env: Env, card: Card, interruptProject: boolean) {
  if (card.type === "task" && !card.blocking) return // tasks wait quietly; the digest counts them. A blocking one still interrupts.
  const s = await getSettings(env)
  const t = now()
  // Local time only when it matters: the first date formatter in an isolate costs milliseconds (#83).
  const quiet = () => !!s.quietHours && inRange(localParts(t, s.timezone).hhmm, s.quietHours.start, s.quietHours.end)
  if (card.blocking && interruptProject && s.interruptBlocking && !quiet()) {
    return recordAndPush(
      env,
      { kind: "interrupt", title: `${card.projectName}: holding work up`, body: card.ask, url: `/cards/${card.id}`, cardIds: [card.id] },
      true,
    )
  }
  if (s.notifyMode === "every" && allowedNow(s, t)) {
    return recordAndPush(env, { kind: "every", title: card.projectName, body: card.ask, url: `/cards/${card.id}`, cardIds: [card.id] })
  }
}

async function slotUsed(env: Env, slot: string) {
  const r = await env.DB.prepare(`SELECT 1 FROM notifications WHERE person = ? AND slot = ? LIMIT 1`).bind(PERSON, slot).first()
  return !!r
}

/** Runs every 15 minutes: apply defaults, then send whatever the settings say is due. */
export async function runScheduler(env: Env, t = now()) {
  const defaulted = await expireDefaults(env)
  const s = await getSettings(env)
  if (s.notifyMode === "off") return { defaulted, sent: null }
  // Only cards that no notification has mentioned yet trigger a new one. With none, nothing is due,
  // so stop before reading the clock (the first date formatter costs milliseconds) or any cards (#83).
  const unnotified = await env.DB.prepare(`SELECT id FROM cards WHERE person = ? AND status = 'waiting' AND notified_at IS NULL AND project_id NOT IN (SELECT id FROM projects WHERE muted = 1)`)
    .bind(PERSON)
    .all()
  if (unnotified.results.length === 0) return { defaulted, sent: null }
  if (!allowedNow(s, t)) return { defaulted, sent: null }
  const { date, hhmm, weekday } = localParts(t, s.timezone)

  let slot: string | null = null
  if (s.notifyMode === "digest") {
    const due = s.digestTimes.find((d) => toMinutes(hhmm) >= toMinutes(d) && toMinutes(hhmm) - toMinutes(d) < 60)
    if (due) slot = `${date} ${due}`
  } else if (s.notifyMode === "hourly") {
    slot = `${date} ${hhmm.slice(0, 2)}:00`
  } else if (s.notifyMode === "every") {
    slot = `${date} ${hhmm}` // catch-up for cards that arrived during quiet hours
  }
  // Entering a free window counts as a delivery moment too.
  for (const w of s.windows) {
    if ((w.days.length === 0 || w.days.includes(weekday)) && inRange(hhmm, w.start, w.end) && toMinutes(hhmm) - toMinutes(w.start) < 30) {
      slot = slot ?? `${date} window ${w.start}`
    }
  }
  if (!slot || (await slotUsed(env, slot))) return { defaulted, sent: null }

  // Tasks don't count toward urgency; the digest mentions them in one line.
  const waiting = await listCards(env, { status: ["waiting"], limit: 500, excludeMuted: true, excludeType: ["task"] })
  const tasks = await listCards(env, { status: ["waiting"], limit: 500, excludeMuted: true, type: ["task"] })
  const freshIds = new Set(unnotified.results.map((r) => r.id as number))
  const pending = waiting.filter((c) => freshIds.has(c.id))

  // Tasks the digest hasn't mentioned yet count as news too, so a lone task still gets one push.
  const pendingTasks = tasks.filter((c) => freshIds.has(c.id))
  if (pending.length === 0 && pendingTasks.length === 0) return { defaulted, sent: null }
  const result = await recordAndPush(env, {
    kind: "digest",
    slot,
    title: "Norte",
    body: [waiting.length ? describe(waiting) : "", taskLine(tasks.length)].filter(Boolean).join(" "),
    url: "/",
    cardIds: [...pending, ...pendingTasks].map((c) => c.id),
  })
  return { defaulted, sent: result }
}
