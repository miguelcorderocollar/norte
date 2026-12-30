import { attachToInsertedTarget, loadAttachments } from "./attachments"
import type {
  Answer,
  AskedBy,
  Card,
  CardEvent,
  CardType,
  Effort,
  Followup,
  HomeSummary,
  Kind,
  Priority,
  Project,
  ProjectAccent,
  ProjectIcon,
  ProjectStage,
  ReplyTo,
} from "@shared/model"
import { DEFAULT_PRIORITY, PRIORITIES, PRIORITY_IDS, PROJECT_ACCENTS, PROJECT_ICONS, PROJECT_STAGES } from "@shared/model"
import { linkLabel, mergeLinks, normalizeLinks, readLinks, type Link, type LinkInput } from "@shared/links"
import { VISIBLE_PROJECTS, VISIBLE_THREADS } from "./access"
import { me, type Env } from "./env"
import { eventStmt, pruneEventsStmt } from "./events"
import { iconUrl } from "./project-icon"
import { projectRef } from "./project-slug"
import { addRelation, loadRelations, type RelateResult } from "./relations"
import { getSettings } from "./settings"
import { guidelinesNotice } from "./stage"
import { now, parseJson, similarity, slugify } from "./util"

type Row = Record<string, unknown>

const SIMILAR = 0.55
const DAY = 86_400_000
const HOUR = 3_600_000

const asIcon = (v: unknown) => ((PROJECT_ICONS as readonly string[]).includes(v as string) ? (v as ProjectIcon) : null)
const asAccent = (v: unknown) => ((PROJECT_ACCENTS as readonly string[]).includes(v as string) ? (v as ProjectAccent) : null)

export function rowToCard(r: Row): Card {
  return {
    id: r.id as number,
    projectId: r.project_id as string,
    projectName: (r.project_name as string) ?? (r.project_id as string),
    projectIcon: asIcon(r.project_icon),
    projectAccent: asAccent(r.project_accent),
    projectIconUrl: iconUrl(r.project_id as string, (r.project_icon_image_at as number) ?? null),
    type: r.type as CardType,
    ask: r.ask as string,
    why: r.why as string,
    details: (r.details as string) ?? null,
    followups: parseJson<Followup[]>(r.followups, []),
    choices: parseJson<string[]>(r.choices, []),
    recommended: (r.recommended as string) ?? null,
    defaultAction: (r.default_action as string) || null,
    defaultAt: (r.applies_at as number) ?? null,
    projectAppliesDefaults: r.project_defaults_on_at != null,
    replyTo: parseJson<ReplyTo>(r.reply_to, {}),
    links: readLinks(parseJson<unknown>(r.links, [])),
    relations: [],
    attachments: [],
    kind: r.kind as Kind,
    effort: r.effort as Effort,
    blocking: !!r.blocking,
    priority: (PRIORITY_IDS as string[]).includes(r.priority as string) ? (r.priority as Priority) : DEFAULT_PRIORITY,
    askedBy: parseJson<AskedBy>(r.asked_by, {}),
    status: r.status as Card["status"],
    deferredUntil: (r.deferred_until as number) ?? null,
    answer: parseJson<Answer | null>(r.answer, null),
    answeredAt: (r.answered_at as number) ?? null,
    answeredBy: r.answered_by && r.answered_by !== r.person ? ((r.answered_by_name as string) ?? "Someone") : null,
    declineReason: (r.decline_reason as string) ?? null,
    pickedUpAt: (r.picked_up_at as number) ?? null,
    pickedUpBy: (r.picked_up_by as string) ?? null,
    pickupNote: (r.pickup_note as string) ?? null,
    createdAt: r.created_at as number,
    updatedAt: r.updated_at as number,
  }
}

/** Sort key from PRIORITIES (first = most important); anything unknown sorts with Normal. */
const PRIORITY_ORDER = `CASE c.priority ${PRIORITIES.map((p, i) => `WHEN '${p.id}' THEN ${i}`).join(" ")} ELSE ${PRIORITIES.findIndex((p) => p.id === DEFAULT_PRIORITY)} END`

/** How long a card waits. Cards from before the column (0034) kept only the date. */
const WAIT_MS = `COALESCE(c.default_wait_ms, c.default_at - c.created_at)`
/**
 * When a card's default applies by itself (#264), or NULL: never. The project's setting is read here, each time,
 * so no card is rewritten when it changes. A card that was already waiting when the user turned it on gets its
 * whole wait from that moment. Needs `cards c` and `projects p`.
 */
const APPLIES_AT = `CASE WHEN p.defaults_on_at IS NOT NULL AND c.default_action != '' THEN MAX(c.default_at, p.defaults_on_at + ${WAIT_MS}) END`

const CARD_SELECT = `SELECT c.*, ${APPLIES_AT} AS applies_at, p.defaults_on_at AS project_defaults_on_at, p.name AS project_name, p.icon AS project_icon, p.accent AS project_accent, p.icon_image_at AS project_icon_image_at FROM cards c JOIN projects p ON p.id = c.project_id`

export async function getCard(env: Env, id: number) {
  const r = await env.DB.prepare(`${CARD_SELECT} WHERE c.id = ? AND c.project_id IN ${VISIBLE_PROJECTS}`).bind(id, me(env)).first()
  if (!r) return null
  const card = rowToCard(r)
  card.relations = (await loadRelations(env, "card", [id])).get(id) ?? []
  return card
}

export async function getEvents(env: Env, cardId: number): Promise<CardEvent[]> {
  const person = me(env)
  const { results } = await env.DB.prepare(`SELECT * FROM card_events WHERE card_id = ? ORDER BY at, id`).bind(cardId).all()
  const files = await loadAttachments(env, [{ type: "card_comment", ids: results.filter((r) => r.type === "note").map((r) => r.id as number) }])
  return results.map((r) => ({
    id: r.id as number,
    cardId: r.card_id as number,
    at: r.at as number,
    actor: r.actor as CardEvent["actor"],
    // A person's own actions read as "You"; someone else's (another member of a shared project) carry their name.
    actorName: r.actor === "me" ? (r.actor_person && r.actor_person !== person ? ((r.actor_name as string) ?? "Someone") : null) : ((r.actor_name as string) ?? null),
    type: r.type as string,
    body: (r.body as string) ?? null,
    attachments: files.get(`card_comment:${r.id}`),
  }))
}

/**
 * The card's history row as a statement, for a batch. Every change goes through a batch with its
 * `eventStmt` (#153), so there is no stand-alone "add a history row" helper.
 * `ifChanged`: only if the statement before it changed a row.
 */
function cardEventStmt(
  env: Env,
  cardId: number,
  actor: CardEvent["actor"],
  type: string,
  body: string | null,
  opts: { actorName?: string | null; at?: number; ifChanged?: boolean } = {},
) {
  const cond = opts.ifChanged ? " WHERE changes() > 0" : ""
  // A person's own action keeps who did it (#88), so a shared project's history can say which person it was.
  if (actor === "me")
    return env.DB.prepare(
      `INSERT INTO card_events (card_id, at, actor, actor_name, actor_person, type, body) SELECT ?, ?, 'me', (SELECT name FROM persons WHERE person = ?), ?, ?, ?${cond}`,
    ).bind(cardId, opts.at ?? now(), me(env), me(env), type, body)
  return env.DB.prepare(`INSERT INTO card_events (card_id, at, actor, actor_name, type, body) SELECT ?, ?, ?, ?, ?, ?${cond}`).bind(
    cardId,
    opts.at ?? now(),
    actor,
    opts.actorName ?? null,
    type,
    body,
  )
}

const touchStmt = (env: Env, projectId: string, t = now()) => env.DB.prepare(`UPDATE projects SET last_activity_at = ? WHERE id = ?`).bind(t, projectId)

/**
 * The card as it is now, after a write that doesn't touch its relations: one read instead of two (#83).
 * The answer path stays at the same number of D1 queries with its event row added (#153).
 */
async function reread(env: Env, card: Card) {
  const r = await env.DB.prepare(`${CARD_SELECT} WHERE c.id = ?`).bind(card.id).first()
  return r ? { ...rowToCard(r), relations: card.relations } : null
}

// ---------- projects ----------

