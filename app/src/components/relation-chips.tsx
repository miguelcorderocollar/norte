import { Link } from "react-router"
import { ArrowTurnBackwardIcon, ArrowTurnForwardIcon, BubbleChatIcon, Link04Icon, Task01Icon } from "@hugeicons/core-free-icons"
import { relationLabel, type Relation } from "@shared/model"
import { cn } from "@/lib/utils"
import { Icon } from "./icons"

function relationIcon(r: Relation) {
  if (r.kind === "follows") return r.direction === "out" ? ArrowTurnBackwardIcon : ArrowTurnForwardIcon
  if (r.kind === "from_feedback") return r.other.type === "feedback" ? BubbleChatIcon : Task01Icon
  return Link04Icon
}

/** Tappable chips for what a card or feedback item is tied to: "Follows #12", "Next round #19", "From feedback". Tap opens it. */
export function RelationChips({ relations, className }: { relations: Relation[]; className?: string }) {
  if (!relations.length) return null
  return (
    <div className={cn("flex flex-wrap gap-1.5", className)}>
      {relations.map((r) => {
        const o = r.other
        const to = o.type === "card" ? `/cards/${o.id}` : `/feedback/${o.threadId ?? 0}#i${o.id}`
        const ref = o.type === "card" ? `#${o.id}` : ""
        return (
          <Link
            key={r.id}
            to={to}
            title={o.label}
            className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-full border bg-card px-2.5 text-xs text-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <Icon icon={relationIcon(r)} size={13} className="shrink-0 text-muted-foreground" />
            <span className="shrink-0 text-muted-foreground">{relationLabel(r)}</span>
            <span className="truncate font-medium">{ref ? `${ref} ${o.label}` : o.label}</span>
          </Link>
        )
      })}
    </div>
  )
}
