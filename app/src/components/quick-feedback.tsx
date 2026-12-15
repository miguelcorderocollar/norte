import { useCallback, useEffect, useState } from "react"
import { useLocation } from "react-router"
import { Cancel01Icon, Edit02Icon, Mic01Icon, SentIcon } from "@hugeicons/core-free-icons"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { Kbd } from "@/components/ui/kbd"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { Dialog, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { toast } from "@/components/ui/toast"
import { useVoiceNote } from "@/lib/voice"
import { transcribeNote, type VoiceNote } from "@/lib/voice-note"
import { KeyboardDialogContent } from "./keyboard-dialog"
import { useByKey } from "@/lib/motion"
import { useKeyboardInset } from "@/lib/use-keyboard-inset"
import { useQuickFeedback, useWorking, type NoteSource } from "@/lib/quick-feedback"
import { cn } from "@/lib/utils"
import { Icon } from "./icons"
import { Waveform } from "./waveform"
import { VoiceInput } from "./voice-input"
import { onShellCommand } from "./desktop/commands"
import { Keys, useKeys } from "./desktop/keys"

/**
 * One button on every screen. Tap: it starts recording at once. Tap Send: the note is filed and an AI picks
 * the project. Next to it, a keyboard button opens a typed note, filed the same way. While recording, the two buttons
 * give way to one panel (timer, live level bars, Cancel and Send) over a lightly blurred page.
 * Tap the blur and the panel shrinks to a small pill (dot, timer, level, Send): the page is clear and usable again,
 * and the recording goes on while you move around. Tap the pill for the panel (and Cancel) again.
 * This sits in the shell, outside the routes and above the phone/desktop switch, so changing page or resizing
 * the window never stops the recording.
 *
 * `desktop` (from 1024px): one quiet mic button, bottom right (typing is N and the sidebar's New note). Recording is a
 * small pill in the same corner with no scrim, so the page stays fully usable. V starts it, V again sends it.
 */
export function QuickFeedback({ aboveTabBar, desktop = false }: { aboveTabBar: boolean; desktop?: boolean }) {
  const send = useQuickFeedback()
  const [typing, setTyping] = useState(false)
  const { pathname } = useLocation()
  const onText = useCallback(() => {}, [])
  const onError = useCallback((m: string) => toast.add({ title: "Voice note", description: m, type: "error" }), [])
  const onSend = useCallback((blob: Blob) => send({ voice: transcribeNote(blob) }), [send])
  const voice = useVoiceNote(onText, onError, onSend)
  const recording = voice.state === "recording"
  const [small, setSmall] = useState(false)
  const working = useWorking()
  const step = working.at(-1)?.step
  const collapsed = recording && small
  // With the keyboard up, the bottom of the screen belongs to it and to the box being typed in: the pill moves into the top bar, beside search.
  const kb = useKeyboardInset(collapsed)
  const atTop = collapsed && kb.inset > 0
  const start = () => {
    setSmall(false)
    void voice.start()
  }
  // The call screen has its own mic. A recording that is already running still shows, so it's never out of sight.
  const hidden = pathname.startsWith("/call") && !recording
  const toggle = () => (recording ? voice.stopAndSend() : !hidden && voice.state === "idle" && start())
  useKeys(desktop ? { v: toggle } : {})
  // The command palette's "Voice note".
  useEffect(() => onShellCommand((c) => c === "voice-note" && !recording && !hidden && start()))
  if (hidden) return null
  const time = `${Math.floor(voice.seconds / 60)}:${String(voice.seconds % 60).padStart(2, "0")}`

  if (desktop)
    return (
      // Above anything docked to the bottom edge (a thread's composer): see lib/dock.ts.
      <div className="pointer-events-none fixed right-6 bottom-[calc(var(--dock-bottom,0px)+1.5rem)] z-40 flex justify-end transition-[bottom] duration-200 ease-out">
        {recording ? (
          <div role="group" aria-label="Recording a voice note" className="pointer-events-auto flex h-11 origin-bottom-right items-center gap-2 rounded-full border bg-popover px-1.5 text-popover-foreground shadow-lg animate-in fade-in zoom-in-90 duration-200">
            <Tooltip>
              <TooltipTrigger render={<Button variant="ghost" size="icon-sm" className="rounded-full text-muted-foreground" aria-label="Cancel the recording" onClick={voice.cancel} />}>
                <Icon icon={Cancel01Icon} size={16} />
              </TooltipTrigger>
              <TooltipContent>Cancel</TooltipContent>
            </Tooltip>
            <span className="size-2.5 shrink-0 animate-pulse rounded-full bg-destructive" aria-hidden />
            <span className="min-w-[4ch] text-sm font-semibold tabular-nums" role="timer" aria-label={`Recording, ${time}`}>
              {time}
            </span>
            <Waveform level={voice.level} bars={14} className="h-4 w-16" />
            <Button size="sm" className="ml-1 rounded-full" onClick={voice.stopAndSend} aria-label="Send note: stop recording and file it">
              <Icon icon={SentIcon} data-icon="inline-start" />
              Send
              <Kbd className="bg-primary-foreground/15 text-primary-foreground">V</Kbd>
            </Button>
          </div>
        ) : (
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  onClick={start}
                  aria-label="Add a note: record a voice note"
                  className="pointer-events-auto flex size-11 items-center justify-center rounded-xl border bg-card text-muted-foreground shadow-md transition-[color,transform] outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 active:scale-95"
                />
              }
            >
              <Icon icon={Mic01Icon} size={20} />
            </TooltipTrigger>
            <TooltipContent side="left">
              Voice note
              <Keys keys="V" />
            </TooltipContent>
          </Tooltip>
        )}
      </div>
    )

  return (
    <>
      {/* While recording the page steps back: a light scrim and blur, so the recording is the one clear thing. Tap it to get the page back. */}
      {recording && !collapsed && (
        <button
          type="button"
          tabIndex={-1}
          onClick={() => setSmall(true)}
          aria-label="Keep recording and use the app"
          className="fixed inset-0 z-40 cursor-default bg-background/50 backdrop-blur-xs animate-in fade-in duration-200"
        />
      )}
      <div
        className={cn(
          // Under sheets and dialogs (z-50), like the buttons it replaces: they dim it while open and it is back when they close.
          "pointer-events-none fixed inset-x-0 z-40 flex justify-end pl-4 md:right-6 md:left-auto md:px-0",
          "flex-col items-end gap-2",
          atTop ? "top-(--pill-top) pr-14" : "pr-4 md:bottom-6",
          !atTop && (aboveTabBar ? "bottom-[calc(4.25rem+env(safe-area-inset-bottom))]" : "bottom-[calc(1rem+env(safe-area-inset-bottom))]"),
        )}
        style={atTop ? ({ "--pill-top": `calc(${kb.top}px + 0.125rem + env(safe-area-inset-top))` } as React.CSSProperties) : undefined}
      >
        {step && !recording && (
          <div
            role="status"
            aria-label={`${step} your note`}
            className="pointer-events-auto flex h-9 items-center gap-2 rounded-full border bg-popover px-3.5 text-sm font-medium text-popover-foreground shadow-lg animate-in fade-in zoom-in-90 duration-150"
          >
            <Spinner className="size-3.5" />
            {step}
            {working.length > 1 && <span className="text-muted-foreground tabular-nums">{working.length}</span>}
          </div>
        )}
        {collapsed ? (
          <div
            role="group"
            aria-label="Recording a voice note"
            className="pointer-events-auto flex h-12 origin-bottom-right items-center gap-1 rounded-full border bg-popover pr-1.5 text-popover-foreground shadow-lg animate-in fade-in zoom-in-90 duration-200"
          >
            <button
              type="button"
              onClick={() => setSmall(false)}
              aria-label={`Recording, ${time}. Show the recording panel`}
              className="flex h-full items-center gap-2 rounded-l-full pr-2 pl-4 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 active:opacity-70"
            >
              <span className="size-2.5 shrink-0 animate-pulse rounded-full bg-destructive" aria-hidden />
              <span className="min-w-[4ch] text-left text-sm font-semibold tabular-nums" role="timer">
                {time}
              </span>
              <Waveform level={voice.level} bars={5} className="h-4 w-6" />
            </button>
            <Button size="sm" className="rounded-full" onClick={voice.stopAndSend} aria-label="Send note: stop recording and file it">
              <Icon icon={SentIcon} data-icon="inline-start" />
              Send
            </Button>
          </div>
        ) : recording ? (
          <div
            role="group"
            aria-label="Recording a voice note"
            className="pointer-events-auto flex w-full flex-col gap-4 rounded-2xl border bg-popover p-4 text-popover-foreground shadow-lg animate-in fade-in slide-in-from-bottom-4 duration-200 md:w-96"
          >
            <div className="flex items-center gap-2">
              <span className="size-2.5 shrink-0 animate-pulse rounded-full bg-destructive" aria-hidden />
              <span className="text-sm font-medium">Recording</span>
              <span className="ml-auto text-2xl font-semibold tabular-nums" role="timer">
                {time}
              </span>
            </div>
            <Waveform level={voice.level} />
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="lg" onClick={voice.cancel}>
                Cancel
              </Button>
              <Button size="lg" className="flex-1" onClick={voice.stopAndSend} aria-label="Send note: stop recording and file it">
                <Icon icon={SentIcon} data-icon="inline-start" />
                Send
              </Button>
            </div>
          </div>
        ) : (
          <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => setTyping(true)}
            aria-label="Add a note: type it"
            className="flex size-12 items-center justify-center rounded-xl border bg-card text-muted-foreground shadow-md transition-transform outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 active:scale-95"
          >
            <Icon icon={Edit02Icon} size={22} />
          </button>
          <button
            type="button"
            onClick={start}
            aria-label="Add a note: record a voice note"
            className="flex size-12 items-center justify-center rounded-xl border bg-card text-foreground shadow-md transition-transform outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 active:scale-95"
          >
            <Icon icon={Mic01Icon} size={22} />
          </button>
          </div>
        )}
      </div>

      <TypedNoteDialog open={typing} onOpenChange={setTyping} onSend={send} />
    </>
  )
}