function rowToProject(r: Row, person: string): Project {
  return {
    id: r.id as string,
    role: r.person === person ? "owner" : "member",
    ownerName: r.person === person ? null : ((r.owner_name as string) ?? null),
    name: r.name as string,
    description: (r.description as string) ?? null,
    repoUrl: (r.repo_url as string) ?? null,
    interrupt: !!r.interrupt,
    stage: r.stage === "live" ? "live" : "building",
    icon: asIcon(r.icon),
    accent: asAccent(r.accent),
    iconUrl: iconUrl(r.id as string, (r.icon_image_at as number) ?? null),
    iconOwnerAt: (r.icon_owner_at as number) ?? null,
    guidelines: (r.guidelines as string) ?? null,
    settingsOwnerAt: (r.settings_owner_at as number) ?? null,
    allowMerge: !!r.allow_merge,
    allowDeploy: !!r.allow_deploy,
    allowProdData: !!r.allow_prod_data,
    allowSpend: !!r.allow_spend,
    spendCapUsd: (r.spend_cap_usd as number) ?? null,
    muted: !!r.muted,
    inCalls: r.in_calls == null ? true : !!r.in_calls,
    applyDefaults: r.defaults_on_at != null,
    defaultWaitDays: (r.default_wait_days as number) ?? null,
    archivedAt: (r.archived_at as number) ?? null,
    createdAt: r.created_at as number,
    lastActivityAt: r.last_activity_at as number,
    aliases: parseJson<string[]>(r.aliases, []),
    waiting: (r.waiting as number) ?? 0,
    tasks: (r.tasks as number) ?? 0,
    openNotes: (r.open_notes as number) ?? 0,
    answered: (r.answered as number) ?? 0,
    total: (r.total as number) ?? 0,
  }
}

const PROJECT_SELECT = `SELECT p.*,
  (SELECT COUNT(*) FROM cards c WHERE c.project_id = p.id AND c.status = 'waiting') AS waiting,
  (SELECT COUNT(*) FROM cards c WHERE c.project_id = p.id AND c.status = 'waiting' AND c.type = 'task') AS tasks,
  (SELECT COUNT(*) FROM feedback_items i JOIN feedback_threads t ON t.id = i.thread_id
    WHERE t.project_id = p.id AND i.deleted_at IS NULL AND i.status IN ('new', 'seen', 'in_progress')) AS open_notes,
  (SELECT COUNT(*) FROM cards c WHERE c.project_id = p.id AND c.status = 'answered') AS answered,
  (SELECT COUNT(*) FROM cards c WHERE c.project_id = p.id) AS total,
  (SELECT name FROM persons WHERE person = p.person) AS owner_name,
  (SELECT json_group_array(alias) FROM (SELECT alias FROM project_aliases WHERE project_id = p.id ORDER BY created_at DESC, alias)) AS aliases
  FROM projects p`

/** Archived projects are hidden unless asked for (the project list in the app shows them to restore). */
const projectsQuery = (env: Env, opts: { includeArchived?: boolean } = {}) =>
  env.DB.prepare(`${PROJECT_SELECT} WHERE p.id IN ${VISIBLE_PROJECTS} ${opts.includeArchived ? "" : "AND p.archived_at IS NULL"} ORDER BY p.last_activity_at DESC`).bind(me(env))

export async function listProjects(env: Env, opts: { includeArchived?: boolean } = {}) {
  const { results } = await projectsQuery(env, opts).all()
  const person = me(env)
  return results.map((r) => rowToProject(r, person))
}

/** A project by id, or by an old slug (#255): the project it was renamed to comes back, with its new `id`. */
export async function getProject(env: Env, id: string) {
  const r = await env.DB.prepare(`${PROJECT_SELECT} WHERE p.id = ${projectRef()} AND p.id IN ${VISIBLE_PROJECTS}`).bind(id, me(env)).first()
  return r ? rowToProject(r, me(env)) : null
}

/** The project's "General" notes thread, made if it's missing. Safe to call twice: the unique index keeps it to one. */
export async function ensureGeneralThread(env: Env, projectId: string) {
  const t = now()
  await env.DB.prepare(
    `INSERT OR IGNORE INTO feedback_threads (person, project_id, title, title_source, description, is_general, created_at, updated_at)
     SELECT person, id, 'General', 'manual', ?, 1, ?, ? FROM projects WHERE id = ?`,
  )
    .bind( "Notes for the whole project. Start a thread for a topic of its own.", t, t, projectId)
    .run()
  // A General thread is never closed; if one was, open it again so notes aren't lost.
  await env.DB.prepare(`UPDATE feedback_threads SET status = 'open' WHERE project_id = ? AND is_general = 1 AND status = 'closed'`).bind(projectId).run()
  return (await env.DB.prepare(`SELECT id FROM feedback_threads WHERE project_id = ? AND is_general = 1`).bind(projectId).first<{ id: number }>())!.id
}

/** A project id someone else already uses (#88): ids are shared by everyone, like a repo name on one host. Old slugs of renamed projects too (#255). */
export class ProjectTakenError extends Error {
  constructor(id: string) {
    super(`The project id "${id}" belongs to someone else in Norte (a project, or the old slug of a renamed one). Use another project name, or ask its owner to share it with you.`)
  }
}

/**
 * Finds a project by slug or name, creating it if it doesn't exist. Projects are born through MCP.
 * A new project belongs to the person who asks. One that exists but isn't theirs (or shared with them) throws.
 * An old slug (#255) finds the renamed project; the returned `id` is the current one.
 */
export async function upsertProject(
  env: Env,
  input: { project: string; name?: string; description?: string; repoUrl?: string },
) {
  const slug = slugify(input.project)
  const existing = await getProject(env, slug)
  // Nothing to write: the project as just read (each D1 query is Worker CPU too, #83).
  if (existing && !input.name && !input.description && !input.repoUrl) return existing
  const id = existing?.id ?? slug
  const t = now()
  if (!existing) {
    // Someone else's project, or a live alias of one (a renamed project's old slug stays taken until its owner removes it).
    if (await env.DB.prepare(`SELECT 1 AS x FROM projects WHERE id = ?1 UNION ALL SELECT 1 FROM project_aliases WHERE alias = ?1`).bind(id).first())
      throw new ProjectTakenError(id)
    await env.DB.prepare(
      `INSERT INTO projects (id, person, name, description, repo_url, allow_merge, allow_deploy, created_at, last_activity_at) VALUES (?, ?, ?, ?, ?, 1, 1, ?, ?)`,
    )
      .bind(id, me(env), input.name ?? input.project, input.description ?? null, input.repoUrl ?? null, t, t)
      .run()
    await ensureGeneralThread(env, id)
  } else if (input.name || input.description || input.repoUrl) {
    await env.DB.prepare(
      `UPDATE projects SET name = COALESCE(?, name), description = COALESCE(?, description), repo_url = COALESCE(?, repo_url) WHERE id = ? AND person = ?`,
    )
      .bind(input.name ?? null, input.description ?? null, input.repoUrl ?? null, id, me(env))
      .run()
  }
  return (await getProject(env, id))!
}

export type ProjectPatch = {
  name?: string
  description?: string | null
  repoUrl?: string | null
  interrupt?: boolean
  stage?: ProjectStage
  guidelines?: string | null
  icon?: string | null
  accent?: string | null
  allowMerge?: boolean
  allowDeploy?: boolean
  allowProdData?: boolean
  allowSpend?: boolean
  spendCapUsd?: number | null
  muted?: boolean
  inCalls?: boolean
  applyDefaults?: boolean
  defaultWaitDays?: number | null
  archived?: boolean
}

/**
 * App only (the signed-in session): saves Project settings. Saving stage or guidelines marks them as the user's,
 * so `set_project` stops changing them. Never call this from MCP.
 */
