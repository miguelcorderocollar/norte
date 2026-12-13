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

/** Norte's mark. Kept under its old name so pages don't change; see ./logo for the wordmark. */
export { Mark as Compass } from "./logo"
