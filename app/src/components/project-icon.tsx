import {
  BookOpen01Icon,
  Briefcase01Icon,
  Calendar01Icon,
  Camera01Icon,
  CodeIcon,
  Database01Icon,
  FavouriteIcon,
  Folder01Icon,
  GameController01Icon,
  Globe02Icon,
  Home01Icon,
  MusicNote01Icon,
  PaintBrush01Icon,
  Rocket01Icon,
  ShoppingBag01Icon,
  StarIcon,
} from "@hugeicons/core-free-icons"
import { useState } from "react"
import type { HugeiconsIconProps } from "@hugeicons/react"
import type { ProjectAccent, ProjectIcon as ProjectIconId } from "@shared/model"
import { cn } from "@/lib/utils"
import { Icon } from "./icons"

export const PROJECT_ICON: Record<ProjectIconId, HugeiconsIconProps["icon"]> = {
  folder: Folder01Icon,
  rocket: Rocket01Icon,
  home: Home01Icon,
  code: CodeIcon,
  globe: Globe02Icon,
  database: Database01Icon,
  shopping: ShoppingBag01Icon,
  book: BookOpen01Icon,
  music: MusicNote01Icon,
  camera: Camera01Icon,
  heart: FavouriteIcon,
  star: StarIcon,
  briefcase: Briefcase01Icon,
  game: GameController01Icon,
  brush: PaintBrush01Icon,
  calendar: Calendar01Icon,
}

/** Written out in full so Tailwind sees every class. Semantic tokens only. */
export const ACCENT_CLASS: Record<ProjectAccent, string> = {
  brand: "bg-brand-soft text-brand dark:bg-brand/20",
  "chart-2": "bg-chart-2/15 text-chart-2",
  "chart-3": "bg-chart-3/15 text-chart-3",
  "chart-4": "bg-chart-4/15 text-chart-4",
  foreground: "bg-muted text-foreground",
}

/** A small tile: the chosen icon, or the first letter of the name until one is chosen. */
export function ProjectMark({
  name,
  icon,
  accent,
  imageUrl,
  size = "sm",
  className,
}: {
  name: string
  icon: ProjectIconId | null
  accent: ProjectAccent | null
  /** The project's image (from `iconUrl`). The tile shows until it loads, and stays if it fails. */
  imageUrl?: string | null
  size?: "sm" | "md"
  className?: string
}) {
  const glyph = icon ? PROJECT_ICON[icon] : null
  // Remember which URL loaded (or failed) so a new `v` starts over, and a cached image shows at once.
  const [state, setState] = useState<{ url: string; ok: boolean } | null>(null)
  const status = imageUrl && state?.url === imageUrl ? state.ok : null
  return (
    <span
      aria-hidden
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-lg font-heading font-semibold uppercase",
        size === "md" ? "size-10 text-base" : "size-6 text-xs",
        ACCENT_CLASS[accent ?? "foreground"],
        className
      )}
    >
      {status !== true && (glyph ? <Icon icon={glyph} size={size === "md" ? 20 : 14} /> : (name.trim()[0] ?? "?"))}
      {imageUrl && status !== false && (
        <img
          key={imageUrl}
          src={imageUrl}
          alt=""
          draggable={false}
          onLoad={() => setState({ url: imageUrl, ok: true })}
          onError={() => setState({ url: imageUrl, ok: false })}
          className={cn("absolute inset-0 size-full object-cover", status === true ? "opacity-100" : "opacity-0")}
        />
      )}
    </span>
  )
}
