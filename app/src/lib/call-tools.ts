// The tools the voice agent can call. They run here, on the phone, through the same signed-in API as the rest of the app.
// Nothing asks for a confirmation: a tool that changes something runs as soon as it is called, and the action
// shows on the call screen with a chime and, where cheap, an Undo.
import type { Card, FeedbackItem, FeedbackThread } from "@shared/model"
import { VOICE_TOOLS, type VoiceAction, type VoiceToolName } from "@shared/voice"
import { api } from "./api"
import { soundForTool, type SoundKind } from "./sounds"

const WRITE = new Set<string>(VOICE_TOOLS.filter((t) => t.write).map((t) => t.name))
const clip = (s: string | null | undefined, n: number) => (s && s.length > n ? `${s.slice(0, n)}…` : (s ?? null))

const brief = (c: Card) => ({
  id: c.id,
  project: c.projectName,
  kind: c.kind,
  effort: c.effort,
  blocking: c.blocking,
  priority: c.priority,
  ask: c.ask,
  why: clip(c.why, 300),
  choices: c.choices,
  recommended: c.recommended,
})

type Args = Record<string, unknown>
type Result = Record<string, unknown>

export type ToolContext = {
  /** Called when something was changed, so the app refreshes. */
  changed: () => void
  /** Something ran. `undo` takes it back, when that is cheap and safe. */
  log: (a: VoiceAction, undo?: () => Promise<unknown>) => void
  /** A short sound on the phone so the user knows it landed. */
  chime: (kind: SoundKind) => void
}

type Plan = { done: string; cardId?: number; run: () => Promise<{ threadId?: number; itemId?: number; undo?: () => Promise<unknown> } | void> }

export class CallTools {
  private ctx: ToolContext
  constructor(ctx: ToolContext) {
    this.ctx = ctx
  }

  async run(name: string, args: Args): Promise<Result> {
    try {
      if (WRITE.has(name)) return await this.write(name as VoiceToolName, args)
      return await this.read(name as VoiceToolName, args)
    } catch (e) {
      return { status: "error", error: (e as Error).message || "That didn't work." }
    }
  }

  private async read(name: VoiceToolName, a: Args): Promise<Result> {
    switch (name) {
      case "list_waiting_cards": {
        const limit = Math.min(Number(a.limit) || 5, 10)
        const q = new URLSearchParams({ status: "waiting", order: "focus", limit: "100", calls: "1", excludeType: "task" })
        if (a.text) q.set("q", String(a.text))
        let cards = await api<Card[]>(`/cards?${q}`)
        const project = a.project ? String(a.project).toLowerCase() : ""
        if (project) cards = cards.filter((c) => c.projectId.toLowerCase() === project || c.projectName.toLowerCase().includes(project))
        return { total: cards.length, cards: cards.slice(0, limit).map(brief) }
      }
      case "get_card": {
        const { card } = await api<{ card: Card }>(`/cards/${Number(a.id)}`)
        return {
          ...brief(card),
          status: card.status,
          why: card.why,
          details: clip(card.details, 1500),
          ...(card.defaultAt === null ? {} : { default_if_no_answer: card.defaultAction }),
          followups: card.followups.map((f) => ({ asked: f.q, answered: f.a ?? null })),
          answer: card.answer,
        }
      }
      case "list_feedback": {
        const threads = await api<FeedbackThread[]>("/feedback")
        return {
          threads: threads.slice(0, 12).map((t) => ({ id: t.id, title: t.title, project: t.projectName, status: t.status, items: t.itemCount, agent_replies_unread: t.unseenByMe })),
        }
      }
      case "read_feedback": {
        const { thread, items } = await api<{ thread: FeedbackThread; items: FeedbackItem[] }>(`/feedback/${Number(a.thread_id)}`)
        return {
          id: thread.id,
          title: thread.title,
          items: items.slice(-12).map((i) => ({
            id: i.id,
            by: i.author,
            text: clip(i.body, 400),
            status: i.status,
            replies: i.comments.slice(-3).map((c) => ({ by: c.author, text: clip(c.body, 300) })),
          })),
        }
      }
      case "end_call":
        return { status: "ok" }
      default:
        return { status: "error", error: `Unknown tool ${name}.` }
    }
  }

