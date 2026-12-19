import { useCallback, useEffect, useRef, useState } from "react"
import { Mic01Icon, SentIcon, StopIcon } from "@hugeicons/core-free-icons"
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupText, InputGroupTextarea } from "@/components/ui/input-group"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { useVoiceNote } from "@/lib/voice"
import { pendingText, transcribeNote, type VoiceNote } from "@/lib/voice-note"
import { Icon } from "./icons"
import { AttachButton, PendingThumbs } from "./attachments"
import { useMe } from "@/lib/api"
import { useImagePasteDrop } from "@/lib/image-input"
import { allowDraft, discardDraft, loadDraft, saveDraft } from "@/lib/saved-drafts"
import type { PendingImage } from "@/lib/attachments"

type Props = {
  placeholder?: string
  submitLabel?: string
  /** Only for things that really have to wait. Optimistic actions don't need it. */
  busy?: boolean
  /** A one-tap voice send passes `voice`: `text` is then only a "Transcribing…" placeholder for the screen. Pass `voice` on to the mutation, which writes the real transcript. */
  onSubmit: (text: string, via: "text" | "voice", voice?: VoiceNote, images?: PendingImage[]) => void | Promise<unknown>
  autoFocus?: boolean
  rows?: number
  /** Text to put back, e.g. what you had typed when a send failed. Only fills an empty box; a new `n` is a new draft. */
  seed?: { n: number; text?: string }
  /** Tells the parent whether there is anything typed. */
  onTyped?: (typed: boolean) => void
  /** Offer a photo button (#91). Hidden when uploads are off on the server. Images alone can be sent. */
  attach?: boolean
  /** Keep what is typed here on this device under this key (see saved-drafts.ts), and put it back next time. Cleared when you send. */
  saveKey?: string
}