export async function updateProjectSettings(env: Env, id: string, patch: ProjectPatch) {
  const p = await getProject(env, id)
  if (!p) return null
  const bit = (v: boolean | undefined, cur: boolean) => ((v ?? cur) ? 1 : 0)
  const ownerSets = patch.stage !== undefined || patch.guidelines !== undefined
  await env.DB.prepare(
    `UPDATE projects SET name = ?, description = ?, repo_url = ?, interrupt = ?, stage = ?, guidelines = ?, icon = ?, accent = ?,
       allow_merge = ?, allow_deploy = ?, allow_prod_data = ?, allow_spend = ?, spend_cap_usd = ?, muted = ?, in_calls = ?, default_wait_days = ?, archived_at = ?,
       defaults_on_at = CASE ? WHEN 1 THEN COALESCE(defaults_on_at, ?) WHEN 0 THEN NULL ELSE defaults_on_at END,
       settings_owner_at = ? WHERE id = ? AND person = ?`,
  )
    .bind(
      patch.name ?? p.name,
      patch.description !== undefined ? patch.description : p.description,
      patch.repoUrl !== undefined ? patch.repoUrl : p.repoUrl,
      (patch.interrupt ?? p.interrupt) ? 1 : 0,
      patch.stage === "live" || patch.stage === "building" ? patch.stage : p.stage,
      patch.guidelines !== undefined ? patch.guidelines?.trim() || null : p.guidelines,
      patch.icon !== undefined ? asIcon(patch.icon) : p.icon,
      patch.accent !== undefined ? asAccent(patch.accent) : p.accent,
      bit(patch.allowMerge, p.allowMerge),
      bit(patch.allowDeploy, p.allowDeploy),
      bit(patch.allowProdData, p.allowProdData),
      bit(patch.allowSpend, p.allowSpend),
      patch.spendCapUsd !== undefined ? patch.spendCapUsd : p.spendCapUsd,
      bit(patch.muted, p.muted),
      bit(patch.inCalls, p.inCalls),
      patch.defaultWaitDays !== undefined ? patch.defaultWaitDays : p.defaultWaitDays,
      patch.archived === undefined ? p.archivedAt : patch.archived ? (p.archivedAt ?? now()) : null,
      // Decided in the SQL, not from the project read above: another save at the same moment can't turn it back on.
      patch.applyDefaults === undefined ? null : patch.applyDefaults ? 1 : 0,
      now(),
      ownerSets ? now() : p.settingsOwnerAt,
      p.id,
      me(env),
    )
    .run()
  return getProject(env, p.id)
}

export const OWNER_SETTINGS_REFUSAL = "The user has set this project's stage and guidelines in the app; ask with a card to change them."

/**
 * MCP: an agent proposes stage and guidelines for a project the user hasn't set them on yet.
 * One guarded UPDATE, so a save in the app between read and write still wins. Never touches the
 * "agents may" toggles or the owner flag. Returns "refused" once the user has set them in the app.
 */
export async function proposeProjectSettings(
  env: Env,
  id: string,
  input: { stage?: ProjectStage; guidelines?: string | null },
): Promise<"set" | "refused" | "not_found" | "nothing"> {
  const sets: string[] = []
  const binds: unknown[] = []
  if (input.stage !== undefined) {
    if (!(PROJECT_STAGES as readonly string[]).includes(input.stage)) throw new Error(`stage must be one of ${PROJECT_STAGES.join(", ")}.`)
    sets.push("stage = ?")
    binds.push(input.stage)
  }
  if (input.guidelines !== undefined) {
    const g = input.guidelines?.trim() || null
    if (g && g.length > GUIDELINES_MAX) throw new Error(`Guidelines can be at most ${GUIDELINES_MAX} characters (this is ${g.length}). Link a doc for the rest.`)
    sets.push("guidelines = ?")
    binds.push(g)
  }
  if (!sets.length) return "nothing"
  const r = await env.DB.prepare(`UPDATE projects SET ${sets.join(", ")} WHERE id = ? AND person = ? AND settings_owner_at IS NULL`)
    .bind(...binds, id, me(env))
    .run()
  if (r.meta.changes) return "set"
  return (await getProject(env, id)) ? "refused" : "not_found"
}

/** Archiving hides a project's cards, so waiting ones would wait (or default) unseen. So refuse while any wait. */
export async function archiveBlocker(env: Env, id: string): Promise<string | null> {
  const p = await getProject(env, id)
  if (!p || p.archivedAt) return null
  if (p.waiting === 0) return null
  return `Answer or withdraw its ${p.waiting} waiting card${p.waiting === 1 ? "" : "s"} first.`
}

export const GUIDELINES_MAX = 4000

/** Check a project PATCH body from the app. Returns the cleaned patch, or an error message. */
export function parseProjectPatch(body: unknown): { ok: true; patch: Parameters<typeof updateProjectSettings>[2] } | { ok: false; error: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, error: "Send a JSON object." }
  const b = body as Record<string, unknown>
  const patch: Record<string, unknown> = {}
  for (const k of ["name"] as const) if (b[k] !== undefined) {
    if (typeof b[k] !== "string" || !(b[k] as string).trim()) return { ok: false, error: `${k} must be a non-empty string.` }
    patch[k] = (b[k] as string).trim()
  }
  for (const k of ["description", "repoUrl", "guidelines"] as const) if (b[k] !== undefined) {
    if (b[k] !== null && typeof b[k] !== "string") return { ok: false, error: `${k} must be a string or null.` }
    patch[k] = b[k]
  }
  if (typeof patch.guidelines === "string" && patch.guidelines.length > GUIDELINES_MAX) return { ok: false, error: `Guidelines can be at most ${GUIDELINES_MAX} characters (this is ${patch.guidelines.length}). Link a doc for the rest.` }
  if (b.interrupt !== undefined) {
    if (typeof b.interrupt !== "boolean") return { ok: false, error: "interrupt must be true or false." }
    patch.interrupt = b.interrupt
  }
  if (b.stage !== undefined) {
    if (b.stage !== "building" && b.stage !== "live") return { ok: false, error: "stage must be building or live." }
    patch.stage = b.stage
  }
  // The app's icon and accent pickers (#68). Without these the picks were dropped and reverted on refetch.
  if (b.icon !== undefined) {
    if (b.icon !== null && !(PROJECT_ICONS as readonly unknown[]).includes(b.icon)) return { ok: false, error: `icon must be one of ${PROJECT_ICONS.join(", ")}, or null.` }
    patch.icon = b.icon
  }
  if (b.accent !== undefined) {
    if (b.accent !== null && !(PROJECT_ACCENTS as readonly unknown[]).includes(b.accent)) return { ok: false, error: `accent must be one of ${PROJECT_ACCENTS.join(", ")}, or null.` }
    patch.accent = b.accent
  }
  for (const k of ["allowMerge", "allowDeploy", "allowProdData", "allowSpend", "muted", "inCalls", "applyDefaults", "archived"] as const) if (b[k] !== undefined) {
    if (typeof b[k] !== "boolean") return { ok: false, error: `${k} must be true or false.` }
    patch[k] = b[k]
  }
  if (b.spendCapUsd !== undefined) {
    if (b.spendCapUsd !== null && (typeof b.spendCapUsd !== "number" || !(b.spendCapUsd >= 0) || b.spendCapUsd > 1_000_000)) return { ok: false, error: "spendCapUsd must be a number of dollars, or null." }
    patch.spendCapUsd = b.spendCapUsd
  }
  if (b.defaultWaitDays !== undefined) {
    if (b.defaultWaitDays !== null && (typeof b.defaultWaitDays !== "number" || !(b.defaultWaitDays >= 0.01) || b.defaultWaitDays > 60)) return { ok: false, error: "defaultWaitDays must be between 0.01 and 60, or null." }
    patch.defaultWaitDays = b.defaultWaitDays
  }
  return { ok: true, patch }
}

// ---------- asking ----------

export type AskInput = {
  project: string
  projectName?: string
  repoUrl?: string
  type: CardType
  ask: string
  why: string
  details?: string
  choices?: string[]
  recommended?: string
  /** Needed only where the project applies defaults. */
  defaultAction?: string
  defaultInDays?: number
  replyTo?: ReplyTo
  links?: LinkInput[]
  /** This card is a second round of an earlier card. */
  follows?: number
  /** This card came from these feedback items. */
  fromFeedback?: number[]
  kind: Kind
  effort: Effort
  blocking?: boolean
  priority?: Priority
  askedBy?: AskedBy
  force?: boolean
}