/**
 * The typed quick note: a box and one send button. `initialText` pre-fills it (Share into Norte).
 * Below the desktop width it is a sheet on the bottom edge of what you can see, so the on-screen keyboard never covers it.
 */
export function TypedNoteDialog({
  open,
  onOpenChange,
  onSend,
  initialText,
  source,
  title = "Note",
  description = "Norte files it in the right project. You can move it after.",
  placeholder = "What did you notice, like or want changed?",
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSend: (input: { text: string; source?: NoteSource } | { voice: VoiceNote }) => void
  initialText?: string
  /** The page this text was shared from. Sent with the note as fields. */
  source?: NoteSource
  title?: string
  description?: string
  placeholder?: string
  children?: React.ReactNode
}) {
  // On a computer N opens it: then it appears at once. Below 1024px it's a sheet that slides up from the bottom edge.
  const byKey = useByKey(open)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <KeyboardDialogContent open={open} overlayClassName={byKey ? "animate-none!" : undefined} className={cn(byKey && "animate-none!")}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
        <VoiceInput
          autoFocus
          rows={initialText ? 6 : 4}
          seed={initialText ? { n: 1, text: initialText } : undefined}
          placeholder={placeholder}
          submitLabel="File it"
          onSubmit={(text, _via, v) => {
            onOpenChange(false)
            onSend(v ? { voice: v } : { text, source })
          }}
        />
      </KeyboardDialogContent>
    </Dialog>
  )
}
