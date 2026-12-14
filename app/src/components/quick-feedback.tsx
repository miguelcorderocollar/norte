import { useCallback, useState } from "react"
import { useLocation } from "react-router"
import { Edit02Icon, Mic01Icon, SentIcon } from "@hugeicons/core-free-icons"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { toast } from "@/components/ui/toast"
import { useVoiceNote } from "@/lib/voice"
import { transcribeNote, type VoiceNote } from "@/lib/voice-note"
import { useKeyboardInset } from "@/lib/use-keyboard-inset"
import { useByKey } from "@/lib/motion"
import { useQuickFeedback, type NoteSource } from "@/lib/quick-feedback"
import { cn } from "@/lib/utils"
import { Icon } from "./icons"
import { Waveform } from "./waveform"
import { VoiceInput } from "./voice-input"

/**
 * One button on every screen. Tap: it starts recording at once. Tap Send: the note is filed and an AI picks
 * the project. Next to it, a keyboard button opens a typed note, filed the same way. While recording, the two buttons
 * give way to one panel (timer, live level bars, Cancel and Send) over a lightly blurred page.
 */
export function QuickFeedback({ aboveTabBar }: { aboveTabBar: boolean }) {
  const send = useQuickFeedback()
  const [typing, setTyping] = useState(false)
  const { pathname } = useLocation()
  const onText = useCallback(() => {}, [])
  const onError = useCallback((m: string) => toast.add({ title: "Voice note", description: m, type: "error" }), [])
  const onSend = useCallback((blob: Blob) => send({ voice: transcribeNote(blob) }), [send])
  const voice = useVoiceNote(onText, onError, onSend)
  const recording = voice.state === "recording"
  if (pathname.startsWith("/call")) return null

  return (
    <>
      {/* While recording the page steps back: a light scrim and blur, so the recording is the one clear thing. */}
      {recording && <div className="fixed inset-0 z-40 bg-background/50 backdrop-blur-xs animate-in fade-in duration-200" aria-hidden />}
      <div
        className={cn(
          "pointer-events-none fixed inset-x-0 z-40 flex justify-end px-4 md:right-6 md:bottom-6 md:left-auto md:px-0",
          aboveTabBar ? "bottom-[calc(4.25rem+env(safe-area-inset-bottom))]" : "bottom-[calc(1rem+env(safe-area-inset-bottom))]",
        )}
      >
        {recording ? (
          <div
            role="group"
            aria-label="Recording a voice note"
            className="pointer-events-auto flex w-full flex-col gap-4 rounded-2xl border bg-popover p-4 text-popover-foreground shadow-lg animate-in fade-in slide-in-from-bottom-4 duration-200 md:w-96"
          >
            <div className="flex items-center gap-2">
              <span className="size-2.5 shrink-0 animate-pulse rounded-full bg-destructive" aria-hidden />
              <span className="text-sm font-medium">Recording</span>
              <span className="ml-auto text-2xl font-semibold tabular-nums" role="timer">
                {Math.floor(voice.seconds / 60)}:{String(voice.seconds % 60).padStart(2, "0")}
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
            onClick={voice.start}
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
  const kb = useKeyboardInset(open)
  // On a computer N opens it: then it appears at once. Below 1024px it's a sheet that slides up from the bottom edge.
  const byKey = useByKey(open)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        overlayClassName={byKey ? "animate-none!" : undefined}
        className={cn(byKey && "animate-none!", "max-lg:duration-250 max-lg:ease-drawer max-lg:data-closed:duration-200 max-lg:data-open:slide-in-from-bottom-full max-lg:data-closed:slide-out-to-bottom-full",
        "max-lg:top-auto max-lg:bottom-(--kb) max-lg:max-h-(--vvh) max-lg:translate-y-0 max-lg:overflow-y-auto max-lg:rounded-b-none max-lg:pb-[max(1.5rem,env(safe-area-inset-bottom))] max-sm:max-w-full max-lg:data-open:zoom-in-100 max-lg:data-closed:zoom-out-100")}
        style={{ "--kb": `${kb.inset}px`, "--vvh": kb.height ? `${kb.height}px` : "100dvh" } as React.CSSProperties}
      >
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
      </DialogContent>
    </Dialog>
  )
}