export type AskOutcome =
  | { outcome: "created"; card: Card; project: Project; relationErrors?: string[] }
  | { outcome: "merged"; card: Card }
  | { outcome: "declined_before"; card: Card }
  | { outcome: "answered_before"; card: Card }
  | { outcome: "archived"; project: Project }
  | { outcome: "needs_default"; project: Project }

export async function askCard(env: Env, input: AskInput): Promise<AskOutcome> {
  const settings = await getSettings(env)
  const project = await upsertProject(env, { project: input.project, name: input.projectName, repoUrl: input.repoUrl })
  const who = [input.askedBy?.agent, input.askedBy?.host, input.askedBy?.machine].filter(Boolean).join(" · ") || "agent"
  if (project.archivedAt) return { outcome: "archived", project }
  if (project.applyDefaults && !input.defaultAction?.trim()) return { outcome: "needs_default", project }

  // A second round is meant to look like the first one: don't fold it into the old card.
  if (!input.force && !input.follows) {
    // Only the titles to compare, then the one card that matched: not 300 whole cards (#83).
    const { results } = await env.DB.prepare(
      `SELECT c.id, c.ask FROM cards c WHERE c.project_id = ? AND c.status IN ('waiting','needs_info','declined','answered','picked_up') AND c.created_at > ? ORDER BY c.created_at DESC LIMIT 300`,
    )
      .bind(project.id, now() - 180 * DAY)
      .all<{ id: number; ask: string }>()
    const best = results
      .map((c) => ({ id: c.id, s: similarity(c.ask, input.ask) }))
      .filter((x) => x.s >= SIMILAR)
      .sort((a, b) => b.s - a.s)[0]
    const row = best ? await env.DB.prepare(`${CARD_SELECT} WHERE c.id = ?`).bind(best.id).first() : null
    const hit = row ? rowToCard(row) : undefined
    if (hit?.status === "declined") return { outcome: "declined_before", card: hit }
    if (hit && (hit.status === "answered" || hit.status === "picked_up")) return { outcome: "answered_before", card: hit }
    if (hit && (hit.status === "waiting" || hit.status === "needs_info")) {
      const t = now()
      const stmts = [cardEventStmt(env, hit.id, "agent", "merged", `Also asked: ${input.ask}${input.why ? `\nWhy: ${input.why}` : ""}`, { actorName: who, at: t })]
      if (input.blocking && !hit.blocking) {
        stmts.push(env.DB.prepare(`UPDATE cards SET blocking = 1, updated_at = ? WHERE id = ?`).bind(t, hit.id))
      }
      const rank = (p: Priority) => PRIORITY_IDS.indexOf(p)
      if (input.priority && rank(input.priority) < rank(hit.priority)) {
        stmts.push(env.DB.prepare(`UPDATE cards SET priority = ?, updated_at = ? WHERE id = ?`).bind(input.priority, t, hit.id))
        stmts.push(cardEventStmt(env, hit.id, "agent", "priority", `${hit.priority} → ${input.priority}`, { actorName: who, at: t }))
      }
      stmts.push(eventStmt(env, "card.merged", hit.id, { actor: "agent", project: hit.projectId, at: t }))
      await env.DB.batch(stmts)
      return { outcome: "merged", card: (await getCard(env, hit.id))! }
    }
  }

  const t = now()
  const wait = Math.round(Math.max(0.01, input.defaultInDays ?? project.defaultWaitDays ?? settings.defaultExpiryDays) * DAY)
  const choices = (input.choices ?? []).map((c) => c.trim()).filter(Boolean).slice(0, 6)
  const insert = env.DB.prepare(
    `INSERT INTO cards (person, project_id, type, ask, why, details, choices, recommended, default_action, default_at, default_wait_ms, reply_to, links, kind, effort, blocking, priority, asked_by, status, created_at, updated_at)
     VALUES ((SELECT person FROM projects WHERE id = ?), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'waiting', ?, ?)`,
  )
    .bind(
      project.id,
      project.id,
      input.type,
      input.ask.trim(),
      input.why.trim(),
      input.details?.trim() || null,
      JSON.stringify(choices),
      input.recommended?.trim() || null,
      input.defaultAction?.trim() ?? "", // the column is NOT NULL; empty = no plan, and it never applies
      t + wait,
      wait,
      JSON.stringify(input.replyTo ?? {}),
      JSON.stringify(mergeLinks([], normalizeLinks(input.links))),
      input.kind,
      input.effort,
      input.blocking ? 1 : 0,
      input.priority ?? DEFAULT_PRIORITY,
      JSON.stringify(input.askedBy ?? {}),
      t,
      t,
    )
  // One batch: the card, its event (the new card's id via last_insert_rowid), its history row, the project touch.
  const [res] = await env.DB.batch([
    insert,
    eventStmt(env, "card.created", "last", { actor: "agent", project: project.id, at: t }),
    env.DB.prepare(`INSERT INTO card_events (card_id, at, actor, actor_name, type, body) SELECT subject_id, ?, 'agent', ?, 'asked', NULL FROM events WHERE id = last_insert_rowid()`).bind(t, who),
    touchStmt(env, project.id, t),
  ])
  const id = res.meta.last_row_id as number
  const relationErrors: string[] = []
  const tie = async (res: Promise<RelateResult>) => {
    const r = await res
    if (!r.ok) relationErrors.push(r.error)
    return r
  }
  const self = { type: "card" as const, id }
  if (input.follows !== undefined) await tie(addRelation(env, self, { type: "card", id: input.follows }, "follows", { by: who }))
  for (const f of [...new Set(input.fromFeedback ?? [])]) await tie(addRelation(env, self, { type: "feedback", id: f }, "from_feedback", { by: who }))
  // `project` is as it was before the card: its settings (stage, muted, interrupt) are current, its counts aren't.
  return { outcome: "created", card: (await getCard(env, id))!, project, relationErrors: relationErrors.length ? relationErrors : undefined }
}

export async function updateCardByAgent(
  env: Env,
  id: number,
  patch: { ask?: string; why?: string; details?: string; links?: LinkInput[]; defaultAction?: string; defaultInDays?: number; note?: string; blocking?: boolean; priority?: Priority },
  agent: string,
) {
  const card = await getCard(env, id)
  if (!card) return null
  // Priority orders the user's queue, and the ask, why and details are what they decide on. Once the card
  // isn't waiting any more they stay as they saw them. The status check is in the SQL, so an answer that
  // lands between our read and our write wins.
  const OPEN = `status IN ('waiting', 'needs_info')`
  const nextAsk = patch.ask?.trim() && patch.ask.trim() !== card.ask ? patch.ask.trim() : null
  const text = patch.why !== undefined || patch.details !== undefined || nextAsk
  const t = now()
  const wait = patch.defaultInDays !== undefined ? Math.round(patch.defaultInDays * DAY) : null
  // A card asked without a plan starts its wait when it gets one: its old date may have passed.
  const firstPlan = !card.defaultAction && !!patch.defaultAction?.trim()
  const textStmt = env.DB.prepare(`UPDATE cards SET ask = ?, why = ?, details = ?, updated_at = ? WHERE id = ? AND ${OPEN}`).bind(
    nextAsk ?? card.ask,
    patch.why ?? card.why,
    patch.details ?? card.details,
    t,
    id,
  )
  const restStmt = env.DB.prepare(
    `UPDATE cards AS c SET links = ?, default_action = ?, default_at = CASE WHEN ? THEN ? + COALESCE(?, ${WAIT_MS}) ELSE default_at END, default_wait_ms = COALESCE(?, default_wait_ms), blocking = ?, priority = CASE WHEN ${OPEN} THEN ? ELSE priority END, updated_at = ? WHERE id = ?`,
  ).bind(
    JSON.stringify(patch.links ? mergeLinks(card.links, normalizeLinks(patch.links)) : card.links),
    patch.defaultAction?.trim() ?? card.defaultAction ?? "",
    wait !== null || firstPlan ? 1 : 0,
    t,
    wait,
    wait,
    (patch.blocking ?? card.blocking) ? 1 : 0,
    patch.priority ?? card.priority,
    t,
    id,
  )
  const stmts = text ? [textStmt] : []
  // Logged only if the text update applied (the card was still open): `changes()` of the statement before.
  if (nextAsk) stmts.push(cardEventStmt(env, id, "agent", "retitled", `Ask changed from "${card.ask}" to "${nextAsk}"`, { actorName: agent, at: t, ifChanged: true }))
  stmts.push(
    restStmt,
    cardEventStmt(env, id, "agent", patch.note ? "note" : "updated", patch.note ?? "Updated the card", { actorName: agent, at: t }),
    eventStmt(env, "card.updated", id, { actor: "agent", project: card.projectId, at: t }),
  )
  await env.DB.batch(stmts)
  return getCard(env, id)
}

