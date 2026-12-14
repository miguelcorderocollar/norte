import { useRef, useState } from "react"
import { Cancel01Icon, Image01Icon } from "@hugeicons/core-free-icons"
import type { Attachment } from "@shared/model"
import { InputGroupButton } from "@/components/ui/input-group"
import { toast } from "@/components/ui/toast"
import { MAX_IMAGES, prepareImage, type PendingImage } from "@/lib/attachments"
import { cn } from "@/lib/utils"
import { Icon } from "./icons"
import { Viewer, type ViewerItem } from "./markdown-viewer"

/** Images on a note, comment, card or answer: small square thumbnails in a row, so they don't take over the screen. Tap opens the viewer. */
export function AttachmentGrid({ items, className, label = "Image" }: { items: Attachment[]; className?: string; label?: string }) {
  const [open, setOpen] = useState<ViewerItem | null>(null)
  if (!items.length) return null
  const one = items.length === 1
  return (
    <>
      <div className={cn("flex flex-wrap gap-1.5", className)} role="list" aria-label={one ? label : `${items.length} images`}>
        {items.map((a, i) => (
          <button
            key={a.id}
            type="button"
            role="listitem"
            className="size-14 shrink-0 cursor-zoom-in overflow-hidden rounded-lg border bg-muted transition-opacity hover:opacity-90"
            aria-label={one ? `View ${label.toLowerCase()} full screen` : `View ${label.toLowerCase()} ${i + 1} of ${items.length} full screen`}
            onClick={(e) => {
              e.stopPropagation()
              setOpen({ src: a.url, alt: one ? label : `${label} ${i + 1}` })
            }}
          >
            <img src={a.url} alt={one ? label : `${label} ${i + 1}`} loading="lazy" className="size-full object-cover" />
          </button>
        ))}
      </div>
      {open && <Viewer item={open} onClose={() => setOpen(null)} />}
    </>
  )
}

/** The pictures waiting in a composer, each with a remove button. */
export function PendingThumbs({ images, onRemove }: { images: PendingImage[]; onRemove: (key: string) => void }) {
  if (!images.length) return null
  return (
    <div className="flex w-full gap-2 overflow-x-auto px-3 pt-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="list" aria-label="Images to send">
      {images.map((img, i) => (
        <div key={img.key} role="listitem" className="relative size-16 shrink-0">
          <img src={img.preview} alt={`Image ${i + 1}`} className="size-full rounded-lg border object-cover" />
          <button
            type="button"
            onClick={() => onRemove(img.key)}
            aria-label={`Remove image ${i + 1}`}
            className="absolute -top-1.5 -right-1.5 grid size-6 place-items-center rounded-full border bg-background text-foreground shadow-sm"
          >
            <Icon icon={Cancel01Icon} size={14} />
          </button>
        </div>
      ))}
    </div>
  )
}

/** Opens the phone's picker: camera or library (no `capture`, so Android and iOS offer both). */
export function AttachButton({ count, onAdd, disabled }: { count: number; onAdd: (images: PendingImage[]) => void; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <InputGroupButton variant="ghost" size="sm" disabled={disabled} aria-label="Add a photo" title="Add a photo" onClick={() => input.current?.click()}>
        <Icon icon={Image01Icon} data-icon="inline-start" />
        Photo
      </InputGroupButton>
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])].filter((f) => f.type.startsWith("image/"))
          e.target.value = ""
          const room = MAX_IMAGES - count
          if (files.length > room) toast.add({ title: `Up to ${MAX_IMAGES} images`, description: room ? `Added the first ${room}.` : "Remove one to add another.", type: "error" })
          if (room > 0 && files.length) onAdd(files.slice(0, room).map(prepareImage))
        }}
      />
    </>
  )
}
