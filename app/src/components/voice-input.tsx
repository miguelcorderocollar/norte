import { useCallback, useEffect, useState } from "react"
import { Mic01Icon, SentIcon, StopIcon } from "@hugeicons/core-free-icons"
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupText, InputGroupTextarea } from "@/components/ui/input-group"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { useVoiceNote } from "@/lib/voice"
import { Icon } from "./icons"

type Props = {
  placeholder?: string
  submitLabel?: string
  /** Only for things that really have to wait. Optimistic actions don't need it. */
  busy?: boolean
  onSubmit: (text: string, via: "text" | "voice") => void | Promise<unknown>
  autoFocus?: boolean
  rows?: number
  /** Text to put back, e.g. what you had typed when a send failed. Only fills an empty box; a new `n` is a new draft. */
  seed?: { n: number; text?: string }
  /** Tells the parent whether there is anything typed. */
  onTyped?: (typed: boolean) => void
}

/** Type or talk. A voice note is transcribed into the box so you can check it before sending. */
export function VoiceInput({ placeholder = "Type, or tap the mic and talk", submitLabel = "Send", busy, onSubmit, autoFocus, rows = 2, seed, onTyped }: Props) {
  const [text, setText] = useState(seed?.text ?? "")
  const [appliedSeed, setAppliedSeed] = useState(seed?.n ?? 0)
  if (seed && seed.n !== appliedSeed) {
    setAppliedSeed(seed.n)
    if (!text.trim() && seed.text) setText(seed.text)
  }
  const hasText = !!text.trim()
  useEffect(() => onTyped?.(hasText), [hasText, onTyped])
  const [usedVoice, setUsedVoice] = useState(false)
  const onText = useCallback((t: string) => {
    setText((cur) => (cur.trim() ? `${cur.trim()} ${t}` : t))
    setUsedVoice(true)
  }, [])
  const onError = useCallback((m: string) => toast.add({ title: "Voice note", description: m, type: "error" }), [])
  const voice = useVoiceNote(onText, onError)

  // Clear at once: the action is optimistic. If it fails, the words come back so nothing is lost.
  const submit = () => {
    const t = text.trim()
    if (!t) return
    const via = usedVoice ? "voice" : "text"
    setText("")
    setUsedVoice(false)
    Promise.resolve(onSubmit(t, via)).catch(() => setText((cur) => cur || t))
  }

  const recording = voice.state === "recording"
  const transcribing = voice.state === "transcribing"

  return (
    <InputGroup>
      <InputGroupTextarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={recording ? "Listening… tap stop when you're done" : transcribing ? "Turning your note into text…" : placeholder}
        rows={rows}
        autoFocus={autoFocus}
        disabled={transcribing}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit()
        }}
      />
      <InputGroupAddon align="block-end">
        {recording ? (
          <InputGroupButton variant="destructive" size="sm" onClick={voice.stop} aria-label="Stop recording">
            <Icon icon={StopIcon} data-icon="inline-start" />
            {Math.floor(voice.seconds / 60)}:{String(voice.seconds % 60).padStart(2, "0")}
          </InputGroupButton>
        ) : (
          <InputGroupButton variant="ghost" size="sm" onClick={voice.start} disabled={transcribing || busy} aria-label="Record a voice note">
            {transcribing ? <Spinner data-icon="inline-start" /> : <Icon icon={Mic01Icon} data-icon="inline-start" />}
            {transcribing ? "Transcribing" : "Talk"}
          </InputGroupButton>
        )}
        {recording && (
          <InputGroupText className="text-xs">
            <button type="button" className="underline-offset-2 hover:underline" onClick={voice.cancel}>
              Cancel
            </button>
          </InputGroupText>
        )}
        <InputGroupButton variant="default" size="sm" className="ml-auto" onClick={submit} disabled={!text.trim() || busy || recording || transcribing}>
          {busy ? <Spinner data-icon="inline-start" /> : <Icon icon={SentIcon} data-icon="inline-start" />}
          {submitLabel}
        </InputGroupButton>
      </InputGroupAddon>
    </InputGroup>
  )
}
