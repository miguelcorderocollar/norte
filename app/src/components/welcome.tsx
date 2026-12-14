import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { useLocation } from "react-router"
import { ArrowRight01Icon, Tick02Icon } from "@hugeicons/core-free-icons"
import { TASK_CANT, TASK_DONE, TYPE_LABEL, type CardType, type FeedbackStatus, type ProjectAccent, type ProjectIcon } from "@shared/model"
import { useSaveSettings, useSettings } from "@/lib/api"
import { lastInputWasKey } from "@/lib/motion"
import { useIsPhone } from "@/lib/use-desktop"
import { cn } from "@/lib/utils"
import { closeWelcome, openWelcome, useWelcomeOpen, welcomeSuppressed } from "@/lib/welcome"
import { AGENT_PICK_ICON, AgentPick } from "./agent-pick"
import { ChoiceButton } from "./choice-button"
import { Icon } from "./icons"
import { Logo } from "./logo"
import { McpAddress } from "./mcp-address"
import { ProjectMark } from "./project-icon"
import { StatusBadge } from "./status-badge"
import { Badge } from "./ui/badge"
import { Button } from "./ui/button"
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog"
import { Drawer, DrawerContent, DrawerTitle } from "./ui/drawer"
import { Kbd } from "./ui/kbd"
import { Switch } from "./ui/switch"
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group"

/**
 * The welcome tour (#200): five steps on what Norte is and how to connect an agent. A sheet on a phone, a dialog
 * from 768px. It opens once per person (Settings.welcomeSeen, kept on the server) and again from Settings.
 *
 * Every step is the same height: the sheet has one fixed height and the steps sit side by side in a strip that
 * scrolls sideways, so nothing a step holds can change the sheet's size.
 */
export function Welcome() {
  const open = useWelcomeOpen()
  const phone = useIsPhone()
  const next = useRef<HTMLButtonElement>(null)
  useFirstVisit()
  const onOpenChange = (o: boolean) => {
    if (!o) closeWelcome()
  }
  if (phone)
    return (
      <Drawer open={open} onOpenChange={onOpenChange}>
        <DrawerContent data-welcome initialFocus={next} className={SHEET_HEIGHT}>
          <DrawerTitle className="sr-only">Welcome to Norte</DrawerTitle>
          <Tour nextRef={next} onDone={closeWelcome} />
        </DrawerContent>
      </Drawer>
    )
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-welcome initialFocus={next} showCloseButton={false} className={cn(SHEET_HEIGHT, "flex! max-h-[calc(100dvh-2rem)] flex-col gap-0! overflow-hidden p-0! sm:max-w-[30rem]!")}>
        <DialogTitle className="sr-only">Welcome to Norte</DialogTitle>
        <Tour nextRef={next} onDone={closeWelcome} />
      </DialogContent>
    </Dialog>
  )
}

/** One height for the sheet and the dialog, on every step. Short screens cap it (the sheet's own max-height). */
const SHEET_HEIGHT = "h-[36rem]!"

/** Places where a sheet arriving by itself would be in the way: a call, the one-card view, a share coming in. */
const BUSY = ["/call", "/focus", "/share"]

/** Opens the tour the first time this person arrives, and remembers that on the server so no other device repeats it. */
function useFirstVisit() {
  const settings = useSettings()
  const save = useSaveSettings()
  const { pathname } = useLocation()
  const asked = useRef(false)
  // Wait for a fresh answer: a cached copy from before the tour was seen elsewhere would show it twice.
  const unseen = settings.isFetchedAfterMount && settings.data?.welcomeSeen === false
  const busy = BUSY.some((p) => pathname.startsWith(p))
  useEffect(() => {
    if (!unseen || busy || asked.current || welcomeSuppressed()) return
    // Once per page load, so a save that fails and rolls back doesn't open it again.
    asked.current = true
    save.mutate({ welcomeSeen: true })
    openWelcome()
  }, [unseen, busy, save])
}

