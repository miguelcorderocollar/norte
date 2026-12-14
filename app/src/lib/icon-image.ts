/** Project icon images: at most 64 KB, shown at 128 px or less, so bigger ones are shrunk here before upload. */
export const ICON_MAX_BYTES = 64 * 1024
export const ICON_MAX_SIDE = 128

const TYPES = ["image/png", "image/webp", "image/jpeg", "image/svg+xml"]

function load(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob)
    const img = new Image()
    img.onload = () => (URL.revokeObjectURL(url), resolve(img))
    img.onerror = () => (URL.revokeObjectURL(url), reject(new Error("That file isn't an image Norte can read.")))
    img.src = url
  })
}

/** SVG goes up as it is (it can't be resized by canvas without turning into pixels). Raster images over 128 px are drawn smaller. */
export async function prepareIcon(file: File): Promise<Blob> {
  if (!TYPES.includes(file.type)) throw new Error("Use a PNG, WebP, JPEG or SVG image.")
  if (file.type === "image/svg+xml") {
    if (file.size > ICON_MAX_BYTES) throw new Error("That SVG is over 64 KB. Use a smaller one.")
    return file
  }
  const img = await load(file)
  const scale = Math.min(1, ICON_MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight))
  if (scale === 1 && file.size <= ICON_MAX_BYTES) return file
  const w = Math.max(1, Math.round(img.naturalWidth * scale))
  const h = Math.max(1, Math.round(img.naturalHeight * scale))
  const canvas = document.createElement("canvas")
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("Couldn't shrink that image.")
  ctx.imageSmoothingQuality = "high"
  ctx.drawImage(img, 0, 0, w, h)
  const out = await new Promise<Blob | null>((r) => canvas.toBlob(r, file.type === "image/jpeg" ? "image/jpeg" : "image/png", 0.9))
  if (!out || out.size > ICON_MAX_BYTES) throw new Error("That image is too big even after shrinking. Use a simpler one.")
  return out
}
