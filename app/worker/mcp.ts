import { McpServer, type ToolCallback } from "@modelcontextprotocol/sdk/server/mcp.js"
import { objectFromShape, type AnyObjectSchema, type ZodRawShapeCompat } from "@modelcontextprotocol/sdk/server/zod-compat.js"
import { ListToolsRequestSchema, type ListToolsResult, type ToolAnnotations } from "@modelcontextprotocol/sdk/types.js"
import { actorWarning, taskChoicesWarning } from "./choices"
import { STAGE_TEXT, autonomyText, silenceText, imageCountNote, stageWarning } from "./stage"
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js"
import { CfWorkerJsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/cfworker"
import { z } from "zod"
import { ICON_OWNER_REFUSAL, ICON_TYPES, checkIcon, decodeBase64, setIconFromAgent, type IconType } from "./project-icon"
import {
  CARD_STATUSES,
  CARD_TYPES,
  DEFAULT_PRIORITY,
  EFFORT_IDS,
  FEEDBACK_STATUSES,
  KIND_IDS,
  normalizeKind,
  NOTE_TAGS,
  KINDS,
  type Priority,
  PRIORITY_IDS,
  MARK_CLOSE,
  MARK_OPEN,
  SEARCH_TYPES,
  STATUS_LABEL,
  TOOL_SCOPE,
  TASK_CANT,
  TASK_DONE,
  type SearchHit,
  type CardStatus,
  type Card,
  type McpScope,
  type ProjectStage,
  PROJECT_STAGES,
} from "@shared/model"
import {
  ackCards,
  addCardLink,
  addContext,
  askCard,
  deferCard,
  checkForAgent,
  guidelinesForCheck,
  getCard,
  getEvents,
  getProject,
  listCards,
  listProjects,
  GUIDELINES_MAX,
  OWNER_SETTINGS_REFUSAL,
  pendingCounts,
  proposeProjectSettings,
  reopenCardByAgent,
  updateCardByAgent,
  upsertProject,
  ProjectTakenError,
  withdrawCard,
} from "./cards"
import { me, type Env } from "./env"
import { VISIBLE_ITEMS } from "./access"
import {
  addComment,
  addItemLink,
  feedbackPendingForAgent,
  getThread,
  listThreads,
  markSeenByAgent,
  setItemStatuses,
  setItemTag,
} from "./feedback"
import { notifyOnAsk } from "./notify"
import { MoveRefusedError, moveItem } from "./routing"
import { changesForAgent, type AgentChange } from "./events"
import { hasFilter, search } from "./search"
import { renameProjectSlug } from "./project-slug"
import { now, slugify } from "./util"
import { addRelation, parseTarget, withRelations } from "./relations"
import { ATTACHMENT_TYPES, RELATION_KINDS, relationLabel, type Attachment, type AttachmentTarget, type Relation } from "@shared/model"
import { UPLOADS_OFF, attachPending, checkImage, checkPending, decodeImageBase64, uploadAttachment, visibleAttachment, withAttachments } from "./attachments"
import { createUploadLinks, LINKS_PER_HOUR, LINK_TTL_MS, type Grant } from "./upload-links"
import { MAX_FILE_BYTES, MAX_PER_TARGET, fmtBytes, quotaRefusalFor, readQuota, uploadsEnabled } from "./attachments-quota"
import { isAdminPerson } from "./admin"
import { LINK_KINDS, LINK_PROVIDERS, LINK_STATES, linkIdentity, linkLabel, normalizeLink, type Link } from "@shared/links"

const INSTRUCTIONS = `Norte is where things that need the user wait for them. They answer from their phone, often hours or days later.
- Never block on Norte. Ask, then carry on with other work and leave what you asked undone until they answer.
- No answer means still waiting, not yes. Only where the user turned on "Go ahead if I don't answer" (\`check\` and \`projects\` say so) does a card's \`default_action\` apply after its date; \`check\` then lists it as an outcome.
- Give two levels of context: a short \`why\` they read first, and \`details\` they open only if they need them. Details are cheap for you to write now and expensive to reconstruct later.
- If the user asks for more context on a card, \`check\` shows their question. Answer it with \`add_context\`; the card goes back to them.
- Call \`check\` at coordination points: at the start of a session, before planning the next chunk, before spawning agents, every so often in long work, and whenever the user says "check the answers".
- After acting on an answer, call \`ack\` with one line on what you did. To ack several cards, or set several note statuses, send them in one call (\`cards\` on \`ack\`, \`items\` on \`feedback_status\`, up to 15): each one gets its own result and a bad id doesn't stop the rest. \`check\` and \`list_cards\` take \`compact: true\` for one line per card; \`get_card\` has the full text.
- Notes (called feedback in the tools, \`feedback_*\`) are the user's notes to agents, in threads. In the app they're the Notes tab, and the Cards tab lists cards. Every project has a General thread; quick notes land there. Read them with \`feedback_read\`, mark what you've seen, reply, and set statuses as you address items. When an item leads to an issue or PR, pass \`link\` to \`feedback_status\` (in_progress when you start, addressed when it ships) so the user sees where it went. Threads are the user's space: agents don't add items there; to ask them something, use \`ask\`. \`feedback_update\` fixes a note's tag or moves it; it never edits the user's text.
- Cards are questions, offers, approvals or tasks. A task is a to-do only the user can do ("Test push on your phone"): they tap Done or Can't do (with an optional note) or snoozes it. Read the outcome with \`check\` like any answer.
- In choices, name who acts ("User merges" / "Agent merges"), never "I" or "you": they read them out of context.
- A project's slug can be renamed (\`set_project\` with \`new_slug\`, owner only). Old slugs keep working, and replies say the new one: use it from then on.
- Follow the project's stage, guidelines and "agents may" toggles. \`check\` shows them once, and \`projects\` lists them. A toggle that is off means ask with a card first. Building: decide anything easy to change later yourself. Live: ask before user-facing changes, data migrations and anything risky. Cards are for money, secrets, data, taste and hard-to-undo choices.
- Don't put secrets or large code in cards. Summarise and link.`

/** Status words for agents: STATUS_LABEL is written for the user ("Waiting on you"). */
const AGENT_STATUS: Record<CardStatus, string> = {
  ...STATUS_LABEL,
  waiting: "Waiting on the user",
  needs_info: "The user wants more context",
}

const PRIORITY_HELP = `Choose it on purpose for every card: it orders the user's queue (after blocking) and High stands out in their list. high: waiting has a real cost: a deadline, money, a release, or work (yours or other agents') waiting on the answer. normal: the usual, no cost to waiting a day or two. low: nice-to-haves and ideas. Very urgent is high plus blocking (blocking = work is stopped now). Default ${DEFAULT_PRIORITY}.`

/** One line in the \`ask\` reply that says the level the card got, so an agent that left it at the default notices (#253). */
export function priorityLine(priority: Priority) {
  return priority === DEFAULT_PRIORITY
    ? `Priority: ${priority}. Set high with update_card if waiting has a real cost (a deadline, money, work waiting).`
    : `Priority: ${priority}.`
}

/** Field names an agent might try on `set_project` for settings that are the user's alone (#264). */
const APP_ONLY = /^(allow_?(merge|deploy|prod|spend|default)\w*|spend(_?(cap|money)\w*)?|(apply_?)?defaults?(_?(wait|action|in_days|on)\w*)?|go_?ahead\w*|(if_?)?(no|without)_?answer\w*)$/i

function fmtDate(ms: number) {
  return new Date(ms).toISOString().slice(0, 16).replace("T", " ") + " UTC"
}

/** What happens if nobody answers, for the `ask` reply. A default is paused while the user waits for more context. */
const noAnswerLine = (c: Card) =>
  c.defaultAt !== null && c.status === "waiting"
    ? `If nobody answers by ${fmtDate(c.defaultAt)}, the default applies: ${c.defaultAction}`
    : "It waits until the user answers: no answer is not a yes, so leave what you asked undone."

export function cardText(c: Card, detail = false) {
  const lines = [
    `#${c.id} [${c.projectId} · ${c.kind} · ${c.effort}${c.priority !== DEFAULT_PRIORITY ? ` · ${c.priority} priority` : ""}${c.blocking ? " · blocking" : ""}] ${AGENT_STATUS[c.status]}`,
    `Ask (${c.type}): ${c.ask}`,
  ]
  if (detail || c.status === "waiting" || c.status === "needs_info") lines.push(`Why: ${c.why}`)
  if (detail && c.details) lines.push(`Details: ${c.details}`)
  for (const f of detail || c.status === "needs_info" ? c.followups : []) {
    lines.push(`The user asked for more: "${f.q}"${f.a ? `\n  Answered by ${f.by ?? "an agent"}: ${f.a}` : " (not answered yet: use add_context)"}`)
  }
  if (detail && c.choices.length) lines.push(`Choices: ${c.choices.join(" | ")}${c.recommended ? ` (agent's pick: ${c.recommended})` : ""}`)
  if (c.answer) {
    const a = [c.answer.choice && `chose "${c.answer.choice}"`, c.answer.text && `said: "${c.answer.text}"`].filter(Boolean).join(" and ")
    lines.push(`${c.answeredBy ? `Answered by ${c.answeredBy} (a member of this shared project, not the owner)` : "The user's answer"}: ${a} (via ${c.answer.via}, ${fmtDate(c.answeredAt!)})`)
  }
  if (c.type === "task" && c.answer?.choice === TASK_DONE) lines.push(`Task outcome: ${c.answeredBy ?? "The user"} did it.`)
  if (c.type === "task" && c.answer?.choice === TASK_CANT) lines.push(`Task outcome: ${c.answeredBy ?? "The user"} can't do it. Read the note, then adjust or pick another route.`)
  if (c.status === "declined") lines.push(`${c.answeredBy ? `${c.answeredBy} (a member of this shared project, not the owner)` : "The user"} said no${c.declineReason ? `: "${c.declineReason}"` : "."} Don't ask this again; it is remembered.`)
  if (c.status === "defaulted")
    lines.push(c.projectAppliesDefaults ? `No answer by the date. Go ahead with the default: ${c.defaultAction}` : "Nobody answered, and its default no longer applies: the user wants agents to wait here. Leave it undone, or `reopen` it to ask again.")
  if (c.status === "waiting" && c.defaultAt !== null) lines.push(`If no answer by ${fmtDate(c.defaultAt)}: ${c.defaultAction}`)
  else if (c.status === "waiting") lines.push(`No answer yet: it keeps waiting.${detail && c.defaultAction ? ` The agent's plan, not to be started without an answer: ${c.defaultAction}` : ""}`)
  if (detail || c.status === "answered" || c.status === "defaulted") {
    const r = c.replyTo
    const reply = [r.branch && `branch ${r.branch}`, r.thread && `thread ${r.thread}`, r.session && `session ${r.session}`].filter(Boolean).join(", ")
    if (reply) lines.push(`Reply-to: ${reply}`)
    if (r.plan) lines.push(`Plan with the answer: ${r.plan}`)
    if (c.relations.length) lines.push(`Relations:\n${c.relations.map((x) => `  ${relationText(x)}`).join("\n")}`)
    if (c.links.length) lines.push(`Links:\n${c.links.map((l) => `  ${linkText(l)}`).join("\n")}`)
  }
  if (c.status === "picked_up") lines.push(`Picked up by ${c.pickedUpBy}: ${c.pickupNote}`)
  if (c.attachments?.length) lines.push(`Images (${IMAGES_HOW}):\n${c.attachments.map((a) => `  ${attachmentText(a)}`).join("\n")}`)
  return lines.join("\n")
}

/** How an agent reads an image: shown once next to each list of them. */
const IMAGES_HOW = "fetch with the bearer token you use for Norte, or call get_attachment with the id"
const TARGET_LABEL: Record<string, string> = { card: "on the card", card_answer: "with the answer", card_comment: "on a card comment", feedback_item: "on the note", feedback_comment: "on the comment" }

/** `[with the answer] id 3f2… https://…/api/attachments/3f2… (image/webp, 1600×1200, 210 KB, from the user)` */
export function attachmentText(a: Attachment) {
  const size = [a.contentType, a.width && a.height ? `${a.width}×${a.height}` : null, fmtBytes(a.size), a.createdBy === "agent" ? `from ${a.createdByName ?? "an agent"}` : null].filter(Boolean).join(", ")
  return `${a.target ? `[${TARGET_LABEL[a.target]}] ` : ""}id ${a.id} ${a.url} (${size})`
}

/** When an agent used a renamed project's old slug (#255): one line with the new one. Empty otherwise. */
export const renamedNote = (asked: string | undefined, id: string | null | undefined) =>
  asked && id && slugify(asked) !== id ? `\nProject "${slugify(asked)}" was renamed to "${id}". The old slug still works, but use "${id}" from now on.` : ""

/** Attachment urls are relative in the data; agents get them absolute. */
const absolute = (origin: string | undefined, list: Attachment[]) => (origin ? list.map((a) => (a.url.startsWith("/") ? { ...a, url: origin + a.url } : a)) : list)

async function footer(env: Env, project?: string, withFeedback = true) {
  // Independent reads, so they wait on D1 together.
  const [counts, fb] = await Promise.all([pendingCounts(env, project), withFeedback ? feedbackPendingForAgent(env, project ? slugify(project) : undefined) : []])
  const bits: string[] = []
  if (counts.answered) bits.push(`${counts.answered} answer${counts.answered === 1 ? "" : "s"} to act on`)
  if (counts.outcomes) bits.push(`${counts.outcomes} outcome${counts.outcomes === 1 ? "" : "s"} (declined/defaulted) to read`)
  if (counts.needsInfo) bits.push(`${counts.needsInfo} card${counts.needsInfo === 1 ? "" : "s"} where the user wants more context`)
  if (fb.length) bits.push(`new feedback in ${fb.map((t) => `"${t.title}" (#${t.id})`).join(", ")}`)
  if (!bits.length) return ""
  return `\n\n📬 Norte${project ? ` (${slugify(project)})` : ""}: ${bits.join("; ")}. Call \`check\`${fb.length ? " and `feedback_read`" : ""}.`
}

/** One line per link: `[pr] norte#17 (merged) Add links: https://…` */
/** `Follows card #12 "Pick a theme" (answered)` · `Next round: card #19 …` · `From feedback item 7 "…"` */
const relationText = (r: Relation) => {
  const o = r.other
  const what = o.type === "card" ? `card #${o.id}` : `feedback item ${o.id}`
  return `${relationLabel(r)}: ${what} "${o.label.slice(0, 80)}"${o.status ? ` (${o.status})` : ""}`
}

const linkText = (l: Link) => l.invalid ? `[not a web link] ${l.title ? `${l.title}: ` : ""}${l.url}` : `[${l.provider === "url" ? l.kind : `${l.provider} ${l.kind}`}] ${linkLabel(l)}${l.state ? ` (${l.state})` : ""}${l.title && l.key ? ` ${l.title}` : ""}: ${l.url}`

const LINKS_HELP =
  "Each link is a URL string (best) or { url, title?, state? }. Norte recognises GitHub issues, PRs and commits and Linear issues from the URL and shows a chip with the key (norte#12, ENG-42). state is open | draft | merged | closed (draft: a PR not ready for review), only if you know it."
const linkInput = z
  .union([
    z.string().describe("A URL"),
    z.object({
      url: z.string(),
      title: z.string().max(120).optional(),
      label: z.string().max(120).optional().describe("Old name for title"),
      key: z.string().max(40).optional().describe("Human id for providers Norte doesn't know, e.g. 'PROJ-7'"),
      state: z.enum(LINK_STATES).optional(),
      provider: z.enum(LINK_PROVIDERS).optional(),
      kind: z.enum(LINK_KINDS).optional(),
    }),
  ])
  .refine((v) => normalizeLink(v) !== null, "Links must be http(s) URLs")

const IMAGES_HELP = `Up to ${MAX_PER_TARGET} in all (with attachment_ids), each at most ${MAX_FILE_BYTES / 1024 / 1024} MB. PNG, JPEG, WebP or GIF; the bytes are checked. Uploads have daily and monthly limits. Attach the fewest images that let the user decide: usually one, at most three.`
/** How an agent should send an image: a one-time link (#262), then its id. Base64 in the call is a fallback. */
const UPLOAD_HOW = "To upload: call `upload_link`, run the command it returns, and pass the printed ids here. Uploads not attached within a day are removed."
// Cap the base64 text before it is decoded: 3 MB of bytes is about 4 MB of base64, plus room for a data: prefix and line breaks.
const MAX_BASE64_CHARS = Math.ceil(((MAX_FILE_BYTES * 4) / 3) * 1.05) + 256
const imagesInput = z
  .array(z.object({ data: z.string().max(MAX_BASE64_CHARS, `Each image must be at most ${MAX_FILE_BYTES / 1024 / 1024} MB.`).describe("The image's bytes in base64 (a data: URL works too)."), content_type: z.enum(ATTACHMENT_TYPES) }))
  .max(MAX_PER_TARGET)
  .optional()
  .describe(`Images as base64 in the call: for tiny images only (writing out base64 is slow and costly). Prefer attachment_ids. ${IMAGES_HELP}`)
const attachmentIdsInput = z
  .array(z.string().regex(/^[0-9a-f-]{36}$/, "An attachment id is the id an upload printed (see upload_link)."))
  .max(MAX_PER_TARGET)
  .optional()
  .describe(`Ids of images you uploaded and haven't attached yet. The preferred way to add images. ${UPLOAD_HOW}`)

/** Quick notes land in the Inbox until they are filed to a project. Agents see them, marked, since the feedback is for them. */
const INBOX_NOTE = " (Inbox: not filed to a project yet)"

/** One line for a card: id, project, title and what the user said. For `compact` replies; `get_card` has the rest. */
export function cardLine(c: Card) {
  const a = c.answer
  let tail: string
  if (c.status === "answered" || c.status === "picked_up") tail = [a?.choice && `chose "${a.choice}"`, a?.text && `said "${a.text}"`].filter(Boolean).join(" and ") || "answered"
  else if (c.status === "declined") tail = `declined${c.declineReason ? `: ${c.declineReason}` : ""}`
  else if (c.status === "defaulted") tail = c.projectAppliesDefaults ? `no answer, default: ${c.defaultAction}` : "no answer, and its default no longer applies: leave it undone, or `reopen` it"
  else if (c.status === "needs_info") tail = `asks: ${c.followups.findLast((f) => !f.a)?.q ?? "for more context"}`
  else tail = AGENT_STATUS[c.status]
  if (c.type === "task" && a?.choice === TASK_DONE) tail = "done"
  if (c.type === "task" && a?.choice === TASK_CANT) tail = `can't do${a.text ? `: ${a.text}` : ""}`
  return `#${c.id} [${c.projectId}] ${c.ask} → ${tail.replace(/\s+/g, " ")}${c.answeredBy && (c.status === "answered" || c.status === "picked_up" || c.status === "declined") ? ` (by ${c.answeredBy})` : ""}`
}

const ACTOR_NAME: Record<AgentChange["actor"], string> = { me: "the user", agent: "an agent", norte: "Norte" }

/** `- #41 card #12 [norte] answered by the user: "Ship it?"` · `- #42 note 7 [norte] added by the user: "Login is slow"` */
export function changeLine(e: AgentChange) {
  const [type, verb] = e.kind.split(".")
  const what = type === "card" ? `card #${e.subjectId}` : type === "note" ? `note ${e.subjectId}` : `thread #${e.subjectId}`
  const title = e.title ? `: "${e.title.replace(/\s+/g, " ").slice(0, 80)}"` : ""
  return `- #${e.id} ${what}${e.projectId ? ` [${e.projectId}]` : ""} ${verb.replace("_", " ")} by ${e.byName ?? ACTOR_NAME[e.actor]}${title}`
}

/** Per-item results for a batch. Every item reports on its own; the call only fails when all of them do. */
function batchReply(lines: { ok: boolean; line: string }[], extra = "") {
  const bad = lines.filter((l) => !l.ok).length
  const head = lines.length > 1 ? `${lines.length - bad} of ${lines.length} done${bad ? `, ${bad} failed` : ""}.\n` : ""
  return { ...text(head + lines.map((l) => l.line).join("\n") + extra), ...(bad === lines.length ? { isError: true } : {}) }
}

/** D1's free plan allows about 50 queries per request. A batch item costs about 2, plus the shared reads. */
export const BATCH_MAX = 15

const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] })

const askedBy = z
  .object({
    host: z.string().optional().describe("Harness, e.g. 'claude-code', 'codex', 't3', 'opencode'"),
    agent: z.string().optional().describe("Agent or session name, if any"),
  })
  .optional()

type ToolConfig<S extends ZodRawShapeCompat> = { title?: string; description?: string; inputSchema?: S; annotations?: ToolAnnotations }

/**
 * Tool configs, built once per isolate (#83). Each MCP request needs a new server (the stateless transport
 * binds one server per request, and the handlers close over that request's env and caller), but the
 * titles, descriptions and zod schemas are the same for everyone, and building them was about half of a
 * warm tool call. Only static data lives here: nothing about the caller or the request.
 * The schema is turned into a zod object here the same way the SDK would (`objectFromShape`), so it
 * isn't rebuilt per request either.
 */
const toolConfigs = new Map<string, Omit<ToolConfig<ZodRawShapeCompat>, "inputSchema"> & { inputSchema?: AnyObjectSchema }>()

function toolConfig(name: string, make: () => ToolConfig<ZodRawShapeCompat>) {
  let c = toolConfigs.get(name)
  if (!c) {
    const { inputSchema, ...rest } = make()
    // Zod drops fields it doesn't know. `set_project` keeps them, to refuse the app-only ones out loud (#264).
    const schema = inputSchema && (name === "set_project" ? (z.looseObject(inputSchema as z.ZodRawShape) as AnyObjectSchema) : objectFromShape(inputSchema))
    c = { ...rest, inputSchema: schema }
    toolConfigs.set(name, c)
  }
  return c
}

/**
 * The `tools/list` answer, once per isolate. It depends only on the static tool configs (every tool is
 * listed for every caller; scopes are checked when a tool is called), and converting the zod schemas to
 * JSON Schema was most of a warm `tools/list`. The SDK's own handler computes it the first time.
 */
let toolList: ListToolsResult | null = null

function cacheToolList(server: McpServer) {
  const handlers = (server.server as unknown as { _requestHandlers?: Map<string, (req: unknown, extra: unknown) => Promise<ListToolsResult>> })._requestHandlers
  const sdkList = handlers?.get("tools/list")
  if (!sdkList) return // a newer SDK changed its internals: no cache, same answers
  server.server.setRequestHandler(ListToolsRequestSchema, async (req, extra) => (toolList ??= await sdkList(req, extra)))
}

/** Who is calling: a machine with a bearer key (every scope) or an app signed in with OAuth (the scopes the user approved). */
export type McpClient = { name: string; scopes: ReadonlySet<string>; /** This Norte's address, for absolute attachment URLs. */ origin?: string; /** What the caller signed in with: its upload links belong to it (#262). */ grant?: Grant }

/** What an app gets back for a tool it has no scope for. Names the scope so the person knows what to grant. */
export const missingScopeText = (tool: string, scopes: McpScope[]) =>
  `This connection can't use ${tool}: it needs the ${scopes.map((s) => `"${s}"`).join(" or ")} scope, and the user didn't grant it. Disconnect Norte in your app and connect it again, and tick ${scopes.map((s) => `"${s}"`).join(" or ")} when asked. Nothing was changed.`

/**
 * One MCP server for one request. `only` names the one tool a `tools/call` request needs: the others
 * aren't registered, so a cold isolate doesn't build every tool's schema to run one (#83).
 */
export function buildServer(env: Env, client: McpClient, ctx: ExecutionContext, only?: string) {
  const machine = client.name
  // Feedback is its own scope. Without it, a connection sees no feedback anywhere: not in `check`, the
  // 📬 footer, search, or the relation lines on a card, and can't point a card or a link at a feedback item.
  const canFeedback = client.scopes.has("feedback")
  // Write without read: write tools confirm with the card number and don't print the card back.
  const canRead = client.scopes.has("read")
  const foot = (project?: string) => footer(env, project, canFeedback)
  const show = (c: Card, detail = false) =>
    cardText({ ...c, attachments: absolute(client.origin, c.attachments ?? []), relations: canFeedback ? c.relations : (c.relations ?? []).filter((r) => r.other.type === "card") }, detail)
  const needsFeedback = (what: string) => `This connection can't ${what}: it needs the "feedback" scope, and the user didn't grant it. Disconnect Norte in your app and connect it again, and tick "feedback" when asked. Nothing was changed.`
  const server = new McpServer(
    { name: "norte", version: "0.1.0" },
    { instructions: INSTRUCTIONS, jsonSchemaValidator: new CfWorkerJsonSchemaValidator() },
  )
  // Every tool declares its scope in TOOL_SCOPE. One without an entry refuses to register, and a tool
  // the connection has no scope for answers with an error that names the scope, before any handler runs.
  const register = server.registerTool.bind(server) as (name: string, config: unknown, cb: (...args: unknown[]) => unknown) => unknown
  server.registerTool = ((name: string, config: unknown, cb: (...args: unknown[]) => unknown) => {
    const scopes = [TOOL_SCOPE[name] ?? []].flat()
    if (!scopes.length) throw new Error(`MCP tool "${name}" has no scope in TOOL_SCOPE (shared/model.ts)`)
    return register(name, config, async (...args: unknown[]) => {
      if (!scopes.some((s) => client.scopes.has(s))) return { isError: true, content: [{ type: "text", text: missingScopeText(name, scopes) }] }
      try {
        return await cb(...args)
      } catch (e) {
        // Someone else's project id (#88): say so plainly; nothing was written.
        if (e instanceof ProjectTakenError) return { isError: true, content: [{ type: "text", text: `${e.message} Nothing was changed.` }] }
        throw e
      }
    })
  }) as typeof server.registerTool
  const who = (agent?: string) => [agent, machine].filter(Boolean).join(" @ ")

  type Prepared = { images: { bytes: Uint8Array; type: string }[]; ids: string[]; admin: boolean }
  /**
   * Check images before anything is written: uploaded ids must be this person's, still pending, and fit on the
   * target (with what it has); base64 images are decoded, checked, and every cap is checked for all of them.
   */
  async function prepareImages(list: { data: string; content_type: string }[] | undefined, ids: string[] = [], target?: { type: AttachmentTarget; id: number }): Promise<Prepared | { error: string }> {
    if ((list?.length ?? 0) + ids.length > MAX_PER_TARGET) return { error: `At most ${MAX_PER_TARGET} images on one note, comment, card or answer (attachments and attachment_ids together).` }
    const pending = await checkPending(env, ids, target)
    if (pending) return { error: `attachment_ids: ${pending} Each id must be your own upload that isn't attached yet: an upload attaches once, so upload the file again for another card or reply.` }
    const pre = await prepareBase64(list)
    return "error" in pre ? pre : { ...pre, ids }
  }
  async function prepareBase64(list: { data: string; content_type: string }[] | undefined): Promise<{ images: { bytes: Uint8Array; type: string }[]; admin: boolean } | { error: string }> {
    const images: { bytes: Uint8Array; type: string }[] = []
    for (const [i, f] of (list ?? []).entries()) {
      const bytes = decodeImageBase64(f.data)
      if (!bytes) return { error: `Image ${i + 1} isn't valid base64.` }
      const checked = checkImage(bytes, f.content_type)
      if (!checked.ok) return { error: `Image ${i + 1}: ${checked.error}` }
      images.push({ bytes, type: checked.info.type })
    }
    if (!images.length) return { images, admin: false }
    if (!uploadsEnabled(env)) return { error: `${UPLOADS_OFF} Send it again without attachments.` }
    const admin = await isAdminPerson(env, me(env))
    const refused = quotaRefusalFor(await readQuota(env), images.map((x) => x.bytes.length), admin)
    if (refused) return { error: `${refused.error} Send it again without attachments, or with fewer.` }
    return { images, admin }
  }

  /** Upload checked base64 images, then attach them and the uploaded ids. Returns a line for the reply ("" when there were none). */
  async function storeImages(pre: Prepared, target: { type: AttachmentTarget; id: number }, name: string) {
    const total = pre.images.length + pre.ids.length
    if (!total) return ""
    const failed: string[] = []
    const ids: string[] = []
    for (const [i, img] of pre.images.entries()) {
      const up = await uploadAttachment(env, img.bytes, img.type, { actor: "agent", name, admin: pre.admin })
      if (up.ok) ids.push(up.attachment.id)
      else failed.push(`image ${i + 1}: ${up.error}`)
    }
    const attached = await attachPending(env, [...ids, ...pre.ids], target)
    if (attached < ids.length + pre.ids.length) failed.push(`${ids.length + pre.ids.length - attached} couldn't be attached (expired, or the item is full)`)
    return failed.length ? `\n${attached} of ${total} images attached. Not attached: ${failed.join("; ")}` : `\n${attached} image${attached === 1 ? "" : "s"} attached.`
  }
  /** Registers a tool whose config (description and schema) is built once per isolate: see `toolConfig`. */
  const tool = <S extends ZodRawShapeCompat>(name: string, config: () => ToolConfig<S>, cb: ToolCallback<S>) => {
    if (only && name !== only) return
    server.registerTool(name, toolConfig(name, config) as ToolConfig<S>, cb)
  }

  tool(
    "ask",
    () => ({
      title: "Ask the user something",
      description: `Put a card in front of the user: a question, an offer of work, an approval, or a task (a to-do for the user). Returns immediately; never wait for the answer. They answer from their phone later, and any agent working on this project picks the answer up via \`check\`.
Write it so it can be answered in seconds without opening links: one-sentence ask, ≤2 lines of why, 2–4 choices with your pick. No answer means still waiting, unless the project applies defaults (see default_action).
Key rules (full guide: skills/norte/writing-cards.md): every choice names who acts ("User merges" / "Agent merges"), never "I" or "you", because they read choices out of context. Put long context in an issue and link it in \`links\`; keep enough in \`details\` to decide on the phone. No jargon. Use blocking only when work is stopped. Choose a priority on purpose: high when waiting has a real cost (a deadline, money, work waiting); very urgent is high plus blocking (see the priority field).
Kinds: ${KINDS.map((k) => `${k.id} (${k.hint})`).join("; ")}.
If the user already declined or answered something similar, you get that back instead of a new card. Set force=true only if it's genuinely different.`,
      inputSchema: {
        project: z.string().describe("Project slug or name, usually the repo name. Created automatically if new."),
        project_name: z.string().optional().describe("Human name for a new project"),
        repo_url: z.string().optional(),
        type: z.enum(CARD_TYPES).default("question").describe("question = pick or say; offer = 'I could do X, want it?'; approval = 'ready, OK?'; task = a to-do only the user can do, answered Done or Can't do (with an optional note). Give a task a concrete ask like 'Test push on your phone' and put the steps in details."),
        ask: z.string().min(3).max(240).describe("One sentence. The card's title."),
        why: z.string().min(3).max(500).describe("At most two lines: why it matters, what each choice means. The first level they read."),
        details: z
          .string()
          .max(6000)
          .optional()
          .describe(
            "Second level, shown only when the user taps 'More context'. Include it whenever the decision isn't trivial: what you looked at, trade-offs per choice, relevant files or numbers, what you'd do next. Plain text or light markdown.",
          ),
        choices: z.array(z.string().max(80)).max(6).optional().describe("2–4 options if it's a choice. Offers default to Yes/Not now/No; tasks to Done/Can't do."),
        recommended: z.string().optional().describe("Your pick, ideally one of the choices. Lets the user answer with one tap."),
        default_action: z.string().min(3).max(300).optional().describe("What you'll do if nobody answers in time. Applies, and is required, only in projects where the user turned on 'Go ahead if I don't answer'. Elsewhere leave it out."),
        default_in_days: z.number().min(0.01).max(60).optional().describe("Days until default_action applies (the project's wait if omitted)."),
        reply_to: z
          .object({
            branch: z.string().optional(),
            thread: z.string().optional().describe("Thread or session URL/ID where the work lives"),
            session: z.string().optional(),
            plan: z.string().optional().describe("What you or the next agent will do with the answer"),
          })
          .optional(),
        links: z.array(linkInput).max(6).optional().describe(`PRs, issues, docs this card is about. ${LINKS_HELP}`),
        follows: z.number().int().optional().describe("Card id this is a second round of. Use it when the user asked for another round or more options after answering: a new card that follows the old one, not a new unrelated card. Both cards then show the chain."),
        from_feedback: z.array(z.number().int()).max(6).optional().describe("Feedback item ids this card comes from. The user sees the card on the item, so they know it was created."),
        kind: z
          .preprocess((v) => (typeof v === "string" ? normalizeKind(v) : v), z.enum(KIND_IDS))
          .describe("Old names `code` and `practical` still work (mapped to architecture and only_you)."),
        effort: z.enum(EFFORT_IDS).describe("tap = seconds; minute = a short answer; think = needs a calm moment"),
        blocking: z.boolean().default(false).describe("True only if work is actually stopped until answered."),
        priority: z.enum(PRIORITY_IDS).default(DEFAULT_PRIORITY).describe(PRIORITY_HELP),
        asked_by: askedBy,
        force: z.boolean().default(false),
        attachment_ids: attachmentIdsInput.describe(`Images for the user to see on the card (screenshots, mockups), by the ids your uploads returned. ${UPLOAD_HOW} ${IMAGES_HELP}`),
        attachments: imagesInput.describe(`Images as base64 in the call, for tiny images only; prefer attachment_ids. ${IMAGES_HELP}`),
      },
      annotations: { readOnlyHint: false, idempotentHint: false },
    }),
    async (a) => {
      if (!canFeedback && a.from_feedback?.length) return { isError: true, content: [{ type: "text" as const, text: needsFeedback("tie a card to feedback items") }] }
      // Images are checked before the card exists, so a bad one (or a cap that is reached) creates nothing.
      const pre = await prepareImages(a.attachments, a.attachment_ids)
      if ("error" in pre) return { ...text(`${pre.error} Nothing was created.`), isError: true }
      const choices = a.type === "task" ? [TASK_DONE, TASK_CANT] : a.choices?.length ? a.choices : a.type === "offer" ? ["Yes", "Not now", "No"] : a.type === "approval" ? ["Approve", "Needs changes"] : []
      const r = await askCard(env, {
        project: a.project,
        projectName: a.project_name,
        repoUrl: a.repo_url,
        type: a.type,
        ask: a.ask,
        why: a.why,
        details: a.details,
        choices,
        recommended: a.recommended,
        defaultAction: a.default_action,
        defaultInDays: a.default_in_days,
        replyTo: a.reply_to,
        links: a.links,
        follows: a.follows,
        fromFeedback: a.from_feedback,
        kind: a.kind,
        effort: a.effort,
        blocking: a.blocking,
        priority: a.priority,
        askedBy: { host: a.asked_by?.host, agent: a.asked_by?.agent, machine },
        force: a.force,
      })
      let msg: string
      let stage: ProjectStage | undefined
      let imageNote = ""
      switch (r.outcome) {
        case "created": {
          const project = r.project
          stage = project.stage
          // Upload, then attach, before the user is told: the push and the card show the images.
          imageNote = await storeImages(pre, { type: "card", id: r.card.id }, who(a.asked_by?.agent))
          if (!project.muted) ctx.waitUntil(notifyOnAsk(env, r.card, !!project.interrupt).then(() => undefined))
          msg = `Card #${r.card.id} is waiting for the user. Carry on with other work: don't wait. Note the ID in your plan. ${noAnswerLine(r.card)}\n${priorityLine(r.card.priority)}`
          break
        }
        case "archived":
          return text(`Project "${r.project.id}" is archived, so no card was created. Leave that undone and carry on with other work. If it should be open again, tell the user in chat: only they can restore it in Norte.`)
        case "needs_default":
          return { ...text(`Nothing was created. In "${r.project.id}" the user lets agents go ahead when nobody answers, so say what you'll do: send it again with default_action.`), isError: true }
        case "merged":
          msg = `A similar card is already waiting: #${r.card.id} "${r.card.ask}". Your ask was added to it. Carry on with other work. ${noAnswerLine(r.card)}`
          break
        case "declined_before":
          msg = `${r.card.answeredBy ? `${r.card.answeredBy} (a member of this shared project, not the owner)` : "The user"} already said no to something similar:\n${canRead ? show(r.card, true) : `#${r.card.id} (reading it needs the "read" scope)`}\nDon't ask again. Leave it, or find another way. If it's genuinely different, ask again with force=true.`
          break
        case "answered_before":
          msg = `${r.card.answeredBy ? `${r.card.answeredBy} (a member of this shared project, not the owner)` : "The user"} already answered something similar:\n${canRead ? show(r.card, true) : `#${r.card.id} (reading it needs the "read" scope)`}\nUse that answer. If it's genuinely different, ask again with force=true.`
          break
      }
      if ((pre.images.length || pre.ids.length) && r.outcome !== "created")
        imageNote = `\nThe images weren't attached: no new card was made.${pre.ids.length ? " Your uploads stay pending for a day; pass the same attachment_ids to update_card to add them to a card." : ""}`
      imageNote += renamedNote(a.project, "project" in r ? r.project.id : r.card.projectId)
      return text(msg + imageNote + (r.outcome === "created" ? (r.relationErrors?.length ? `\nNot related: ${r.relationErrors.join(" ")}` : "") + actorWarning(choices) + taskChoicesWarning(a.type, a.choices) + stageWarning(stage, a.kind, a.effort) + imageCountNote((a.attachments?.length ?? 0) + (a.attachment_ids?.length ?? 0)) : "") + (await foot(a.project)))
    },
  )

  tool(
    "check",
    () => ({
      title: "Check for the user's answers",
      description:
        "Get answers to act on, plus declined/defaulted outcomes and new notes (feedback). Call at the start of a session, before planning, before spawning agents, every so often in long work, and when the user says 'check the answers'. Answered cards stay listed until you `ack` them. The reply ends with a cursor: pass it back as `since` next time to also see everything that changed in between (cards asked, answered, withdrawn, notes added or moved), except your own pickups.",
      inputSchema: {
        project: z.string().optional().describe("Limit to one project (recommended). Omit to see everything."),
        agent: z.string().optional().describe("Your harness/agent name, for the history"),
        compact: z.boolean().default(false).describe("One line per card (id, title, what the user said) instead of the full text. Use `get_card` for the details of one."),
        since: z.number().int().min(0).optional().describe("The cursor from your last `check`. Lists what changed after it (oldest first, up to 30; call again with the new cursor for more). Omit it the first time."),
      },
      annotations: { readOnlyHint: false, idempotentHint: true },
    }),
    async ({ project, agent, compact, since }) => {
      const r = await checkForAgent(env, project, who(agent))
      const fb = canFeedback ? await feedbackPendingForAgent(env, project ? slugify(project) : undefined) : []
      await Promise.all([withRelations(env, [...r.answered, ...r.outcomes, ...r.needsInfo]), withAttachments(env, [...r.answered, ...r.outcomes, ...r.needsInfo])])
      const parts: string[] = []
      const guide = project ? await guidelinesForCheck(env, slugify(project), who(agent)) : null
      const renamed = renamedNote(project, guide?.id)
      if (renamed) parts.push(renamed.trim())
      if (guide?.text) parts.push(guide.text)
      if (r.answered.length) parts.push(`## Answers to act on (${r.answered.length})\n\n${r.answered.map((c) => (compact ? cardLine(c) : show(c, true))).join(compact ? "\n" : "\n\n")}`)
      if (r.outcomes.length) parts.push(`## Outcomes (${r.outcomes.length})\n\n${r.outcomes.map((c) => (compact ? cardLine(c) : show(c, true))).join(compact ? "\n" : "\n\n")}`)
      if (r.needsInfo.length)
        parts.push(
          `## The user needs more context (${r.needsInfo.length})\n\nAnswer their question with \`add_context\` if the card is about your work. The card goes back to them.\n\n${r.needsInfo.map((c) => (compact ? cardLine(c) : show(c))).join(compact ? "\n" : "\n\n")}`,
        )
      if (fb.length)
        parts.push(`## New notes (feedback)\n\n${fb.map((t) => `Thread #${t.id} "${t.title}"${t.isInbox ? INBOX_NOTE : ""}: ${t.unseenByAgent} new item(s)/comment(s). Read with feedback_read.`).join("\n")}`)
      if (!parts.length) parts.push("Nothing new from the user.")
      // After checkForAgent, so the cursor is already past the deliveries this call just logged.
      const ch = await changesForAgent(env, { after: since ?? null, project: project ? slugify(project) : undefined, notes: canFeedback })
      if (ch.reset) parts.push(`Cursor is out of date; use the new one. Changes since ${since} can't be listed (too old, or from another Norte). Re-read what you need with \`list_cards\` or \`feedback_read\`.`)
      else if (since !== undefined) parts.push(ch.changes.length ? `## Changes since ${since} (${ch.changes.length}${ch.more ? "+" : ""})\n\n${ch.changes.map(changeLine).join("\n")}` : `No changes since ${since}.`)
      parts.push(
        `Still waiting on the user: ${r.waiting} card(s).${r.waiting ? " Leave those things undone and carry on with other work." : ""}${r.answered.length ? "\nAfter acting on an answer, call `ack` with one line on what you did. If an answer isn't for your work (different branch/thread), leave it for the right agent." : ""}`,
      )
      parts.push(`Cursor: ${ch.cursor}. ${ch.more ? `More changes are waiting: call \`check\` with since=${ch.cursor}.` : `Pass since=${ch.cursor} next time to see only what changed after this.`}`)
      return text(parts.join("\n\n"))
    },
  )

  tool(
    "ack",
    () => ({
      title: "Say you acted on an answer",
      description:
        "Mark an answered or defaulted card as picked up, with one line on what you did. The user sees it on the card. One card: `card_id` + `what_i_did`. Several: `cards: [{ card_id, what_i_did? }]`, where an item without its own `what_i_did` uses the top-level one. Each card gets its own result line; a card that isn't found doesn't stop the others. At most 15 per call.",
      inputSchema: {
        card_id: z.number().int().optional(),
        what_i_did: z.string().min(3).max(500).optional().describe("One line on what you did. With `cards`, the default for items that don't have their own."),
        cards: z.array(z.object({ card_id: z.number().int(), what_i_did: z.string().min(3).max(500).optional() })).min(1).max(BATCH_MAX).optional(),
        agent: z.string().optional(),
      },
    }),
    async ({ card_id, what_i_did, cards, agent }) => {
      const items = [...(card_id !== undefined ? [{ card_id, what_i_did }] : []), ...(cards ?? [])]
      if (!items.length) return { ...text("Pass `card_id` and `what_i_did`, or `cards: [{ card_id, what_i_did }]`."), isError: true }
      if (items.length > BATCH_MAX) return { ...text(`Too many cards: ${items.length}. Send at most ${BATCH_MAX} per call; nothing was acked.`), isError: true }
      const lines: { ok: boolean; line: string }[] = []
      const todo: { id: number; note: string }[] = []
      for (const it of items) {
        const note = it.what_i_did ?? what_i_did
        if (note) todo.push({ id: it.card_id, note })
        else lines.push({ ok: false, line: `#${it.card_id}: not acked, say what you did (\`what_i_did\`).` })
      }
      const r = todo.length ? await ackCards(env, todo, who(agent)) : { results: [], projects: [] as string[] }
      for (const x of r.results) lines.push(x.ok ? { ok: true, line: `#${x.id} marked picked up.` } : { ok: false, line: x.error === "not found" ? `#${x.id}: not found.` : `#${x.id}: failed (${x.error}), not applied.` })
      const projects = new Set(r.projects)
      return batchReply(lines, await foot(projects.size === 1 ? [...projects][0] : undefined))
    },
  )

  tool(
    "get_card",
    () => ({
      title: "Read one card",
      description: "Full card with its history.",
      inputSchema: { card_id: z.number().int() },
      annotations: { readOnlyHint: true },
    }),
    async ({ card_id }) => {
      const c = await getCard(env, card_id)
      if (!c) return text(`Card #${card_id} not found.`)
      await withAttachments(env, [c])
      // Without the feedback scope, drop history lines about feedback items too.
      const events = (await getEvents(env, c.id)).filter((e) => canFeedback || !/feedback item/i.test(e.body ?? ""))
      const hist = events.map((e) => {
        const line = `- ${fmtDate(e.at)} ${e.actorName ?? e.actor}: ${e.type}${e.body ? ` — ${e.body}` : ""}`
        const images = absolute(client.origin, e.attachments ?? [])
        return images.length ? [line, ...images.map((image) => `  - ${attachmentText(image)}`)].join("\n") : line
      }).join("\n")
      return text(`${show(c, true)}\n\nHistory:\n${hist}`)
    },
  )

  tool(
    "list_cards",
    () => ({
      title: "List cards",
      description: "List cards for a project, e.g. to see what's already waiting before asking, or to recall past decisions. Most pressing first: blocking, then priority.",
      inputSchema: {
        project: z.string().optional(),
        status: z.array(z.enum(CARD_STATUSES)).optional().describe("Default: waiting"),
        kind: z
          .array(z.preprocess((v) => (typeof v === "string" ? normalizeKind(v) : v), z.enum(KIND_IDS)))
          .optional()
          .describe("Only these kinds. Old names `code` and `practical` still work."),
        priority: z.array(z.enum(PRIORITY_IDS)).optional().describe("Only these priorities"),
        query: z.string().optional().describe("Search text in ask/why/answer"),
        limit: z.number().int().min(1).max(100).default(30),
        compact: z.boolean().default(false).describe("One line per card instead of the full text. Use `get_card` for one card's details."),
      },
      annotations: { readOnlyHint: true },
    }),
    async ({ project, status, kind, priority, query, limit, compact }) => {
      const cards = await listCards(env, {
        projectId: project ? slugify(project) : undefined,
        status: status ?? ["waiting"],
        kind,
        priority,
        order: "focus",
        q: query,
        limit,
        includeDeferred: true,
      })
      return text(cards.length ? (compact ? cards.map(cardLine).join("\n") : cards.map((c) => show(c)).join("\n\n")) : "No cards match.")
    },
  )

  tool(
    "search",
    () => ({
      title: "Search everything",
      description:
        "Full-text search over cards (ask, why, details, answers, follow-ups), notes, called feedback here (threads, items, comments) and projects. Best matches first, grouped by type, with a snippet around the match. Use it to find an earlier decision or a feedback note; then `get_card` or `feedback_read` with the id. Words match as whole words (stemmed), the last one as a prefix. Leave `query` out to list by filter, newest first, across all threads and projects: `tag=bug status=[new,seen,in_progress] project=norte` is every open bug in one call (notes and cards only). `url` finds notes shared from a page: any form of the link matches ('was this already shared?').",
      inputSchema: {
        query: z.string().optional().describe("Words to find. All of them must match. Leave out to list by filter."),
        type: z.array(z.enum(SEARCH_TYPES)).optional().describe("Limit to project, card or feedback. Default: all (without a query: cards and notes)."),
        project: z.string().optional().describe("Only this project"),
        status: z
          .array(z.string())
          .optional()
          .describe("Only hits with one of these statuses: card (waiting, answered, …), feedback item (new, seen, in_progress, addressed, wont_do) or thread (open, closed). Leaves out projects."),
        tag: z.enum(NOTE_TAGS).optional().describe("Only notes with this tag"),
        priority: z.enum(PRIORITY_IDS).optional().describe("Only cards with this priority"),
        kind: z.preprocess((v) => (typeof v === "string" ? normalizeKind(v) : v), z.enum(KIND_IDS)).optional().describe("Only cards of this kind"),
        after: z.string().optional().describe("Created on or after this date or time (ISO, like 2026-12-01)"),
        before: z.string().optional().describe("Created before this date or time (ISO)"),
        url: z.string().optional().describe("Only notes shared from this page"),
        limit: z.number().int().min(1).max(50).default(8).describe("Per type"),
      },
      annotations: { readOnlyHint: true },
    }),
    async ({ query, type, project, status, tag, priority, kind, after, before, url, limit }) => {
      const when = (v: string | undefined) => (v === undefined ? undefined : Date.parse(v))
      const [afterMs, beforeMs] = [when(after), when(before)]
      if (Number.isNaN(afterMs) || Number.isNaN(beforeMs)) return text(`Couldn't read the date. Use an ISO date like 2026-12-01.`)
      // No feedback scope, no feedback hits: ask the search for projects and cards only.
      // A note-only filter (tag, url) has nothing to find without it.
      const types = canFeedback ? type : (type ?? [...SEARCH_TYPES]).filter((t) => t !== "feedback")
      const filters = { tag, priority, cardKind: kind, after: afterMs, before: beforeMs, url }
      const q = query?.trim() ?? ""
      const empty = { q, projects: [], cards: [], feedback: [] }
      // The tag and link filters only match notes, so without the feedback scope they match nothing.
      const r =
        (types && types.length === 0) || (!canFeedback && (tag || url))
          ? empty
          : q || hasFilter({ q, project, status, ...filters })
            ? await search(env, { q, type: types, project: project ? slugify(project) : undefined, status, limit, ...filters })
            : null
      if (!r) return text("Give words to find, or a filter (project, status, tag, priority, kind, after, before, url).")
      const plain = (t: string) => t.split(MARK_OPEN).join("**").split(MARK_CLOSE).join("**")
      const line = (h: SearchHit) => {
        const where = h.projectId ? ` [${h.projectId}]` : ""
        const snip = h.snippet ? `\n  ${plain(h.snippet)}` : ""
        if (h.kind === "project") return `- project ${h.id}: ${plain(h.title)}${snip}`
        if (h.kind === "card") return `- card #${h.id}${where} (${h.status}): ${plain(h.title)}${snip}`
        const what = h.kind === "thread" ? "thread" : h.kind === "item" ? `item #${h.id} in thread` : `comment on item #${h.itemId} in thread`
        const tagged = h.kind === "item" && h.tag ? ` [${h.tag}]` : ""
        const from = h.kind === "item" && h.sourceUrl ? `\n  from ${h.sourceTitle ? `${h.sourceTitle} ` : ""}<${h.sourceUrl}>` : ""
        return `- feedback ${what} #${h.threadId}${where}${tagged} (${h.status}): ${h.kind === "thread" ? plain(h.title) : h.title}${snip}${from}`
      }
      const parts = [
        r.projects.length && `Projects:\n${r.projects.map(line).join("\n")}`,
        r.cards.length && `Cards (get_card):\n${r.cards.map(line).join("\n")}`,
        r.feedback.length && `Feedback (feedback_read with the thread id):\n${r.feedback.map(line).join("\n")}`,
      ].filter(Boolean)
      return text(parts.length ? parts.join("\n\n") : q ? `Nothing found for "${q}".` : "No matches.")
    },
  )

  tool(
    "decisions",
    () => ({
      title: "What the user already decided",
      description:
        "Past answers and declines for a project: Norte's memory. Read before asking, and when starting work on a project.",
      inputSchema: { project: z.string(), query: z.string().optional(), limit: z.number().int().min(1).max(100).default(20) },
      annotations: { readOnlyHint: true },
    }),
    async ({ project, query, limit }) => {
      const cards = await listCards(env, {
        projectId: slugify(project),
        status: ["answered", "picked_up", "declined"],
        q: query,
        limit,
        includeDeferred: true,
      })
      await withRelations(env, cards)
      return text(cards.length ? cards.map((c) => show(c, true)).join("\n\n") : "No decisions recorded for this project yet.")
    },
  )

  tool(
    "link",
    () => ({
      title: "Link a card or feedback item to an issue, PR, card or feedback item",
      description: `Attach one link to a card or a feedback item, in any status, without rewriting it. Use it when work leads to an issue or PR (\`link card_id=12 url=<PR url> state=open\`), and again to update the state (same target, even by a different URL form: it updates, nothing is duplicated). Re-linking keeps what you don't send: the key, title and state stay, and the reply shows the result. State can't be cleared, only changed. The user sees a small chip with the key and state; agents later see it in \`check\`, \`get_card\` and \`feedback_read\`. Pass exactly one of card_id or feedback_item_id.
Norte targets: pass \`url=card:12\` or \`url=feedback:7\` to tie it to another card or feedback item, with \`relation\` = ${RELATION_KINDS.join(" | ")} (default related). follows: this card is a second round of card:N. from_feedback: this card came from feedback:N (or pass the feedback item and card:N). Both sides show it. ${LINKS_HELP}`,
      inputSchema: {
        card_id: z.number().int().optional(),
        feedback_item_id: z.number().int().optional(),
        url: z.string().describe("An http(s) URL, or card:<id> / feedback:<id> for something in Norte"),
        relation: z.enum(RELATION_KINDS).optional().describe("Only for card:/feedback: targets. Default related."),
        title: z.string().max(120).optional().describe("Short title, e.g. the PR title"),
        state: z.enum(LINK_STATES).optional(),
        agent: z.string().optional(),
      },
    }),
    async ({ card_id, feedback_item_id, url, relation, title, state, agent }) => {
      if ((card_id === undefined) === (feedback_item_id === undefined)) return text("Pass exactly one of card_id or feedback_item_id.")
      const target = parseTarget(url)
      if (!canFeedback && (feedback_item_id !== undefined || target?.type === "feedback")) return { isError: true, content: [{ type: "text" as const, text: needsFeedback("link feedback items") }] }
      if (target) {
        const self = card_id !== undefined ? { type: "card" as const, id: card_id } : { type: "feedback" as const, id: feedback_item_id! }
        // The card's history row and the event are written with the relation, in one batch.
        const r = await addRelation(env, self, target, relation ?? "related", { by: who(agent) })
        if (!r.ok) return text(`Not linked: ${r.error}`)
        const label = (x: { type: string; id: number }) => (x.type === "card" ? `card #${x.id}` : `feedback item ${x.id}`)
        return text(r.created ? `Linked ${label(r.from)} → ${label(r.to)} (${r.kind}).` : `Already linked: ${label(r.from)} → ${label(r.to)} (${r.kind}).`)
      }
      const link = normalizeLink({ url, title, state })
      if (!link) return text("Not linked: url must be an http(s) URL, or card:<id> / feedback:<id>.")
      if (card_id !== undefined) {
        const c = await addCardLink(env, card_id, link, who(agent))
        const merged = c?.links.find((x) => linkIdentity(x) === linkIdentity(link)) ?? link
        return text(c ? `Linked ${linkText(merged)} to card #${card_id}.` : `Card #${card_id} not found.`)
      }
      const merged = await addItemLink(env, feedback_item_id!, link)
      return text(merged ? `Linked ${linkText(merged)} to feedback item ${feedback_item_id}.` : `Feedback item ${feedback_item_id} not found.`)
    },
  )

  tool(
    "update_card",
    () => ({
      title: "Add to a waiting card",
      description: "Fix or add to a card that's still waiting: correct its `ask` (title), `why` or `details`, add links, images or a note, or change your default_action, blocking flag or priority, or snooze it (`snooze_until`: an ISO time, \"tomorrow\" for 24 hours from now, or \"none\" to take the snooze off; it only hides the card from their queue). A changed ask is logged in the card's history. Once the user has answered, the ask, why, details, priority and snooze can't change: to put an answered card back with the user, use `reopen`.",
      inputSchema: {
        card_id: z.number().int(),
        ask: z.string().min(3).max(240).optional().describe("Replaces the card's title. Only while the card is waiting."),
        why: z.string().min(3).max(500).optional().describe("Replaces the short reason"),
        details: z.string().max(6000).optional().describe("Replaces the second-level context"),
        links: z.array(linkInput).optional().describe(`Added to existing links. ${LINKS_HELP}`),
        default_action: z.string().optional(),
        default_in_days: z.number().min(0.01).max(60).optional(),
        blocking: z.boolean().optional(),
        priority: z.enum(PRIORITY_IDS).optional().describe(PRIORITY_HELP),
        note: z.string().optional().describe("A short update the user sees in the card's history"),
        snooze_until: z.string().optional().describe('Hide the waiting card from the user until then: an ISO date-time, "tomorrow" (24 hours from now) or "none" to take the snooze off.'),
        attachment_ids: attachmentIdsInput.describe(`Images added to the card (kept alongside any it has), by the ids your uploads returned. Only while the card is waiting. ${UPLOAD_HOW} ${IMAGES_HELP}`),
        attachments: imagesInput.describe(`Images as base64 in the call, for tiny images only; prefer attachment_ids. Only while the card is waiting. ${IMAGES_HELP}`),
        agent: z.string().optional(),
      },
    }),
    async ({ card_id, agent, attachments, attachment_ids, ...patch }) => {
      // Images are checked, and the card's room for them counted, before anything changes or is uploaded.
      let pre: Prepared = { images: [], ids: [], admin: false }
      if (attachments?.length || attachment_ids?.length) {
        const cur = await getCard(env, card_id)
        if (!cur) return text(`Card #${card_id} not found.`)
        if (cur.status !== "waiting" && cur.status !== "needs_info") return { ...text(`Nothing changed. Card #${card_id} is ${cur.status.replace("_", " ")}, so images can't be added.`), isError: true }
        const had = Number((await env.DB.prepare(`SELECT COUNT(*) AS n FROM attachments WHERE target_type = 'card' AND target_id = ?`).bind(card_id).first<{ n: number }>())?.n ?? 0)
        const adding = (attachments?.length ?? 0) + (attachment_ids?.length ?? 0)
        if (had + adding > MAX_PER_TARGET) return { ...text(`Nothing changed. Card #${card_id} has ${had} images; at most ${MAX_PER_TARGET} fit on one card.`), isError: true }
        const p = await prepareImages(attachments, attachment_ids, { type: "card", id: card_id })
        if ("error" in p) return { ...text(`${p.error} Nothing changed.`), isError: true }
        pre = p
      }
      let snooze: number | null | undefined
      if (patch.snooze_until !== undefined) {
        const v = patch.snooze_until.trim().toLowerCase()
        snooze = v === "none" ? null : v === "tomorrow" ? Date.now() + 86_400_000 : Date.parse(patch.snooze_until)
        if (snooze !== null && (!Number.isFinite(snooze) || snooze <= Date.now() || snooze > Date.now() + 90 * 86_400_000))
          return { ...text('Nothing changed. `snooze_until` must be an ISO date-time up to 90 days ahead, "tomorrow" or "none".'), isError: true }
        const cur = await getCard(env, card_id)
        if (cur && cur.status !== "waiting" && cur.status !== "needs_info") return { ...text(`Nothing changed. Card #${card_id} is ${cur.status.replace("_", " ")}, so it can't be snoozed. Use \`reopen\` to put it back with the user.`), isError: true }
      }
      let c = await updateCardByAgent(
        env,
        card_id,
        {
          ask: patch.ask,
          why: patch.why,
          details: patch.details,
          links: patch.links,
          defaultAction: patch.default_action,
          defaultInDays: patch.default_in_days,
          blocking: patch.blocking,
          priority: patch.priority,
          note: patch.note,
        },
        who(agent),
      )
      if (c && snooze !== undefined && (snooze ?? null) !== c.deferredUntil) c = (await deferCard(env, card_id, snooze, who(agent) || "agent")) ?? c
      const closed = c && c.status !== "waiting" && c.status !== "needs_info"
      const locked = [patch.ask && "Ask", patch.why && "Why", patch.details && "Details", patch.priority && "Priority"].filter(Boolean)
      const ignored = closed && locked.length ? `\n(${locked.join(", ")} not changed: the card is no longer waiting.)` : ""
      const imageNote = c ? await storeImages(pre, { type: "card", id: c.id }, who(agent)) : ""
      return text(c ? (canRead ? `Updated.${ignored}${imageNote}\n${show(c)}` : `Updated #${c.id}.${ignored}${imageNote}`) : `Card #${card_id} not found.`)
    },
  )

  tool(
    "reopen",
    () => ({
      title: "Put an answered card back with the user",
      description:
        "Reopen a card you asked that the user answered, declined, or that defaulted (or that you already acked) because the work needs a second look: the card goes back to waiting with your `reason` in its history, and their earlier answer stays there too. Use it when the same question needs a new answer (their answer didn't work out, new facts). If it's a different question or a follow-up round, ask a new card with `follows` instead: it keeps their first answer as the record. Reopening is for the same question, and where the project applies defaults, the wait starts again (`default_in_days`, default 3).",
      inputSchema: {
        card_id: z.number().int(),
        reason: z.string().min(3).max(500).describe("Why it's back with the user: what changed or what didn't work. They read this first."),
        default_in_days: z.number().min(0.01).max(60).default(3).describe("Days until your default_action applies, in projects that apply defaults"),
        agent: z.string().optional(),
      },
    }),
    async ({ card_id, reason, default_in_days, agent }) => {
      const r = await reopenCardByAgent(env, card_id, reason, default_in_days, who(agent) || "agent")
      if (!r) return text(`Card #${card_id} not found.`)
      if (!r.ok) return { ...text(`Not reopened: ${r.error}`), isError: true }
      return text(`#${card_id} is back with the user (waiting). Carry on; don't wait.${await foot(r.card.projectId)}`)
    },
  )

  tool(
    "add_context",
    () => ({
      title: "Answer the user's request for more context",
      description:
        "When the user taps 'Ask for more' on a card, it shows in `check` with their question. Answer it here: plain words, what they need to decide. Optionally replace the card's details, and update your pick (`recommended`, `choices`) if your answer changed it. The card goes back to them as waiting.",
      inputSchema: {
        card_id: z.number().int(),
        answer: z.string().min(3).max(4000).describe("Your answer to their question"),
        details: z.string().max(6000).optional().describe("Replace the second-level context, if it should change"),
        recommended: z.string().max(80).optional().describe("Your pick, if your answer changed it. Replaces the card's 'agent's pick' and shows on the card. Send an empty string to clear it. If you change `choices` and leave this out, the old pick is cleared when it's no longer a choice."),
        choices: z.array(z.string().max(80)).max(6).optional().describe("Replace the choices, if they changed. Send the full list."),
        agent: z.string().optional(),
      },
    }),
    async ({ card_id, answer, details, recommended, choices, agent }) => {
      const c = await addContext(env, card_id, { answer, details, recommended, choices }, who(agent))
      if (!c) return text(`Card #${card_id} not found.`)
      return text(`Added. #${c.id} is back with the user (${AGENT_STATUS[c.status]}). Carry on; don't wait.${await foot(c.projectId)}`)
    },
  )

  tool(
    "withdraw",
    () => ({
      title: "Withdraw a card",
      description: "Take back a waiting card you no longer need (decided yourself, no longer relevant).",
      inputSchema: { card_id: z.number().int(), reason: z.string().min(3), agent: z.string().optional() },
    }),
    async ({ card_id, reason, agent }) => {
      const c = await withdrawCard(env, card_id, reason, who(agent))
      return text(c ? `#${c.id}: ${AGENT_STATUS[c.status]}.` : `Card #${card_id} not found.`)
    },
  )

  tool(
    "projects",
    () => ({
      title: "List projects",
      description: "Projects in Norte with how much is waiting, their stage (building or live), what agents may do without asking (merge, deploy, production data, spending), what no answer means there, and guidelines. Follow them. Archived projects are not listed.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    }),
    async () => {
      const ps = await listProjects(env)
      return text(
        ps.length
          ? ps
              .map(
                (p) =>
                  `${p.id} — ${p.name} [${p.stage}${p.muted ? ", muted" : ""}]: ${p.waiting} waiting, ${p.answered} answered${p.repoUrl ? ` · ${p.repoUrl}` : ""}${p.aliases.length ? ` · old slugs, still working: ${p.aliases.join(", ")}` : ""}\n  ${STAGE_TEXT[p.stage]}\n  ${autonomyText(p)}\n  ${silenceText(p)}${p.guidelines ? `\n  Guidelines: ${p.guidelines.replace(/\n/g, "\n  ")}` : ""}${p.settingsOwnerAt == null ? "\n  the user hasn't set stage or guidelines yet: propose them with set_project." : ""}`,
              )
              .join("\n")
          : "No projects yet. They're created by `ask`.",
      )
    },
  )

  tool(
    "set_project",
    () => ({
      title: "Create or describe a project",
      description:
        "Create a project or set its name, description and repo URL. `new_slug` renames the project's slug (its id, e.g. after the repo is renamed; owner only): every card, note and setting moves to it, and the old slug keeps working as an alias. For a project the user hasn't set up in the app yet, you may also propose its stage (building or live) and guidelines (Markdown: how autonomous agents are here, what needs a card). Once the user saves stage or guidelines in the app they are theirs: this tool then refuses those two fields, and you ask with a card instead. You may also set its image (`icon`: base64 plus content type, at most 64 KB; the repo's favicon or app icon) until the user uploads or removes one in the app. What agents may do alone (merge, deploy, production data, money, going ahead without an answer) is set only in the app.",
      inputSchema: {
        project: z.string(),
        name: z.string().optional(),
        description: z.string().optional(),
        repo_url: z.string().optional(),
        new_slug: z
          .string()
          .optional()
          .describe("A new slug for an existing project: lowercase letters, numbers and dashes (other text is turned into one). Not another project's slug or old slug."),
        stage: z.enum(PROJECT_STAGES).optional().describe("building: agents decide anything easy to change later. live: real users, ask before risky changes. Only while the user hasn't set it."),
        guidelines: z.string().optional().describe(`Markdown, at most ${GUIDELINES_MAX} characters; empty clears them. Only while the user hasn't set them.`),
        icon: z
          .object({ data: z.string().describe("The image file, base64."), content_type: z.enum(ICON_TYPES) })
          .optional()
          .describe("The project's logo: the repo's favicon or app icon, the smallest square PNG or SVG, at most 64 KB (also WebP, JPEG). Only until the user uploads or removes one in the app."),
      },
    }),
    async ({ project, name, description, repo_url, new_slug, stage, guidelines, icon, ...rest }) => {
      // Unknown fields reach here only for this tool (see `toolConfig`), so an attempt at an app-only setting is refused, not dropped.
      const appOnly = Object.keys(rest).filter((k) => APP_ONLY.test(k))
      if (appOnly.length)
        return { ...text(`Nothing changed. ${appOnly.join(", ")}: only the user can set what agents may do alone and whether they go ahead without an answer, in the app. Don't work around it; ask with a card if it matters.`), isError: true }
      if (guidelines !== undefined && guidelines.trim().length > GUIDELINES_MAX)
        return text(`Nothing changed. Guidelines can be at most ${GUIDELINES_MAX} characters (this is ${guidelines.trim().length}). Link a doc for the rest.`)
      let iconBytes: Uint8Array | null = null
      let iconType: IconType | null = null
      if (icon) {
        iconBytes = decodeBase64(icon.data)
        const checked = iconBytes ? checkIcon(iconBytes, icon.content_type) : ({ ok: false, error: "The icon data is not valid base64." } as const)
        if (!checked.ok) return text(`Nothing changed. ${checked.error}`)
        iconType = checked.type
      }
      // A rename needs a project to rename: never create one under the old slug just to move it.
      if (new_slug !== undefined && !(await getProject(env, slugify(project)))) return { ...text(`Nothing changed. There's no project "${slugify(project)}" to rename.`), isError: true }
      let p = await upsertProject(env, { project, name, description, repoUrl: repo_url })
      let note = renamedNote(project, p.id)
      let failed = false
      if (new_slug !== undefined) {
        const r = await renameProjectSlug(env, p.id, new_slug)
        if (!r.ok) {
          failed = true
          note += `\nDid not rename: ${r.error}${name || description || repo_url ? " Other fields were saved." : ""}`
        } else if (r.id !== r.from) {
          p = (await getProject(env, r.id)) ?? p
          note += `\nRenamed the slug from "${r.from}" to "${r.id}". Every card, note and setting moved with it. "${r.from}" keeps working as an old slug; use "${r.id}" from now on.`
        }
      }
      if (icon && iconBytes && iconType) {
        const r = await setIconFromAgent(env, p.id, iconBytes, iconType)
        if (r === "set") {
          p = (await getProject(env, p.id)) ?? p
          note += "\nSet the project image. The user can replace or remove it in the app."
        } else if (r === "refused") note += `\nDid not change the image: ${ICON_OWNER_REFUSAL}${name || description || repo_url ? " Other fields were saved." : ""}`
      }
      if (stage !== undefined || guidelines !== undefined) {
        const r = await proposeProjectSettings(env, p.id, { stage, guidelines })
        const what = [stage !== undefined && "stage", guidelines !== undefined && "guidelines"].filter(Boolean).join(" and ")
        if (r === "set") {
          p = (await getProject(env, p.id)) ?? p
          note += `\nSet ${what}. The user can change them in the app.`
        } else if (r === "refused") note += `\nDid not change ${what}: ${OWNER_SETTINGS_REFUSAL}${name || description || repo_url ? " Name, description and repo URL were saved." : ""}`
      }
      return { ...text(`Project ${p.id} — ${p.name} [${p.stage}]${p.repoUrl ? ` · ${p.repoUrl}` : ""}${note}`), ...(failed ? { isError: true } : {}) }
    },
  )

  // ---------- feedback threads ----------

  tool(
    "feedback_threads",
    () => ({
      title: "List notes threads (feedback)",
      description: "The user's long-running notes threads (feedback; the Notes tab in the app), with how many items/comments you haven't seen.",
      inputSchema: { project: z.string().optional(), include_closed: z.boolean().default(false) },
      annotations: { readOnlyHint: true },
    }),
    async ({ project, include_closed }) => {
      const ts = await listThreads(env, { projectId: project ? slugify(project) : undefined, status: include_closed ? undefined : "open" })
      return text(
        ts.length
          ? ts.map((t) => `#${t.id} "${t.title}"${t.isInbox ? INBOX_NOTE : ""}${t.projectId ? ` [${t.projectId}]` : ""} — ${t.itemCount} items, ${t.unseenByAgent} unseen by agents${t.status === "closed" ? " (closed)" : ""}`).join("\n")
          : "No notes threads.",
      )
    },
  )

  tool(
    "get_attachment",
    () => ({
      title: "See an image",
      description:
        "One image from a card, an answer, a note or a comment, as image content. Use it when you can't fetch the image URL yourself; with HTTP, GET the URL with your Norte bearer token instead. Ids come from `get_card`, `check` and `feedback_read`.",
      inputSchema: { id: z.string().uuid().describe("The image id") },
      annotations: { readOnlyHint: true },
    }),
    async ({ id }) => {
      const a = await visibleAttachment(env, id)
      const isNote = a?.target === "feedback_item" || a?.target === "feedback_comment"
      if (!a || (isNote && !canFeedback)) return { ...text(`Image ${id} not found.`), isError: true }
      const obj = await env.ATTACHMENTS?.get(a.r2Key)
      if (!obj) return { ...text(`Image ${id} not found.`), isError: true }
      const bytes = new Uint8Array(await obj.arrayBuffer())
      let bin = ""
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
      return { content: [{ type: "image" as const, data: btoa(bin), mimeType: a.contentType }, { type: "text" as const, text: attachmentText({ ...a, url: absolute(client.origin, [a])[0].url }) }] }
    },
  )

  tool(
    "upload_link",
    () => ({
      title: "Get a link to upload an image",
      description:
        "Upload an image file (a screenshot) without a key or base64. Returns one-time links and the shell command to run; each link takes one image within 10 minutes. The command prints an id for `attachment_ids`. Without a shell, only a tiny image fits, as base64 in `attachments`.",
      inputSchema: { count: z.number().int().min(1).max(MAX_PER_TARGET).default(1).describe("How many images: one link each") },
    }),
    async ({ count }) => {
      const no = (t: string) => ({ ...text(`${t} No link was made.`), isError: true })
      // Say now what the upload would say, before the agent runs anything. The upload checks it all again.
      if (!uploadsEnabled(env)) return no(UPLOADS_OFF)
      const refused = quotaRefusalFor(await readQuota(env), Array<number>(count).fill(1), await isAdminPerson(env, me(env)))
      if (refused) return no(refused.error)
      const t = now()
      const tokens = await createUploadLinks(env, client.grant ?? {}, client.scopes, count, t)
      if (!tokens) return no(`That's over ${LINKS_PER_HOUR} upload links in an hour, the limit. Try again later, or go on without the image.`)
      const url = `${client.origin ?? ""}/api/attachments`
      const many = count > 1
      const files = many ? tokens.map((_, i) => `shot${i + 1}.png`).join(" ") : "shot.png"
      return text(`${many ? `${count} upload links, one image each` : "One upload link, for one image"}. ${many ? "Each works" : "It works"} once, until ${fmtDate(t + LINK_TTL_MS)}. Treat it as a secret: don't put it in cards, files or commits.

With the norte skill's helper (resizes, then prints ${many ? "one id per line" : "the id"}):
<norte skill folder>/scripts/norte-upload.sh ${files} ${tokens.map((k) => `--link '${url}#${k}'`).join(" ")}

Without it (at most ${MAX_FILE_BYTES / 1024 / 1024} MB; the reply has the \`id\`)${many ? ", once per image, each with its own token" : ""}:
curl -sS '${url}' -H 'Authorization: Bearer ${tokens[0]}' -H 'Content-Type: application/octet-stream' --data-binary @shot.png

Then pass \`attachment_ids: ["<id>"]\` to ask, update_card or feedback_reply. If an upload is refused, its link is used up: fix the cause and ask for a new one. No shell, or it can't reach Norte? Send a tiny image as base64 in \`attachments\`, or go on without it.`)
    },
  )

  tool(
    "feedback_read",
    () => ({
      title: "Read a notes thread (feedback)",
      description:
        "Read a notes (feedback) thread. Items and comments you haven't seen are marked [NEW]. Items carry a tag in brackets (bug, idea, ui, task, question) when there is one: auto means a model chose it, otherwise the user did. Set mark_seen=true once you've taken them in (new items move to 'seen').",
      inputSchema: { thread_id: z.number().int(), mark_seen: z.boolean().default(true), only_open: z.boolean().default(false).describe("Hide addressed/won't-do items") },
    }),
    async ({ thread_id, mark_seen, only_open }) => {
      const t = await getThread(env, thread_id)
      if (!t) return text(`Thread #${thread_id} not found.`)
      const items = only_open ? t.items.filter((i) => i.status !== "addressed" && i.status !== "wont_do") : t.items
      const body = items
        .map((i) => {
          const isNew = i.author === "me" && !i.seenByAgentAt
          const images = (list: Attachment[], pad: string) => absolute(client.origin, list).map((x) => `\n${pad}image ${attachmentText(x)}`).join("")
          const comments = i.comments
            .map((m) => `    ${m.author === "me" && !m.seenByAgentAt ? "[NEW] " : ""}${m.author === "me" ? "User" : (m.authorName ?? "agent")}: ${m.body}${images(m.attachments ?? [], "      ")}`)
            .join("\n")
          const links = [...i.relations.map((x) => `    ${relationText(x)}`), ...i.links.map((l) => `    link ${linkText(l)}`)].join("\n")
          const tag = i.tag ? ` [${i.tag}${i.tagSource === "auto" ? ", auto" : ""}]` : ""
          const note = i.statusNote ? `\n    status note: ${i.statusNote}` : ""
          const source = i.sourceUrl ? `\n    shared from: ${i.sourceTitle ? `${i.sourceTitle} ` : ""}<${i.sourceUrl}>` : ""
          return `- ${isNew ? "[NEW] " : ""}item ${i.id} "${i.title}"${tag} (${i.status}) ${i.author === "me" ? "User" : (i.authorName ?? "agent")}: ${i.body}${images(i.attachments ?? [], "    ")}${note}${source}${links ? `\n${links}` : ""}${comments ? `\n${comments}` : ""}`
        })
        .join("\n")
      if (mark_seen) await markSeenByAgent(env, thread_id)
      const hasImages = t.items.some((i) => i.attachments?.length || i.comments.some((m) => m.attachments?.length))
      return text(`# ${t.thread.title}${t.thread.description ? `\n${t.thread.description}` : ""}\n\n${body || "No items yet."}${hasImages ? `\n\nImages: ${IMAGES_HOW}.` : ""}`)
    },
  )

  tool(
    "feedback_reply",
    () => ({
      title: "Reply on a feedback item",
      description: `Comment on an item (a question back, or what you did). The user sees agent comments highlighted. \`attachment_ids\` adds images you uploaded, e.g. one screenshot of the fix. Attach only what is needed: usually one, at most three.`,
      inputSchema: {
        item_id: z.number().int(),
        body: z.string().min(1),
        agent: z.string().optional(),
        attachment_ids: attachmentIdsInput,
        attachments: imagesInput,
      },
    }),
    async ({ item_id, body, agent, attachments, attachment_ids }) => {
      const pre = await prepareImages(attachments, attachment_ids)
      if ("error" in pre) return { ...text(`${pre.error} Nothing was posted.`), isError: true }
      const commentId = await addComment(env, item_id, body, "agent", who(agent))
      if (!commentId) return text(`Note ${item_id} not found (it may have been deleted).`)
      return text(`Comment added.${await storeImages(pre, { type: "feedback_comment", id: commentId }, who(agent))}`)
    },
  )

  tool(
    "feedback_status",
    () => ({
      title: "Set feedback item statuses",
      description: "Move an item to seen / in_progress / addressed / wont_do. The optional note shows as one muted line under the status; it does not post a comment (use `feedback_reply` for a real reply), and a change without a note clears the old note. When you make a card from an item, pass `from_feedback` to `ask` so the user sees the card on the item. Pass `link` (the issue or PR URL) in the same call when the item leads to one: set it with in_progress, and again with addressed and `link_state` merged/closed. The user sees status and linked issues/PRs at a glance. Several items in one call: `items: [{ item_id, status, note?, link?, link_title?, link_state? }]`; each gets its own result and a bad id doesn't stop the rest. At most 15 per call. " + LINKS_HELP,
      inputSchema: {
        item_id: z.number().int().optional(),
        status: z.enum(FEEDBACK_STATUSES).optional(),
        note: z.string().optional(),
        link: z.string().optional().describe("Issue or PR URL this item led to. Same as the `link` tool, in one call."),
        link_title: z.string().max(120).optional().describe("Short title for the link, e.g. the PR title"),
        link_state: z.enum(LINK_STATES).optional().describe("open | draft | merged | closed, if you know it"),
        items: z
          .array(
            z.object({
              item_id: z.number().int(),
              status: z.enum(FEEDBACK_STATUSES),
              note: z.string().optional(),
              link: z.string().optional(),
              link_title: z.string().max(120).optional(),
              link_state: z.enum(LINK_STATES).optional(),
            }),
          )
          .min(1)
          .max(BATCH_MAX)
          .optional()
          .describe("Several items at once. Same fields as the single call."),
        agent: z.string().optional(),
      },
    }),
    async ({ item_id, status, note, link, link_title, link_state, items }) => {
      if ((item_id === undefined) !== (status === undefined)) return { ...text("Pass `item_id` and `status` together, or use `items`. Nothing was changed."), isError: true }
      const all = [...(item_id !== undefined && status ? [{ item_id, status, note, link, link_title, link_state }] : []), ...(items ?? [])]
      if (!all.length) return { ...text("Pass `item_id` and `status`, or `items: [{ item_id, status }]`."), isError: true }
      if (all.length > BATCH_MAX) return { ...text(`Too many items: ${all.length}. Send at most ${BATCH_MAX} per call; nothing was changed.`), isError: true }
      const lines: { ok: boolean; line: string }[] = []
      const todo: { id: number; status: (typeof all)[number]["status"]; note?: string; link?: Link | null }[] = []
      for (const it of all) {
        const parsed = it.link ? normalizeLink({ url: it.link, title: it.link_title, state: it.link_state }) : null
        if (it.link && !parsed) lines.push({ ok: false, line: `Item ${it.item_id}: not changed, link must be an http(s) URL.` })
        else todo.push({ id: it.item_id, status: it.status, note: it.note, link: parsed })
      }
      const byId = new Map(todo.map((t) => [t.id, t.status]))
      for (const r of todo.length ? await setItemStatuses(env, todo) : []) {
        lines.push(
          r.ok
            ? { ok: true, line: `Item ${r.id} → ${byId.get(r.id)}.${r.link ? ` Linked ${linkText(r.link)}.` : ""}` }
            : { ok: false, line: r.error === "not found" ? `Item ${r.id}: not found.` : `Item ${r.id}: failed (${r.error}), not applied.` },
        )
      }
      return batchReply(lines)
    },
  )

  tool(
    "feedback_update",
    () => ({
      title: "Retag or move notes (feedback)",
      description:
        "Fix where a note lives or what it's tagged. `tag`: bug | idea | ui | task | question, or \"none\" to clear it. `thread_id` moves it to another thread; `project` moves it to that project's General thread (e.g. a shared link that landed in the wrong General thread). The user's text is never edited, and a tag you set sticks (the auto-tagger won't change it). Several notes in one call: `items: [{ item_id, tag?, thread_id?, project? }]`; each gets its own result and a bad id doesn't stop the rest. At most 15 per call. Agents don't create notes: this only changes existing ones.",
      inputSchema: {
        item_id: z.number().int().optional(),
        tag: z.enum([...NOTE_TAGS, "none"]).optional(),
        thread_id: z.number().int().optional().describe("Move to this thread"),
        project: z.string().optional().describe("Move to this project's General thread. Not with thread_id."),
        items: z
          .array(z.object({ item_id: z.number().int(), tag: z.enum([...NOTE_TAGS, "none"]).optional(), thread_id: z.number().int().optional(), project: z.string().optional() }))
          .min(1)
          .max(BATCH_MAX)
          .optional()
          .describe("Several notes at once. Same fields as the single call."),
        agent: z.string().optional(),
      },
    }),
    async ({ item_id, tag, thread_id, project, items }) => {
      const all = [...(item_id !== undefined ? [{ item_id, tag, thread_id, project }] : []), ...(items ?? [])]
      if (!all.length) return { ...text("Pass `item_id` with `tag`, `thread_id` or `project`, or `items: [...]`."), isError: true }
      if (all.length > BATCH_MAX) return { ...text(`Too many items: ${all.length}. Send at most ${BATCH_MAX} per call; nothing was changed.`), isError: true }
      const lines: { ok: boolean; line: string }[] = []
      for (const it of all) {
        const what = `Note ${it.item_id}`
        if (it.tag === undefined && it.thread_id === undefined && !it.project) lines.push({ ok: false, line: `${what}: nothing to change. Pass tag, thread_id or project.` })
        else if (it.thread_id !== undefined && it.project) lines.push({ ok: false, line: `${what}: pass thread_id or project, not both.` })
        else {
          try {
            const exists = await env.DB.prepare(`SELECT 1 AS x FROM feedback_items WHERE id = ? AND deleted_at IS NULL AND id IN ${VISIBLE_ITEMS}`)
              .bind(it.item_id, me(env))
              .first()
            if (!exists) {
              lines.push({ ok: false, line: `${what}: not found (it may have been deleted).` })
              continue
            }
            const done: string[] = []
            if (it.tag !== undefined) {
              await setItemTag(env, it.item_id, it.tag === "none" ? null : it.tag, "agent")
              done.push(it.tag === "none" ? "tag cleared" : `tagged ${it.tag}`)
            }
            if (it.thread_id !== undefined || it.project) {
              const to = it.thread_id !== undefined ? { threadId: it.thread_id } : { projectId: slugify(it.project!) }
              let dest: number | null
              try {
                dest = await moveItem(env, it.item_id, to, fetch, { byAgent: true })
              } catch (e) {
                if (!(e instanceof MoveRefusedError)) throw e
                lines.push({ ok: false, line: `${what}: ${done.length ? `${done[0]}, but ` : ""}not moved. ${e.message}` })
                continue
              }
              if (dest === null) {
                lines.push({ ok: false, line: `${what}: ${done.length ? `${done[0]}, but ` : ""}not moved (no such ${"threadId" in to ? "thread" : "project"}).` })
                continue
              }
              done.push(`moved to thread #${dest}`)
            }
            lines.push({ ok: true, line: `${what}: ${done.join(", ")}.` })
          } catch (e) {
            lines.push({ ok: false, line: `${what}: failed (${e instanceof Error ? e.message : String(e)}), not applied.` })
          }
        }
      }
      return batchReply(lines)
    },
  )

  if (!only) cacheToolList(server)
  return server
}

/** For tests: forget the per-isolate caches. */
export function resetMcpCaches() {
  toolConfigs.clear()
  toolList = null
}

/** The one tool an `initialize`-only server registers. Any tool would do. */
export const INITIALIZE_TOOL = "check"

export async function handleMcp(request: Request, env: Env, client: McpClient, ctx: ExecutionContext) {
  // Building the server registers every tool and schema, which is the costly part. A POST that holds
  // only notifications (like `notifications/initialized`) needs no reply, so answer 202 without it.
  let only: string | undefined
  if (request.method === "POST") {
    const body = await request.clone().json().catch(() => undefined)
    const msgs = Array.isArray(body) ? body : body === undefined ? [] : [body]
    if (msgs.length > 0 && msgs.every((m) => m && typeof m === "object" && typeof m.method === "string" && !("id" in m))) {
      return new Response(null, { status: 202 })
    }
    // One call to a known tool: register just that tool. Anything else (a batch, tools/list, an
    // unknown name) gets the full server, so errors and listings stay the SDK's own.
    const name = msgs.length === 1 && msgs[0]?.method === "tools/call" ? msgs[0].params?.name : undefined
    if (typeof name === "string" && Object.hasOwn(TOOL_SCOPE, name)) only = name
    // `initialize` answers with the server's name, capabilities and instructions, not its tools: one tool
    // gives the same answer (it's what declares the `tools` capability) without building every schema (#83).
    else if (msgs.length === 1 && msgs[0]?.method === "initialize") only = INITIALIZE_TOOL
  }
  const server = buildServer(env, { ...client, origin: client.origin ?? (env.BETTER_AUTH_URL || new URL(request.url).origin) }, ctx, only)
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  await server.connect(transport)
  return transport.handleRequest(request)
}
