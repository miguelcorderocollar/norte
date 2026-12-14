import { Logo, Mark } from "@/components/logo"
import { ABOUT_PATH, SIGNIN_PATH } from "@/lib/entry"
import { cn } from "@/lib/utils"
import { COPY } from "./promo-copy"

/**
 * The promo page (#201, docs/promo-page.md): `/` for a signed-out visitor, `/about` for everyone.
 * It imports no router, no data layer and no component library, so a visitor loads it without the app.
 * `go` opens an address inside the app: the router's `navigate` in the app, a hand-over from the bare page.
 */
export function PromoPage({ signedIn, go }: { signedIn: boolean; go: (path: string) => void }) {
  const cta = { href: signedIn ? "/" : SIGNIN_PATH, label: signedIn ? COPY.openApp : COPY.signIn, go }

  return (
    <div className="min-h-svh bg-background text-foreground">
      <header className={cn(WRAP, "flex h-16 items-center justify-between")}>
        <a href={ABOUT_PATH} onClick={(e) => e.preventDefault()} aria-label="Norte" className={cn("rounded-md", FOCUS)}>
          <Logo className="h-7 text-foreground" />
        </a>
        <Cta {...cta} quiet />
      </header>

      <main>
        <section className={cn(WRAP, "grid items-center gap-x-16 gap-y-10 pt-8 lg:grid-cols-[minmax(0,1fr)_auto] lg:pt-14 lg:pb-20")}>
          <div>
            <h1 className="text-[2.4rem] leading-[1.04] font-extrabold tracking-[-0.03em] text-balance sm:text-6xl lg:text-[4.75rem]">
              <span className="block text-muted-foreground">{COPY.hero.ask}</span> {COPY.hero.answer}
            </h1>
            <p className="mt-5 max-w-[34rem] text-lg leading-relaxed text-muted-foreground lg:mt-7 lg:text-xl">{COPY.hero.text}</p>
            <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-3 lg:mt-9">
              <Cta {...cta} />
              {!signedIn && <p className="text-sm text-muted-foreground">{COPY.invite}</p>}
            </div>
          </div>
          {/* On a phone the screen is cut off by the next section, so the first view ends on the question. */}
          <div className="max-h-[25rem] overflow-hidden lg:max-h-none">
            <Phone shot="focus" alt={COPY.hero.alt} className="mx-auto w-[17.5rem] lg:w-[20rem]" />
          </div>
        </section>

        <section className="border-y bg-card">
          <p className={cn(WRAP, "py-5 text-[15px] leading-relaxed text-muted-foreground lg:text-center")}>
            {COPY.worksWith.lead}{" "}
            {COPY.worksWith.names.map((name, i) => (
              <span key={name}>
                <strong className="font-bold text-foreground">{name}</strong>
                {i < COPY.worksWith.names.length - 1 ? ", " : " "}
              </span>
            ))}
            {COPY.worksWith.tail}
          </p>
        </section>

        <section aria-labelledby="how" className={cn(WRAP, "pt-14 lg:pt-24")}>
          <h2 id="how" className={H2}>
            {COPY.how.heading}
          </h2>
          <ol className="mt-6 grid gap-x-10 md:grid-cols-3 lg:mt-10">
            {COPY.how.steps.map((step, i) => (
              <li key={step.title} className="border-t py-5 md:pb-0">
                <span className="font-mono text-sm font-medium text-brand tabular-nums">{i + 1}</span>
                <h3 className="mt-2 text-xl font-extrabold tracking-tight">{step.title}</h3>
                <p className="mt-1.5 leading-relaxed text-muted-foreground">{step.text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className={cn(WRAP, "grid gap-4 pt-10 md:grid-cols-3 lg:gap-5 lg:pt-24")}>
          {COPY.screens.map((screen) => (
            <article key={screen.shot} className="flex flex-col overflow-hidden rounded-xl border bg-card">
              <div className="p-5 lg:p-7">
                <h2 className="text-xl font-extrabold tracking-tight lg:text-2xl">{screen.title}</h2>
                <p className="mt-1.5 leading-relaxed text-muted-foreground">{screen.text}</p>
              </div>
              <div className="mt-auto max-h-[21rem] overflow-hidden px-5 lg:max-h-[24rem] lg:px-7">
                <Phone shot={screen.shot} alt={screen.alt} className="mx-auto w-full max-w-[17.5rem]" />
              </div>
            </article>
          ))}
        </section>

        <section className={cn(WRAP, "pt-10 lg:pt-24")}>
          <ul className="grid gap-x-10 sm:grid-cols-2 lg:grid-cols-4">
            {COPY.also.map((item) => (
              <li key={item.title} className="border-t py-5">
                <h2 className="font-bold">{item.title}</h2>
                <p className="mt-1 text-[15px] leading-relaxed text-muted-foreground">{item.text}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className={cn(WRAP, "pt-12 pb-16 lg:pt-24 lg:pb-28")}>
          <div className="border-t pt-10 lg:pt-16">
            <Mark className="size-11 lg:size-14" />
            <h2 className="mt-5 max-w-[18ch] text-4xl leading-[1.06] font-extrabold tracking-[-0.03em] text-balance lg:text-6xl">{COPY.closing.title}</h2>
            <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-3">
              <Cta {...cta} />
              {!signedIn && <p className="max-w-xs text-sm text-muted-foreground">{COPY.closing.invite}</p>}
            </div>
          </div>
        </section>
      </main>
    </div>
  )
}

const WRAP = "mx-auto w-full max-w-6xl px-5 md:px-8"
const H2 = "text-sm font-bold text-muted-foreground"
const FOCUS = "outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"

/** The page's one action. A real link, so it opens in a new tab too; a plain tap stays in the page. */
function Cta({ href, label, go, quiet }: { href: string; label: string; go: (path: string) => void; quiet?: boolean }) {
  return (
    <a
      href={href}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
        e.preventDefault()
        go(href)
      }}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-lg font-bold whitespace-nowrap transition-[background-color,scale] duration-150 ease-out select-none motion-safe:active:scale-[0.97]",
        FOCUS,
        quiet ? "h-9 border border-input bg-card px-3.5 text-sm hover:bg-muted" : "h-12 bg-primary px-6 text-base text-primary-foreground hover:bg-primary/85",
      )}
    >
      {label}
    </a>
  )
}

/**
 * A real screen of the app (seeded demo data, `scripts/promo-shots.mjs`) in a plain phone outline.
 * Both themes are in the page and only the one in use is shown; lazy loading keeps the hidden one off the network.
 */
function Phone({ shot, alt, className }: { shot: string; alt: string; className?: string }) {
  const img = "aspect-[390/844] w-full"
  return (
    <div className={cn("rounded-[1.75rem] border bg-card p-1.5", className)}>
      <div className="overflow-hidden rounded-[1.375rem] border bg-background">
        <img src={`/promo/${shot}-light.webp`} alt={alt} width={780} height={1688} loading="lazy" decoding="async" className={cn(img, "dark:hidden")} />
        <img src={`/promo/${shot}-dark.webp`} alt={alt} width={780} height={1688} loading="lazy" decoding="async" className={cn(img, "hidden dark:block")} />
      </div>
    </div>
  )
}
