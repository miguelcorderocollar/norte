import { Robot01Icon } from "@hugeicons/core-free-icons"
import { cn } from "@/lib/utils"
import { Icon } from "./icons"

/** The words the robot stands for: read by screen readers and shown on hover, never printed (#210). */
export const AGENT_PICK = "Agent's pick"
export const AGENT_PICK_ICON = Robot01Icon

/** The mark on what the agent would choose: a robot, no words (docs/brand.md). */
export function AgentPick({ size = 18, className }: { size?: number; className?: string }) {
  return (
    <span role="img" aria-label={AGENT_PICK} title={AGENT_PICK} className={cn("inline-flex shrink-0 text-brand", className)}>
      <Icon icon={AGENT_PICK_ICON} size={size} aria-hidden />
    </span>
  )
}