type StepProps = { onDone: () => void }
const STEPS: { id: string; title: string; body: React.ReactNode; Visual: () => React.ReactNode }[] = [
  {
    id: "norte",
    title: "Agents ask. You answer.",
    body: "Your agents leave their questions here and keep working. Answer from your phone or your desk; they pick it up and carry on.",
    Visual: NorteVisual,
  },
  {
    id: "cards",
    title: "Cards",
    body: (
      <>
        A question, an offer, an approval or a task. <AgentPick size={17} className="align-[-3px]" /> marks what the agent would choose.
      </>
    ),
    Visual: CardsVisual,
  },
  {
    id: "notes",
    title: "Notes",
    body: "Your feedback to agents: what you noticed, liked or want changed. They read it, reply and mark it done.",
    Visual: NotesVisual,
  },
  {
    id: "projects",
    title: "Projects",
    body: "One per repository, made the first time an agent asks. You set what agents may do there without asking.",
    Visual: ProjectsVisual,
  },
  {
    id: "connect",
    title: "Connect an agent",
    body: "Your agent opens Norte in your browser and you tap Allow. No key to copy.",
    Visual: ConnectVisual,
  },
]
const LAST = STEPS.length - 1

function Tour({ onDone, nextRef }: StepProps & { nextRef: React.RefObject<HTMLButtonElement | null> }) {
  const [step, setStep] = useState(0)
  const track = useRef<HTMLDivElement>(null)
  // While a tap's slide is on its way, the strip's scroll position isn't where we are: this is.
  const target = useRef<number | null>(null)

  const go = (to: number, animate: boolean) => {
    const el = track.current
    const i = Math.min(Math.max(to, 0), LAST)
    if (!el || i === step) return
    const smooth = animate && document.documentElement.dataset.motion !== "reduced"
    target.current = smooth ? i : null
    el.scrollTo({ left: i * el.clientWidth, behavior: smooth ? "smooth" : "instant" })
    setStep(i)
  }
  // A swipe (or a trackpad) moves the strip itself; the step follows it.
  const onScroll = () => {
    const el = track.current
    if (!el || !el.clientWidth) return
    const at = el.scrollLeft / el.clientWidth
    if (target.current != null) {
      if (Math.abs(at - target.current) < 0.02) target.current = null
      return
    }
    const i = Math.round(at)
    if (i !== step) setStep(i)
  }

  // Arrow keys move a step, at once (keys don't animate, docs/brand.md). The card types' own arrows stay theirs.
  const stepRef = useRef(step)
  useLayoutEffect(() => {
    stepRef.current = step
  })
  const goRef = useRef(go)
  useLayoutEffect(() => {
    goRef.current = go
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || (e.key !== "ArrowRight" && e.key !== "ArrowLeft")) return
      if ((e.target as HTMLElement | null)?.closest?.("[data-slot='toggle-group']")) return
      e.preventDefault()
      goRef.current(stepRef.current + (e.key === "ArrowRight" ? 1 : -1), false)
    }
    // Capture: the sheet keeps key presses to itself, so they never bubble up to the window.
    window.addEventListener("keydown", onKey, true)
    return () => window.removeEventListener("keydown", onKey, true)
  }, [])

  const tap = (to: number) => go(to, !lastInputWasKey())

  return (
    <div className="flex min-h-0 flex-1 flex-col select-none">
      <div className="flex h-13 shrink-0 items-center justify-between pr-3 pl-4">
        <div className="flex items-center" role="group" aria-label={`Step ${step + 1} of ${STEPS.length}`}>
          {STEPS.map((s, i) => (
            <button key={s.id} type="button" aria-label={s.title} aria-current={i === step ? "step" : undefined} onClick={() => tap(i)} className="group/dot flex h-8 items-center px-1 outline-none">
              <span className={cn("h-1.5 rounded-full transition-[width,background-color] duration-150 ease-out group-focus-visible/dot:ring-[3px] group-focus-visible/dot:ring-ring/50", i === step ? "w-5 bg-primary" : "w-1.5 bg-input")} />
            </button>
          ))}
        </div>
        <Button variant="ghost" size="sm" className={cn("text-muted-foreground", step === LAST && "invisible")} onClick={onDone}>
          Skip
        </Button>
      </div>

      <div
        ref={track}
        onScroll={onScroll}
        onPointerDown={() => (target.current = null)}
        // The strip swipes sideways, so the sheet doesn't take its drags: pull the sheet down by its top or bottom.
        data-base-ui-swipe-ignore
        className="flex min-h-0 flex-1 snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {STEPS.map((s, i) => (
          <section key={s.id} aria-label={s.title} inert={i !== step} className="flex w-full shrink-0 snap-center snap-always flex-col gap-4 px-5">
            <div className="flex min-h-0 flex-1 flex-col justify-center overflow-hidden rounded-xl bg-background p-3.5">
              <div className="mx-auto w-full max-w-[21rem]">
                <s.Visual />
              </div>
            </div>
            <div className="flex h-26 shrink-0 flex-col gap-1.5 md:h-21">
              <h2 className="font-heading text-2xl leading-[1.1] font-extrabold tracking-tight">{s.title}</h2>
              <p className="text-[15px] leading-snug text-muted-foreground">{s.body}</p>
            </div>
          </section>
        ))}
      </div>

      <div className="flex shrink-0 items-center gap-2 px-5 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <Button variant="ghost" size="lg" className={cn("h-12 px-4", step === 0 && "invisible")} onClick={() => tap(step - 1)}>
          <Kbd aria-hidden className="hidden lg:inline-flex">←</Kbd>
          Back
        </Button>
        <Button ref={nextRef} size="lg" className="h-12 flex-1 text-base" onClick={() => (step === LAST ? onDone() : tap(step + 1))}>
          {step === LAST ? "Done" : "Next"}
          {step !== LAST && <Kbd aria-hidden className="hidden bg-primary-foreground/15 text-primary-foreground lg:inline-flex">→</Kbd>}
        </Button>
      </div>
    </div>
  )
}

