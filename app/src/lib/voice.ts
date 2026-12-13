import { useCallback, useEffect, useRef, useState } from "react"
import { transcribeAudio } from "./api"

type State = "idle" | "recording" | "transcribing"

function pickMime() {
  const types = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"]
  return types.find((t) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(t)) ?? ""
}

/** Record a voice note, send it for transcription, hand back the text. The audio never persists. */
export function useVoiceNote(onText: (text: string) => void, onError: (message: string) => void, onSend?: (blob: Blob) => void) {
  const [state, setState] = useState<State>("idle")
  const [seconds, setSeconds] = useState(0)
  const recorder = useRef<MediaRecorder | null>(null)
  const chunks = useRef<Blob[]>([])
  const timer = useRef<number | null>(null)
  const cancelled = useRef(false)
  const sending = useRef(false)
  const sendRef = useRef(onSend)
  useEffect(() => {
    sendRef.current = onSend
  })

  const cleanup = () => {
    if (timer.current) window.clearInterval(timer.current)
    timer.current = null
    recorder.current?.stream.getTracks().forEach((t) => t.stop())
    recorder.current = null
  }
  useEffect(() => cleanup, [])

  const start = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      onError("This browser can't record audio here. Use the keyboard's dictation instead.")
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const mime = pickMime()
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined)
      chunks.current = []
      cancelled.current = false
      sending.current = false
      rec.ondataavailable = (e) => e.data.size && chunks.current.push(e.data)
      rec.onstop = async () => {
        const blob = new Blob(chunks.current, { type: rec.mimeType || mime || "audio/webm" })
        cleanup()
        if (cancelled.current || blob.size === 0) {
          setState("idle")
          return
        }
        if (sending.current && sendRef.current) {
          // One tap: hand the audio on and move on. Transcribing happens behind the send.
          setState("idle")
          sendRef.current(blob)
          return
        }
        setState("transcribing")
        try {
          const { text } = await transcribeAudio(blob)
          if (text) onText(text)
          else onError("Couldn't hear anything in that note.")
        } catch (e) {
          onError((e as Error).message)
        } finally {
          setState("idle")
        }
      }
      recorder.current = rec
      rec.start()
      setSeconds(0)
      timer.current = window.setInterval(() => setSeconds((s) => s + 1), 1000)
      setState("recording")
    } catch {
      onError("Microphone access was blocked.")
    }
  }, [onText, onError])

  const stop = useCallback(() => recorder.current?.state === "recording" && recorder.current.stop(), [])
  const cancel = useCallback(() => {
    cancelled.current = true
    stop()
  }, [stop])

  /** Stop and send in one go: the audio goes to `onSend` without waiting for the transcript. */
  const stopAndSend = useCallback(() => {
    sending.current = true
    stop()
  }, [stop])

  return { state, seconds, start, stop, stopAndSend, cancel }
}