  /** Plan the action: what it will say it did, and how to run it. Throws if the arguments don't make sense. */
  private async plan(name: VoiceToolName, a: Args): Promise<Plan> {
    const id = Number(a.id)
    const card = async () => (await api<{ card: Card }>(`/cards/${id}`)).card
    switch (name) {
      case "answer_card": {
        const c = await card()
        if (c.status !== "waiting" && c.status !== "needs_info") throw new Error(`That card is already ${c.status.replace("_", " ")}.`)
        const choice = a.choice ? String(a.choice).trim() : undefined
        const text = a.text ? String(a.text).trim() : undefined
        if (!choice && !text) throw new Error("Say which choice or what text to answer with.")
        let picked = choice
        if (choice && c.choices.length) {
          picked = c.choices.find((x) => x.toLowerCase() === choice.toLowerCase())
          if (!picked) throw new Error(`"${choice}" isn't one of the choices. The choices are: ${c.choices.join("; ")}.`)
        }
        return {
          done: `Answered "${clip(c.ask, 80)}": ${[picked, text].filter(Boolean).join(", ")}`,
          cardId: id,
          run: async () => {
            await api(`/cards/${id}/answer`, { method: "POST", json: { choice: picked, text, via: "call" } })
            return { undo: () => api(`/cards/${id}/undo-answer`, { method: "POST", json: { deferredUntil: c.deferredUntil } }) }
          },
        }
      }
      case "ask_for_more": {
        const c = await card()
        if (c.status !== "waiting" && c.status !== "needs_info") throw new Error(`That card is already ${c.status.replace("_", " ")}.`)
        const question = String(a.question ?? "").trim()
        if (!question) throw new Error("What should the question be?")
        return {
          done: `Asked for more on "${clip(c.ask, 80)}": ${question}`,
          cardId: id,
          run: async () => void (await api(`/cards/${id}/more-info`, { method: "POST", json: { question, via: "voice" } })),
        }
      }
      case "snooze_card": {
        const c = await card()
        const hours = Math.min(336, Math.max(1, Number(a.hours) || 0))
        if (!Number(a.hours)) throw new Error("For how many hours?")
        const until = Date.now() + hours * 3_600_000
        // Undo puts back a snooze that was already there, not just clears it.
        const previous = c.deferredUntil && c.deferredUntil > Date.now() ? c.deferredUntil : null
        const label = hours >= 24 ? `${Math.round(hours / 24)} day${Math.round(hours / 24) === 1 ? "" : "s"}` : `${hours} hour${hours === 1 ? "" : "s"}`
        return {
          done: `Snoozed "${clip(c.ask, 80)}" for ${label}`,
          cardId: id,
          run: async () => {
            await api(`/cards/${id}/defer`, { method: "POST", json: { until } })
            return { undo: () => api(`/cards/${id}/defer`, { method: "POST", json: { until: previous } }) }
          },
        }
      }
      case "decline_card": {
        const c = await card()
        if (c.status !== "waiting") throw new Error(`That card is already ${c.status.replace("_", " ")}.`)
        const reason = a.reason ? String(a.reason).trim() : undefined
        return {
          done: `Declined "${clip(c.ask, 80)}"${reason ? `: ${reason}` : ""}`,
          cardId: id,
          run: async () => {
            await api(`/cards/${id}/decline`, { method: "POST", json: { reason, via: "call" } })
            return { undo: () => api(`/cards/${id}/undo-answer`, { method: "POST", json: { deferredUntil: c.deferredUntil } }) }
          },
        }
      }
      case "add_note": {
        const c = await card()
        const body = String(a.body ?? "").trim()
        if (!body) throw new Error("What should the note say?")
        return {
          done: `Noted on "${clip(c.ask, 80)}": ${body}`,
          cardId: id,
          run: async () => {
            const { eventId } = await api<{ eventId: number }>(`/cards/${id}/note`, { method: "POST", json: { body: `(by voice call) ${body}` } })
            return { undo: () => api(`/cards/${id}/notes/${eventId}`, { method: "DELETE" }) }
          },
        }
      }
      case "add_feedback": {
        const body = String(a.body ?? "").trim()
        if (!body) throw new Error("What is the feedback?")
        const thread = await this.feedbackThread(Number(a.thread_id) || 0, a.project ? String(a.project) : "")
        return {
          done: `Added feedback to "${clip(thread.title, 60)}": ${clip(body, 120)}`,
          run: async () => {
            const { itemId } = await api<{ itemId: number }>(`/feedback/${thread.id}/items`, { method: "POST", json: { body } })
            return { threadId: thread.id, itemId, undo: () => api(`/feedback/items/${itemId}`, { method: "DELETE" }) }
          },
        }
      }
      default:
        throw new Error(`Unknown tool ${name}.`)
    }
  }

  /** The thread feedback goes into: the one named, else the project's General thread. Never creates one. */
  private async feedbackThread(threadId: number, project: string): Promise<FeedbackThread> {
    const threads = await api<FeedbackThread[]>("/feedback")
    if (threadId) {
      const t = threads.find((x) => x.id === threadId)
      if (!t) throw new Error("There is no such feedback thread.")
      if (t.status !== "open") throw new Error("That feedback thread is closed.")
      return t
    }
    const p = project.trim().toLowerCase()
    const open = threads.filter((t) => t.status === "open").sort((x, y) => y.updatedAt - x.updatedAt)
    const inProject = (t: FeedbackThread) => (t.projectId?.toLowerCase() === p ? 0 : t.projectName?.toLowerCase().includes(p) ? 1 : 2)
    const found = p ? open.filter((t) => inProject(t) < 2).sort((x, y) => inProject(x) - inProject(y) || Number(y.isGeneral) - Number(x.isGeneral))[0] : open[0]
    if (!found) throw new Error(p ? `There is no open feedback thread for ${project}. Tell the user that, and don't make one.` : "There is no open feedback thread. Tell the user that, and don't make one.")
    return found
  }

  private async write(name: VoiceToolName, a: Args): Promise<Result> {
    const plan = await this.plan(name, a)
    const out = (await plan.run()) ?? {}
    this.ctx.log({ tool: name, cardId: plan.cardId, threadId: out.threadId, itemId: out.itemId, text: plan.done, at: Date.now() }, out.undo)
    const sound = soundForTool(name)
    if (sound) this.ctx.chime(sound)
    this.ctx.changed()
    return { status: "done", result: plan.done, next: "Say at most a few words about it, then carry on. Don't mention tools or steps." }
  }
}
