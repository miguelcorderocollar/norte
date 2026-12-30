import { Hono, type Context, type Next } from "hono"
import { LinearRouter } from "hono/router/linear-router"
import { mcpResource } from "./mcp-resource"
import { oauthMetadata } from "./oauth-metadata"
import { authIssuer, mcpChallenge, quickAccessToken, type AccessClaims } from "./oauth-token"
import { effectiveScopes, listConnections, revokeConnection, sweepUnusedClients, verifyConnection } from "./connections"
import { MCP_SCOPE_IDS, NOTE_TAGS, PRIORITY_IDS, isNoteTag, SEARCH_TYPES, normalizeKind, type Answer, type RelationRef, type Priority, type FeedbackStatus, type SearchType, type Settings } from "@shared/model"
import {
  addMyNote,
  removeMyNote,
  requestMoreInfo,
  answerCard,
  replayConflict,
  declineCard,
  deferCard,
  parseProjectPatch,
  setPriority,
  undoAnswer,
  getCard,
  getEvents,
  archiveBlocker,
  getProject,
  homeSummary,
  listCards,
  listProjects,
  updateProjectSettings,
} from "./cards"
import { asPerson, isDev, me, OWNER_PERSON, type Env } from "./env"
import { canSeeItem, canSeeThread, personOfUser, projectRole } from "./access"
import { createInvite, deleteInvite, getProfile, invitationToResend, listInvites, listMembers, parseInvite, parseName, peopleOverview, removePerson, renameUser, shareProject, unshareProject } from "./people"
import { sendInvite } from "./email"
import { listChanges, parseCursor, parseKinds } from "./events"
import {
  addComment,
  addItem,
  deleteItem,
  restoreItem,
  createThread,
  editItem,
  getThread,
  listThreads,
  markSeenByMe,
  setItemStatus,
  setItemTag,
  setItemTitle,
  updateThread,
} from "./feedback"
import { handleMcp, type McpClient } from "./mcp"
import { getStats } from "./stats"
import { ensureMigrated, isMigrated } from "./migrate"
import {
  countSubscriptions,
  latestNotification,
  pushConfigured,
  removeSubscription,
  runScheduler,
  saveSubscription,
  sendTest,
} from "./notify"
import { ICON_MAX_BYTES, checkIcon, getProjectIcon, removeIconFromApp, setIconFromApp } from "./project-icon"
import { removeAlias, renameProjectSlug, resolveProjectId } from "./project-slug"
import { addRelation, removeRelation } from "./relations"
import { search } from "./search"
import { readSession, type SignedIn } from "./session"
import { seed, seedCalls } from "./seed"
import { createToken, getSettings, listTokens, revokeToken, saveSettings, verifyToken } from "./settings"
import { transcribe } from "./transcribe"
import { once } from "./once"
import { MoveRefusedError, addQuickItem, clearPendingRoute, itemPlacement, moveItem, routeQuickItem } from "./routing"
import { autoTitleItem, autoTitleThread, backfillTitles } from "./titles"
import { autoTagItem, backfillTags } from "./tags"
import { MEMBER_AI_DAILY, takeAiCall } from "./ai-usage"
import { isAdmin, isAdminPerson, needsAdmin } from "./admin"
import { UPLOADS_OFF, attachPending, checkPending, serveAttachment, sweepAttachments, uploadAttachment, visibleAttachment, withAttachments } from "./attachments"
import { ADMIN_DAILY_UPLOADS, MAX_FILE_BYTES, MEMBER_DAILY_UPLOADS, MONTHLY_UPLOADS_CAP, STORAGE_CAP_BYTES, readQuota, uploadsEnabled } from "./attachments-quota"
import { isUploadToken, redeemUploadLink, sweepUploadLinks } from "./upload-links"
import { createVoiceSession, endVoiceCall, listVoiceCalls, recordVoiceAction, removeVoiceAction, voiceUsage } from "./voice"

/** Image ids sent with a note, comment or answer: a list of strings, or nothing. null: not a list of ids. */
function attachmentIds(v: unknown): string[] | null {
  if (v === undefined || v === null) return []
  if (!Array.isArray(v) || v.length > 50 || !v.every((x) => typeof x === "string" && /^[0-9a-f-]{36}$/.test(x))) return null
  return v
}
/** The text of a note or comment that is only images. */
const photoText = (n: number) => (n === 1 ? "Photo" : `${n} photos`)
/** A refusal thrown inside `once`, so it isn't stored as the result. */
class HTTPError extends Error {
  constructor(
    public status: 400 | 404,
    message: string,
  ) {
    super(message)
  }
}

/** What the voice agent can say when a card isn't open any more. */
const notOpenMessage = (status: string) => `That card is already ${status.replace("_", " ")}.`

/**
 * Why the app's answer, decline or snooze must not go through, or null.
 * - An agent already acted (withdrawn, picked up): always refused, so a stale screen can't reopen it.
 * - A replayed offline tap, or a call: refused unless the card is still open (never overwrites a decision).
 * - A live tap on an answered, declined or defaulted card is "Change answer": allowed.
 * Agent and MCP paths don't use these routes.
 */
async function refuseClosed(env: Env, id: number, o: { replay?: boolean; call?: boolean; infoOk?: boolean }): Promise<string | null> {
  const cur = await getCard(env, id)
  if (!cur) return null
  if (cur.status === "withdrawn" || cur.status === "picked_up") return notOpenMessage(cur.status)
  if (o.replay) return replayConflict(env, id)
  const open = cur.status === "waiting" || (o.infoOk && cur.status === "needs_info")
  if (o.call && !open) return notOpenMessage(cur.status)
  return null
}

/**
 * Better Auth (and its OAuth and MCP plugins) is a large part of the bundle. It's loaded only by the
 * requests that need it: sign-in, OAuth, an OAuth-signed MCP call, or a session `readSession` hands over.
 * The app's API and bearer-key MCP calls never load it, so a new isolate doesn't evaluate it (#83).
 */
const auth = () => import("./auth")

