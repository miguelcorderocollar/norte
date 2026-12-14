import { useRef, useState } from "react"
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog"
import { Cancel01Icon } from "@hugeicons/core-free-icons"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/icons"

export type ViewerItem = { src: string; alt: string }

const MIN = 1
const MAX = 8
type Pt = { x: number; y: number }

const stop = (e: React.SyntheticEvent) => e.stopPropagation()

/** Full-screen viewer for an image or diagram: pinch or wheel to zoom, drag to pan, double-tap to toggle, tap Close or Escape to leave. */
export function Viewer({ item, onClose }: { item: ViewerItem | null; onClose: () => void }) {
  return (
    <DialogPrimitive.Root open={!!item} onOpenChange={(o) => !o && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className="fixed inset-0 z-50 bg-black/90 duration-100 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
        <DialogPrimitive.Popup
          aria-label={item?.alt || "Image"}
          data-zoom-viewer
          className="fixed inset-0 z-50 outline-none"
          // The viewer is in a portal, but React events still bubble to the sheet it was opened from: keep drags here from swiping that sheet away.
          onPointerDown={stop}
          onPointerMove={stop}
          onPointerUp={stop}
          onPointerCancel={stop}
          onTouchStart={stop}
          onTouchMove={stop}
        >
          {item && <ZoomStage item={item} />}
          <DialogPrimitive.Close
            render={<Button variant="secondary" size="icon" className="absolute right-3 top-[max(0.75rem,env(safe-area-inset-top))] size-11 rounded-full" aria-label="Close" />}
          >
            <Icon icon={Cancel01Icon} />
          </DialogPrimitive.Close>
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

function ZoomStage({ item }: { item: ViewerItem }) {
  const [t, setT] = useState({ s: 1, x: 0, y: 0 })
  const pts = useRef(new Map<number, Pt>())
  const last = useRef({ dist: 0, tap: 0 })

  const clamp = (s: number) => Math.min(MAX, Math.max(MIN, s))
  const zoomTo = (s: number) => setT((p) => (clamp(s) === 1 ? { s: 1, x: 0, y: 0 } : { ...p, s: clamp(s) }))

  function down(e: React.PointerEvent) {
    e.currentTarget.setPointerCapture(e.pointerId)
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    last.current.dist = 0
    const now = Date.now()
    if (pts.current.size === 1) {
      if (now - last.current.tap < 300) setT((p) => (p.s > 1 ? { s: 1, x: 0, y: 0 } : { ...p, s: 3 }))
      last.current.tap = now
    }
  }
  function move(e: React.PointerEvent) {
    const prev = pts.current.get(e.pointerId)
    if (!prev) return
    const cur = { x: e.clientX, y: e.clientY }
    pts.current.set(e.pointerId, cur)
    if (pts.current.size >= 2) {
      const [a, b] = [...pts.current.values()]
      const dist = Math.hypot(a.x - b.x, a.y - b.y)
      if (last.current.dist) {
        const ratio = dist / last.current.dist
        setT((p) => {
          const s = clamp(p.s * ratio)
          return s === 1 ? { s: 1, x: 0, y: 0 } : { ...p, s }
        })
      }
      last.current.dist = dist
    } else {
      setT((p) => (p.s > 1 ? { ...p, x: p.x + cur.x - prev.x, y: p.y + cur.y - prev.y } : p))
    }
  }
  function up(e: React.PointerEvent) {
    pts.current.delete(e.pointerId)
    last.current.dist = 0
  }

  return (
    <div
      className="flex h-full w-full touch-none items-center justify-center overflow-hidden select-none"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onWheel={(e) => zoomTo(t.s * (e.deltaY < 0 ? 1.15 : 1 / 1.15))}
    >
      <img
        src={item.src}
        alt={item.alt}
        draggable={false}
        referrerPolicy="no-referrer"
        className="max-h-full max-w-full object-contain will-change-transform"
        style={{ transform: `translate(${t.x}px, ${t.y}px) scale(${t.s})`, background: item.src.startsWith("data:") ? "white" : undefined }}
      />
    </div>
  )
}