/**
 * Ack several cards cheaply: one read for all of them, then one atomic batch per card (so a card is
 * written whole or not at all), then one project touch per project. Keeps a batch within D1's
 * per-request query limit. A throw on one card is reported for that card and doesn't stop the others.
 */
export async function ackCards(env: Env, items: { id: number; note: string }[], by: string) {
  const ids = [...new Set(items.map((i) => i.id))]
  const { results } = await env.DB.prepare(`SELECT id, project_id FROM cards WHERE id IN (${ids.map(() => "?").join(",")}) AND project_id IN ${VISIBLE_PROJECTS}`).bind(...ids, me(env)).all<{ id: number; project_id: string }>()
  const project = new Map(results.map((r) => [r.id, r.project_id]))
  const out: { id: number; ok: boolean; error?: string }[] = []
  const touched = new Set<string>()
  for (const { id, note } of items) {
    const pid = project.get(id)
    if (!pid) {
      out.push({ id, ok: false, error: "not found" })
      continue
    }
    const t = now()
    try {
      await env.DB.batch([
        env.DB.prepare(
          `UPDATE cards SET status = CASE WHEN status IN ('answered','defaulted') THEN 'picked_up' ELSE status END, picked_up_at = ?, picked_up_by = ?, pickup_note = ?, delivered_at = COALESCE(delivered_at, ?), updated_at = ? WHERE id = ?`,
        ).bind(t, by, note, t, t, id),
        env.DB.prepare(`INSERT INTO card_events (card_id, at, actor, actor_name, type, body) VALUES (?, ?, 'agent', ?, 'picked_up', ?)`).bind(id, t, by || null, note),
        eventStmt(env, "card.picked_up", id, { actor: "agent", project: pid, at: t }),
      ])
      touched.add(pid)
      out.push({ id, ok: true })
    } catch (e) {
      out.push({ id, ok: false, error: e instanceof Error ? e.message : String(e) })
    }
  }
  if (touched.size) await env.DB.batch([...touched].map((pid) => env.DB.prepare(`UPDATE projects SET last_activity_at = ? WHERE id = ?`).bind(now(), pid)))
  return { results: out, projects: [...touched] }
}

/** Add one link to a card in any status (e.g. the PR a decision led to) without rewriting the card. */
export async function addCardLink(env: Env, id: number, link: Link, agent: string) {
  const card = await getCard(env, id)
  if (!card) return null
  const links = mergeLinks(card.links, [link])
  // Linking the same thing again changes nothing: no write, no second "linked" event.
  if (JSON.stringify(links) === JSON.stringify(card.links)) return card
  const t = now()
  await env.DB.batch([
    env.DB.prepare(`UPDATE cards SET links = ?, updated_at = ? WHERE id = ?`).bind(JSON.stringify(links), t, id),
    cardEventStmt(env, id, "agent", "linked", `Linked ${linkLabel(link)}${link.state ? ` (${link.state})` : ""}`, { actorName: agent, at: t }),
    eventStmt(env, "card.linked", id, { actor: "agent", project: card.projectId, at: t }),
  ])
  return reread(env, card)
}

// ---------- answering (from the app) ----------

/** A replayed offline action must not reopen a card that was decided meanwhile (withdrawn, picked up, answered). */
export async function replayConflict(env: Env, id: number): Promise<string | null> {
  const card = await getCard(env, id)
  if (!card || card.status === "waiting" || card.status === "needs_info") return null
  return `That card is already ${card.status.replace("_", " ")}, so your offline change wasn't sent.`
}

/** `images`: ids of the images sent with this answer. Any other images on the old answer are deleted (#91): a new answer replaces it. */
export async function answerCard(env: Env, id: number, answer: Answer, images: string[] = []) {
  const card = await getCard(env, id)
  if (!card) return null
  const t = now()
  const body = [answer.choice && `Chose: ${answer.choice}`, answer.text].filter(Boolean).join("\n")
  // One round trip for the write, its history row, its event, the project touch and the old answer's images (#83, #153, #91).
  const [, , , , gone] = await env.DB.batch([
    env.DB.prepare(
      `UPDATE cards SET status = 'answered', answer = ?, answered_at = ?, answered_by = ?, answered_by_name = (SELECT name FROM persons WHERE person = ?), decline_reason = NULL, deferred_until = NULL, delivered_at = NULL, updated_at = ? WHERE id = ?`,
    ).bind(JSON.stringify(answer), t, me(env), me(env), t, id),
    cardEventStmt(env, id, "me", card.status === "waiting" || card.status === "needs_info" ? "answered" : "reopened", body, { at: t }),
    eventStmt(env, "card.answered", id, { actor: "me", project: card.projectId, at: t }),
    touchStmt(env, card.projectId, t),
    env.DB.prepare(`DELETE FROM attachments WHERE target_type = 'card_answer' AND target_id = ? AND id NOT IN (SELECT value FROM json_each(?)) RETURNING r2_key`).bind(id, JSON.stringify(images)),
  ])
  const keys = ((gone?.results ?? []) as { r2_key: string }[]).map((r) => r.r2_key)
  if (keys.length) await env.ATTACHMENTS?.delete(keys).catch((e) => console.warn("old answer images not deleted:", e instanceof Error ? e.message : e))
  return reread(env, card)
}