type App = { Bindings: Env; Variables: { session: SignedIn | null; scopes?: ReadonlySet<string>; /** An agent key's or OAuth app's name, on the attachment routes. */ agent?: string } }
// LinearRouter has no build step. The default router compiles every route into one regex on the first
// request, which a new isolate (most of Norte's traffic) pays each time (#83). ~70 routes scan in microseconds.
const app = new Hono<App>({ router: new LinearRouter() })

app.use("*", async (c, next) => {
  if (!isMigrated()) await ensureMigrated(c.env)
  return next()
})

// ---------- auth ----------

/**
 * The web app needs a signed-in, allow-listed person (Better Auth: GitHub or magic link).
 * In local dev it stays open when nobody is signed in, so seeding and screenshots work.
 *
 * The session is checked on every request. `readSession` does the ordinary case without building
 * Better Auth (#83); anything else (expired, due for refresh) goes to Better Auth's own `getSession`.
 */
async function requireMe(c: Context<App>, next: Next) {
  const origin = new URL(c.req.url).origin
  let session = await readSession(c.env, c.req.raw.headers, c.env.BETTER_AUTH_URL || origin)
  if (session === undefined) {
    const s = await (await auth()).getAuth(c.env, origin).api.getSession({ headers: c.req.raw.headers, query: { disableCookieCache: true } })
    session = s
      ? {
          session: { id: s.session.id, userId: s.session.userId, expiresAt: s.session.expiresAt },
          user: { id: s.user.id, name: s.user.name, email: s.user.email, image: s.user.image ?? null },
          person: await personOfUser(c.env, s.user.id),
        }
      : null
  }
  c.set("session", session)
  // Everything after this acts for this person (#88). A copy of the env: the bindings object is shared by requests.
  if (session) c.env = asPerson(c.env, { person: session.person, userId: session.user.id })
  else if (isDev(c.env)) c.env = asPerson(c.env, { person: OWNER_PERSON, userId: null })
  else return c.json({ error: "Not signed in." }, 401)
  return next()
}

// What the sign-in screen can offer. Public: it's shown before you're signed in.
app.get("/api/signin-options", (c) => c.json({ github: !!(c.env.GITHUB_CLIENT_ID && c.env.GITHUB_CLIENT_SECRET), email: true }))

// Sign-in routes. Mounted before the guarded API.
app.on(["GET", "POST"], "/api/auth/*", async (c) => (await auth()).getAuth(c.env, new URL(c.req.url).origin).handler(c.req.raw))

// ---------- MCP (agents) ----------
// Two ways in: a bearer key (CLI agents, every scope) or OAuth (Claude.ai, ChatGPT and other remote clients,
// the scopes the user approved). OAuth discovery lives under /.well-known and /api/auth/oauth2.

// Protected-resource and authorization-server metadata (RFC 9728 and 8414) for MCP clients.
// The two documents MCP clients read are answered without Better Auth (#83); anything else goes to it.
app.on(["GET", "HEAD", "OPTIONS"], "/.well-known/*", async (c) => {
  const url = new URL(c.req.url)
  return oauthMetadata(c.env, url.origin, c.req.method, url.pathname) ?? (await auth()).getAuth(c.env, url.origin).handler(c.req.raw)
})

const ALL_SCOPES: McpClient["scopes"] = new Set(MCP_SCOPE_IDS)

// The largest legal MCP call is 10 images of 3 MB in base64 (about 42 MB). Refuse anything bigger before parsing it,
// so an oversized body can't exhaust the Worker's 128 MB of memory (#221 review).
const MAX_MCP_BODY = 45 * 1024 * 1024

app.all("/mcp", async (c) => {
  if (Number(c.req.header("Content-Length") ?? 0) > MAX_MCP_BODY) {
    return c.json({ jsonrpc: "2.0", error: { code: -32600, message: "Request too large. Each image must be at most 3 MB, and at most 10 per call." }, id: null }, 413)
  }
  const header = c.req.header("Authorization") ?? ""
  const token = header.replace(/^Bearer\s+/i, "")
  // A key acts as the person who made it, on their projects and those shared with them (#88).
  const key = token ? await verifyToken(c.env, token, c.executionCtx) : null
  if (key) return handleMcp(c.req.raw, asPerson(c.env, { person: key.person, userId: null }), { name: key.name, scopes: ALL_SCOPES, grant: { keyId: key.id } }, c.executionCtx as ExecutionContext)

  // Not one of our keys: it's an OAuth access token, or nothing. With nothing, the client gets the 401 and
  // `WWW-Authenticate` that starts its sign-in. An ordinary or expired access token, or none, is handled here
  // without loading Better Auth (#83); anything unusual goes to Better Auth's guard.
  const origin = new URL(c.req.url).origin
  const resource = mcpResource(c.env, origin)
  const onToken = async (req: Request, claims: AccessClaims) => {
    const clientId = typeof claims.azp === "string" ? claims.azp : ""
    const userId = typeof claims.sub === "string" ? claims.sub : ""
    const conn = clientId && userId ? await verifyConnection(c.env, clientId, userId) : null
    if (!conn) {
      // Revoked in Settings, or the person is gone. The token itself may still be valid for a while.
      const url = new URL(resource)
      return Response.json({ jsonrpc: "2.0", error: { code: -32001, message: "This connection was revoked. Connect Norte again." }, id: null }, {
        status: 401,
        headers: { "WWW-Authenticate": `Bearer error="invalid_token", error_description="revoked", resource_metadata="${url.origin}/.well-known/oauth-protected-resource${url.pathname}"` },
      })
    }
    // Token scopes narrowed to what the consent holds now: reconnecting with fewer scopes narrows old tokens too.
    return handleMcp(req, asPerson(c.env, { person: conn.person, userId }), { name: conn.name, scopes: effectiveScopes(claims.scope, conn.scopes), grant: { userId, clientId } }, c.executionCtx as ExecutionContext)
  }
  const quick = await quickAccessToken(c.env, c.req.header("Authorization") ?? null, { issuer: authIssuer(c.env, origin), audience: resource })
  if (quick && "claims" in quick) return onToken(c.req.raw, quick.claims)
  if (quick) return mcpChallenge(resource, MCP_SCOPE_IDS, quick.refuse)

  const { getAuth, requireMcpAuth } = await auth()
  const guard = requireMcpAuth(getAuth(c.env, origin), onToken, { resource, challengeScopes: MCP_SCOPE_IDS })
  return guard(c.req.raw)
})

