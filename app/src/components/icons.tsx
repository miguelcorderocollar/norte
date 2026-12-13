import { HugeiconsIcon, type HugeiconsIconProps } from "@hugeicons/react"
import {
  CheckListIcon,
  CheckmarkSquare02Icon,
  GiftIcon,
  HelpCircleIcon,
  Shield01Icon,
  Idea01Icon,
  Layers01Icon,
  PaintBoardIcon,
  Target02Icon,
  Wrench01Icon,
} from "@hugeicons/core-free-icons"
import type { CardType, Kind } from "@shared/model"

export function Icon(props: HugeiconsIconProps) {
  return <HugeiconsIcon strokeWidth={1.8} {...props} />
}

export const KIND_ICON: Record<Kind, HugeiconsIconProps["icon"]> = {
  direction: Target02Icon,
  architecture: Layers01Icon,
  design: PaintBoardIcon,
  review: CheckListIcon,
  ideas: Idea01Icon,
  only_you: Wrench01Icon,
}

export const TYPE_ICON: Record<CardType, HugeiconsIconProps["icon"]> = {
  question: HelpCircleIcon,
  offer: GiftIcon,
  approval: Shield01Icon,
  task: CheckmarkSquare02Icon,
}

/** Norte's mark: a compass needle pointing north. */
export function Compass({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <circle cx="16" cy="16" r="14" fill="none" stroke="currentColor" strokeWidth="2" opacity="0.35" />
      <path d="M16 4 L20.5 16 L16 14.2 L11.5 16 Z" fill="var(--brand)" />
      <path d="M16 28 L11.5 16 L16 17.8 L20.5 16 Z" fill="currentColor" opacity="0.45" />
    </svg>
  )
}