// ---------- what each step shows ----------

/** An agent asks, you answer, it carries on. */
function NorteVisual() {
  return (
    <div className="flex flex-col gap-2.5">
      <Logo className="mb-3 h-7 self-center text-foreground" />
      <div className="max-w-[88%] self-start rounded-xl border bg-card px-3.5 py-2.5">
        <p className="text-xs text-muted-foreground">claude-code · Trailmap</p>
        <p className="text-[15px] leading-snug font-semibold">The export button is ready. Merge it?</p>
      </div>
      <div className="self-end rounded-xl bg-primary px-3.5 py-2.5 text-[15px] leading-snug font-semibold text-primary-foreground">Yes, merge it</div>
      <p className="flex items-center gap-1.5 self-start text-xs text-muted-foreground">
        <Icon icon={Tick02Icon} size={14} className="text-brand" />
        Picked up. Merging now.
      </p>
    </div>
  )
}

const EXAMPLES: Record<CardType, { project: string; icon: ProjectIcon; accent: ProjectAccent; ask: string; choices: string[]; pick?: string }> = {
  question: { project: "Trailmap", icon: "globe", accent: "brand", ask: "Where should offline maps be stored?", choices: ["On the phone", "In the cloud"], pick: "On the phone" },
  offer: { project: "Shop API", icon: "shopping", accent: "chart-2", ask: "Want a weekly sales summary by email?", choices: ["Yes", "Not now"], pick: "Yes" },
  approval: { project: "Trailmap", icon: "globe", accent: "brand", ask: "The export button is ready. Merge it?", choices: ["Agent merges", "Wait for my review"], pick: "Agent merges" },
  task: { project: "Norte", icon: "star", accent: "chart-3", ask: "Test notifications on your phone", choices: [TASK_DONE, TASK_CANT] },
}
const TYPES = Object.keys(EXAMPLES) as CardType[]

