import {
  GitCommitIcon,
  CheckmarkCircle02Icon,
  CircleIcon,
  GitMergeIcon,
  GitPullRequestClosedIcon,
  GitPullRequestDraftIcon,
  GitPullRequestIcon,
  GithubIcon,
  Alert02Icon,
  LinkSquare02Icon,
  Task01Icon,
} from "@hugeicons/core-free-icons"
import { linkChipLabel, linkChipTitle, linkTone, type Link } from "@shared/links"
import { cn } from "@/lib/utils"
import { Icon } from "./icons"

/** One icon per provider and kind; PRs and issues change shape with their state. A new provider is one more line here. */
export function linkIcon(l: Link) {
  const tone = linkTone(l)
  if (l.provider === "github") {
    if (l.kind === "pr") return tone === "merged" ? GitMergeIcon : tone === "closed" ? GitPullRequestClosedIcon : tone === "draft" ? GitPullRequestDraftIcon : GitPullRequestIcon
    if (l.kind === "issue") return tone === "closed" ? CheckmarkCircle02Icon : tone === "open" ? CircleIcon : GithubIcon
    if (l.kind === "commit") return GitCommitIcon
    return GithubIcon
  }
  if (l.provider === "linear") return Task01Icon
  return LinkSquare02Icon
}

/** The icon carries the state, in one colour (semantic state tokens). No state: neutral. */
const STATE_TEXT = {
  open: "text-state-open",
  draft: "text-muted-foreground",
  merged: "text-state-merged",
  closed: "text-state-closed",
} as const

/** Small tappable chips: provider icon, key (or title or host), state. Tapping opens the link. */
export function LinkChips({ links, className }: { links: Link[]; className?: string }) {
  if (!links.length) return null
  return (
    <div className={cn("flex flex-wrap gap-1.5", className)}>
      {links.map((l) => {
        const tone = linkTone(l)
        const label = linkChipLabel(l)
        return l.invalid ? (
          // An old row with a bad URL: shown as text, never as a link.
          <span
            key={l.url}
            title="Not a web link"
            className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-md border border-dashed bg-card px-2.5 text-xs text-muted-foreground"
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
          title={linkChipTitle(l)}
          aria-label={linkChipTitle(l)}
          className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-md border bg-card px-2.5 text-xs text-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          <Icon icon={linkIcon(l)} size={13} className={cn("shrink-0", tone ? STATE_TEXT[tone] : "text-muted-foreground")} />
          <span
            className={cn(
              "truncate font-medium",
              // Safari can trim to the cap height even without font metric overrides.
              /^#\d+$/.test(label) && "supports-[text-box:trim-both]:py-px [text-box:trim-both_cap_alphabetic]",
            )}
          >
            {label}
          </span>
        </a>
        )
      })}
    </div>
  )
}
