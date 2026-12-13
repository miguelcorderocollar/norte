import { Markdown } from "@/components/markdown"
import { useState } from "react"
import { Link } from "react-router"
import {
  Alert02Icon,
  ArrowDown01Icon,
  ArrowUp01Icon,
  BubbleChatQuestionIcon,
  Cancel01Icon,
  CheckmarkCircle02Icon,
  Clock01Icon,
  GitBranchIcon,
  Edit02Icon,
  Robot01Icon,
  SentIcon,
  Tick02Icon,
} from "@hugeicons/core-free-icons"
import { STATUS_LABEL, TASK_CANT, TASK_DONE, TYPE_LABEL, effortLabel, kindLabel, type Card, type Followup } from "@shared/model"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { toast } from "@/components/ui/toast"
import { useCardActions } from "@/lib/api"
import { clearDraft, useDraft, type StoredDraft } from "@/lib/drafts"
import { ago, snoozeQuick, toLocalInput, when } from "@/lib/time"
import { cn } from "@/lib/utils"
import { sent } from "@/lib/sounds"
import { Icon, KIND_ICON, TYPE_ICON } from "./icons"
import { PriorityMark, PriorityPicker } from "./priority"
import { ProjectMark } from "./project-icon"
import { LinkChips } from "./link-chips"
import { RelationChips } from "./relation-chips"
import { VoiceInput } from "./voice-input"
import type { VoiceNote } from "@/lib/voice-note"

export function CardMeta({ card, className }: { card: Card; className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground", className)}>
      <Link to={`/projects/${card.projectId}`} className="inline-flex items-center gap-1.5 font-medium text-foreground hover:underline">
        <ProjectMark name={card.projectName} icon={card.projectIcon} accent={card.projectAccent} className="size-5 rounded-md text-[10px]" />
        {card.projectName}
      </Link>
      <span aria-hidden>·</span>
      <Badge variant="secondary" className="gap-1">
        <Icon icon={TYPE_ICON[card.type]} size={12} />
        {TYPE_LABEL[card.type]}
      </Badge>
      <span aria-hidden>·</span>
      <span className="inline-flex items-center gap-1">
        <Icon icon={KIND_ICON[card.kind]} size={13} />
        {kindLabel(card.kind)}
      </span>
      <span aria-hidden>·</span>
      <span>{effortLabel(card.effort)}</span>
      {/* Open cards get the picker below; a closed card just shows its mark. */}
      {card.status !== "waiting" && card.status !== "needs_info" && <PriorityMark priority={card.priority} />}
      {card.blocking && card.status === "waiting" && (
        <Badge variant="outline" className="border-brand/40 text-brand">
          Holding work up
        </Badge>
      )}
    </div>
  )
}

type Props = {
  card: Card
  /** Called as soon as an action moves the card out of your hands (answer, decline, snooze, ask for more). */
  onDone?: (what: "answered" | "declined" | "deferred" | "asked") => void
  compact?: boolean
}

/** What the text box does when you send. One box, several meanings, always labelled. */
const MODES = {
  reply: {
    label: "Reply",
    send: "Send",
    placeholder: "Your answer: type or talk",
    hint: null,
  },
  ask: {
    label: "Ask for more",
    send: "Ask",
    placeholder: "What do you need to know? e.g. What breaks if we pick SQLite?",
    hint: "Goes back to the agents. The card returns here when one answers.",
  },
  note: {
    label: "Something else",
    send: "Add note",
    placeholder: "Anything else for the agents: a thought, a warning, a change of plan",
    hint: "A note for the agents. It doesn't answer the card.",
  },
} as const
type Mode = keyof typeof MODES

/** One card, answerable in seconds: the agent's pick in one tap, a choice, a few words, or a voice note. */
export function CardView(props: Props) {
  // A failed send leaves a draft for this card; the form fills it in (never over something newer you've typed).
  const draft = useDraft(props.card.id)
  return <CardForm draft={draft} {...props} />
}

