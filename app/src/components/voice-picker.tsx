import { useEffect, useRef, useState } from "react"
import { PlayIcon, StopIcon, Tick02Icon } from "@hugeicons/core-free-icons"
import { VOICES } from "@shared/voice"
import { Icon } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/toast"
import { cn } from "@/lib/utils"

const label = (v: string) => v[0].toUpperCase() + v.slice(1)

/**
 * The call voices, each with a short sample to play (#167). Samples are static files made by
 * `scripts/voice-samples.mjs`. One plays at a time, and nothing plays until it's tapped.
 */
export function VoicePicker({ value, onChange }: { value: string; onChange: (voice: string) => void }) {
  const [playing, setPlaying] = useState<string | null>(null)
  const audio = useRef<HTMLAudioElement | null>(null)

  const stop = () => {
    audio.current?.pause()
    audio.current = null
    setPlaying(null)
  }
  useEffect(() => () => audio.current?.pause(), [])

  const toggle = (voice: string) => {
    if (playing === voice) return stop()
    audio.current?.pause()
    const a = new Audio(`/voices/${voice}.mp3`)
    audio.current = a
    setPlaying(voice)
    const done = () => {
      if (audio.current === a) stop()
    }
    a.onended = done
    a.play().catch((e: unknown) => {
      if (audio.current !== a) return // another sample took over
      done()
      if (!(e instanceof DOMException && e.name === "AbortError")) toast.add({ title: `Couldn't play ${label(voice)}`, type: "error" })
    })
  }

  return (
    <div role="radiogroup" aria-label="Voice" className="grid grid-cols-2 gap-2">
      {VOICES.map((v) => {
        const selected = v === value
        const on = playing === v
        return (
          <div
            key={v}
            className={cn(
              "flex items-center rounded-lg border transition-colors",
              selected ? "border-primary bg-accent text-accent-foreground" : "border-border hover:bg-muted/60"
            )}
          >
            <button
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onChange(v)}
              className="flex h-11 min-w-0 flex-1 items-center gap-1.5 rounded-l-lg pl-3 text-left text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="truncate">{label(v)}</span>
              {selected && <Icon icon={Tick02Icon} className="size-4 shrink-0 text-primary" />}
            </button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={cn("mr-1 shrink-0 rounded-md", on && "bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground")}
              aria-label={on ? `Stop ${label(v)}` : `Play ${label(v)}`}
              aria-pressed={on}
              onClick={() => toggle(v)}
            >
              <Icon icon={on ? StopIcon : PlayIcon} className="size-4" />
            </Button>
          </div>
        )
      })}
    </div>
  )
}