// ---------- attachments (#91): one image, for the app or an agent ----------
// The app sends its session cookie; an agent sends its bearer key or OAuth access token (the same one it
// uses for /mcp). Access is checked on every request, before the cache or R2 are touched.
// Registered ahead of the guarded API so an agent's token is accepted here (and only here).

/**
 * Who is calling an attachment route. No Authorization header: the app's session (`requireMe`). Otherwise an
 * agent key (every scope) or an OAuth access token (the scopes its connection holds now), or a 401.
 */
async function attachmentCaller(c: Context<App>, next: Next) {
  const header = c.req.header("Authorization") ?? ""
  if (!header) return requireMe(c, next)
  const token = header.replace(/^Bearer\s+/i, "")
  const key = token ? await verifyToken(c.env, token, c.executionCtx) : null
  if (key) {
    c.env = asPerson(c.env, { person: key.person, userId: null })
    c.set("scopes", ALL_SCOPES)
    c.set("agent", key.name)
    return next()
  }
  const origin = new URL(c.req.url).origin
  const quick = await quickAccessToken(c.env, header, { issuer: authIssuer(c.env, origin), audience: mcpResource(c.env, origin) })
  if (!quick || !("claims" in quick)) return c.json({ error: "Not signed in. Send the same bearer token you use for /mcp." }, 401)
  const clientId = typeof quick.claims.azp === "string" ? quick.claims.azp : ""
  const userId = typeof quick.claims.sub === "string" ? quick.claims.sub : ""
  const conn = clientId && userId ? await verifyConnection(c.env, clientId, userId) : null
  if (!conn) return c.json({ error: "This connection was revoked. Connect Norte again." }, 401)
  c.env = asPerson(c.env, { person: conn.person, userId })
  c.set("scopes", effectiveScopes(quick.claims.scope, conn.scopes))
  c.set("agent", conn.name)
  return next()
}

/** Who is uploading: as above, or a one-time link from `upload_link` (#262), which works here only and is used up by this request. */
async function uploadCaller(c: Context<App>, next: Next) {
  const token = (c.req.header("Authorization") ?? "").replace(/^Bearer\s+/i, "")
  if (!isUploadToken(token)) return attachmentCaller(c, next)
  const link = await redeemUploadLink(c.env, token)
  if (!link) return c.json({ error: "This upload link was already used, has expired or isn't valid. Ask for a new one with the upload_link tool." }, 401)
  c.env = link.env
  c.set("scopes", link.scopes)
  c.set("agent", link.name)
  return next()
}

app.get("/api/attachments/:aid", attachmentCaller, async (c) => {
  const a = await visibleAttachment(c.env, c.req.param("aid") ?? "")
  if (!a) return c.json({ error: "Not found" }, 404)
  // An OAuth app sees card images with "read" and note images with "feedback", like the tools.
  const scopes = c.get("scopes")
  if (scopes && !scopes.has(a.target === "card" || a.target === "card_answer" || a.target === "card_comment" ? "read" : "feedback")) return c.json({ error: "Not found" }, 404)
  return serveAttachment(c.env, a, c.req.raw, c.executionCtx)
})

// Upload one image (#91): raw bytes in the body, the type in Content-Type. It waits, unattached and visible
// only to its uploader, until a note, comment, card or answer names its id (agents: `attachment_ids` on
// `ask`, `update_card` or `feedback_reply`). Every cap is checked here, before R2.
app.post("/api/attachments", uploadCaller, async (c) => {
  // An OAuth app can upload only if it can attach somewhere: "write" (cards) or "feedback" (replies), like the tools.
  const scopes = c.get("scopes")
  if (scopes && !scopes.has("write") && !scopes.has("feedback"))
    return c.json({ error: 'This connection can\'t upload images: it needs the "write" or "feedback" scope. Connect Norte again and tick one of them.' }, 403)
  if (!uploadsEnabled(c.env)) return c.json({ error: UPLOADS_OFF }, 503)
  // Insist on a real length, so a chunked or unlabeled body is never buffered before the size check.
  const len = Number(c.req.header("content-length"))
  if (!Number.isFinite(len) || len <= 0) return c.json({ error: "Send the image with a Content-Length." }, 411)
  if (len > MAX_FILE_BYTES) return c.json({ error: `That image is over ${MAX_FILE_BYTES / 1024 / 1024} MB, the limit for one file.` }, 413)
  const bytes = new Uint8Array(await c.req.arrayBuffer())
  const agent = c.get("agent")
  const admin = agent ? await isAdminPerson(c.env, me(c.env)) : await isAdmin(c.env, c.get("session"))
  const r = await uploadAttachment(c.env, bytes, c.req.header("content-type"), agent ? { actor: "agent", name: agent, admin } : { actor: "me", admin })
  if (!r.ok) return c.json({ error: r.error }, r.status)
  const a = r.attachment
  return c.json(agent ? { id: a.id, url: new URL(c.req.url).origin + a.url, width: a.width, height: a.height, size: a.size, contentType: a.contentType } : a)
})

// ---------- API (the web app) ----------

const api = new Hono<App>({ router: new LinearRouter() })
api.use("*", requireMe)

const id = (c: Context<App>) => Number(c.req.param("id"))
/** The result as JSON, or a 404 when the thing isn't there (or isn't the person's to see). */
const found = <T,>(c: Context<App>, v: T | null) => (v ? c.json(v) : c.json({ error: "Not found" }, 404))
const list = (v?: string) => (v ? v.split(",").filter(Boolean) : undefined)

