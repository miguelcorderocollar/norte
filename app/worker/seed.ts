import { ACTION_KIND } from "@shared/voice"
import { ackCard, addContext, addMyNote, answerCard, askCard, declineCard, deferCard, ensureGeneralThread, requestMoreInfo, updateProjectSettings, upsertProject, withdrawCard, type AskInput } from "./cards"
import { me, type Env } from "./env"
import { addComment, addItem, addItemLink, createThread, markSeenByAgent, setItemStatus, setItemTag, updateThread } from "./feedback"
import { setIconFromApp } from "./project-icon"
import { attachPending, deleteAttachments, uploadAttachment } from "./attachments"
import type { AttachmentTarget } from "@shared/model"
import { inboxThreadId } from "./routing"
import { saveSettings } from "./settings"

const NORTE_BASE = {
  project: "norte",
  links: ["https://github.com/miguelcorderocollar/norte"],
  askedBy: { host: "claude-code", agent: "norte-builder", machine: "laptop" },
  force: true,
} satisfies Partial<AskInput>

const TABLES = ["voice_call_actions", "voice_calls", "card_events", "relations", "cards", "feedback_comments", "feedback_items", "feedback_threads", "notifications", "project_icons", "project_aliases", "projects"]

/**
 * Demo data for every state the screens show: Norte's own questions (round 2), round 1's decisions as history,
 * an Examples project, and `seedStates` (more projects, every card state, note threads, the Inbox, calls).
 * Deterministic: after `reset` the ids start at 1 again, so `/cards/1` is always the same card. Local dev only.
 */