export async function declineCard(env: Env, id: number, reason?: string) {
  const card = await getCard(env, id)
  if (!card) return null
  const t = now()
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE cards SET status = 'declined', decline_reason = ?, answered_at = ?, answered_by = ?, answered_by_name = (SELECT name FROM persons WHERE person = ?), deferred_until = NULL, delivered_at = NULL, updated_at = ? WHERE id = ?`,
    ).bind(reason?.trim() || null, t, me(env), me(env), t, id),
    cardEventStmt(env, id, "me", "declined", reason?.trim() || null, { at: t }),
    eventStmt(env, "card.declined", id, { actor: "me", project: card.projectId, at: t }),
    touchStmt(env, card.projectId, t),
  ])
  return reread(env, card)
}

/**
 * Take back an answer or decline made a moment ago. Only while no agent has picked it up:
 * the card goes back to waiting, the answer is cleared (so `check` won't return it) and no
 * notification goes out. `deferredUntil` puts back a snooze the answer cleared.
 */
export async function undoAnswer(env: Env, id: number, restore: { deferredUntil?: number | null } = {}) {
  const card = await getCard(env, id)
  if (!card) return { ok: false as const, status: 404, error: "Not found" }
  if (card.status !== "answered" && card.status !== "declined") {
    return { ok: false as const, status: 409, error: card.status === "picked_up" ? "An agent already picked this up." : `That card is ${card.status.replace("_", " ")}, so there is nothing to undo.` }
  }
  const t = now()
  const until = typeof restore.deferredUntil === "number" && restore.deferredUntil > t ? restore.deferredUntil : null
  // The status check is in the UPDATE too, so a pickup between the read and the write still wins.
  // The history row, the event and the touch each run only if the statement before them changed a row,
  // so a lost race writes nothing but the (no-op) update.
  const [res] = await env.DB.batch([
    env.DB.prepare(
      `UPDATE cards SET status = 'waiting', answer = NULL, answered_at = NULL, answered_by = NULL, answered_by_name = NULL, decline_reason = NULL, deferred_until = ?, delivered_at = NULL, default_at = MAX(default_at, ?), updated_at = ? WHERE id = ? AND status IN ('answered', 'declined') AND delivered_at IS NULL`,
    ).bind(until, t + HOUR, t, id),
    eventStmt(env, "card.undone", id, { actor: "me", project: card.projectId, at: t, ifChanged: true }),
    cardEventStmt(env, id, "me", "undone", card.status === "declined" ? "Took back the decline" : "Took back the answer", { at: t, ifChanged: true }),
    env.DB.prepare(`UPDATE projects SET last_activity_at = ? WHERE id = ? AND changes() > 0`).bind(t, card.projectId),
  ])
  // Once an agent's \`check\` has delivered the answer, it may already be acting on it: don't take it back.
  if (!res.meta.changes) return { ok: false as const, status: 409, error: "An agent already has this answer." }
  return { ok: true as const, card: (await reread(env, card))! }
}

/** Snooze until a time, or `null` to take the snooze back. */
export async function deferCard(env: Env, id: number, until: number | null, by?: string) {
  const card = await getCard(env, id)
  if (!card) return null
  const t = now()
  const actor = by === undefined ? "me" : "agent"
  await env.DB.batch([
    env.DB.prepare(`UPDATE cards SET deferred_until = ?, updated_at = ? WHERE id = ?`).bind(until, t, id),
    cardEventStmt(env, id, actor, until === null ? "undeferred" : "deferred", until === null ? null : new Date(until).toISOString(), { at: t, ...(by ? { actorName: by } : {}) }),
    eventStmt(env, until === null ? "card.undeferred" : "card.deferred", id, { actor, project: card.projectId, at: t }),
  ])
  return reread(env, card)
}

/**
 * An agent puts a card back with the user after they answered, declined or it defaulted (or after it was picked up),
 * because the work needs a second look. Their earlier answer stays in the card's history. The state check is in
 * the SQL, so a card that changed in between is left alone. Returns null if not found, or the error.
 */
export async function reopenCardByAgent(env: Env, id: number, reason: string, defaultInDays: number, by: string) {
  const card = await getCard(env, id)
  if (!card) return null
  if (!["answered", "declined", "defaulted", "picked_up"].includes(card.status)) {
    return { ok: false as const, error: card.status === "waiting" || card.status === "needs_info" ? "It is already open with the user." : `A ${card.status.replace("_", " ")} card can't be reopened. Ask a new card instead.` }
  }
  const was =
    card.status === "declined" ? `declined${card.declineReason ? `: ${card.declineReason}` : ""}` : card.status === "defaulted" ? "defaulted" : `answered${card.answer ? `: ${[card.answer.choice, card.answer.text].filter(Boolean).join(" / ")}` : ""}`
  const t = now()
  const wait = Math.round(defaultInDays * DAY)
  const [res] = await env.DB.batch([
    env.DB.prepare(
      `UPDATE cards SET status = 'waiting', answer = NULL, answered_at = NULL, answered_by = NULL, answered_by_name = NULL, decline_reason = NULL, deferred_until = NULL, delivered_at = NULL, picked_up_at = NULL, picked_up_by = NULL, pickup_note = NULL, default_at = ?, default_wait_ms = ?, notified_at = NULL, updated_at = ? WHERE id = ? AND status IN ('answered', 'declined', 'defaulted', 'picked_up')`,
    ).bind(t + wait, wait, t, id),
    eventStmt(env, "card.reopened", id, { actor: "agent", project: card.projectId, at: t, ifChanged: true }),
    cardEventStmt(env, id, "agent", "reopened", `${reason} (it was ${was})`, { actorName: by, at: t, ifChanged: true }),
    env.DB.prepare(`UPDATE projects SET last_activity_at = ? WHERE id = ? AND changes() > 0`).bind(t, card.projectId),
    // Back to waiting, so it can push again (#88 keeps who was told in card_notified).
    env.DB.prepare(`DELETE FROM card_notified WHERE card_id = ? AND (SELECT status FROM cards WHERE id = ?) = 'waiting'`).bind(id, id),
  ])
  if (!res.meta.changes) return { ok: false as const, error: "The card changed while you reopened it. Check it with get_card." }
  return { ok: true as const, card: (await reread(env, card))! }
}

/** The user changes a card's priority. Logged in the card's history so agents see it in get_card. */
export async function setPriority(env: Env, id: number, priority: Priority) {
  const card = await getCard(env, id)
  if (!card) return null
  if (card.priority === priority) return card
  const t = now()
  await env.DB.batch([
    env.DB.prepare(`UPDATE cards SET priority = ?, updated_at = ? WHERE id = ?`).bind(priority, t, id),
    cardEventStmt(env, id, "me", "priority", `${card.priority} → ${priority}`, { at: t }),
    eventStmt(env, "card.priority", id, { actor: "me", project: card.projectId, at: t }),
  ])
  return reread(env, card)
}

export async function addMyNote(env: Env, id: number, body: string, attachments: string[] = []) {
  const card = await getCard(env, id)
  if (!card) return null
  const t = now()
  const [res] = await env.DB.batch([
    cardEventStmt(env, id, "me", "note", body, { at: t }),
    ...attachToInsertedTarget(env, attachments, "card_comment"),
    env.DB.prepare(`UPDATE cards SET updated_at = ? WHERE id = ?`).bind(t, id),
    eventStmt(env, "card.note", id, { actor: "me", project: card.projectId, at: t }),
  ])
  return { card, eventId: res.meta.last_row_id as number }
}

/** Take back a note the user just added. Only their own notes. */
export async function removeMyNote(env: Env, cardId: number, eventId: number) {
  const [res] = await env.DB.batch([
    env.DB.prepare(
      `DELETE FROM card_events WHERE id = ? AND card_id = ? AND type = 'note' AND actor = 'me'
       AND (actor_person IS NULL OR actor_person = ?)
       AND card_id IN (SELECT id FROM cards WHERE project_id IN ${VISIBLE_PROJECTS})`,
    ).bind(eventId, cardId, me(env), me(env)),
    eventStmt(env, "card.note_removed", cardId, { actor: "me", ifChanged: true }),
  ])
  return res.meta.changes > 0
}

/** "I need more to answer this." The card goes back to the agents with the user's question. */
export async function requestMoreInfo(env: Env, id: number, question: string, via: "text" | "voice" = "text") {
  const card = await getCard(env, id)
  if (!card) return null
  if (card.status !== "waiting" && card.status !== "needs_info") throw new Error("Only waiting cards can ask for more context.")
  const t = now()
  const followups = [...card.followups, { q: question.trim(), askedAt: t, via }]
  await env.DB.batch([
    env.DB.prepare(`UPDATE cards SET status = 'needs_info', followups = ?, deferred_until = NULL, updated_at = ? WHERE id = ?`).bind(JSON.stringify(followups), t, id),
    cardEventStmt(env, id, "me", "more_info_requested", question.trim(), { at: t }),
    eventStmt(env, "card.needs_info", id, { actor: "me", project: card.projectId, at: t }),
    touchStmt(env, card.projectId, t),
  ])
  return reread(env, card)
}

/**
 * The agent answers the user's follow-up. The card goes back to waiting, gets at
 * least a day before its default applies, and is included in the next digest.
 */