api.get("/me", async (c) => {
  const session = c.get("session") // already looked up by requireMe
  return c.json({
    user: session ? { name: session.user.name, email: session.user.email, image: session.user.image ?? null } : null,
    signIn: { github: !!(c.env.GITHUB_CLIENT_ID && c.env.GITHUB_CLIENT_SECRET), email: true },
    dev: isDev(c.env),
    push: { configured: pushConfigured(c.env), publicKey: c.env.VAPID_PUBLIC_KEY ?? null, devices: await countSubscriptions(c.env) },
    transcription: !!c.env.OPENROUTER_API_KEY,
    voiceCalls: !!c.env.OPENAI_API_KEY,
    attachments: uploadsEnabled(c.env),
    isAdmin: await isAdmin(c.env, session),
  })
})

// Your own profile (#192): who you are, how you sign in, your role. Everyone sees their own; nobody else's.
api.get("/profile", async (c) => {
  const session = c.get("session")
  return c.json(await getProfile(c.env, session?.user ?? null, await isAdmin(c.env, session)))
})
api.patch("/profile", async (c) => {
  const session = c.get("session")
  if (!session) return c.json({ error: "Sign in to change your name." }, 400)
  const parsed = parseName(await c.req.json().catch(() => null))
  if (!parsed.ok) return c.json({ error: parsed.error }, 400)
  await renameUser(c.env, session.user.id, parsed.name)
  return c.json(await getProfile(c.env, { ...session.user, name: parsed.name }, await isAdmin(c.env, session)))
})

// ---------- people (#88): the admin's list, invites and removing someone ----------

/**
 * Model work after the response (titles, tags, routing), if the person still has today's allowance (#88).
 * The check runs in the background too, so the request doesn't wait for it. `over` runs when the allowance is used up.
 */
function background(c: Context<App>, work: () => Promise<unknown>, over?: () => Promise<unknown>) {
  c.executionCtx.waitUntil(
    isAdmin(c.env, c.get("session"))
      .then((admin) => takeAiCall(c.env, admin))
      .then((ok) => (ok ? work() : over?.()))
      .catch((e) => console.warn("background model work failed:", e instanceof Error ? e.message : e)),
  )
}

const adminOnly = async (c: Context<App>, next: Next) => ((await isAdmin(c.env, c.get("session"))) ? next() : c.json({ error: "Only the admin can do that." }, 403))
api.use("/admin/*", adminOnly)
api.get("/admin/people", async (c) => c.json({ people: await peopleOverview(c.env), invites: await listInvites(c.env) }))
api.post("/admin/invites", async (c) => {
  const parsed = parseInvite(await c.req.json().catch(() => null))
  if (!parsed.ok) return c.json({ error: parsed.error }, 400)
  const invite = await createInvite(c.env, parsed)
  // An email invite also sends a note with a link to the sign-in screen; a GitHub one is shared by hand.
  let emailed = false
  if (parsed.email && invite.created) {
    const by = c.get("session")?.user.name || "Someone"
    emailed = await sendInvite(c.env, parsed.email, c.env.BETTER_AUTH_URL || new URL(c.req.url).origin, by).catch(() => false)
  }
  return c.json({ id: invite.id, created: invite.created, emailed })
})
api.post("/admin/invites/:id/resend", async (c) => {
  const r = await invitationToResend(c.env, id(c))
  if (!r.ok) return c.json({ error: r.error }, r.status)
  const by = c.get("session")?.user.name || "Someone"
  const emailed = await sendInvite(c.env, r.email, c.env.BETTER_AUTH_URL || new URL(c.req.url).origin, by).catch(() => false)
  return emailed ? c.json({ emailed }) : c.json({ error: "The email didn't go out. Try again in a minute." }, 502)
})
api.delete("/admin/invites/:id", async (c) => ((await deleteInvite(c.env, id(c))) ? c.json({ ok: true }) : c.json({ error: "Not found" }, 404)))
api.delete("/admin/people/:uid", async (c) => {
  const r = await removePerson(c.env, c.req.param("uid"))
  return r.ok ? c.json(r) : c.json({ error: r.error }, r.status)
})

api.get("/home", async (c) => c.json(await homeSummary(c.env)))

// What changed after a cursor (#153): `?after=<event id>&limit=&project=&kind=card,note.added`. Without `after`,
// no events, just the current cursor to follow from. One indexed query.
api.get("/changes", async (c) => {
  const q = c.req.query()
  const after = parseCursor(q.after)
  const limit = parseCursor(q.limit)
  if (after === "bad" || limit === "bad") return c.json({ error: "after and limit must be whole numbers." }, 400)
  const kinds = parseKinds(list(q.kind))
  if (!kinds.ok) return c.json({ error: kinds.error }, 400)
  return c.json(await listChanges(c.env, { after, limit: limit ?? undefined, project: q.project || undefined, kinds: kinds.kinds }))
})

api.get("/cards", async (c) => {
  const q = c.req.query()
  const cards = await listCards(c.env, {
    status: list(q.status),
    projectId: q.project || undefined,
    kind: list(q.kind)?.map(normalizeKind),
    effort: list(q.effort),
    type: list(q.type),
    excludeType: list(q.excludeType),
    blocking: q.blocking === "1",
    priority: list(q.priority),
    q: q.q || undefined,
    includeDeferred: q.deferred === "1",
    callsOnly: q.calls === "1",
    order: (q.order as "focus" | "recent" | "random") || "recent",
    limit: q.limit ? Number(q.limit) : undefined,
  })
  return c.json(cards)
})

api.get("/cards/:id", async (c) => {
  const card = await getCard(c.env, id(c))
  if (!card) return c.json({ error: "Not found" }, 404)
  const [events] = await Promise.all([getEvents(c.env, card.id), withAttachments(c.env, [card])])
  return c.json({ card, events })
})

