import {
  GitCommitIcon,
  GitMergeIcon,
  GitPullRequestIcon,
  GithubIcon,
  Alert02Icon,
  LinkSquare02Icon,
  Task01Icon,
} from "@hugeicons/core-free-icons"
import { linkLabel, type Link } from "@shared/links"
import { cn } from "@/lib/utils"
import { Icon } from "./icons"

/** One icon per provider and kind. A new provider is one more line here. */
function linkIcon(l: Link) {
  if (l.provider === "github") {
    if (l.kind === "pr") return l.state === "merged" ? GitMergeIcon : GitPullRequestIcon
    if (l.kind === "commit") return GitCommitIcon
    return GithubIcon
  }
  if (l.provider === "linear") return Task01Icon
  return LinkSquare02Icon
}

const STATE_STYLE = {
  open: "text-foreground",
  merged: "text-brand",
  closed: "text-muted-foreground line-through decoration-muted-foreground/60",
} as const

/** Small tappable chips: provider icon, key (or title or host), state. Tapping opens the link. */
export function LinkChips({ links, className }: { links: Link[]; className?: string }) {
  if (!links.length) return null
  return (
    <div className={cn("flex flex-wrap gap-1.5", className)}>
      {links.map((l) =>
        l.invalid ? (
          // An old row with a bad URL: shown as text, never as a link.
          <span
            key={l.url}
            title="Not a web link"
            className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-full border border-dashed bg-card px-2.5 text-xs text-muted-foreground"
          >
            <Icon icon={Alert02Icon} size={13} className="shrink-0" />
            <span className="truncate">{l.title ?? l.url}</span>
            <span className="shrink-0">· not a link</span>
          </span>
        ) : (
        <a
          key={l.url}
          href={l.url}
          target="_blank"
          rel="noreferrer"
          title={l.title ? `${l.title} (${l.url})` : l.url}
          className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-full border bg-card px-2.5 text-xs text-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          <Icon icon={linkIcon(l)} size={13} className="shrink-0 text-muted-foreground" />
          <span className="truncate font-medium">{linkLabel(l)}</span>
          {l.state && <span className={cn("shrink-0", STATE_STYLE[l.state])}>{l.state}</span>}
        </a>
        ),
      )}
    </div>
  )
}