export async function addContext(env: Env, id: number, input: { answer: string; details?: string; recommended?: string; choices?: string[] }, by: string) {
  const card = await getCard(env, id)
  if (!card) return null
  const t = now()
  const followups = [...card.followups]
  const open = followups.findLastIndex((f) => !f.a)
  if (open >= 0) followups[open] = { ...followups[open], a: input.answer.trim(), answeredAt: t, by }
  else followups.push({ q: "(no question; the agent added context)", a: input.answer.trim(), askedAt: t, answeredAt: t, by })
  const choices = input.choices?.map((c) => c.trim()).filter(Boolean)
  const nextChoices = choices?.length ? choices : card.choices
  // `recommended: ""` clears the pick. Not sent: keep it, unless the new choices no longer include it.
  const sent = input.recommended !== undefined ? input.recommended.trim() || null : undefined
  let nextPick = sent !== undefined ? sent : card.recommended
  if (sent === undefined && choices?.length && nextPick && !choices.includes(nextPick)) nextPick = null
  const changes: string[] = []
  if (nextPick !== card.recommended) changes.push(nextPick ? `Pick changed: ${card.recommended ?? "none"} → ${nextPick}` : `Pick cleared (was: ${card.recommended})`)
  if (choices?.length && JSON.stringify(choices) !== JSON.stringify(card.choices)) changes.push(`Choices now: ${choices.join(" | ")}`)
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE cards SET status = CASE WHEN status = 'needs_info' THEN 'waiting' ELSE status END, followups = ?, details = ?, choices = ?, recommended = ?, default_at = MAX(default_at, ?), notified_at = NULL, updated_at = ? WHERE id = ?`,
    ).bind(JSON.stringify(followups), input.details?.trim() || card.details, JSON.stringify(nextChoices), nextPick, t + DAY, t, id),
    cardEventStmt(env, id, "agent", "context_added", [input.answer.trim(), ...changes].join("\n\n"), { actorName: by, at: t }),
    // Back in the next digest, for everyone who can see it.
    env.DB.prepare(`DELETE FROM card_notified WHERE card_id = ?`).bind(id),
    eventStmt(env, "card.context_added", id, { actor: "agent", project: card.projectId, at: t }),
    touchStmt(env, card.projectId, t),
  ])
  return reread(env, card)
}

// ---------- agents picking up ----------

export async function ackCard(env: Env, id: number, note: string, by: string) {
  const card = await getCard(env, id)
  if (!card) return null
  const t = now()
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE cards SET status = CASE WHEN status IN ('answered','defaulted') THEN 'picked_up' ELSE status END, picked_up_at = ?, picked_up_by = ?, pickup_note = ?, delivered_at = COALESCE(delivered_at, ?), updated_at = ? WHERE id = ?`,
    ).bind(t, by, note, t, t, id),
    cardEventStmt(env, id, "agent", "picked_up", note, { actorName: by, at: t }),
    eventStmt(env, "card.picked_up", id, { actor: "agent", project: card.projectId, at: t }),
    touchStmt(env, card.projectId, t),
  ])
  return reread(env, card)
}

export async function withdrawCard(env: Env, id: number, reason: string, by: string) {
  const card = await getCard(env, id)
  if (!card) return null
  const t = now()
  await env.DB.batch([
    env.DB.prepare(`UPDATE cards SET status = 'withdrawn', updated_at = ? WHERE id = ? AND status IN ('waiting','needs_info')`).bind(t, id),
    // Only a card that was still open is withdrawn, so only then is there an event.
    eventStmt(env, "card.withdrawn", id, { actor: "agent", project: card.projectId, at: t, ifChanged: true }),
    cardEventStmt(env, id, "agent", "withdrawn", reason, { actorName: by, at: t }),
  ])
  return reread(env, card)
}

/**
 * Stage and guidelines for `check`: shown once per agent, again after a change. Two small queries.
 * `id` is the project's current slug (the one asked for may be an old one), null when it isn't found.
 */
export async function guidelinesForCheck(env: Env, projectId: string, agent: string): Promise<{ text: string; id: string | null }> {
  const p = await getProject(env, projectId)
  if (!p) return { text: "", id: null }
  const seen = await env.DB.prepare(`SELECT stamp FROM agent_guidelines_seen WHERE project_id = ? AND agent = ?`)
    .bind(p.id, agent)
    .first<{ stamp: string }>()
  const n = guidelinesNotice(p, seen?.stamp ?? null)
  if (n.text)
    await env.DB.prepare(
      `INSERT INTO agent_guidelines_seen (project_id, agent, stamp, seen_at) VALUES (?, ?, ?, ?) ON CONFLICT(project_id, agent) DO UPDATE SET stamp = excluded.stamp, seen_at = excluded.seen_at`,
    )
      .bind(p.id, agent, n.stamp, now())
      .run()
  return { text: n.text, id: p.id }
}

/** What an agent gets when it checks in: answers to act on, plus outcomes it should know about. */
export async function checkForAgent(env: Env, project: string | undefined, agent: string) {
  const projectId = project ? slugify(project) : null
  const where = projectId ? `AND c.project_id = ${projectRef()}` : ``
  const binds = projectId ? [me(env), projectId] : [me(env)]
  // Four reads in one batch: one round trip, and one D1 call's worth of CPU instead of four (#83).
  const [a, o, n, w] = await env.DB.batch<Record<string, unknown>>([
    env.DB.prepare(`${CARD_SELECT} WHERE c.project_id IN ${VISIBLE_PROJECTS} AND c.status = 'answered' ${where} ORDER BY c.answered_at`).bind(...binds),
    env.DB.prepare(
      `${CARD_SELECT} WHERE c.project_id IN ${VISIBLE_PROJECTS} AND c.status IN ('declined','defaulted') AND c.delivered_at IS NULL ${where} ORDER BY c.updated_at`,
    ).bind(...binds),
    env.DB.prepare(`${CARD_SELECT} WHERE c.project_id IN ${VISIBLE_PROJECTS} AND c.status = 'needs_info' ${where} ORDER BY c.updated_at`).bind(...binds),
    env.DB.prepare(`SELECT COUNT(*) AS n FROM cards c WHERE c.project_id IN ${VISIBLE_PROJECTS} AND c.status = 'waiting' ${where}`).bind(...binds),
  ])
  const answered = a.results
  const outcomes = o.results
  const needsInfo = n.results
  const waitingRow = w.results[0] as { n: number } | undefined
  const t = now()
  const fresh = [...answered, ...outcomes].filter((r) => r.delivered_at == null)
  if (fresh.length) {
    // Three statements however many cards: ids go in as one JSON parameter (D1 allows 100 bound parameters).
    const ids = JSON.stringify(fresh.map((r) => r.id))
    await env.DB.batch([
      env.DB.prepare(`UPDATE cards SET delivered_at = ? WHERE id IN (SELECT value FROM json_each(?))`).bind(t, ids),
      env.DB.prepare(`INSERT INTO card_events (card_id, at, actor, actor_name, type, body) SELECT value, ?, 'agent', ?, 'delivered', NULL FROM json_each(?)`).bind(t, agent, ids),
      env.DB.prepare(
        `INSERT INTO events (person, project_id, kind, subject_id, actor, at) SELECT person, project_id, 'card.delivered', id, 'agent', ? FROM cards WHERE id IN (SELECT value FROM json_each(?))`,
      ).bind(t, ids),
    ])
  }
  return {
    answered: answered.map(rowToCard),
    outcomes: outcomes.map(rowToCard),
    needsInfo: needsInfo.map(rowToCard),
    waiting: waitingRow?.n ?? 0,
  }
}

export async function pendingCounts(env: Env, project?: string) {
  const projectId = project ? slugify(project) : null
  const where = projectId ? `AND project_id = ${projectRef()}` : ``
  const binds = projectId ? [me(env), projectId] : [me(env)]
  const r = await env.DB.prepare(
    `SELECT
      SUM(CASE WHEN status = 'answered' THEN 1 ELSE 0 END) AS answered,
      SUM(CASE WHEN status IN ('declined','defaulted') AND delivered_at IS NULL THEN 1 ELSE 0 END) AS outcomes,
      SUM(CASE WHEN status = 'needs_info' THEN 1 ELSE 0 END) AS needs_info,
      SUM(CASE WHEN status = 'waiting' THEN 1 ELSE 0 END) AS waiting
     FROM cards WHERE project_id IN ${VISIBLE_PROJECTS} ${where}`,
  )
    .bind(...binds)
    .first<{ answered: number | null; outcomes: number | null; needs_info: number | null; waiting: number | null }>()
  return { answered: r?.answered ?? 0, outcomes: r?.outcomes ?? 0, needsInfo: r?.needs_info ?? 0, waiting: r?.waiting ?? 0 }
}

// ---------- listing (for the app and for agents) ----------

export type CardFilter = {
  status?: string[]
  projectId?: string
  kind?: string[]
  effort?: string[]
  /** Only these card types. */
  type?: string[]
  /** Leave these card types out (Focus, pushes and digests leave tasks out). */
  excludeType?: string[]
  blocking?: boolean
  priority?: string[]
  q?: string
  includeDeferred?: boolean
  limit?: number
  order?: "focus" | "recent" | "random"
  /** Leave out cards of muted projects (pushes and digests). */
  excludeMuted?: boolean
  /** Only projects that take part in voice calls. */
  callsOnly?: boolean
}