api.post("/cards/:id/answer", async (c) => {
  const body = await c.req.json<Answer & { replay?: boolean; attachments?: unknown }>()
  const images = attachmentIds(body.attachments)
  if (!images) return c.json({ error: "attachments must be a list of image ids." }, 400)
  if (!body.choice && !body.text && !images.length) return c.json({ error: "Empty answer" }, 400)
  // A call acts without a read-back, so it never overwrites a decision that was already made.
  const refused = await refuseClosed(c.env, id(c), { replay: body.replay, call: body.via === "call", infoOk: true })
  if (refused) return c.json({ error: refused }, 409)
  const bad = await checkPending(c.env, images)
  if (bad) return c.json({ error: bad }, 400)
  // A new answer replaces the old one's images, whether or not it has its own (in the same batch as the answer).
  const card = await answerCard(c.env, id(c), { choice: body.choice, text: body.text?.trim() || undefined, via: body.via ?? "text" }, images)
  if (!card) return c.json({ error: "Not found" }, 404)
  if (!images.length) return c.json(card)
  await attachPending(c.env, images, { type: "card_answer", id: card.id })
  return c.json((await withAttachments(c.env, [card]))[0])
})
api.post("/cards/:id/decline", async (c) => {
  const { reason, via, replay } = await c.req.json<{ reason?: string; via?: "call"; replay?: boolean }>()
  const refused = await refuseClosed(c.env, id(c), { replay, call: via === "call" })
  if (refused) return c.json({ error: refused }, 409)
  return found(c, await declineCard(c.env, id(c), reason))
})
api.post("/cards/:id/undo-answer", async (c) => {
  const body = await c.req.json<{ deferredUntil?: number | null }>().catch(() => ({}) as { deferredUntil?: number | null })
  const res = await undoAnswer(c.env, id(c), { deferredUntil: body.deferredUntil })
  return res.ok ? c.json(res.card) : c.json({ error: res.error }, res.status as 404 | 409)
})
api.post("/cards/:id/defer", async (c) => {
  const { until, replay } = await c.req.json<{ until: number | null; replay?: boolean }>()
  const refused = await refuseClosed(c.env, id(c), { replay })
  if (refused) return c.json({ error: refused }, 409)
  return found(c, await deferCard(c.env, id(c), until))
})
api.post("/cards/:id/priority", async (c) => {
  const { priority } = await c.req.json<{ priority: string }>()
  if (!(PRIORITY_IDS as string[]).includes(priority)) return c.json({ error: `Priority must be one of: ${PRIORITY_IDS.join(", ")}.` }, 400)
  const card = await setPriority(c.env, id(c), priority as Priority)
  return card ? c.json(card) : c.json({ error: "Not found" }, 404)
})
api.post("/cards/:id/more-info", async (c) => {
  const { question, via } = await c.req.json<{ question: string; via?: "text" | "voice" }>()
  if (!question?.trim()) return c.json({ error: "Say what you need to know." }, 400)
  try {
    const card = await requestMoreInfo(c.env, id(c), question, via)
    return card ? c.json(card) : c.json({ error: "Not found" }, 404)
  } catch (e) {
    return c.json({ error: (e as Error).message }, 409)
  }
})
api.post("/cards/:id/note", async (c) => {
  const { body, clientId, attachments } = await c.req.json<{ body: string; clientId?: string; attachments?: unknown }>()
  const images = attachmentIds(attachments)
  if (!images) return c.json({ error: "attachments must be a list of image ids." }, 400)
  try {
    return c.json(await once(c.env, clientId && `card-note:${clientId}`, async () => {
      const bad = await checkPending(c.env, images)
      if (bad) throw new HTTPError(400, bad)
      const note = await addMyNote(c.env, id(c), body || (images.length ? photoText(images.length) : ""), images)
      return note ? { ...note.card, eventId: note.eventId } : null
    }))
  } catch (e) {
    if (e instanceof HTTPError) return c.json({ error: e.message }, e.status)
    throw e
  }
})
api.delete("/cards/:id/notes/:eventId", async (c) => c.json({ ok: await removeMyNote(c.env, id(c), Number(c.req.param("eventId"))) }))

api.get("/search", async (c) => {
  const q = c.req.query()
  return c.json(
    await search(c.env, {
      q: q.q ?? "",
      type: list(q.type)?.filter((t): t is SearchType => (SEARCH_TYPES as readonly string[]).includes(t)),
      project: q.project || undefined,
      status: list(q.status),
      limit: q.limit ? Math.min(Math.max(Number(q.limit) || 8, 1), 50) : undefined,
    }),
  )
})