/** `origin`: where the app is served, for the demo images (the dev server serves `public/`). */
export async function seed(env: Env, reset = false, origin?: string) {
  if (reset) {
    // Images go too (rows and the local bucket's objects): what they belonged to is being wiped.
    const { results: files } = await env.DB.prepare(`SELECT id, r2_key FROM attachments`).all<{ id: string; r2_key: string }>()
    await deleteAttachments(env, files).catch(() => {})
    await env.DB.batch(TABLES.map((t) => env.DB.prepare(`DELETE FROM ${t}`)))
    // Start ids at 1 again. D1 may refuse sqlite_sequence; then ids just keep counting.
    await env.DB.prepare(`DELETE FROM sqlite_sequence WHERE name IN (${TABLES.map(() => "?").join(", ")})`)
      .bind(...TABLES)
      .run()
      .catch(() => {})
  }
  const existing = await env.DB.prepare(`SELECT COUNT(*) AS n FROM cards`).first<{ n: number }>()
  if ((existing?.n ?? 0) > 0) return { skipped: true, reason: "Database already has cards." }

  // Demo data is for screenshots and trying things out: the welcome tour would sit on top of every screen.
  await saveSettings(env, { welcomeSeen: true })

  await upsertProject(env, {
    project: "norte",
    name: "Norte",
    description: "Agents get lost. This is the direction.",
    repoUrl: "https://github.com/miguelcorderocollar/norte",
  })

  // Round 1, as answered on 2026-12-13: kept as history so `decisions` returns them.
  const round1: [string, string, string][] = [
    ["Where does an answer go when the agent that asked is gone?", "Mailbox addressed to the work", "Yes, the mailbox. I'm usually not there."],
    ["How do agents reliably get answers back?", "Skill + hook + piggyback", "A skill that checks at coordination points. I'll also say 'check the answers' when I sit down."],
    ["What do we build first?", "One-week probe", "Not an ugly probe page: a real first version with every area working, run locally."],
    ["Where does Norte run?", "Cloudflare", "Cloudflare free tier. I want to try it."],
    ["Phone app: PWA, native or bot?", "PWA", "PWA. I'm on Android; a native app later would start there."],
    ["How should voice work?", "Voice notes, transcribed", "Both typing and voice notes. OpenRouter for transcription. Don't keep the audio."],
    ["How should notifications work?", "Two calm digests a day", "Digests by default, plus settings: every card, hourly, free windows like evenings."],
    ["How does 'meet me in my mood' work?", "Fixed list agents fill", "You decide the kinds. Keep 'what do you feel like' but also a full browse with projects and filters."],
  ]
  for (const [ask, pick, said] of round1) {
    const r = await askCard(env, {
      ...NORTE_BASE,
      type: "question",
      ask,
      why: "Round 1 of the Norte decision sheet (docs/DECISIONS.md).",
      choices: [pick],
      recommended: pick,
      defaultAction: `Go with ${pick}.`,
      kind: "direction",
      effort: "minute",
    })
    if (r.outcome !== "created") continue
    await answerCard(env, r.card.id, { text: said, via: "voice" })
    await ackCard(env, r.card.id, "Recorded in docs/DECISIONS.md and built into v0.", "norte-builder @ laptop")
  }

  // Round 2: real open questions about Norte itself.
  const round2: Omit<AskInput, "project">[] = [
    {
      type: "question",
      ask: "Does this plan read well?",
      why: "A sample with **Markdown**, a table, an image and a diagram, to check rich details.",
      choices: ["Looks good", "Needs changes"],
      recommended: "Looks good",
      details:
        "## Plan\n\n- Step one\n- Step two with `code` and a [link](https://example.com)\n\n| Option | Cost | Time |\n| --- | --- | --- |\n| A | $0 | 1h |\n| B | $5 | 10m |\n\n![Sketch](https://placehold.co/600x300/png)\n\n```mermaid\nflowchart LR\n  Ask --> Card --> Answer --> Work\n```\n\n<script>alert(1)</script>",
      defaultAction: "Go with the plan.",
      kind: "review",
      effort: "tap",
    },
    {
      type: "question",
      ask: "Keep these 6 kinds: direction, architecture, design & UI, review, ideas, only you?",
      why: "You asked me to be critical. I added Direction (what/why/scope) and Review (check something done), and kept a kind for things only you can do (Only you).",
      choices: ["Keep the 6", "Split Code out of Architecture", "Drop Review"],
      recommended: "Keep the 6",
      details:
        "Why these and not others:\n\n• Direction: what to build, scope, priorities. Most of what agents should ask you.\n• Architecture: structure, data, tech choices, how something is implemented. Expensive to undo.\n• Design & UI: look, feel, flows, words. Taste.\n• Review: check something that's done (PRs, a page, a doc).\n• Ideas: open-ended offers and possibilities.\n• Only you: accounts, keys, money. Only you can do it.\n\nDropped from earlier drafts: 'bug' (agents should fix, not ask) and 'urgent' (that's the blocking flag, not a kind). Effort (tap, a minute, real thinking) is separate, so 'something quick' works across all kinds.",
      defaultAction: "Keep the 6 and revisit after two weeks of real cards.",
      kind: "direction",
      effort: "tap",
    },
    {
      type: "question",
      ask: "What should the app open on?",
      why: "Right now Home shows 'What do you feel like?' doors, and Browse has the full list with filters.",
      choices: ["Doors (as now)", "The browse list", "Doors, with the list below"],
      recommended: "Doors (as now)",
      defaultAction: "Keep the doors on Home and Browse one tap away.",
      kind: "design",
      effort: "tap",
    },
    {
      type: "offer",
      ask: "Post answers back into the T3 thread that asked, when it still exists?",
      why: "Pull via `check` works for everything. Posting into the T3 thread would wake that agent sooner.",
      recommended: "Yes",
      details:
        "Today an answer waits until an agent calls `check`: at session start, before planning, or when you say 'check the answers'. If the asking T3 thread is still open, Norte could also post the answer into it, so that agent continues straight away.\n\nCost: a small adapter that calls T3's thread tools from the Worker, plus storing the thread ID on the card (agents already send it in reply_to). Risk: answers landing in threads that moved on; the adapter would only post if the thread is idle.",
      defaultAction: "Leave it out of v0; agents pick answers up with `check`.",
      kind: "architecture",
      effort: "minute",
      replyTo: { plan: "Build a T3 delivery adapter using the T3 thread tools." },
    },
    {
      type: "question",
      ask: "Can agents add items to feedback threads, or only you?",
      why: "Agents can already reply and set statuses. Letting them add items means they can ask for feedback on something specific.",
      choices: ["Agents too, marked as theirs", "Only me"],
      recommended: "Agents too, marked as theirs",
      defaultAction: "Allow it, clearly marked as from an agent.",
      kind: "direction",
      effort: "tap",
    },
    {
      type: "offer",
      ask: "Install the Norte skill and MCP server in Claude Code, Codex and T3 on this laptop?",
      why: "It's how agents learn to ask and check. While Norte only runs locally, agents can reach it only when the dev server is up.",
      recommended: "Yes",
      defaultAction: "Leave the install script for you to run (scripts/install-agent-setup.sh).",
      kind: "only_you",
      effort: "tap",
    },
    {
      type: "question",
      ask: "When do we put Norte on Cloudflare?",
      why: "Local is enough to iterate. Phone push and agents on other machines need it deployed (or a tunnel).",
      choices: ["After a few days of local use", "As soon as possible", "When the phone flow feels right"],
      recommended: "After a few days of local use",
      details:
        "What deploying needs from you: a Cloudflare account (free), `npx cf login`, then `npm run deploy`. I'd then set the secrets (VAPID keys, OpenRouter key) and put the app behind Cloudflare Access so only you can open it, with /mcp left open for agents' tokens. About 30 minutes together. Steps are in docs/RUNNING.md.",
      defaultAction: "Keep iterating locally; ask again after the first feedback round.",
      kind: "only_you",
      effort: "tap",
    },
    {
      type: "task",
      ask: "Test push on your phone",
      why: "Turn on notifications in Settings and tell me whether the test notification arrives.",
      choices: ["Done", "Can't do"],
      defaultAction: "Leave push as untested and keep going.",
      kind: "only_you",
      effort: "minute",
    },
    {
      type: "task",
      ask: "Add the Cloudflare token to the repo secrets",
      why: "The deploy check needs it in GitHub. Only you can paste it.",
      choices: ["Done", "Can't do"],
      defaultAction: "Skip the deploy check for now.",
      kind: "only_you",
      effort: "minute",
      priority: "high",
    },
    {
      type: "task",
      ask: "Try Norte on the train and say if the offline chip shows",
      why: "Turn on airplane mode, answer a card, then turn it off.",
      choices: ["Done", "Can't do"],
      defaultAction: "Leave offline mode as untested.",
      kind: "only_you",
      effort: "minute",
    },
    {
      type: "approval",
      ask: "Transcription with openai/whisper-large-v3-turbo through OpenRouter: OK?",
      why: "About $0.0002 a minute, good at Spanish and English. You can change it in Settings.",
      recommended: "Approve",
      defaultAction: "Use it.",
      kind: "only_you",
      effort: "tap",
    },
    {
      type: "question",
      ask: "How should a deferred card come back?",
      why: "'Not now' currently hides a card until a time you pick (tonight, tomorrow, the weekend). It could also come back when you next open that project.",
      choices: ["At the time I pick", "When I open that project", "Both"],
      recommended: "At the time I pick",
      defaultAction: "Keep the time-based snooze.",
      kind: "design",
      effort: "minute",
    },
    {
      type: "offer",
      ask: "Later: a follow-up agent in the cloud that can dig into GitHub when you ask for more?",
      why: "Today 'Ask for more' waits for the agent that works on the project. A cloud agent could answer straight away, from the repo, PRs and the card's history.",
      choices: ["Yes, next", "Yes, after v0 settles", "No"],
      recommended: "Yes, after v0 settles",
      details:
        "Your idea, from your voice note. How it could work:\n\n1. You tap 'Ask for more' and type or say the question.\n2. If no agent answers within a few minutes, Norte starts a short-lived agent (Claude via the API, running in the Worker) with read-only GitHub access to that project: files, PRs, issues, CI.\n3. It sees the card, its details and history, answers with add_context, and cites what it looked at. You can keep asking; each answer is another level of context.\n4. It never acts on the work. It only explains.\n\nNeeds: a GitHub token with read access, an Anthropic API key, a per-day spend cap. Roughly cents per question.\n\nFor now, 'Ask for more' sends the question back to the project's agents, and the card shows 'Asked for more' until one answers.",
      defaultAction: "Keep it as a documented future feature; 'Ask for more' goes to the project's agents.",
      kind: "ideas",
      effort: "minute",
    },
  ]
  for (const c of round2) await askCard(env, { ...NORTE_BASE, ...c })

  // A few clearly-labelled examples in a second project, so filters and doors have something to show.
  await upsertProject(env, { project: "examples", name: "Examples", description: "Sample cards. Delete when you have real ones." })
  const examples: Omit<AskInput, "project">[] = [
    {
      type: "question",
      ask: "Example: Postgres or SQLite for the sync service?",
      why: "SQLite is simpler to run; Postgres if we expect more than one writer.",
      choices: ["SQLite", "Postgres"],
      recommended: "SQLite",
      details:
        "The sync service writes one row per device every few minutes. A single SQLite file handles that easily. Postgres would matter if the web app starts writing to the same tables, which isn't planned.\n\nSwitching later: the storage layer is behind one interface, about a day of work.",
      defaultAction: "Use SQLite; revisit if a second writer appears.",
      kind: "architecture",
      effort: "minute",
      blocking: true,
      priority: "high",
      replyTo: { branch: "feat/sync", plan: "Write the storage layer with the chosen database." },
    },
    {
      type: "approval",
      ask: "Example: PR #12 is green and ready. Merge?",
      why: "Adds the export button. Tests pass; one visual change on the settings page.",
      recommended: "Approve",
      defaultAction: "Leave it open.",
      kind: "review",
      effort: "tap",
      priority: "high",
      links: [
        { url: "https://github.com/miguelcorderocollar/norte/pull/12", title: "Add the export button", state: "open" },
        { url: "https://github.com/miguelcorderocollar/norte/pull/13", state: "draft" },
        { url: "https://github.com/miguelcorderocollar/norte/pull/11", state: "merged" },
        { url: "https://github.com/miguelcorderocollar/norte/pull/10", state: "closed" },
        { url: "https://github.com/miguelcorderocollar/norte/issues/9", state: "open" },
        { url: "https://github.com/miguelcorderocollar/norte/issues/8", state: "closed" },
        "https://linear.app/acme/issue/ENG-42/export-button",
      ],
    },
    {
      type: "question",
      ask: "Example: What should the empty state say when there's nothing waiting?",
      why: "It's the screen you'll see most on a good day.",
      choices: ["Nothing is waiting. Go outside.", "All clear.", "Nothing needs you right now."],
      recommended: "Nothing needs you right now.",
      defaultAction: "Use 'Nothing needs you right now.'",
      kind: "design",
      effort: "think",
      priority: "low",
    },
  ]
  for (const c of examples) {
    await askCard(env, {
      ...c,
      project: "examples",
      askedBy: { host: "codex", agent: "example", machine: "vps" },
      force: true,
    })
  }
  // Show what a follow-up looks like: asked for more, and an agent answered.
  const { results } = await env.DB.prepare(`SELECT id FROM cards WHERE ask LIKE 'Example: Postgres%' LIMIT 1`).all<{ id: number }>()
  if (results[0]) {
    await requestMoreInfo(env, results[0].id, "Who would the second writer be?")
    await addContext(
      env,
      results[0].id,
      { answer: "Most likely the web app, if it ever edits sync settings directly. Nothing planned does. If it happens, the storage interface lets us move to Postgres in about a day." },
      "example @ vps",
    )
  }

  const fb = await createThread(env, {
    title: "Norte v0: first impressions",
    description: "Add anything as you use it, whenever. Agents read this thread, mark what they've seen, and reply.",
    project: "norte",
  })
  const first = await addItem(
    env,
    fb.thread.id,
    "This is where long feedback lives. Add items as you go; I'll mark each one seen, reply, and say when it's addressed.",
    "agent",
    "norte-builder @ laptop",
  )
  await addItemLink(env, first, { provider: "github", kind: "pr", key: "norte#1", url: "https://github.com/miguelcorderocollar/norte/pull/1", state: "merged" })
  await addItemLink(env, first, { provider: "github", kind: "issue", key: "norte#3", url: "https://github.com/miguelcorderocollar/norte/issues/3" })
  const paths = await seedStates(env, fb.thread.id, origin)
  await seedCalls(env)
  return { seeded: true, paths }
}

