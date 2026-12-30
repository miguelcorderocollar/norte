import { useEffect } from "react"

import { Logo } from "@/components/logo"
import { ABOUT_PATH, SIGNIN_PATH } from "@/lib/entry"
import { cn } from "@/lib/utils"
import { COPY } from "./promo-copy"

/**
 * What the promo and privacy pages share: the top bar, the footer and their links.
 * No router, no data layer and no component library here, so a visitor loads these pages without the app.
 * `go` opens an address: the router's `navigate` in the app, a swap or a hand-over from the bare page.
 */
export type Go = (path: string) => void
export type PageProps = { signedIn: boolean; go: Go }

export const WRAP = "mx-auto w-full max-w-6xl px-5 md:px-8"
export const FOCUS = "outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"

/** A real link, so it opens in a new tab too; a plain tap stays in the page. */
export function PageLink({ href, go, className, children, ...rest }: { href: string; go: Go; className?: string; children: React.ReactNode; "aria-label"?: string }) {
  return (
    <a
      href={href}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
        e.preventDefault()
        go(href)
      }}
      className={cn(FOCUS, className)}
      {...rest}
    >
      {children}
    </a>
  )
}

/** The page's one action: Sign in, or Open app for someone signed in. */
export function Cta({ signedIn, go, quiet }: PageProps & { quiet?: boolean }) {
  return (
    <PageLink
      href={signedIn ? "/" : SIGNIN_PATH}
      go={go}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-lg font-bold whitespace-nowrap transition-[background-color,scale] duration-150 ease-out select-none motion-safe:active:scale-[0.97]",
        quiet ? "h-9 border border-input bg-card px-3.5 text-sm hover:bg-muted" : "h-12 bg-primary px-6 text-base text-primary-foreground hover:bg-primary/85",
      )}
    >
      {signedIn ? COPY.openApp : COPY.signIn}
    </PageLink>
  )
}

export function PageHeader({ signedIn, go }: PageProps) {
  return (
    <header className={cn(WRAP, "flex h-16 items-center justify-between")}>
      <PageLink href={ABOUT_PATH} go={go} aria-label="Norte" className="rounded-md">
        <Logo className="h-7 text-foreground" />
      </PageLink>
      <Cta signedIn={signedIn} go={go} quiet />
    </header>
  )
}

const FOOTER_LINK = "rounded-md px-2 py-2 font-bold text-foreground underline-offset-4 hover:underline"

/** The year, the source and the one other page. */
export function PageFooter({ go, link }: { go: Go; link: { href: string; label: string } }) {
  return (
    <footer className="border-t">
      <div className={cn(WRAP, "flex h-16 items-center justify-between text-sm text-muted-foreground")}>
        <span>© {new Date().getFullYear()} Norte</span>
        <div className="-mr-2 flex items-center gap-2">
          <a href={COPY.source.href} className={cn(FOCUS, FOOTER_LINK)}>
            {COPY.source.label}
          </a>
          <PageLink href={link.href} go={go} className={FOOTER_LINK}>
            {link.label}
          </PageLink>
        </div>
      </div>
    </footer>
  )
}

/** Each page opens at its top, also when it replaces the other one in place. */
export const useStartAtTop = () =>
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [])