api.get("/projects", async (c) => c.json(await listProjects(c.env, { includeArchived: c.req.query("archived") === "1" })))
api.get("/projects/:pid", async (c) => {
  const p = await getProject(c.env, c.req.param("pid"))
  return p ? c.json(p) : c.json({ error: "Not found" }, 404)
})
/** The project in the address: an old slug (#255) stands for the project it was renamed to. */
const pid = (c: Context<App>) => resolveProjectId(c.env, c.req.param("pid") ?? "")
api.get("/projects/:pid/icon", async (c) => {
  const img = await getProjectIcon(c.env, await pid(c))
  if (!img) return c.json({ error: "Not found" }, 404)
  const headers: Record<string, string> = {
    "Content-Type": img.contentType,
    "Cache-Control": "private, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
  }
  if (img.contentType === "image/svg+xml") headers["Content-Security-Policy"] = "default-src 'none'; style-src 'unsafe-inline'; sandbox"
  return new Response(img.data, { headers })
})
// Raw image bytes in the body, the type in Content-Type.
/** Project settings and the image are the owner's (#88). Members get a 403; anyone else a 404. */
async function ownerOnly(c: Context<App>, id: string) {
  const role = await projectRole(c.env, id)
  if (role === "owner") return null
  return role ? c.json({ error: "Only the project's owner can change its settings." }, 403) : c.json({ error: "Not found" }, 404)
}
api.put("/projects/:pid/icon", async (c) => {
  const id = await pid(c)
  const refused = await ownerOnly(c, id)
  if (refused) return refused
  // Insist on a real length, so a chunked or unlabeled body is never buffered before the size check.
  const len = Number(c.req.header("content-length"))
  if (!Number.isFinite(len) || len <= 0) return c.json({ error: "Send the image with a Content-Length." }, 411)
  if (len > ICON_MAX_BYTES) return c.json({ error: `The image is too big; the limit is ${ICON_MAX_BYTES / 1024} KB.` }, 413)
  const bytes = new Uint8Array(await c.req.arrayBuffer())
  const checked = checkIcon(bytes, c.req.header("content-type"))
  if (!checked.ok) return c.json({ error: checked.error }, bytes.length > ICON_MAX_BYTES ? 413 : 400)
  const v = await setIconFromApp(c.env, id, bytes, checked.type)
  if (v == null) return c.json({ error: "Not found" }, 404)
  return c.json(await getProject(c.env, id))
})
api.delete("/projects/:pid/icon", async (c) => {
  const id = await pid(c)
  const refused = await ownerOnly(c, id)
  if (refused) return refused
  if (!(await removeIconFromApp(c.env, id))) return c.json({ error: "Not found" }, 404)
  return c.json(await getProject(c.env, id))
})
api.patch("/projects/:pid", async (c) => {
  const id = await pid(c)
  const refused = await ownerOnly(c, id)
  if (refused) return refused
  const parsed = parseProjectPatch(await c.req.json().catch(() => null))
  if (!parsed.ok) return c.json({ error: parsed.error }, 400)
  if (parsed.patch.archived) {
    const blocker = await archiveBlocker(c.env, id)
    if (blocker) return c.json({ error: blocker }, 409)
  }
  const p = await updateProjectSettings(c.env, id, parsed.patch)
  return p ? c.json(p) : c.json({ error: "Not found" }, 404)
})
// A new slug (#255): `{ slug }`. Owner only. The old slug stays as an alias; the project comes back under its new id.
api.post("/projects/:pid/slug", async (c) => {
  const { slug } = await c.req.json<{ slug?: unknown }>().catch(() => ({}) as { slug?: unknown })
  if (typeof slug !== "string" || !slug.trim()) return c.json({ error: "Say the new slug." }, 400)
  const r = await renameProjectSlug(c.env, await pid(c), slug)
  if (!r.ok) return c.json({ error: r.error }, r.status)
  return c.json(await getProject(c.env, r.id))
})
// Remove an old slug: it stops reaching the project, and a new project may take it. Owner only.
api.delete("/projects/:pid/aliases/:alias", async (c) => {
  const id = await pid(c)
  const r = await removeAlias(c.env, id, c.req.param("alias"))
  return r.ok ? c.json(await getProject(c.env, id)) : c.json({ error: r.error }, r.status)
})

// Who a project is shared with. The owner adds people by email (they must have signed in) and takes them off; a member can leave.
api.get("/projects/:pid/members", async (c) => found(c, await listMembers(c.env, await pid(c))))
api.post("/projects/:pid/members", async (c) => {
  const { email } = await c.req.json<{ email?: string }>().catch(() => ({}) as { email?: string })
  if (!email?.trim()) return c.json({ error: "Say who to share it with (their email)." }, 400)
  const id = await pid(c)
  const r = await shareProject(c.env, id, email)
  return r.ok ? c.json(await listMembers(c.env, id)) : c.json({ error: r.error }, r.status)
})
api.delete("/projects/:pid/members/:person", async (c) => {
  const r = await unshareProject(c.env, await pid(c), c.req.param("person"))
  return r.ok ? c.json({ ok: true }) : c.json({ error: r.error }, r.status)
})

