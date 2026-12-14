import type { Attachment } from "@shared/model"
import { ApiError } from "./api"

/** Long edge after resizing on the phone, and the server's per-file limit (worker/attachments-quota.ts). */
export const MAX_EDGE = 1600
export const MAX_BYTES = 3 * 1024 * 1024
/** Images on one note, comment or answer (MAX_PER_TARGET on the server). */
export const MAX_IMAGES = 10

/** An image picked in a composer: its preview shows at once; the resized copy is made in the background. */
export type PendingImage = {
  key: string
  /** Object URL of the picked file, for the thumbnail and the optimistic view. */
  preview: string
  ready: Promise<{ blob: Blob; width: number; height: number }>
}

/** Pick → preview at once, and start resizing. */
export function prepareImage(file: File): PendingImage {
  const ready = resizeImage(file)
  ready.catch(() => {}) // reported when the send awaits it
  return { key: crypto.randomUUID(), preview: URL.createObjectURL(file), ready }
}

const toBlob = (canvas: HTMLCanvasElement, type: string, quality: number) => new Promise<Blob | null>((ok) => canvas.toBlob(ok, type, quality))

/**
 * About 1600 px on the long edge, WebP (JPEG where the browser can't make WebP). A GIF small enough is
 * kept as it is, so it still moves. Photos are turned upright from their EXIF orientation.
 */
export async function resizeImage(file: File): Promise<{ blob: Blob; width: number; height: number }> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => {
    throw new Error("That file isn't an image Norte can read.")
  })
  try {
    if (file.type === "image/gif" && file.size <= MAX_BYTES) return { blob: file, width: bitmap.width, height: bitmap.height }
    for (const [edge, quality] of [
      [MAX_EDGE, 0.82],
      [MAX_EDGE, 0.65],
      [1200, 0.6],
    ] as const) {
      const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height))
      const width = Math.max(1, Math.round(bitmap.width * scale))
      const height = Math.max(1, Math.round(bitmap.height * scale))
      const canvas = document.createElement("canvas")
      canvas.width = width
      canvas.height = height
      canvas.getContext("2d")!.drawImage(bitmap, 0, 0, width, height)
      let blob = await toBlob(canvas, "image/webp", quality)
      // Safari before 17 hands back a PNG when it can't write WebP.
      if (!blob || blob.type !== "image/webp") blob = await toBlob(canvas, "image/jpeg", quality)
      if (blob && blob.size <= MAX_BYTES) return { blob, width, height }
    }
    throw new Error("That image is too big, even after shrinking it.")
  } finally {
    bitmap.close()
  }
}

/** Upload the images (in parallel), returning their ids in order. A failure throws with the server's reason. */
export async function uploadImages(images: PendingImage[]): Promise<string[]> {
  return Promise.all(
    images.map(async (img) => {
      const { blob } = await img.ready
      const res = await fetch("/api/attachments", { method: "POST", headers: { "Content-Type": blob.type }, body: blob })
      const data = (await res.json().catch(() => null)) as { id?: string; error?: string } | null
      if (!res.ok || !data?.id) throw new ApiError(res.status, data?.error ?? "The image didn't upload.")
      return data.id
    }),
  )
}

/** How a pending image looks in the optimistic view until the server's copy arrives. */
export function localAttachment(img: PendingImage, target: Attachment["target"]): Attachment {
  return { id: img.key, target, contentType: "image/webp", size: 0, width: null, height: null, createdBy: "me", createdByName: null, createdAt: Date.now(), url: img.preview }
}

/** The text of a note or comment that is only images. The server uses the same words. */
export const photoText = (images?: PendingImage[]) => (!images?.length ? "" : images.length === 1 ? "Photo" : `${images.length} photos`)