const svgIcon = (bg: string, fg: string, glyph: string) =>
  new TextEncoder().encode(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${bg}"/><path d="${glyph}" fill="${fg}"/></svg>`,
  )
const COMPASS = "M32 10 40 32 32 54 24 32Z"
const PEAK = "M8 50 26 22 36 36 42 28 56 50Z"

/**
 * Everything else a screen can be in: projects with image and built-in icons (one live, one archived),
 * cards in every status (answered, picked up, declined, defaulted, withdrawn, needs info, snoozed, tasks done
 * and not), a very long title, a card with the user's note and a follow-up, and note threads with tags, every
 * status, comments, unread agent replies, a closed thread and an Inbox note. Returns paths worth opening.
 */
async function seedStates(env: Env, firstThreadId: number, origin?: string) {
  const DAY = 86_400_000
  const by = (agent: string, host = "claude-code") => ({ host, agent, machine: "laptop" })

  // Projects: Norte gets an image icon, Trailmap is live with an image, Shop API uses a built-in icon.
  await setIconFromApp(env, "norte", svgIcon("#1f2937", "#f97316", COMPASS), "image/svg+xml")
  await updateProjectSettings(env, "norte", { stage: "building", guidelines: "Building: decide what's easy to change later. Ask about money, secrets and taste." })
  await updateProjectSettings(env, "examples", { icon: "star", accent: "chart-4" })
  await upsertProject(env, { project: "trailmap", name: "Trailmap", description: "Hiking routes that work offline.", repoUrl: "https://github.com/example/trailmap" })
  await setIconFromApp(env, "trailmap", svgIcon("#166534", "#dcfce7", PEAK), "image/svg+xml")
  await updateProjectSettings(env, "trailmap", { stage: "live", guidelines: "Live: ask before anything users can see. Small fixes: just do them.", allowDeploy: false })
  // Trailmap was renamed from "hike-planner" (#255): its old slug still reaches it.
  await env.DB.prepare(`INSERT OR IGNORE INTO project_aliases (alias, project_id, created_at) VALUES ('hike-planner', 'trailmap', ?)`).bind(Date.now()).run()
  await upsertProject(env, { project: "shop-api", name: "Shop API", description: "Orders and payments for the store." })
  await updateProjectSettings(env, "shop-api", { icon: "shopping", accent: "chart-2", allowSpend: true, spendCapUsd: 20, applyDefaults: true, defaultWaitDays: 3 })
  await upsertProject(env, { project: "old-blog", name: "Old blog", description: "Archived. Kept for its history." })
  await updateProjectSettings(env, "old-blog", { icon: "book", archived: true })

  const ask = async (input: AskInput) => {
    const r = await askCard(env, { force: true, ...input })
    if (r.outcome !== "created") throw new Error(`seed: ${input.ask} was ${r.outcome}`)
    return r.card.id
  }
  const trail = { project: "trailmap", askedBy: by("maps-agent") }
  const shop = { project: "shop-api", askedBy: by("orders-builder", "codex") }

  // Answered, not picked up yet.
  const answered = await ask({ ...trail, type: "question", ask: "Metric or imperial by default?", why: "Most early users are in Europe.", choices: ["Metric", "Imperial", "Follow the phone"], recommended: "Follow the phone", defaultAction: "Follow the phone setting.", kind: "design", effort: "tap" })
  await answerCard(env, answered, { choice: "Follow the phone", via: "text" })
  // Answered with text and voice, then picked up by an agent.
  const picked = await ask({ ...trail, type: "approval", ask: "Offline maps are ready. Merge PR #48?", why: "Tests pass and the preview works with no signal.", recommended: "Approve", defaultAction: "Leave the PR open.", kind: "review", effort: "tap", links: [{ url: "https://github.com/example/trailmap/pull/48", title: "Offline maps", state: "merged" }] })
  await answerCard(env, picked, { choice: "Approve", text: "Looks great on my phone. Ship it.", via: "voice" })
  await ackCard(env, picked, "Merged #48 and deployed.", "maps-agent @ laptop")
  // Declined with a reason.
  const declined = await ask({ ...shop, type: "offer", ask: "Add a loyalty points system?", why: "Customers asked twice. About two days of work.", recommended: "Yes", defaultAction: "Leave it in the backlog.", kind: "ideas", effort: "minute", priority: "low" })
  await declineCard(env, declined, "Not this year. Payments first.")
  // Went with the default: Shop API lets agents go ahead without an answer, and the date passed. Everywhere else cards wait (#264).
  const defaulted = await ask({ ...shop, type: "question", ask: "Round prices to .99?", why: "Common in shops; some find it cheap-looking.", choices: ["Round to .99", "Keep exact prices"], recommended: "Keep exact prices", defaultAction: "Keep exact prices.", kind: "design", effort: "tap" })
  await env.DB.prepare(`UPDATE cards SET status = 'defaulted', default_at = ?, answered_at = ? WHERE id = ?`).bind(Date.now() - DAY, Date.now() - DAY, defaulted).run()
  // Withdrawn by the agent.
  const withdrawn = await ask({ ...shop, type: "question", ask: "Stripe or Paddle?", why: "Both handle EU VAT.", choices: ["Stripe", "Paddle"], recommended: "Stripe", defaultAction: "Use Stripe.", kind: "architecture", effort: "minute" })
  await withdrawCard(env, withdrawn, "Found the answer in the repo: Stripe is already set up.", "orders-builder @ laptop")
  // Waiting on the agent: The user asked for more and nobody answered yet.
  const needsInfo = await ask({ ...shop, type: "question", ask: "Send a receipt email after every order?", why: "The provider is set up. It only needs a yes and the wording.", choices: ["Yes, plain text", "Yes, with the logo", "Not yet"], recommended: "Yes, plain text", defaultAction: "Skip receipts for now.", kind: "direction", effort: "tap" })
  await requestMoreInfo(env, needsInfo, "What does a plain-text receipt look like?")
  // Snoozed until tomorrow.
  const snoozed = await ask({ ...trail, type: "question", ask: "Show elevation in feet for US users?", why: "Only matters once the app is in the US store.", choices: ["Yes", "No"], recommended: "Yes", defaultAction: "Follow the phone's units.", kind: "design", effort: "tap" })
  await deferCard(env, snoozed, Date.now() + DAY)
  // Tasks: one done, one can't do, one waiting.
  const taskDone = await ask({ ...shop, type: "task", ask: "Add the payment test key in the dashboard", why: "Only you can sign in there. Checkout tests wait on it.", defaultAction: "Keep checkout tests skipped.", kind: "only_you", effort: "minute" })
  await answerCard(env, taskDone, { choice: "Done", via: "text" })
  const taskCant = await ask({ ...trail, type: "task", ask: "Try the offline map on a real walk", why: "GPS drift can't be tested from a desk.", defaultAction: "Ship with simulator tests only.", kind: "only_you", effort: "think" })
  await answerCard(env, taskCant, { choice: "Can't do", text: "Raining all week. Try next weekend.", via: "text" })
  // A very long title, a blocking card with the user's note, and a second round that follows an earlier card.
  const long = await ask({
    ...trail,
    type: "question",
    ask: "The route import from GPX, KML and the three popular hiking apps works, but two of them drop waypoints with names longer than 64 characters: truncate the names, or keep them and show a warning?",
    why: "Truncating is invisible to users but loses text; the warning is honest but adds a screen.",
    choices: ["Truncate quietly", "Keep and warn", "Keep and wrap the text in the list"],
    recommended: "Keep and wrap the text in the list",
    defaultAction: "Keep the names and wrap them.",
    kind: "design",
    effort: "think",
    priority: "high",
  })
  const blocking = await ask({ ...shop, type: "question", ask: "Which currency do prices start in?", why: "Checkout can't be finished without it.", choices: ["EUR", "USD", "GBP"], recommended: "EUR", defaultAction: "Use EUR.", kind: "direction", effort: "tap", blocking: true, priority: "high" })
  await addMyNote(env, blocking, "Ask Ana which one the accountant prefers.")
  const second = await ask({ ...trail, type: "question", ask: "Imperial: show miles with one decimal?", why: "Follows your answer on units.", choices: ["One decimal", "Whole miles"], recommended: "One decimal", defaultAction: "One decimal.", kind: "design", effort: "tap", follows: answered, priority: "low" })

  // Notes: The user's notes in the first thread, with tags, every status, links and comments.
  const t = firstThreadId
  const n1 = await addItem(env, t, "The card list jumps when an answer syncs. It should stay where I was.", "me")
  await setItemTag(env, n1, "bug")
  await setItemStatus(env, n1, "in_progress", "agent", "Working on it in #12.")
  await addItemLink(env, n1, { provider: "github", kind: "pr", key: "norte#12", url: "https://github.com/miguelcorderocollar/norte/pull/12", state: "open" })
  await addComment(env, n1, "Found it: the list re-sorts on every sync. A fix is in the PR.", "agent", "norte-builder @ laptop")
  const n2 = await addItem(env, t, "Could the home screen show **what changed since yesterday**?\n\n- new cards\n- answers agents picked up\n- notes with replies", "me")
  await setItemTag(env, n2, "idea")
  await setItemStatus(env, n2, "addressed", "agent", "Shipped as the Latest widget.")
  await addComment(env, n2, "Love it, thanks.", "me")
  const n3 = await addItem(env, t, "Dark mode text on the tab bar is too faint.", "me")
  await setItemTag(env, n3, "ui")
  await setItemStatus(env, n3, "wont_do", "agent", "It matches the contrast guideline; changing it breaks the light theme.")
  const n4 = await addItem(env, t, "Why does the digest come at 8 and not 9?", "me")
  await setItemTag(env, n4, "question")
  await markSeenByAgent(env, t, [n4])
  await addItem(env, t, "Remind me to rename the Examples project.", "me")
  await addItem(env, t, "I added a short guide on how cards are grouped. Tell me if it reads well.", "agent", "norte-builder @ laptop")

  // A project thread, a closed thread, and an unfiled note in the Inbox.
  const generalId = await ensureGeneralThread(env, "trailmap")
  const tn = await addItem(env, generalId, "Route colours are hard to tell apart in sunlight. Try thicker lines.", "me", undefined, { sourceUrl: "https://example.com/trailmap/route/42", sourceTitle: "Ridge loop" })
  await setItemTag(env, tn, "ui")
  const closed = await createThread(env, { title: "Launch checklist", description: "Things to check before the store launch.", project: "trailmap" })
  await addItem(env, closed.thread.id, "Store screenshots in both themes.", "me")
  await updateThread(env, closed.thread.id, { status: "closed" })
  const inbox = await inboxThreadId(env)
  await addItem(env, inbox, "Look into a widget for the lock screen.", "me")

  // Images (#91): an agent's screenshot on a waiting card, a photo with an answer, a photo on a note and on a comment.
  const withImage = await ask({ ...trail, type: "question", ask: "Is the new map legend clear?", why: "Screenshot from the preview build. The legend moved to the bottom sheet.", choices: ["Clear", "Move it back"], recommended: "Clear", defaultAction: "Keep the bottom sheet.", kind: "design", effort: "tap" })
  await seedImage(env, origin, "promo/focus-light.webp", { type: "card", id: withImage }, "agent")
  await seedImage(env, origin, "promo/cards-dark.webp", { type: "card", id: withImage }, "agent")
  await seedImage(env, origin, "promo/home-light.webp", { type: "card_answer", id: picked }, "me")
  await seedImage(env, origin, "promo/notes-light.webp", { type: "feedback_item", id: tn }, "me")

  const rich = await env.DB.prepare(`SELECT id FROM cards WHERE ask = 'Does this plan read well?'`).first<{ id: number }>()
  return {
    home: "/",
    cards: "/cards",
    cardRich: `/cards/${rich?.id}`,
    cardBlocking: `/cards/${blocking}`,
    cardLongTitle: `/cards/${long}`,
    cardFollowUp: `/cards/${second}`,
    cardNeedsInfo: `/cards/${needsInfo}`,
    cardSnoozed: `/cards/${snoozed}`,
    cardAnswered: `/cards/${answered}`,
    cardWithImages: `/cards/${withImage}`,
    cardPickedUp: `/cards/${picked}`,
    cardDeclined: `/cards/${declined}`,
    cardDefaulted: `/cards/${defaulted}`,
    cardWithdrawn: `/cards/${withdrawn}`,
    taskDone: `/cards/${taskDone}`,
    taskCantDo: `/cards/${taskCant}`,
    notes: "/notes",
    notesThread: `/notes/${t}`,
    notesProject: `/notes/${generalId}`,
    notesClosed: `/notes/${closed.thread.id}`,
    notesInbox: `/notes/${inbox}`,
    projects: "/projects",
    projectLive: "/projects/trailmap",
    callHistory: "/call/history",
    settings: "/settings",
  }
}