api.get("/feedback", async (c) => c.json(await listThreads(c.env, { projectId: c.req.query("project") || undefined })))
api.post("/feedback", async (c) => {
  const body = await c.req.json<{ title?: string; description?: string; project?: string }>()
  const thread = await createThread(c.env, body)
  if (!body.title?.trim()) background(c, () => autoTitleThread(c.env, thread.thread.id))
  return c.json(thread)
})
// One-tap feedback (#32): file the note in the Inbox at once, route it with a cheap model in the background.
api.post("/feedback/quick", async (c) => {
  const { body, clientId, sourceUrl, sourceTitle, attachments } = await c.req.json<{ body?: string; clientId?: string; sourceUrl?: string; sourceTitle?: string; attachments?: unknown }>()
  const images = attachmentIds(attachments)
  if (!images) return c.json({ error: "attachments must be a list of image ids." }, 400)
  const text = body?.trim() || (images.length ? photoText(images.length) : "")
  if (!text) return c.json({ error: "Nothing to file" }, 400)
  try {
    return c.json(await once(c.env, images.length && clientId ? `quick-photo:${clientId}` : undefined, async () => {
      const bad = await checkPending(c.env, images)
      if (bad) throw new HTTPError(400, bad)
      const { itemId, threadId, created } = await addQuickItem(c.env, text, clientId, { url: sourceUrl, title: sourceTitle }, images)
      // A repeat of a request that already worked is not filed or routed twice.
      if (created) background(c, () => Promise.all([routeQuickItem(c.env, itemId), autoTagItem(c.env, itemId).catch(() => {})]), () => clearPendingRoute(c.env, itemId))
      return { itemId, threadId }
    }))
  } catch (e) {
    if (e instanceof HTTPError) return c.json({ error: e.message }, e.status)
    throw e
  }
})
api.get("/feedback/items/:id/placement", async (c) => {
  const p = await itemPlacement(c.env, id(c))
  return p ? c.json(p) : c.json({ error: "Not found" }, 404)
})
api.post("/feedback/items/:id/move", async (c) => {
  const to = await c.req.json<{ threadId?: number; projectId?: string }>()
  const target = to.threadId ? { threadId: to.threadId } : to.projectId ? { projectId: to.projectId } : null
  if (!target) return c.json({ error: "Say where to move it" }, 400)
  let threadId: number | null
  try {
    threadId = await moveItem(c.env, id(c), target)
  } catch (e) {
    if (e instanceof MoveRefusedError) return c.json({ error: e.message }, 403)
    throw e
  }
  return threadId ? c.json({ threadId }) : c.json({ error: "Couldn't find that item or place" }, 404)
})
api.get("/feedback/:id", async (c) => {
  const t = await getThread(c.env, id(c))
  return t ? c.json(t) : c.json({ error: "Not found" }, 404)
})
api.patch("/feedback/:id", async (c) => found(c, await updateThread(c.env, id(c), await c.req.json<Parameters<typeof updateThread>[2]>())))
api.post("/feedback/:id/items", async (c) => {
  if (!(await canSeeThread(c.env, id(c)))) return c.json({ error: "Not found" }, 404)
  const { body, clientId, attachments } = await c.req.json<{ body: string; clientId?: string; attachments?: unknown }>()
  const images = attachmentIds(attachments)
  if (!images) return c.json({ error: "attachments must be a list of image ids." }, 400)
  const text = body?.trim() || (images.length ? photoText(images.length) : "")
  if (!text) return c.json({ error: "Nothing to add" }, 400)
  try {
    return c.json(
      await once(c.env, clientId && `item:${clientId}`, async () => {
        const bad = await checkPending(c.env, images)
        if (bad) throw new HTTPError(400, bad)
        const itemId = await addItem(c.env, id(c), text, "me")
        await attachPending(c.env, images, { type: "feedback_item", id: itemId })
        background(c, () => Promise.all([autoTitleItem(c.env, itemId), autoTagItem(c.env, itemId).catch(() => {})]))
        return { ...(await getThread(c.env, id(c))), itemId }
      }),
    )
  } catch (e) {
    if (e instanceof HTTPError) return c.json({ error: e.message }, e.status)
    throw e
  }
})
// Link two cards or notes from the app ("Link to…"). Related has no direction; the same pair twice is one link.
api.post("/relations", async (c) => {
  const { a, b } = await c.req.json<{ a: RelationRef; b: RelationRef }>()
  const ok = (r: unknown): r is RelationRef => !!r && typeof r === "object" && ((r as RelationRef).type === "card" || (r as RelationRef).type === "feedback") && Number.isInteger((r as RelationRef).id)
  if (!ok(a) || !ok(b)) return c.json({ error: "Pass a and b as { type: card | feedback, id }." }, 400)
  const r = await addRelation(c.env, a, b, "related", { actor: "me" })
  return r.ok ? c.json({ ok: true, created: r.created }) : c.json({ error: r.error }, 400)
})
api.delete("/relations/:id", async (c) => c.json({ ok: await removeRelation(c.env, id(c)) }))
api.delete("/feedback/items/:id", async (c) => c.json({ ok: await deleteItem(c.env, id(c)) }))
api.post("/feedback/items/:id/restore", async (c) => c.json({ ok: await restoreItem(c.env, id(c)) }))
api.post("/feedback/:id/seen", async (c) => {
  if (!(await canSeeThread(c.env, id(c)))) return c.json({ error: "Not found" }, 404)
  await markSeenByMe(c.env, id(c))
  return c.json({ ok: true })
})
api.patch("/feedback/items/:id", async (c) => {
  // Checked once up front: the writes below are scoped too, but the background retitle and retag must not run on someone else's note.
  if (!(await canSeeItem(c.env, id(c)))) return c.json({ error: "Not found" }, 404)
  const body = await c.req.json<{ body?: string; title?: string; status?: FeedbackStatus; note?: string; tag?: string | null }>()
  if (body.body) {
    await editItem(c.env, id(c), body.body)
    background(c, () => Promise.all([autoTitleItem(c.env, id(c)), autoTagItem(c.env, id(c)).catch(() => {})]))
  }
  // Set or clear the tag by hand (null clears). A manual tag, even a cleared one, is never overwritten.
  if (body.tag !== undefined) {
    if (body.tag !== null && !isNoteTag(body.tag)) return c.json({ error: `Tag must be one of ${NOTE_TAGS.join(", ")}, or null` }, 400)
    await setItemTag(c.env, id(c), body.tag)
  }
  if (body.title !== undefined && (await setItemTitle(c.env, id(c), body.title))) background(c, () => autoTitleItem(c.env, id(c)))
  if (body.status) await setItemStatus(c.env, id(c), body.status, "me", body.note)
  return c.json({ ok: true })
})
api.post("/feedback/items/:id/comments", async (c) => {
  const { body, clientId, attachments } = await c.req.json<{ body: string; clientId?: string; attachments?: unknown }>()
  const images = attachmentIds(attachments)
  if (!images) return c.json({ error: "attachments must be a list of image ids." }, 400)
  const text = body?.trim() || (images.length ? photoText(images.length) : "")
  if (!text) return c.json({ error: "Nothing to add" }, 400)
  try {
    return c.json(
      await once(c.env, clientId && `comment:${clientId}`, async () => {
        const bad = await checkPending(c.env, images)
        if (bad) throw new HTTPError(400, bad)
        const commentId = await addComment(c.env, id(c), text, "me")
        if (!commentId) throw new Error("Not found")
        await attachPending(c.env, images, { type: "feedback_comment", id: commentId })
        return { ok: true }
      }),
    )
  } catch (e) {
    if (e instanceof HTTPError) return c.json({ error: e.message }, e.status)
    return c.json({ error: "That note isn't there any more." }, 404)
  }
})

// Image storage for Settings: used and the caps. App-wide numbers, so the admin's only.
api.get("/storage", async (c) => {
  const admin = await isAdmin(c.env, c.get("session"))
  const q = await readQuota(c.env)
  return c.json({
    enabled: uploadsEnabled(c.env),
    storedBytes: admin ? q.storedBytes : null,
    capBytes: STORAGE_CAP_BYTES,
    monthUploads: admin ? q.monthUploads : null,
    monthCap: MONTHLY_UPLOADS_CAP,
    dayUploads: q.dayUploads,
    dayCap: admin ? ADMIN_DAILY_UPLOADS : MEMBER_DAILY_UPLOADS,
  })
})

