import { Mark } from "@/components/logo"
import { PRIVACY_PATH } from "@/lib/entry"
import { cn } from "@/lib/utils"
import { COPY } from "./promo-copy"
import { Cta, FOCUS, PageFooter, PageHeader, useStartAtTop, WRAP, type PageProps } from "./promo-parts"

/**
 * The promo page (#201, docs/promo-page.md): `/` for a signed-out visitor, `/about` for everyone.
 * Like its parts (promo-parts.tsx), it imports nothing from the app, so a visitor loads it without the app.
 */
export function PromoPage({ signedIn, go }: PageProps) {
  const cta = { signedIn, go }
  useStartAtTop()

  return (
    <div className="min-h-svh bg-background text-foreground">
      <PageHeader {...cta} />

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
            {!signedIn && (
              <p className="mt-5 text-sm text-muted-foreground">
                {COPY.closing.selfHost.lead}{" "}
                <a href={COPY.closing.selfHost.href} className={cn(FOCUS, "rounded-sm font-bold text-foreground underline underline-offset-4")}>
                  {COPY.closing.selfHost.label}
                </a>
                .
              </p>
            )}
          </div>
        </section>
      </main>
      <PageFooter go={go} link={{ href: PRIVACY_PATH, label: COPY.privacy }} />
    </div>
  )
}

const H2 = "text-sm font-bold text-muted-foreground"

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
