import { useState, type ClipboardEvent, type DragEvent } from "react"
import { toast } from "@/components/ui/toast"
import { MAX_IMAGES, prepareImage, type PendingImage } from "./attachments"

const isImage = (file: File) => file.type.startsWith("image/")
type AddImages = (images: PendingImage[]) => void

export function addImageFiles(files: File[], count: number, onAdd: AddImages) {
  const images = files.filter(isImage)
  const room = MAX_IMAGES - count
  if (images.length > room) {
    toast.add({
      title: `Up to ${MAX_IMAGES} images`,
      description: room ? `Added the first ${room}.` : "Remove one to add another.",
      type: "error",
    })
  }
  if (room > 0 && images.length) onAdd(images.slice(0, room).map(prepareImage))
}

const hasFiles = (event: DragEvent) => event.dataTransfer.types.includes("Files")

export function useImagePasteDrop({ count, onAdd, enabled }: { count: number; onAdd: AddImages; enabled: boolean }) {
  // Moving between the composer's children fires another dragenter and dragleave.
  const [depth, setDepth] = useState(0)
  return {
    dragging: enabled && depth > 0,
    onPaste: (event: ClipboardEvent<HTMLTextAreaElement>) => {
      if (!enabled) return
      const images = Array.from(event.clipboardData.files).filter(isImage)
      if (!images.length) return
      if (!event.clipboardData.getData("text/plain")) event.preventDefault()
      addImageFiles(images, count, onAdd)
    },
    dropHandlers: {
      onDragEnter: (event: DragEvent) => {
        if (enabled && hasFiles(event)) setDepth((current) => current + 1)
      },
      onDragOver: (event: DragEvent) => {
        if (!hasFiles(event)) return
        // Always claim file drags, so a drop while busy never navigates away from an unsent draft.
        event.preventDefault()
        event.dataTransfer.dropEffect = enabled ? "copy" : "none"
      },
      onDragLeave: () => setDepth((current) => Math.max(0, current - 1)),
      onDrop: (event: DragEvent) => {
        setDepth(0)
        if (!hasFiles(event)) return
        event.preventDefault()
        if (!enabled) return
        const files = Array.from(event.dataTransfer.files)
        if (files.some((file) => !isImage(file))) {
          toast.add({ title: "Images only", description: "Skipped files that aren't images.", type: "error" })
        }
        addImageFiles(files, count, onAdd)
      },
    },
  }
}