/** Type or talk. A voice note is transcribed into the box so you can check it before sending. */
export function VoiceInput({ placeholder = "Type, or tap the mic and talk", submitLabel = "Send", busy, onSubmit, autoFocus, rows = 2, seed, onTyped, attach, saveKey }: Props) {
  const [text, setText] = useState(() => seed?.text || (saveKey && loadDraft(saveKey)?.text) || "")
  // Another card or note (a new key) brings its own saved text, during render so nothing flashes.
  const [loadedKey, setLoadedKey] = useState(saveKey)
  if (loadedKey !== saveKey) {
    setLoadedKey(saveKey)
    setText(seed?.text || (saveKey && loadDraft(saveKey)?.text) || "")
  }
  const [images, setImages] = useState<PendingImage[]>([])
  const uploadsOn = !!useMe().data?.attachments
  const canAttach = !!attach && uploadsOn
  const [appliedSeed, setAppliedSeed] = useState(seed?.n ?? 0)
  if (seed && seed.n !== appliedSeed) {
    setAppliedSeed(seed.n)
    if (!text.trim() && seed.text) setText(seed.text)
  }
  const hasText = !!text.trim() || images.length > 0
  // Saved a moment after you stop typing, and at once when you leave (another card, a reload).
  const latest = useRef(text)
  useEffect(() => {
    latest.current = text
    if (!saveKey) return
    const t = setTimeout(() => saveDraft(saveKey, { text }), 300)
    return () => clearTimeout(t)
  }, [text, saveKey])
  useEffect(() => {
    if (!saveKey) return
    const flush = () => saveDraft(saveKey, { text: latest.current })
    window.addEventListener("pagehide", flush)
    return () => {
      window.removeEventListener("pagehide", flush)
      flush()
    }
  }, [saveKey])
  useEffect(() => onTyped?.(hasText), [hasText, onTyped])
  const [usedVoice, setUsedVoice] = useState(false)
  const onText = useCallback((t: string) => {
    if (saveKey) allowDraft(saveKey)
    setText((cur) => (cur.trim() ? `${cur.trim()} ${t}` : t))
    setUsedVoice(true)
  }, [saveKey])
  const onError = useCallback((m: string) => toast.add({ title: "Voice note", description: m, type: "error" }), [])
  const sendVoice = useCallback(
    (blob: Blob) => {
      const prefix = text.trim()
      const imgs = images
      if (saveKey) discardDraft(saveKey)
      latest.current = ""
      setText("")
      setImages([])
      setUsedVoice(false)
      Promise.resolve(onSubmit(pendingText(prefix), "voice", transcribeNote(blob, prefix), imgs.length ? imgs : undefined)).catch(() => {}) // failures are reported by the mutation
    },
    [text, images, onSubmit, saveKey]
  )
  const voice = useVoiceNote(onText, onError, sendVoice)

  // Clear at once: the action is optimistic. If it fails, the words come back so nothing is lost.
  const submit = () => {
    const t = text.trim()
    const imgs = images
    if (!t && !imgs.length) return
    const via = usedVoice ? "voice" : "text"
    if (saveKey) discardDraft(saveKey)
    latest.current = ""
    setText("")
    setImages([])
    setUsedVoice(false)
    Promise.resolve(onSubmit(t, via, undefined, imgs.length ? imgs : undefined)).catch(() => {
      if (saveKey) allowDraft(saveKey)
      setText((cur) => cur || t)
      setImages((cur) => (cur.length ? cur : imgs))
    })
  }

  const recording = voice.state === "recording"
  const transcribing = voice.state === "transcribing"
  const addImages = (add: PendingImage[]) => setImages((current) => [...current, ...add])
  const { dropHandlers, onPaste, dragging } = useImagePasteDrop({
    count: images.length,
    onAdd: addImages,
    enabled: canAttach && !recording && !transcribing && !busy,
  })

  return (
    <InputGroup {...dropHandlers} className={dragging ? "bg-brand-soft outline-2 outline-brand" : undefined}>
      {images.length > 0 && (
        <InputGroupAddon align="block-start" className="p-0">
          <PendingThumbs
            images={images}
            onRemove={(key) =>
              setImages((cur) => {
                const gone = cur.find((i) => i.key === key)
                if (gone) URL.revokeObjectURL(gone.preview)
                return cur.filter((i) => i.key !== key)
              })
            }
          />
        </InputGroupAddon>
      )}
      <InputGroupTextarea
        value={text}
        onPaste={onPaste}
        onChange={(e) => {
          if (saveKey) allowDraft(saveKey)
          setText(e.target.value)
        }}
        placeholder={recording ? `Listening… tap ${submitLabel} to send, or Stop to edit first` : transcribing ? "Turning your note into text…" : placeholder}
        rows={rows}
        autoFocus={autoFocus}
        disabled={transcribing}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit()
        }}
      />
      <InputGroupAddon align="block-end">
        {recording ? (
          <InputGroupButton variant="outline" size="sm" onClick={voice.stop} aria-label="Stop recording, to edit the text first">
            <Icon icon={StopIcon} data-icon="inline-start" />
            Stop {Math.floor(voice.seconds / 60)}:{String(voice.seconds % 60).padStart(2, "0")}
          </InputGroupButton>
        ) : (
          <InputGroupButton variant="ghost" size="sm" onClick={voice.start} disabled={transcribing || busy} aria-label="Record a voice note">
            {transcribing ? <Spinner data-icon="inline-start" /> : <Icon icon={Mic01Icon} data-icon="inline-start" />}
            {transcribing ? "Transcribing" : "Talk"}
          </InputGroupButton>
        )}
        {canAttach && !recording && <AttachButton count={images.length} disabled={transcribing || busy} onAdd={addImages} />}
        {recording && (
          <InputGroupText className="text-xs">
            <button type="button" className="underline-offset-2 hover:underline" onClick={voice.cancel}>
              Cancel
            </button>
          </InputGroupText>
        )}
        <InputGroupButton
          variant="default"
          size="sm"
          className="ml-auto"
          onClick={recording ? voice.stopAndSend : submit}
          disabled={recording ? false : !hasText || busy || transcribing}
          aria-label={recording ? `${submitLabel}: stop recording and send` : undefined}
        >
          {busy ? <Spinner data-icon="inline-start" /> : <Icon icon={SentIcon} data-icon="inline-start" />}
          {submitLabel}
        </InputGroupButton>
      </InputGroupAddon>
    </InputGroup>
  )
}