// Voice calls (#15). The phone gets a short-lived secret; the OpenAI key stays here.
api.post("/voice/session", async (c) => {
  const r = await createVoiceSession(c.env, await isAdmin(c.env, c.get("session")))
  return c.json(r.body, r.status as 200, { "Cache-Control": "no-store" })
})
api.get("/voice/usage", async (c) => c.json(await voiceUsage(c.env, await isAdmin(c.env, c.get("session")))))
api.get("/voice/calls", async (c) => c.json(await listVoiceCalls(c.env, { limit: Number(c.req.query("limit")) || undefined, project: c.req.query("project") || undefined })))
api.post("/voice/calls/:id/actions", async (c) => {
  const r = await recordVoiceAction(c.env, id(c), await c.req.json())
  return "error" in r ? c.json({ error: r.error }, r.status) : c.json({ ok: true })
})
api.post("/voice/calls/:id/actions/undo", async (c) => c.json(await removeVoiceAction(c.env, id(c), await c.req.json())))
api.post("/voice/calls/:id/end", async (c) => {
  const call = await endVoiceCall(c.env, id(c), await c.req.json())
  return call ? c.json(call) : c.json({ error: "Not found or already ended." }, 404)
})

api.get("/stats", async (c) => c.json(await getStats(c.env, Number(c.req.query("weeks")) || 12)))

api.get("/settings", async (c) => c.json(await getSettings(c.env)))
api.patch("/settings", async (c) => {
  const patch = await c.req.json<Partial<Settings>>()
  const refused = needsAdmin(patch)
  if (refused && !(await isAdmin(c.env, c.get("session")))) return c.json({ error: refused }, 403)
  return c.json(await saveSettings(c.env, patch))
})

api.get("/tokens", async (c) => c.json(await listTokens(c.env)))
api.post("/tokens", async (c) => {
  const { name } = await c.req.json<{ name: string }>()
  return c.json({ token: await createToken(c.env, name) })
})
api.delete("/tokens/:id", async (c) => {
  await revokeToken(c.env, id(c))
  return c.json({ ok: true })
})

// Apps connected with OAuth (#85): list and revoke.
api.get("/connections", async (c) => c.json(await listConnections(c.env)))
api.delete("/connections/:cid", async (c) => c.json({ ok: await revokeConnection(c.env, c.req.param("cid")) }))

api.post("/push/subscribe", async (c) => {
  const { endpoint, device } = await c.req.json<{ endpoint: string; device?: string }>()
  await saveSubscription(c.env, endpoint, device)
  return c.json({ ok: true })
})
api.post("/push/unsubscribe", async (c) => {
  const { endpoint } = await c.req.json<{ endpoint: string }>()
  await removeSubscription(c.env, endpoint)
  return c.json({ ok: true })
})
api.post("/push/test", async (c) => c.json(await sendTest(c.env)))
api.get("/notifications/latest", async (c) => c.json((await latestNotification(c.env)) ?? null))

api.post("/transcribe", async (c) => {
  const audio = await c.req.arrayBuffer()
  if (audio.byteLength === 0) return c.json({ error: "No audio" }, 400)
  if (audio.byteLength > 20 * 1024 * 1024) return c.json({ error: "Voice note too long" }, 413)
  if (!(await takeAiCall(c.env, await isAdmin(c.env, c.get("session")))))
    return c.json({ error: `That's ${MEMBER_AI_DAILY} voice notes and filings today, the daily limit. Type it instead, or try again tomorrow.` }, 429)
  const r = await transcribe(c.env, audio, c.req.header("Content-Type") ?? "audio/webm")
  return "error" in r ? c.json(r, 502) : c.json(r)
})

// Development helpers: run the scheduler now, or load example cards.
api.post("/dev/tick", async (c) => (isDev(c.env) ? c.json(await runScheduler(c.env)) : c.json({ error: "dev only" }, 403)))
api.post("/dev/seed", async (c) => (isDev(c.env) ? c.json(await seed(c.env, c.req.query("reset") === "1", new URL(c.req.url).origin)) : c.json({ error: "dev only" }, 403)))

// Backfill item titles, a few per call: POST until `next` is null, passing it back as ?after=.
// Dev only. Production needs TITLE_BACKFILL=true set on purpose (the owner's yes).
api.post("/dev/backfill-titles", async (c) => {
  if (!isDev(c.env) && (c.env.TITLE_BACKFILL !== "true" || !(await isAdmin(c.env, c.get("session"))))) return c.json({ error: "dev only" }, 403)
  return c.json(await backfillTitles(c.env, { limit: Number(c.req.query("limit")) || undefined, after: Number(c.req.query("after")) || undefined }))
})
// Backfill note tags with Jev, a few per call: POST until `next` is null, passing it back as ?after=. Same gate as titles.
api.post("/dev/backfill-tags", async (c) => {
  if (!isDev(c.env) && (c.env.TITLE_BACKFILL !== "true" || !(await isAdmin(c.env, c.get("session"))))) return c.json({ error: "dev only" }, 403)
  return c.json(await backfillTags(c.env, { limit: Number(c.req.query("limit")) || undefined, after: Number(c.req.query("after")) || undefined }))
})
api.post("/dev/seed-calls", async (c) => (isDev(c.env) ? c.json(await seedCalls(c.env)) : c.json({ error: "dev only" }, 403)))

app.route("/api", api)
app.notFound((c) => c.json({ error: "Not found" }, 404))

export default {
  fetch: app.fetch,
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(
      ensureMigrated(env)
        // First and on its own: a failure in any other step must not leave expired links behind, or the other way round.
        .then(() => sweepUploadLinks(env).catch((e) => console.warn("upload link sweep failed:", e instanceof Error ? e.message : e)))
        .then(() => runScheduler(env))
        .then(() => sweepUnusedClients(env))
        .then(() => sweepAttachments(env).catch((e) => console.warn("attachment sweep failed:", e instanceof Error ? e.message : e)))
        .then(() => undefined),
    )
  },
} satisfies ExportedHandler<Env>
