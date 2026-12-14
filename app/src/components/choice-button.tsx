import { Tick02Icon } from "@hugeicons/core-free-icons"
import { cn } from "@/lib/utils"
import { Icon } from "./icons"
import { Kbd } from "./ui/kbd"

/** One choice on a card: the label, "Agent's pick" on the one the agent would go with, and a tick once picked. */
export function ChoiceButton({
  label,
  pick,
  selected,
  keyHint,
  className,
  ...props
}: Omit<React.ComponentProps<"button">, "children"> & {
  label: string
  /** The agent's pick. */
  pick?: boolean
  selected?: boolean
  /** Desktop: the key that picks it. */
  keyHint?: React.ReactNode
}) {
  return (
    <button
      type="button"
      aria-pressed={!!selected}
      className={cn(
        "flex min-h-12 items-center justify-between gap-3 rounded-lg border bg-card px-4 py-3 text-left text-[15px] transition-colors duration-150 hover:bg-muted/60",
        selected && "border-primary bg-accent text-accent-foreground hover:bg-accent",
        className,
      )}
      {...props}
    >
      <span className="flex min-w-0 items-center gap-3">
        {keyHint != null && <Kbd className="hidden lg:inline-flex">{keyHint}</Kbd>}
        <span className="font-semibold">{label}</span>
      </span>
      <span className="flex shrink-0 items-center gap-2">
        {pick && <span className="text-xs font-semibold text-brand">Agent's pick</span>}
        {selected && <Icon icon={Tick02Icon} size={18} />}
      </span>
    </button>
  )
}