/** One card of each type, drawn with the app's own choice buttons. Tap a type to see it; tap a choice to pick it. */
function CardsVisual() {
  const [type, setType] = useState<CardType>("question")
  const [picked, setPicked] = useState<string | null>(null)
  const ex = EXAMPLES[type]
  return (
    <div className="flex flex-col gap-3">
      <ToggleGroup
        size="sm"
        spacing={1}
        aria-label="Card type"
        className="self-center"
        value={[type]}
        onValueChange={(v) => {
          if (!v[0]) return
          setType(v[0] as CardType)
          setPicked(null)
        }}
      >
        {TYPES.map((t) => (
          <ToggleGroupItem key={t} value={t} className="px-2.5">
            {TYPE_LABEL[t]}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <div className="flex flex-col gap-2.5">
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <ProjectMark name={ex.project} icon={ex.icon} accent={ex.accent} />
          <span className="font-semibold text-foreground">{ex.project}</span>
        </p>
        {/* Two lines, always: every example is the same height. */}
        <h3 className="line-clamp-2 h-11 font-heading text-lg leading-[1.375rem] font-extrabold tracking-tight">{ex.ask}</h3>
        <div className="flex flex-col gap-2" role="group" aria-label="Choices">
          {ex.choices.map((c) => (
            <ChoiceButton key={c} label={c} pick={c === ex.pick} selected={picked === c} onClick={() => setPicked(picked === c ? null : c)} />
          ))}
        </div>
      </div>
    </div>
  )
}

const NOTES: { text: string; tag?: string; status: FeedbackStatus; reply?: string }[] = [
  { text: "The map feels slow the first time it opens.", tag: "Bug", status: "addressed", reply: "Cached the tiles. It opens in under a second now." },
  { text: "Love the new offline mode.", status: "seen" },
  { text: "Make the export button bigger.", tag: "UI", status: "in_progress" },
]

/** Three notes of yours (noticed, liked, want changed), each with where the agent has got to, and one reply. */
function NotesVisual() {
  return (
    <div className="flex flex-col gap-2">
      <p className="flex items-center gap-1.5 px-0.5 text-xs font-semibold text-muted-foreground">
        You
        <Icon icon={ArrowRight01Icon} size={13} aria-label="to" />
        <Icon icon={AGENT_PICK_ICON} size={14} aria-hidden />
        Trailmap's agents
      </p>
      <ul className="flex flex-col divide-y overflow-hidden rounded-xl border bg-card">
        {NOTES.map((n) => (
          <li key={n.text} className="flex flex-col gap-1.5 px-3.5 py-2.5">
            <p className="text-sm leading-snug font-semibold">{n.text}</p>
            <div className="flex items-center gap-1.5">
              <StatusBadge status={n.status} />
              {n.tag && <Badge variant="outline">{n.tag}</Badge>}
            </div>
            {n.reply && (
              <p className="flex gap-1.5 text-[13px] leading-snug text-muted-foreground">
                <Icon icon={AGENT_PICK_ICON} size={14} aria-label="Agent's reply" className="mt-0.5 shrink-0" />
                {n.reply}
              </p>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

const TILES: { name: string; icon: ProjectIcon; accent: ProjectAccent; waiting: number }[] = [
  { name: "Trailmap", icon: "globe", accent: "brand", waiting: 3 },
  { name: "Shop API", icon: "shopping", accent: "chart-2", waiting: 1 },
  { name: "Norte", icon: "star", accent: "chart-3", waiting: 2 },
  { name: "Blog", icon: "book", accent: "chart-4", waiting: 0 },
]
const MAY: [string, boolean][] = [
  ["Merge pull requests", true],
  ["Deploy to production", true],
  ["Spend money", false],
]

/** Projects as Home shows them, and what agents may do in one. */
function ProjectsVisual() {
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-2">
        {TILES.map((p) => (
          <div key={p.name} className="flex h-11 min-w-0 items-center gap-2 rounded-xl border bg-card pr-3 pl-2.5">
            <ProjectMark name={p.name} icon={p.icon} accent={p.accent} />
            <span className="min-w-0 flex-1 truncate text-sm font-bold">{p.name}</span>
            <span className="text-sm text-muted-foreground tabular-nums">{p.waiting}</span>
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-1.5">
        <p className="px-0.5 text-xs font-semibold text-muted-foreground">In Trailmap, agents may</p>
        <div className="flex flex-col divide-y overflow-hidden rounded-xl border bg-card">
          {MAY.map(([label, on]) => (
            <label key={label} className="flex h-11 items-center justify-between gap-3 px-3.5 text-sm font-semibold">
              {label}
              <Switch defaultChecked={on} />
            </label>
          ))}
        </div>
      </div>
    </div>
  )
}

/** Connecting by sign-in: the address, a yes in the browser, the skill. Keys stay in Settings for agents that can't sign in. */
function ConnectVisual() {
  return (
    <ol className="flex flex-col gap-3.5">
      <ConnectStep n={1} title="Add the MCP address to your agent">
        <McpAddress wrap className="bg-card" />
      </ConnectStep>
      <ConnectStep n={2} title="Approve Norte in the browser">
        <div className="flex items-center gap-2 rounded-xl border bg-card py-1.5 pr-1.5 pl-3">
          <Icon icon={AGENT_PICK_ICON} size={16} aria-hidden className="shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate text-sm font-semibold">Claude Code</span>
          <span className="inline-flex h-7 items-center gap-1 rounded-lg bg-primary px-2.5 text-xs font-semibold text-primary-foreground">
            <Icon icon={Tick02Icon} size={13} aria-hidden />
            Allow
          </span>
        </div>
      </ConnectStep>
      <ConnectStep n={3} title="Add the norte skill">
        <p className="text-sm leading-snug text-muted-foreground">It tells agents when to ask and when to check.</p>
      </ConnectStep>
    </ol>
  )
}

function ConnectStep({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-brand-soft text-xs font-bold text-accent-foreground tabular-nums dark:bg-brand/20">{n}</span>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <p className="text-[15px] leading-6 font-semibold">{title}</p>
        {children}
      </div>
    </li>
  )
}
