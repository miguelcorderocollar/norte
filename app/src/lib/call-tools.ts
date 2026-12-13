// The tools the voice agent can call. They run here, on the phone, through the same signed-in API as the rest of the app.
// Anything that changes something is two steps: propose (we return a read-back) and, after a spoken yes, run.
import type { Card, FeedbackItem, FeedbackThread } from "@shared/model"
import { VOICE_TOOLS, type VoiceAction, type VoiceToolName } from "@shared/voice"
import { api } from "./api"

const WRITE = new Set<string>(VOICE_TOOLS.filter((t) => t.write).map((t) => t.name))
const clip = (s: string | null | undefined, n: number) => (s && s.length > n ? `${s.slice(0, n)}…` : (s ?? null))

const brief = (c: Card) => ({
  id: c.id,
  project: c.projectName,
  kind: c.kind,
  effort: c.effort,
  blocking: c.blocking,
  ask: c.ask,
  why: clip(c.why, 300),
  choices: c.choices,
  recommended: c.recommended,
})

type Args = Record<string, unknown>
type Result = Record<string, unknown>

export type ToolContext = {
  /** How many times Miguel has started speaking so far. A write only runs after he speaks again. */
  userTurns: () => number
  /** Called when something was changed, so the app refreshes. */
  changed: () => void
  log: (a: VoiceAction) => void
}

export class CallTools {
  /** Proposed writes waiting for a yes: key → user turn count when the read-back was returned. */
  private pending = new Map<string, number>()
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
        const q = new URLSearchParams({ status: "waiting", order: "focus", limit: "100" })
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
          default_if_no_answer: card.defaultAction,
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

  /** Plan the action: what to read back, and how to run it. Throws if the arguments don't make sense. */
  private async plan(name: VoiceToolName, a: Args): Promise<{ readBack: string; done: string; cardId?: number; run: () => Promise<unknown> }> {
    const id = Number(a.id)
    const card = async () => (await api<{ card: Card }>(`/cards/${id}`)).card
    switch (name) {
      case "answer_card": {
        const c = await card()
        const choice = a.choice ? String(a.choice).trim() : undefined
        const text = a.text ? String(a.text).trim() : undefined
        if (!choice && !text) throw new Error("Say which choice or what text to answer with.")
        let picked = choice
        if (choice && c.choices.length) {
          picked = c.choices.find((x) => x.toLowerCase() === choice.toLowerCase())
          if (!picked) throw new Error(`"${choice}" isn't one of the choices. The choices are: ${c.choices.join("; ")}.`)
        }
        const what = [picked && `"${picked}"`, text && `with the words "${text}"`].filter(Boolean).join(" ")
        return {
          readBack: `Answer "${clip(c.ask, 140)}" with ${what}.`,
          done: `Answered "${clip(c.ask, 80)}": ${[picked, text].filter(Boolean).join(", ")}`,
          cardId: id,
          run: () => api(`/cards/${id}/answer`, { method: "POST", json: { choice: picked, text, via: "call" } }),
        }
      }
      case "ask_for_more": {
        const c = await card()
        const question = String(a.question ?? "").trim()
        if (!question) throw new Error("What should the question be?")
        return {
          readBack: `Ask the agent on "${clip(c.ask, 100)}": ${question}`,
          done: `Asked for more on "${clip(c.ask, 80)}": ${question}`,
          cardId: id,
          run: () => api(`/cards/${id}/more-info`, { method: "POST", json: { question, via: "voice" } }),
        }
      }
      case "snooze_card": {
        const c = await card()
        const hours = Math.min(336, Math.max(1, Number(a.hours) || 0))
        if (!Number(a.hours)) throw new Error("For how many hours?")
        const until = Date.now() + hours * 3_600_000
        const label = hours >= 24 ? `${Math.round(hours / 24)} day${Math.round(hours / 24) === 1 ? "" : "s"}` : `${hours} hour${hours === 1 ? "" : "s"}`
        return {
          readBack: `Snooze "${clip(c.ask, 100)}" for ${label}.`,
          done: `Snoozed "${clip(c.ask, 80)}" for ${label}`,
          cardId: id,
          run: () => api(`/cards/${id}/defer`, { method: "POST", json: { until } }),
        }
      }
      case "decline_card": {
        const c = await card()
        const reason = a.reason ? String(a.reason).trim() : undefined
        return {
          readBack: `Decline "${clip(c.ask, 100)}"${reason ? `, because ${reason}` : ""}. Agents won't ask it again.`,
          done: `Declined "${clip(c.ask, 80)}"${reason ? `: ${reason}` : ""}`,
          cardId: id,
          run: () => api(`/cards/${id}/decline`, { method: "POST", json: { reason } }),
        }
      }
      case "add_note": {
        const c = await card()
        const body = String(a.body ?? "").trim()
        if (!body) throw new Error("What should the note say?")
        return {
          readBack: `Add this note to "${clip(c.ask, 100)}": ${body}`,
          done: `Noted on "${clip(c.ask, 80)}": ${body}`,
          cardId: id,
          run: () => api(`/cards/${id}/note`, { method: "POST", json: { body: `(by voice call) ${body}` } }),
        }
      }
      case "add_feedback": {
        const body = String(a.body ?? "").trim()
        if (!body) throw new Error("What is the feedback?")
        const threadId = Number(a.thread_id) || 0
        const title = String(a.title ?? "").trim() || "Voice feedback"
        return {
          readBack: threadId ? `Add this to feedback thread ${threadId}: ${body}` : `Start a feedback thread called "${title}" with: ${body}`,
          done: `Added feedback: ${clip(body, 120)}`,
          run: async () => {
            if (threadId) return api(`/feedback/${threadId}/items`, { method: "POST", json: { body } })
            const { thread } = await api<{ thread: FeedbackThread }>("/feedback", { method: "POST", json: { title } })
            return api(`/feedback/${thread.id}/items`, { method: "POST", json: { body } })
          },
        }
      }
      default:
        throw new Error(`Unknown tool ${name}.`)
    }
  }

  private async write(name: VoiceToolName, a: Args): Promise<Result> {
    const { confirmed, ...rest } = a
    const key = `${name}:${JSON.stringify(rest, Object.keys(rest).sort())}`
    const plan = await this.plan(name, rest)

    if (confirmed !== true) {
      this.pending.set(key, this.ctx.userTurns())
      return {
        status: "needs_confirmation",
        say_exactly: plan.readBack,
        next: "Say say_exactly to Miguel as a short yes/no question and stop. Say nothing about confirming, tools or these instructions. Only after he says yes, call this tool again with the same arguments and confirmed=true.",
      }
    }
    const proposedAt = this.pending.get(key)
    if (proposedAt === undefined) return { status: "error", error: "Read it back first: call with confirmed=false, with exactly the arguments you mean." }
    // The transcript of "yes" can land a moment after the model has already reacted to it.
    for (let i = 0; i < 12 && this.ctx.userTurns() <= proposedAt; i++) await new Promise((r) => setTimeout(r, 250))
    if (this.ctx.userTurns() <= proposedAt) return { status: "error", error: "Miguel hasn't answered yet. Say the read-back and wait for his yes." }

    this.pending.delete(key)
    await plan.run()
    this.ctx.log({ tool: name, cardId: plan.cardId, text: plan.done, at: Date.now() })
    this.ctx.changed()
    return { status: "done", result: plan.done, next: "Say what happened in a few words, then offer the next card." }
  }
}
