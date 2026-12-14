import { useEffect, useRef, useState } from "react"
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog"
import { Add01Icon, Cancel01Icon, MinusSignIcon } from "@hugeicons/core-free-icons"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/icons"

export type ViewerItem = { src: string; alt: string }

const MIN = 1
const MAX = 8
const CLOSE_DRAG = 110
type Pt = { x: number; y: number }
type T = { s: number; x: number; y: number }

let open = 0
const stop = (e: React.SyntheticEvent) => e.stopPropagation()
const clamp = (s: number) => Math.min(MAX, Math.max(MIN, s))
const RESET: T = { s: 1, x: 0, y: 0 }

/** A neutral checkerboard from semantic tokens, so a transparent image stays readable in light and dark. */
const CHECKER: React.CSSProperties = {
  backgroundColor: "var(--card)",
  backgroundImage:
    "conic-gradient(color-mix(in oklab, var(--foreground) 9%, transparent) 25%, transparent 0 50%, color-mix(in oklab, var(--foreground) 9%, transparent) 0 75%, transparent 0)",
  backgroundSize: "20px 20px",
}

/** Full-screen viewer for an image or diagram: pinch, wheel or +/- to zoom, drag to pan, double-tap to toggle, swipe down (not zoomed), Close, Escape or Back to leave. */
export function Viewer({ item, onClose }: { item: ViewerItem | null; onClose: () => void }) {
  // The back gesture closes the viewer instead of leaving the page. React Strict Mode mounts effects twice, so the cleanup waits a tick to see whether a viewer is still open before it pops the entry we pushed.
  useEffect(() => {
    if (!item) return
    open++
    if (!history.state?.zoomViewer) history.pushState({ zoomViewer: true }, "")
    const onPop = () => onClose()
    window.addEventListener("popstate", onPop)
    return () => {
      open--
      window.removeEventListener("popstate", onPop)
      setTimeout(() => {
        if (!open && history.state?.zoomViewer) history.back()
      }, 0)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!item])

  return (
    <DialogPrimitive.Root open={!!item} onOpenChange={(o) => !o && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Popup
          aria-label={item?.alt || "Image"}
          data-zoom-viewer
          className="fixed inset-0 z-50 bg-background outline-none duration-150 data-open:animate-in data-open:fade-in-0 motion-reduce:animate-none"
          // The viewer is in a portal, but React events still bubble to the sheet it was opened from: keep drags here from swiping that sheet away.
          onPointerDown={stop}
          onPointerMove={stop}
          onPointerUp={stop}
          onPointerCancel={stop}
          onTouchStart={stop}
          onTouchMove={stop}
          onClick={stop}
        >
          {item && <ZoomStage item={item} />}
          <DialogPrimitive.Close
            render={
              <Button
                variant="secondary"
                size="icon"
                className="absolute right-[max(0.75rem,env(safe-area-inset-right))] top-[max(0.75rem,env(safe-area-inset-top))] size-12 rounded-full border border-border shadow-sm"
                aria-label="Close"
              />
            }
          >
            <Icon icon={Cancel01Icon} />
          </DialogPrimitive.Close>
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

function ZoomStage({ item }: { item: ViewerItem }) {
  const [t, setT] = useState<T>(RESET)
  const [dragY, setDragY] = useState(0)
  const [busy, setBusy] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const pts = useRef(new Map<number, Pt>())
  const last = useRef({ dist: 0, tap: 0, start: { x: 0, y: 0 } })
  const closeBtn = useRef<HTMLElement | null>(null)

  const limit = (s: number) => {
    const r = box.current?.getBoundingClientRect()
    return { x: ((r?.width ?? 0) * (s - 1)) / 2, y: ((r?.height ?? 0) * (s - 1)) / 2 }
  }
  const norm = (n: T): T => {
    const s = clamp(n.s)
    if (s === 1) return RESET
    const l = limit(s)
    return { s, x: Math.min(l.x, Math.max(-l.x, n.x)), y: Math.min(l.y, Math.max(-l.y, n.y)) }
  }
  /** Zoom to scale `s`, keeping the point (px, py) from the stage centre fixed on screen. */
  const zoomAt = (s: number, px = 0, py = 0) =>
    setT((p) => {
      const ns = clamp(s)
      const k = ns / p.s
      return norm({ s: ns, x: px - (px - p.x) * k, y: py - (py - p.y) * k })
    })
  const fromCentre = (cx: number, cy: number) => {
    const r = box.current!.getBoundingClientRect()
    return { x: cx - r.left - r.width / 2, y: cy - r.top - r.height / 2 }
  }

  function down(e: React.PointerEvent) {
    if ((e.target as HTMLElement).closest("button")) return
    e.currentTarget.setPointerCapture(e.pointerId)
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    last.current.dist = 0
    setBusy(true)
    const now = Date.now()
    if (pts.current.size === 1) {
      last.current.start = { x: e.clientX, y: e.clientY }
      if (now - last.current.tap < 300) {
        const c = fromCentre(e.clientX, e.clientY)
        if (t.s > 1) setT(RESET)
        else zoomAt(3, c.x, c.y)
        last.current.tap = 0
      } else last.current.tap = now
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
        const c = fromCentre((a.x + b.x) / 2, (a.y + b.y) / 2)
        zoomAt(t.s * (dist / last.current.dist), c.x, c.y)
      }
      last.current.dist = dist
      setDragY(0)
    } else if (t.s > 1) {
      setT((p) => norm({ ...p, x: p.x + cur.x - prev.x, y: p.y + cur.y - prev.y }))
    } else {
      // Not zoomed: a downward drag moves the picture and, far enough, closes the viewer.
      const dy = cur.y - last.current.start.y
      setDragY(Math.max(0, dy))
      if (Math.abs(cur.x - last.current.start.x) > 8 || dy > 8) last.current.tap = 0
    }
  }
  function up(e: React.PointerEvent) {
    pts.current.delete(e.pointerId)
    last.current.dist = 0
    if (pts.current.size === 0) {
      setBusy(false)
      if (dragY > CLOSE_DRAG) closeBtn.current?.click()
      setDragY(0)
    }
  }

  return (
    <div
      ref={(el) => {
        box.current = el
        closeBtn.current = el?.parentElement?.querySelector<HTMLElement>('button[aria-label="Close"]') ?? null
      }}
      className="flex h-full w-full touch-none items-center justify-center overflow-hidden p-4 select-none"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onWheel={(e) => {
        const c = fromCentre(e.clientX, e.clientY)
        zoomAt(t.s * (e.deltaY < 0 ? 1.15 : 1 / 1.15), c.x, c.y)
      }}
    >
      <img
        src={item.src}
        alt={item.alt}
        draggable={false}
        referrerPolicy="no-referrer"
        className={`max-h-full max-w-full rounded-lg object-contain will-change-transform ${busy ? "" : "motion-safe:transition-transform motion-safe:duration-150"}`}
        style={{
          transform: `translate(${t.x}px, ${t.y + dragY}px) scale(${t.s})`,
          opacity: dragY ? Math.max(0.4, 1 - dragY / 400) : 1,
          // Diagrams are drawn for a white page; everything else gets the checkerboard.
          ...(item.src.startsWith("data:") ? { backgroundColor: "white" } : CHECKER),
        }}
      />
      <div className="absolute inset-x-0 bottom-[max(1rem,env(safe-area-inset-bottom))] flex justify-center">
        <div className="flex items-center gap-1 rounded-full border border-border bg-card p-1 shadow-sm" onPointerDown={stop}>
          <Button variant="ghost" size="icon" className="size-11 rounded-full" aria-label="Zoom out" disabled={t.s <= MIN} onClick={() => zoomAt(t.s / 1.5)}>
            <Icon icon={MinusSignIcon} />
          </Button>
          <Button variant="ghost" size="sm" className="h-11 min-w-14 rounded-full tabular-nums" aria-label="Reset zoom" disabled={t.s === 1} onClick={() => setT(RESET)}>
            {Math.round(t.s * 100)}%
          </Button>
          <Button variant="ghost" size="icon" className="size-11 rounded-full" aria-label="Zoom in" disabled={t.s >= MAX} onClick={() => zoomAt(t.s * 1.5)}>
            <Icon icon={Add01Icon} />
          </Button>
        </div>
      </div>
    </div>
  )
}
