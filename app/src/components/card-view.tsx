import { Markdown } from "@/components/markdown"
import { useEffect, useRef, useState } from "react"
import { Link } from "react-router"
import { ArrowRight01Icon, Edit02Icon, GitBranchIcon, MoreHorizontalIcon, Robot01Icon } from "@hugeicons/core-free-icons"
import { STATUS_LABEL, TASK_CANT, TASK_DONE, TYPE_LABEL, effortLabel, kindLabel, type Card, type Followup } from "@shared/model"
import { Button } from "@/components/ui/button"
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from "@/components/ui/drawer"
import { useIsDesktop } from "@/lib/use-desktop"
import { useByKey } from "@/lib/motion"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Kbd } from "@/components/ui/kbd"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { useCardActions } from "@/lib/api"
import { clearDraft, useDraft, type StoredDraft } from "@/lib/drafts"
import { allowDraft, discardDraft, draftKey, loadDraft, saveDraft } from "@/lib/saved-drafts"
import { ago, snoozeQuick, toLocalInput, when } from "@/lib/time"
import { cn } from "@/lib/utils"
import { sent } from "@/lib/sounds"
import { AGENT_PICK_ICON } from "./agent-pick"
import { Icon } from "./icons"
import { HighLabel, PriorityMark, PriorityPicker } from "./priority"
import { ProjectMark } from "./project-icon"
import { LinkChips } from "./link-chips"
import { ChoiceButton } from "./choice-button"
import { LinkToDialog } from "./link-picker"
import { RelationChips } from "./relation-chips"
import { VoiceInput } from "./voice-input"
import { answerParts, replyPlaceholder, toggleOwn } from "@/lib/own-answer"
import { AttachmentGrid } from "./attachments"
import type { PendingImage } from "@/lib/attachments"
import { CantNote } from "./cant-note"
import { focusReply, onCardCommand } from "./desktop/keys"
import type { VoiceNote } from "@/lib/voice-note"

/** One quiet line above the question: where it's from, and only the signals that change what you do. Kind and effort sit with the other facts at the bottom. */
export function CardMeta({ card, className }: { card: Card; className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground", className)}>
      {/* The tile stands for the project; its name is one tap away and read out to screen readers. */}
      <Link to={`/projects/${card.projectId}`} aria-label={card.projectName} title={card.projectName} className="inline-flex rounded-md">
        <ProjectMark name={card.projectName} icon={card.projectIcon} accent={card.projectAccent} imageUrl={card.projectIconUrl} className="size-6 rounded-md text-[11px]" />
      </Link>
      {card.type !== "question" && <span>{TYPE_LABEL[card.type]}</span>}
      {card.type !== "question" && card.blocking && card.status === "waiting" && <span aria-hidden>·</span>}
      {card.blocking && card.status === "waiting" && <span className="font-semibold text-destructive">Blocking</span>}
      {card.priority === "high" ? <HighLabel chip /> : <PriorityMark priority={card.priority} />}
    </div>
  )
}

type Props = {
  card: Card
  /** Called as soon as an action moves the card out of your hands (answer, decline, snooze, ask for more). */
  onDone?: (what: "answered" | "declined" | "deferred" | "asked") => void
  compact?: boolean
  /** The desktop layout shows the facts (kind, asked by, links) beside the card instead of under it. */
  hideContext?: boolean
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
  return <CardForm key={props.card.id} draft={draft} {...props} />
}