function CardForm({ card, onDone, draft }: Props & { draft?: StoredDraft }) {
  const actions = useCardActions()
  const [picked, setPicked] = useState<string | null>(draft?.picked ?? null)
  const [mode, setMode] = useState<Mode>(draft?.mode ?? "reply")
  const [typed, setTyped] = useState(false)
  const [appliedDraft, setAppliedDraft] = useState(draft?.n ?? 0)
  if (draft && draft.n !== appliedDraft) {
    // A send for this card failed while the form was open: restore it only if you haven't started something new.
    setAppliedDraft(draft.n)
    if (!typed) setMode(draft.mode ?? "reply")
    if (!typed && !picked) setPicked(draft.picked ?? null)
  }
  const [declineOpen, setDeclineOpen] = useState(false)
  const [reason, setReason] = useState("")
  const [pickOpen, setPickOpen] = useState(false)
  const [pickAt, setPickAt] = useState("")
  const [pickMin, setPickMin] = useState("")
  const [cantOpen, setCantOpen] = useState(false)
  const [note, setNote] = useState("")
  const [changing, setChanging] = useState(false)
  const waiting = card.status === "waiting" || card.status === "needs_info" || changing

  // Everything below is optimistic: the screen changes now, and a failure rolls back with a toast (see useOptimistic).
  const answer = (choice?: string, text?: string, via: "tap" | "text" | "voice" = "tap", voice?: VoiceNote) => {
    // For offers, "No" is a decline, so it's remembered.
    if (card.type === "offer" && choice === "No" && !text) return setDeclineOpen(true)
    clearDraft(card.id)
    actions.answer.mutate({
      id: card.id,
      answer: { choice: choice ?? undefined, text, via },
      voice,
    })
    setChanging(false)
    setPicked(null)
    sent("answer")
    onDone?.("answered")
  }

  const isTask = card.type === "task"
  const taskOutcome = (choice: string, text?: string) => {
    setCantOpen(false)
    setNote("")
    answer(choice, text?.trim() || undefined)
  }

  const decline = () => {
    clearDraft(card.id)
    actions.decline.mutate({ id: card.id, reason: reason.trim() || undefined })
    setDeclineOpen(false)
    setReason("")
    toast.add({
      title: "Declined",
      description: "Remembered. Agents won't ask this again.",
    })
    sent("decline", "Declined")
    onDone?.("declined")
  }

  const defer = (until: number, label: string) => {
    clearDraft(card.id)
    actions.defer.mutate({ id: card.id, until })
    setPickOpen(false)
    toast.add({
      title: `Snoozed until ${label}`,
      description: "Out of sight until then.",
    })
    sent("snooze", "Snoozed")
    onDone?.("deferred")
  }

  const send = (text: string, via: "text" | "voice", voice?: VoiceNote) => {
    clearDraft(card.id)
    if (mode === "ask") {
      actions.moreInfo.mutate({ id: card.id, question: text, via, voice })
      sent("more", "Asked")
      onDone?.("asked")
    } else if (mode === "note") {
      actions.note.mutate({ id: card.id, body: text, voice })
      setMode("reply")
      sent("note", "Note added")
      toast.add({
        title: "Note added",
        description: "The agents see it next time they check. The card is still waiting.",
      })
    } else answer(picked ?? undefined, text, via, voice)
  }

  const hasPick = !!card.recommended
  const pickIsChoice = hasPick && card.choices.includes(card.recommended!)
  const m = MODES[mode]

  return (
    <article className="flex flex-col gap-5">
      <div className="flex flex-col gap-3">
        <CardMeta card={card} />
        {(card.status === "waiting" || card.status === "needs_info") && <PriorityPicker card={card} />}
        <h2 className="text-xl leading-snug font-semibold tracking-tight text-balance md:text-2xl">{card.ask}</h2>
        <Markdown className="text-[15px] leading-relaxed text-muted-foreground">{card.why}</Markdown>
        {card.details && <MoreContext details={card.details} />}
        {card.followups.length > 0 && <Followups followups={card.followups} />}
      </div>

      {card.status === "needs_info" && !changing && (
        <div className="flex flex-col gap-1 rounded-2xl border border-dashed p-4 text-sm">
          <span className="font-medium">Waiting for an agent to add context</span>
          <span className="text-muted-foreground">It comes back here when one does. You can still answer now.</span>
        </div>
      )}

      {/* Outcome, when it's no longer waiting */}
      {!waiting && <Outcome card={card} onChange={() => setChanging(true)} />}

      {waiting && !isTask && card.choices.length > 0 && (
        <div className="flex flex-col gap-2" role="group" aria-label="Choices">
          {card.choices.map((c) => {
            const isPick = c === card.recommended
            const selected = picked === c
            return (
              <button
                key={c}
                type="button"
                onClick={() => {
                  setPicked(selected ? null : c)
                  setMode("reply")
                }}
                className={cn(
                  "flex min-h-12 items-center justify-between gap-3 rounded-2xl border bg-card px-4 py-3 text-left text-[15px] transition-colors hover:bg-muted/60",
                  isPick && "border-brand/50",
                  selected && "border-primary bg-muted ring-2 ring-primary/20"
                )}
              >
                <span className="font-medium">{c}</span>
                <span className="flex shrink-0 items-center gap-2">
                  {isPick && <span className="text-xs text-brand">agent's pick</span>}
                  {selected && <Icon icon={Tick02Icon} size={18} />}
                </span>
              </button>
            )
          })}
        </div>
      )}

      {waiting && (
        <div className="flex flex-col gap-3">
          {isTask && (
            <div className="grid grid-cols-2 gap-2">
              <Button size="lg" className="h-12 rounded-full text-base" onClick={() => taskOutcome(TASK_DONE)}>
                <Icon icon={CheckmarkCircle02Icon} data-icon="inline-start" />
                Done
              </Button>
              <Button size="lg" variant="outline" className="h-12 rounded-full text-base" onClick={() => setCantOpen(true)}>
                <Icon icon={Cancel01Icon} data-icon="inline-start" />
                Can't do
              </Button>
            </div>
          )}

          {isTask ? null : picked ? (
            <Button size="lg" className="h-12 rounded-full text-base" onClick={() => answer(picked)}>
              <Icon icon={Tick02Icon} data-icon="inline-start" />
              Send "{picked}"
            </Button>
          ) : (
            hasPick && (
              <Button
                size="lg"
                className="h-12 rounded-full text-base"
                onClick={() => answer(pickIsChoice ? card.recommended! : undefined, pickIsChoice ? undefined : `Go with your pick: ${card.recommended}`)}
              >
                <Icon icon={CheckmarkCircle02Icon} data-icon="inline-start" />
                Go with yours{pickIsChoice ? `: ${card.recommended}` : ""}
              </Button>
            )
          )}

          {/* One input. The chips say what the words are for, and the send button says what happens. */}
          {!isTask && <div className="flex flex-col gap-2">
            <ToggleGroup
              variant="outline"
              size="sm"
              spacing={1}
              aria-label="What this text is for"
              value={[mode]}
              onValueChange={(v) => v[0] && setMode(v[0] as Mode)}
              className="flex-wrap"
            >
              {(Object.keys(MODES) as Mode[]).map((k) => (
                <ToggleGroupItem key={k} value={k} className="rounded-full">
                  <Icon icon={MODE_ICON[k]} data-icon="inline-start" />
                  {MODES[k].label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <VoiceInput
              placeholder={
                mode === "reply" ? (picked ? `Add a note to "${picked}" (optional)` : card.choices.length ? "Or say it in your own words" : m.placeholder) : m.placeholder
              }
              submitLabel={mode === "reply" && picked ? "Send with note" : m.send}
              seed={draft && { n: draft.n, text: draft.text }}
              onTyped={setTyped}
              onSubmit={send}
            />
            {m.hint && <p className="text-xs text-muted-foreground">{m.hint}</p>}
          </div>}

          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Snooze">
              <Icon icon={Clock01Icon} size={16} className="mr-0.5 text-muted-foreground" />
              {snoozeQuick().map((o) => (
                <Button key={o.label} variant="outline" size="sm" className="rounded-full" onClick={() => defer(o.until, o.label)}>
                  {o.label}
                </Button>
              ))}
              <Button
                variant="outline"
                size="sm"
                className="rounded-full"
                onClick={() => {
                  setPickMin(toLocalInput(Date.now()))
                  setPickAt(toLocalInput(snoozeQuick()[0].until))
                  setPickOpen(true)
                }}
              >
                Pick a time
              </Button>
            </div>
            {!isTask && (
              <Button variant="ghost" size="sm" onClick={() => setDeclineOpen(true)}>
                <Icon icon={Cancel01Icon} data-icon="inline-start" />
                No, don't do this
              </Button>
            )}
          </div>

          {card.status !== "needs_info" && (
            <p className="text-xs text-muted-foreground">
              If you don't answer by {when(card.defaultAt)}: {card.defaultAction}
            </p>
          )}
        </div>
      )}

      <Context card={card} />

      <Dialog open={pickOpen} onOpenChange={setPickOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Pick a time</DialogTitle>
            <DialogDescription>The card comes back then.</DialogDescription>
          </DialogHeader>
          <Input type="datetime-local" value={pickAt} min={pickMin} onChange={(e) => setPickAt(e.target.value)} />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setPickOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={!pickAt || pickAt < pickMin}
              onClick={() => defer(new Date(pickAt).getTime(), when(new Date(pickAt).getTime()))}
            >
              Snooze
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={cantOpen} onOpenChange={setCantOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Can't do it?</DialogTitle>
            <DialogDescription>The agents see this and plan around it. A note helps.</DialogDescription>
          </DialogHeader>
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why not? (optional)" rows={3} />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setCantOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => taskOutcome(TASK_CANT, note)}>Can't do it</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={declineOpen} onOpenChange={setDeclineOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Say no</DialogTitle>
            <DialogDescription>Norte remembers this, so agents in {card.projectName} won't ask it again. A reason helps them understand.</DialogDescription>
          </DialogHeader>
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why not? (optional)" rows={3} />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeclineOpen(false)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={decline}>
              Decline
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </article>
  )
}

const MODE_ICON = {
  reply: SentIcon,
  ask: BubbleChatQuestionIcon,
  note: Edit02Icon,
} as const

/** The second level of context: there when you want it, out of the way when you don't. */
export function MoreContext({ details }: { details: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="flex flex-col gap-2">
      <Button variant="outline" size="sm" className="self-start rounded-full" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon icon={open ? ArrowUp01Icon : ArrowDown01Icon} data-icon="inline-start" />
        {open ? "Less context" : "More context"}
      </Button>
      {open && <Markdown className="rounded-2xl bg-muted/60 p-4 text-sm leading-relaxed">{details}</Markdown>}
    </div>
  )
}

function Followups({ followups }: { followups: Followup[] }) {
  return (
    <ol className="flex flex-col gap-3 border-l-2 pl-3">
      {followups.map((f, i) => (
        <li key={i} className="flex flex-col gap-1.5 text-sm">
          <p>
            <span className="text-muted-foreground">You asked: </span>
            {f.q}
          </p>
          {f.a ? (
            <p className={cn("rounded-xl p-3 leading-relaxed whitespace-pre-wrap", i === followups.length - 1 ? "bg-brand-soft" : "bg-muted/60")}>
              <span className="mb-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                <Icon icon={Robot01Icon} size={13} />
                {f.by ?? "An agent"} · {ago(f.answeredAt!)}
              </span>
              {f.a}
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">Not answered yet · {ago(f.askedAt)}</p>
          )}
        </li>
      ))}
    </ol>
  )
}

function Outcome({ card, onChange }: { card: Card; onChange: () => void }) {
  const tone = card.status === "declined" ? "border-destructive/30 bg-destructive/5" : card.status === "picked_up" ? "border-brand/30 bg-brand-soft" : "bg-muted/50"
  return (
    <div className={cn("flex flex-col gap-2 rounded-2xl border p-4", tone)}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium">{STATUS_LABEL[card.status]}</span>
        {card.answeredAt && <span className="text-xs text-muted-foreground">{ago(card.answeredAt)}</span>}
      </div>
      {card.answer && (
        <div className="flex flex-col gap-1 text-[15px]">
          {card.answer.choice && <p className="font-medium">{card.answer.choice}</p>}
          {card.answer.text && <p className="leading-relaxed whitespace-pre-wrap">{card.answer.text}</p>}
          <span className="text-xs text-muted-foreground">by {card.answer.via === "tap" ? "a tap" : card.answer.via === "call" ? "voice call" : card.answer.via === "voice" ? "a voice note" : card.answer.via}</span>
        </div>
      )}
      {card.status === "declined" && <p className="text-[15px]">{card.declineReason ?? "No reason given."}</p>}
      {card.status === "defaulted" && <p className="text-[15px]">Default applied: {card.defaultAction}</p>}
      {card.status === "picked_up" && card.pickupNote && (
        <p className="flex items-start gap-2 text-[15px]">
          <Icon icon={Robot01Icon} size={16} className="mt-0.5 shrink-0" />
          <span>
            <span className="text-muted-foreground">{card.pickedUpBy}: </span>
            {card.pickupNote}
          </span>
        </p>
      )}
      {card.status === "answered" && <p className="text-xs text-muted-foreground">Waiting for an agent to pick it up.</p>}
      {card.status !== "withdrawn" && card.status !== "picked_up" && (
        <Button variant="outline" size="sm" className="self-start" onClick={onChange}>
          {card.status === "defaulted" ? "Answer anyway" : "Change answer"}
        </Button>
      )}
    </div>
  )
}

function Context({ card }: { card: Card }) {
  const r = card.replyTo
  const asked = [card.askedBy.agent, card.askedBy.host, card.askedBy.machine].filter(Boolean).join(" · ")
  if (!card.links.length && !card.relations.length && !r.branch && !r.thread && !r.plan && !asked) return null
  return (
    <div className="flex flex-col gap-3 border-t pt-4 text-sm">
      <RelationChips relations={card.relations} />
      <LinkChips links={card.links} />
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-muted-foreground">
        {asked && (
          <>
            <dt>Asked by</dt>
            <dd className="text-foreground">
              {asked} · {ago(card.createdAt)}
            </dd>
          </>
        )}
        {r.branch && (
          <>
            <dt>Branch</dt>
            <dd className="flex items-center gap-1 font-mono text-xs text-foreground">
              <Icon icon={GitBranchIcon} size={14} />
              {r.branch}
            </dd>
          </>
        )}
        {r.thread && (
          <>
            <dt>Thread</dt>
            <dd className="truncate text-foreground">{r.thread}</dd>
          </>
        )}
        {r.plan && (
          <>
            <dt>Then</dt>
            <dd className="text-foreground">{r.plan}</dd>
          </>
        )}
      </dl>
      {card.blocking && card.status === "waiting" && (
        <p className="flex items-center gap-2 text-xs text-brand">
          <Icon icon={Alert02Icon} size={14} />
          The agent says work is stopped until this is answered.
        </p>
      )}
    </div>
  )
}
