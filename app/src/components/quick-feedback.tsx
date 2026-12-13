import { useCallback, useState } from "react"
import { useLocation } from "react-router"
import { KeyboardIcon, Mic01Icon, SentIcon } from "@hugeicons/core-free-icons"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { toast } from "@/components/ui/toast"
import { useVoiceNote } from "@/lib/voice"
import { transcribeNote, type VoiceNote } from "@/lib/voice-note"
import { useQuickFeedback } from "@/lib/quick-feedback"
import { cn } from "@/lib/utils"
import { Icon } from "./icons"
import { VoiceInput } from "./voice-input"

/**
 * One button on every screen. Tap: it starts recording at once. Tap Send: the note is filed and an AI picks
 * the project. The keyboard button is for when you'd rather type.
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
      <div
        className={cn(
          "pointer-events-none fixed inset-x-0 z-40 flex justify-end px-4 md:right-6 md:bottom-6 md:left-auto md:px-0",
          aboveTabBar ? "bottom-[calc(4.25rem+env(safe-area-inset-bottom))]" : "bottom-[calc(1rem+env(safe-area-inset-bottom))]",
        )}
      >
        {recording ? (
          <div className="pointer-events-auto flex w-full max-w-sm items-center gap-1 rounded-full border bg-popover p-1.5 pl-4 text-popover-foreground shadow-lg">
            <span className="size-2.5 shrink-0 animate-pulse rounded-full bg-destructive" aria-hidden />
            <span className="text-sm font-medium tabular-nums">
              {Math.floor(voice.seconds / 60)}:{String(voice.seconds % 60).padStart(2, "0")}
            </span>
            <button type="button" onClick={voice.cancel} className="ml-2 rounded-full px-2 py-1.5 text-sm text-muted-foreground active:bg-muted">
              Cancel
            </button>
            <Button
              variant="ghost"
              size="icon"
              className="ml-auto rounded-full"
              aria-label="Type it instead"
              onClick={() => {
                voice.cancel()
                setTyping(true)
              }}
            >
              <Icon icon={KeyboardIcon} size={20} />
            </Button>
            <Button className="rounded-full bg-brand text-brand-foreground hover:bg-brand/90" onClick={voice.stopAndSend} aria-label="Send feedback: stop recording and file it">
              <Icon icon={SentIcon} data-icon="inline-start" />
              Send
            </Button>
          </div>
        ) : (
          <button
            type="button"
            onClick={voice.start}
            aria-label="Give feedback: record a voice note"
            className="pointer-events-auto flex size-12 items-center justify-center rounded-full bg-brand text-brand-foreground shadow-lg transition-transform outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 active:scale-95"
          >
            <Icon icon={Mic01Icon} size={22} />
          </button>
        )}
      </div>

      <TypedNoteDialog open={typing} onOpenChange={setTyping} onSend={send} />
    </>
  )
}

/** The typed quick note: a sheet with a box and one send button. `initialText` pre-fills it (Share into Norte). */
export function TypedNoteDialog({
  open,
  onOpenChange,
  onSend,
  initialText,
  title = "Feedback",
  description = "Norte files it in the right project. You can move it after.",
  placeholder = "What did you notice, like or want changed?",
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSend: (input: { text: string } | { voice: VoiceNote }) => void
  initialText?: string
  title?: string
  description?: string
  placeholder?: string
  children?: React.ReactNode
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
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
            onSend(v ? { voice: v } : { text })
          }}
        />
      </DialogContent>
    </Dialog>
  )
}