export async function listCards(env: Env, f: CardFilter) {
  const where: string[] = [`c.project_id IN ${VISIBLE_PROJECTS}`]
  const binds: unknown[] = [me(env)]
  if (f.status?.length) {
    where.push(`c.status IN (${f.status.map(() => "?").join(",")})`)
    binds.push(...f.status)
  }
  if (f.projectId) {
    where.push(`c.project_id = ${projectRef()}`)
    binds.push(f.projectId)
  } else {
    where.push(`p.archived_at IS NULL`)
  }
  if (f.excludeMuted) where.push(`p.muted = 0`)
  if (f.callsOnly) where.push(`p.in_calls = 1`)
  if (f.kind?.length) {
    where.push(`c.kind IN (${f.kind.map(() => "?").join(",")})`)
    binds.push(...f.kind)
  }
  if (f.effort?.length) {
    where.push(`c.effort IN (${f.effort.map(() => "?").join(",")})`)
    binds.push(...f.effort)
  }
  if (f.type?.length) {
    where.push(`c.type IN (${f.type.map(() => "?").join(",")})`)
    binds.push(...f.type)
  }
  if (f.excludeType?.length) {
    where.push(`c.type NOT IN (${f.excludeType.map(() => "?").join(",")})`)
    binds.push(...f.excludeType)
  }
  if (f.blocking) where.push(`c.blocking = 1`)
  if (f.priority?.length) {
    where.push(`c.priority IN (${f.priority.map(() => "?").join(",")})`)
    binds.push(...f.priority)
  }
  if (f.q) {
    where.push(`(c.ask LIKE ? OR c.why LIKE ? OR c.details LIKE ? OR c.answer LIKE ?)`)
    const like = `%${f.q}%`
    binds.push(like, like, like, like)
  }
  if (!f.includeDeferred) {
    where.push(`(c.deferred_until IS NULL OR c.deferred_until <= ?)`)
    binds.push(now())
  }
  const order =
    f.order === "random"
      ? `RANDOM()`
      : f.order === "focus"
        ? `c.blocking DESC, ${PRIORITY_ORDER}, CASE c.effort WHEN 'tap' THEN 0 WHEN 'minute' THEN 1 ELSE 2 END, c.created_at`
        : `c.updated_at DESC`
  const { results } = await env.DB.prepare(`${CARD_SELECT} WHERE ${where.join(" AND ")} ORDER BY ${order} LIMIT ?`)
    .bind(...binds, f.limit ?? 200)
    .all()
  return results.map(rowToCard)
}

export async function homeSummary(env: Env): Promise<HomeSummary> {
  const t = now()
  const person = me(env)
  // Independent reads in one batch: one round trip, and one D1 call's worth of CPU instead of six (#83).
  const res = await env.DB.batch([
    // Counts only: no need to load and map up to 500 whole cards.
    env.DB.prepare(
      `SELECT c.kind AS kind, COUNT(*) AS n, SUM(c.effort = 'tap') AS quick, SUM(c.blocking = 1) AS blocking
       FROM cards c WHERE c.project_id IN ${VISIBLE_PROJECTS} AND c.status = 'waiting' AND c.type != 'task' AND (c.deferred_until IS NULL OR c.deferred_until <= ?)
       GROUP BY c.kind`,
    )
      .bind(person, t),
    env.DB.prepare(`SELECT COUNT(*) AS n FROM cards WHERE project_id IN ${VISIBLE_PROJECTS} AND status = 'answered'`).bind(person),
    projectsQuery(env),
    env.DB.prepare(
      `SELECT
      (SELECT COUNT(*) FROM feedback_items i JOIN feedback_threads t ON t.id = i.thread_id WHERE t.id IN ${VISIBLE_THREADS} AND i.deleted_at IS NULL AND i.author = 'agent' AND i.seen_by_me_at IS NULL) +
      (SELECT COUNT(*) FROM feedback_comments m JOIN feedback_items i ON i.id = m.item_id JOIN feedback_threads t ON t.id = i.thread_id WHERE t.id IN ${VISIBLE_THREADS} AND i.deleted_at IS NULL AND m.author = 'agent' AND m.seen_by_me_at IS NULL) AS n`,
    )
      .bind(person, person),
    // Tasks wait on their own list, so the project doors count decisions only.
    env.DB.prepare(`SELECT c.project_id AS id, COUNT(*) AS n FROM cards c WHERE c.project_id IN ${VISIBLE_PROJECTS} AND c.status = 'waiting' AND c.type != 'task' GROUP BY c.project_id`)
      .bind(person),
    env.DB.prepare(
      `SELECT COUNT(*) AS n, COALESCE(SUM(c.blocking = 1), 0) AS blocking FROM cards c JOIN projects p ON p.id = c.project_id
       WHERE c.project_id IN ${VISIBLE_PROJECTS} AND c.status = 'waiting' AND c.type = 'task' AND p.archived_at IS NULL AND (c.deferred_until IS NULL OR c.deferred_until <= ?)`,
    )
      .bind(person, t),
  ])
  const rows = <T>(i: number) => (res[i]?.results ?? []) as T[]
  const waitingRows = { results: rows<{ kind: string; n: number; quick: number; blocking: number }>(0) }
  const answeredRow = rows<{ n: number }>(1)[0]
  const projects = rows<Record<string, unknown>>(2).map((r) => rowToProject(r, person))
  const fb = rows<{ n: number }>(3)[0]
  const projectRows = { results: rows<{ id: string; n: number }>(4) }
  const taskRow = rows<{ n: number; blocking: number }>(5)[0]
  const decisionsByProject = new Map(projectRows.results.map((r) => [r.id, r.n]))
  const kinds = new Map<Kind, number>()
  let waiting = 0
  let quick = 0
  let blocking = 0
  for (const r of waitingRows.results) {
    kinds.set(r.kind as Kind, r.n)
    waiting += r.n
    quick += r.quick ?? 0
    blocking += r.blocking ?? 0
  }
  return {
    waiting,
    quick,
    blocking: blocking + (taskRow?.blocking ?? 0),
    blockingTasks: taskRow?.blocking ?? 0,
    answeredNotPickedUp: answeredRow?.n ?? 0,
    tasks: taskRow?.n ?? 0,
    projects: projects
      .map((p) => ({ id: p.id, name: p.name, waiting: decisionsByProject.get(p.id) ?? 0, lastActivityAt: p.lastActivityAt, icon: p.icon, accent: p.accent, iconUrl: p.iconUrl, muted: p.muted }))
      .filter((p) => p.waiting > 0 && !p.muted)
      .map(({ muted: _muted, ...p }) => p),
    kinds: [...kinds.entries()].map(([kind, n]) => ({ kind, waiting: n })).sort((a, b) => b.waiting - a.waiting),
    feedbackUnseenByMe: fb?.n ?? 0,
  }
}

/**
 * Cards past their "if no answer" date fall back to the agent's default, in projects where the user turned that on (#264).
 * Everywhere else a card waits until it's answered. Nothing is deleted.
 * The same batch prunes the event log (#153), so a scheduler run stays one round trip here.
 */
export async function expireDefaults(env: Env) {
  const t = now()
  const due = `id IN (SELECT c.id FROM projects p JOIN cards c ON c.project_id = p.id WHERE p.defaults_on_at IS NOT NULL AND c.status = 'waiting' AND ${APPLIES_AT} <= ?)`
  // One batch (a single transaction): log the events first, while the cards still match, then flip them.
  const [, , update] = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO card_events (card_id, at, actor, actor_name, type, body)
       SELECT id, ?, 'norte', NULL, 'defaulted', ? FROM cards WHERE ${due}`,
    ).bind(t, "No answer by the date, so the agent's default applies.", t),
    env.DB.prepare(
      `INSERT INTO events (person, project_id, kind, subject_id, actor, at)
       SELECT person, project_id, 'card.defaulted', id, 'norte', ? FROM cards WHERE ${due}`,
    ).bind(t, t),
    env.DB.prepare(`UPDATE cards SET status = 'defaulted', delivered_at = NULL, updated_at = ? WHERE ${due}`).bind(t, t),
    pruneEventsStmt(env, t),
  ])
  return update.meta.changes ?? 0
}