function CardForm({ card, onDone, draft, hideContext }: Props & { draft?: StoredDraft }) {
  const actions = useCardActions()
  // What you typed or picked and never sent comes back from this device (saved-drafts.ts); a failed send's draft wins.
  const saveKey = draftKey.card(card.id)
  const [saved] = useState(() => loadDraft(saveKey))
  const [picked, setPicked] = useState<string | null>(draft?.picked ?? saved?.picked ?? null)
  const [mode, setMode] = useState<Mode>(draft?.mode ?? saved?.mode ?? "reply")
  useEffect(() => {
    // Picking or switching mode is an edit; the reset after a send (nothing picked, replying) is not.
    if (picked || mode !== "reply") allowDraft(saveKey)
    saveDraft(saveKey, { picked, mode })
  }, [saveKey, picked, mode])
  const [typed, setTyped] = useState(false)
  // "Other…" was tapped: skip the choices and write your own answer.
  const [own, setOwn] = useState(false)
  const replyRef = useRef<HTMLDivElement>(null)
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
  // "Not now", "Ask for more" and "Decline" wait behind the three dots (docs/brand.md: progressive disclosure).
  const [moreOpen, setMoreOpen] = useState(false)
  const [linking, setLinking] = useState(false)
  const waiting = card.status === "waiting" || card.status === "needs_info" || changing
  // On a desktop "Can't do" opens a small note box under the buttons; on the phone, the dialog.
  const desktop = useIsDesktop()

  // Everything below is optimistic: the screen changes now, and a failure rolls back with a toast (see useOptimistic).
  const answer = (choice?: string, text?: string, via: "tap" | "text" | "voice" = "tap", voice?: VoiceNote, images?: PendingImage[]) => {
    // For offers, "No" is a decline, so it's remembered.
    if (card.type === "offer" && choice === "No" && !text && !images?.length) return setDeclineOpen(true)
    discardDraft(saveKey)
    clearDraft(card.id)
    actions.answer.mutate({
      id: card.id,
      answer: { choice: choice ?? undefined, text: text || undefined, via },
      voice,
      images,
    })
    setChanging(false)
    setPicked(null)
    setOwn(false)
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
    discardDraft(saveKey)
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
    discardDraft(saveKey)
    clearDraft(card.id)
    actions.defer.mutate({ id: card.id, until, from: "card" })
    setPickOpen(false)
    toast.add({
      title: `Snoozed until ${label}`,
      description: "Out of sight until then.",
    })
    sent("snooze", "Snoozed")
    onDone?.("deferred")
  }

  const send = (text: string, via: "text" | "voice", voice?: VoiceNote, images?: PendingImage[]) => {
    clearDraft(card.id)
    discardDraft(saveKey)
    if (mode === "ask") {
      actions.moreInfo.mutate({ id: card.id, question: text, via, voice })
      sent("more", "Asked")
      onDone?.("asked")
    } else if (mode === "note") {
      actions.note.mutate({ id: card.id, body: text, voice, images })
      setMode("reply")
      sent("note", "Note added")
      toast.add({
        title: "Note added",
        description: "The agents see it next time they check. The card is still waiting.",
      })
    } else {
      // Images alone are an answer too.
      const parts = answerParts(picked, text)
      answer(parts?.choice, parts?.text, via, voice, images)
    }
  }

  // A and D from the keyboard: the two rare actions that otherwise sit behind the three dots.
  const canAsk = waiting && !isTask
  useEffect(
    () =>
      onCardCommand((c) => {
        if (!canAsk) return
        if (c === "decline") return setDeclineOpen(true)
        setMode("ask")
        focusReply()
      }),
    [canAsk],
  )

  // The keys shown on the sheet's rows work while it is open, wherever the focus is.
  useEffect(() => {
    if (!moreOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.isComposing || e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement | null)?.closest?.("input, textarea, [contenteditable]")) return
      const k = e.key.toLowerCase()
      if (k === "escape") return setMoreOpen(false)
      if (isTask || (k !== "a" && k !== "d")) return
      e.preventDefault()
      setMoreOpen(false)
      if (k === "d") return setDeclineOpen(true)
      setMode("ask")
      focusReply()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [moreOpen, isTask])

  const hasPick = !!card.recommended
  const pickIsChoice = hasPick && card.choices.includes(card.recommended!)
  const m = MODES[mode]

  return (
    <article className="flex flex-col gap-5">
      <div className="flex flex-col gap-3">
        <CardMeta card={card} />
        <h2 className="text-[22px] leading-snug font-extrabold tracking-tight text-balance md:text-2xl">{card.ask}</h2>
        <Markdown className="text-[15px] leading-relaxed text-muted-foreground">{card.why}</Markdown>
        <AttachmentGrid items={(card.attachments ?? []).filter((a) => a.target === "card")} label="Screenshot" />
        {card.details && <MoreContext details={card.details} title={card.ask} />}
        {card.followups.length > 0 && <Followups followups={card.followups} />}
      </div>

      {card.status === "needs_info" && !changing && (
        <div className="flex flex-col gap-1 rounded-xl border border-dashed p-4 text-sm">
          <span className="font-bold">Waiting for an agent to add context</span>
          <span className="text-muted-foreground">It comes back here when one does. You can still answer now.</span>
        </div>
      )}

      {/* Outcome, when it's no longer waiting */}
      {!waiting && <Outcome card={card} onChange={() => setChanging(true)} />}

      {waiting && !isTask && card.choices.length > 0 && (
        <div className="flex flex-col gap-2" role="group" aria-label="Choices">
          {card.choices.map((c, i) => {
            const isPick = c === card.recommended
            const selected = picked === c
            return (
              <ChoiceButton
                key={c}
                data-kbd="choice"
                label={c}
                pick={isPick}
                selected={selected}
                keyHint={i < 4 ? i + 1 : undefined}
                onClick={() => {
                  setPicked(selected ? null : c)
                  setOwn(false)
                  setMode("reply")
                }}
              />
            )
          })}
          {/* The way out when no choice fits: marks "your own words" and puts the cursor in the box. */}
          <button
            type="button"
            aria-pressed={own}
            data-testid="own-answer"
            className={cn(
              "flex min-h-12 items-center gap-3 rounded-lg border border-dashed border-input bg-transparent px-4 py-3 text-left text-[15px] font-semibold text-muted-foreground transition-colors duration-150 hover:bg-muted/60 hover:text-foreground",
              own && "border-solid border-primary bg-accent text-accent-foreground hover:bg-accent hover:text-accent-foreground",
            )}
            onClick={() => {
              const next = toggleOwn(own, picked)
              setOwn(next.own)
              setPicked(next.picked)
              setMode("reply")
              if (next.own) requestAnimationFrame(() => replyRef.current?.querySelector("textarea")?.focus())
            }}
          >
            <Icon icon={Edit02Icon} size={18} className="shrink-0" />
            Other…
          </button>
        </div>
      )}

      {waiting && (
        <div className="flex flex-col gap-3">
          {/* One main button, and the three dots beside it. */}
          <div className="flex items-stretch gap-2">
            {isTask ? (
              <>
                <Button size="lg" data-kbd="act" className="h-12 flex-1 text-base" onClick={() => taskOutcome(TASK_DONE)}>
                  Done
                  <KeyHint>1</KeyHint>
                </Button>
                <Button
                  size="lg"
                  data-kbd="act"
                  variant="outline"
                  aria-expanded={desktop ? cantOpen : undefined}
                  className={cn("h-12 flex-1 text-base", desktop && cantOpen && "border-primary bg-accent text-accent-foreground hover:bg-accent")}
                  onClick={() => setCantOpen(!cantOpen)}
                >
                  Can't do
                  <Kbd className="hidden lg:inline-flex">2</Kbd>
                </Button>
              </>
            ) : picked ? (
              <Button size="lg" data-kbd="send" className="h-12 min-w-0 flex-1 text-base" onClick={() => answer(picked)}>
                <span className="truncate">Send "{picked}"</span>
                <KeyHint>↵</KeyHint>
              </Button>
            ) : hasPick ? (
              // The main button says what it sends: the robot (the agent's pick) and the pick in full, over two lines if it needs them.
              <Button
                size="lg"
                data-kbd="yours"
                aria-label={`Go with the agent's pick: ${card.recommended}`}
                title="Go with the agent's pick"
                className="h-auto min-h-14 min-w-0 flex-1 justify-between gap-3 px-4 py-2.5 text-left whitespace-normal"
                onClick={() => answer(pickIsChoice ? card.recommended! : undefined, pickIsChoice ? undefined : `Go with your pick: ${card.recommended}`)}
              >
                <span className="flex min-w-0 items-center gap-3">
                  <Icon icon={AGENT_PICK_ICON} size={24} aria-hidden className="shrink-0" />
                  <span className="line-clamp-2 text-[17px] leading-snug font-extrabold">{card.recommended}</span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <KeyHint>Y</KeyHint>
                  <Icon icon={ArrowRight01Icon} size={20} />
                </span>
              </Button>
            ) : (
              <span className="flex-1" />
            )}
            <Button size="lg" variant="outline" data-kbd="more" className="h-auto min-h-12 w-12 shrink-0 p-0" aria-label="More: not now, ask for more, decline" title="More (M)" onClick={() => setMoreOpen(true)}>
              <Icon icon={MoreHorizontalIcon} size={22} />
            </Button>
          </div>

          {isTask && desktop && cantOpen && <CantNote onSend={(text) => taskOutcome(TASK_CANT, text)} onCancel={() => setCantOpen(false)} />}

          {/* One input. Replying is the default; the dots switch it to a question or a note, and a label says so. */}
          {!isTask && (
            <div ref={replyRef} className="flex flex-col gap-2">
              {mode !== "reply" && (
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="font-bold">{m.label}</span>
                  <button type="button" className="text-muted-foreground underline-offset-4 hover:underline" onClick={() => setMode("reply")}>
                    Back to replying
                  </button>
                </div>
              )}
              <VoiceInput
                placeholder={replyPlaceholder({ mode, picked, own, hasChoices: card.choices.length > 0, base: m.placeholder })}
                submitLabel={mode === "reply" && picked ? "Send with note" : m.send}
                seed={draft && { n: draft.n, text: draft.text }}
                onTyped={setTyped}
                saveKey={saveKey}
                attach={mode === "reply" || mode === "note"}
                onSubmit={send}
              />
              {m.hint && <p className="text-xs text-muted-foreground">{m.hint}</p>}
            </div>
          )}

          {card.status !== "needs_info" && card.defaultAt && (
            <p className="text-xs text-muted-foreground">
              If you don't answer by {when(card.defaultAt)}: {card.defaultAction}
            </p>
          )}
        </div>
      )}

      <Drawer open={moreOpen} onOpenChange={setMoreOpen}>
        <DrawerContent>
          <DrawerHeader className="text-left!">
            <DrawerTitle className="text-lg font-extrabold">Not ready to answer?</DrawerTitle>
          </DrawerHeader>
          <div className="flex flex-col gap-4 px-4 pt-3 pb-5">
            <SheetGroup label="Not now">
              {snoozeQuick().map((o) => (
                <SheetRow
                  key={o.label}
                  title={o.label}
                  onClick={() => {
                    setMoreOpen(false)
                    defer(o.until, o.label)
                  }}
                />
              ))}
              <SheetRow
                title="Pick a time"
                onClick={() => {
                  setPickMin(toLocalInput(Date.now()))
                  setPickAt(toLocalInput(snoozeQuick()[0].until))
                  setMoreOpen(false)
                  setPickOpen(true)
                }}
              />
            </SheetGroup>
            {!isTask && (
              <SheetGroup>
                <SheetRow
                  title="Ask for more"
                  keys="A"
                  onClick={() => {
                    setMode("ask")
                    setMoreOpen(false)
                  }}
                />
                <SheetRow
                  title="Add a note"
                  onClick={() => {
                    setMode("note")
                    setMoreOpen(false)
                  }}
                />
                <SheetRow
                  title="Decline"
                  hint="Agents won't ask this again"
                  keys="D"
                  destructive
                  onClick={() => {
                    setMoreOpen(false)
                    setDeclineOpen(true)
                  }}
                />
              </SheetGroup>
            )}
            <SheetGroup>
              <SheetRow
                title="Link to…"
                onClick={() => {
                  setMoreOpen(false)
                  setLinking(true)
                }}
              />
            </SheetGroup>
            {(card.status === "waiting" || card.status === "needs_info") && <PriorityPicker card={card} />}
          </div>
        </DrawerContent>
      </Drawer>
      <LinkToDialog open={linking} onOpenChange={setLinking} self={{ type: "card", id: card.id, label: card.ask, status: card.status }} relations={card.relations} />

      {!hideContext && <CardContext card={card} />}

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

      <Dialog open={cantOpen && !desktop} onOpenChange={setCantOpen}>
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

function SheetGroup({ label, children }: { label?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      {label && <span className="text-xs font-semibold text-muted-foreground">{label}</span>}
      <div className="flex flex-col divide-y overflow-hidden rounded-xl border bg-card">{children}</div>
    </div>
  )
}

/** The key that does the same as a button, at its end. Desktop only. */
function KeyHint({ children }: { children: React.ReactNode }) {
  return <Kbd className="hidden bg-primary-foreground/15 text-primary-foreground lg:inline-flex">{children}</Kbd>
}

function SheetRow({ title, hint, keys, destructive, onClick }: { title: string; hint?: string; keys?: string; destructive?: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex min-h-12 items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-muted/60 active:bg-muted">
      <span className="flex min-w-0 flex-col">
        <span className={cn("text-[15px] font-semibold", destructive && "text-destructive")}>{title}</span>
        {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
      </span>
      {keys && <Kbd className="hidden lg:inline-flex">{keys}</Kbd>}
    </button>
  )
}

/**
 * The second level of context, one tap away: a bottom sheet on the phone, a dialog on a desktop (C opens and closes it).
 * The card stays put underneath, so there is nothing to fold back. Images and diagrams inside still open the zoom viewer.
 */
export function MoreContext({ details, title }: { details: string; title: string }) {
  const [open, setOpen] = useState(false)
  const desktop = useIsDesktop()
  // Opened with C, it appears at once; opened by a click, it animates.
  const byKey = useByKey(open)

  // An open dialog owns the keys, so C is heard here to close it again.
  useEffect(() => {
    if (!open || !desktop) return
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.isComposing || e.metaKey || e.ctrlKey || e.altKey || e.key.toLowerCase() !== "c") return
      // The zoom viewer is open over the dialog: the key belongs to it, and the dialog stays.
      if (document.querySelector('[data-zoom-viewer]')) return
      e.preventDefault()
      setOpen(false)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open, desktop])

  const body = <Markdown className="text-[15px] leading-relaxed">{details}</Markdown>
  return (
    <>
      <button type="button" data-kbd="context" className="flex items-center gap-1 self-start text-sm font-bold text-brand underline-offset-4 hover:underline" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        More context
        <Icon icon={ArrowRight01Icon} size={16} />
      </button>
      {desktop ? (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent className={cn("flex max-h-[calc(100svh-4rem)] flex-col gap-4 sm:max-w-2xl", byKey && "animate-none!")} overlayClassName={byKey ? "animate-none!" : undefined}>
            <DialogHeader>
              <DialogTitle className="line-clamp-2 pr-8 leading-snug">{title}</DialogTitle>
            </DialogHeader>
            <div className="-mx-6 min-h-0 overflow-y-auto px-6">{body}</div>
          </DialogContent>
        </Dialog>
      ) : (
        <Drawer open={open} onOpenChange={setOpen} showSwipeHandle>
          <DrawerContent>
            <DrawerHeader className="pt-2 text-left!">
              <DrawerTitle className="line-clamp-2 leading-snug">{title}</DrawerTitle>
            </DrawerHeader>
            <div className="min-h-0 overflow-y-auto overscroll-contain px-4 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))]">{body}</div>
          </DrawerContent>
        </Drawer>
      )}
    </>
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
            <p className={cn("rounded-lg p-3 leading-relaxed whitespace-pre-wrap", i === followups.length - 1 ? "bg-accent text-accent-foreground" : "bg-muted")}>
              <span className="mb-1 flex items-center gap-1.5 text-xs text-muted-foreground">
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
  const tone = card.status === "declined" ? "border-destructive/40 bg-card" : "bg-card"
  return (
    <div className={cn("flex flex-col gap-2 rounded-xl border p-4", tone)}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-bold">{STATUS_LABEL[card.status]}</span>
        {card.answeredAt && <span className="text-xs text-muted-foreground">{ago(card.answeredAt)}</span>}
      </div>
      {card.answer && (
        <div className="flex flex-col gap-1 text-[15px]">
          {card.answer.choice && <p className="font-medium">{card.answer.choice}</p>}
          {card.answer.text && <p className="leading-relaxed whitespace-pre-wrap">{card.answer.text}</p>}
          <AttachmentGrid items={(card.attachments ?? []).filter((a) => a.target === "card_answer")} label="Photo" className="my-1" />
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

export function CardContext({ card, className }: { card: Card; className?: string }) {
  const r = card.replyTo
  const asked = [card.askedBy.agent, card.askedBy.host, card.askedBy.machine].filter(Boolean).join(" · ")
  if (!card.links.length && !card.relations.length && !r.branch && !r.thread && !r.plan && !asked) return null
  return (
    <div className={cn("flex flex-col gap-3 border-t pt-4 text-sm", className)}>
      <RelationChips relations={card.relations} />
      <LinkChips links={card.links} />
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-muted-foreground">
        <dt>Kind</dt>
        <dd className="text-foreground">
          {kindLabel(card.kind)} · {effortLabel(card.effort)}
        </dd>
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
        <p className="text-xs text-destructive">
          The agent says work is stopped until this is answered.
        </p>
      )}
    </div>
  )
}