/** Recorded calls with their actions, for checking the summary and history screens. Local dev only; no OpenAI involved. */
export async function seedCalls(env: Env) {
  const { results: cards } = await env.DB.prepare(`SELECT id, project_id FROM cards ORDER BY id LIMIT 12`).all<{ id: number; project_id: string }>()
  if (!cards.length) return { skipped: true, reason: "Seed cards first." }
  // A second project, so the history filter has something to filter.
  const second = await askCard(env, {
    project: "bike-app",
    projectName: "Bike app",
    type: "question",
    ask: "Which map style for the ride screen?",
    why: "Sample card for call history.",
    choices: ["Light", "Dark"],
    defaultAction: "Light",
    kind: "ideas",
    effort: "tap",
    force: true,
  })
  if (second.outcome === "created" || second.outcome === "merged") cards.push({ id: second.card.id, project_id: "bike-app" })
  const t = Date.now()
  const plan: { ago: number; secs: number; cost: number; summary: string; acts: [string, number][] }[] = [
    { ago: 3_600_000, secs: 412, cost: 0.19, summary: "Answered two, snoozed one, left a note on the voice card.", acts: [["answer_card", 0], ["answer_card", 1], ["snooze_card", 2], ["add_note", 3]] },
    { ago: 30 * 3_600_000, secs: 185, cost: 0.08, summary: "Asked for more on one card and declined another.", acts: [["ask_for_more", cards.length - 1], ["decline_card", cards.length - 1], ["add_feedback", -1]] },
    { ago: 4 * 86_400_000, secs: 62, cost: 0.03, summary: "Nothing was changed.", acts: [] },
  ]
  for (const p of plan) {
    const started = t - p.ago
    const row = await env.DB.prepare(`INSERT INTO voice_calls (person, started_at, ended_at, seconds, summary, cost_usd) VALUES (?, ?, ?, ?, ?, ?) RETURNING id`)
      .bind(me(env), started, started + p.secs * 1000, p.secs, p.summary, p.cost)
      .first<{ id: number }>()
    for (const [tool, i] of p.acts) {
      const c = i >= 0 ? cards[i % cards.length] : null
      const kind = ACTION_KIND[tool]
      await env.DB.prepare(`INSERT INTO voice_call_actions (call_id, kind, tool, card_id, project_id, text, at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .bind(row!.id, kind, tool, c?.id ?? null, c?.project_id ?? null, tool, started + 30_000)
        .run()
    }
  }
  return { ok: true, calls: plan.length, second: second.outcome }
}

/** A demo image from the app's own promo pictures, stored like an upload. Skipped quietly when the bucket or the file isn't there. */
async function seedImage(env: Env, origin: string | undefined, path: string, target: { type: AttachmentTarget; id: number }, actor: "me" | "agent") {
  try {
    const res = origin ? await fetch(`${origin}/${path}`) : await env.ASSETS.fetch(new Request(`http://assets.local/${path}`))
    if (!res.ok) return
    const up = await uploadAttachment(env, new Uint8Array(await res.arrayBuffer()), "image/webp", { actor, name: actor === "agent" ? "maps-agent @ laptop" : null, admin: true })
    if (up.ok) await attachPending(env, [up.attachment.id], target)
  } catch (e) {
    console.warn("seed image skipped:", e instanceof Error ? e.message : e)
  }
}
