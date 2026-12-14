import { ABOUT_PATH } from "@/lib/entry"
import { cn } from "@/lib/utils"
import { PRIVACY } from "./privacy-copy"
import { COPY } from "./promo-copy"
import { PageFooter, PageHeader, useStartAtTop, WRAP, type PageProps } from "./promo-parts"

/**
 * The privacy page (#212): `/privacy`, signed in or not. It loads with the promo page, without the app.
 * Its words are in privacy-copy.ts and must match what the code does.
 */
export function PrivacyPage({ signedIn, go }: PageProps) {
  useStartAtTop()

  return (
    <div className="flex min-h-svh flex-col bg-background text-foreground">
      <PageHeader signedIn={signedIn} go={go} />

      <main className={cn(WRAP, "flex-1 pt-8 pb-16 lg:pt-14 lg:pb-28")}>
        <h1 className="text-[2.4rem] leading-[1.04] font-extrabold tracking-[-0.03em] sm:text-6xl">{PRIVACY.title}</h1>
        <p className="mt-4 max-w-[34rem] text-lg leading-relaxed text-muted-foreground lg:mt-5 lg:text-xl">{PRIVACY.lead}</p>

        <div className="mt-10 lg:mt-16">
          {PRIVACY.sections.map((section) => (
            <section key={section.title} className="grid gap-x-16 gap-y-3 border-t py-7 lg:grid-cols-[16rem_minmax(0,42rem)] lg:py-10">
              <h2 className="text-xl font-extrabold tracking-tight">{section.title}</h2>
              <ul className="flex flex-col gap-3.5">
                {section.items.map((item) => (
                  <li key={item.text} className="leading-relaxed text-muted-foreground">
                    {"lead" in item && <strong className="font-bold text-foreground">{item.lead} </strong>}
                    {item.text}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        <p className="border-t pt-5 text-sm text-muted-foreground">{PRIVACY.updated}</p>
      </main>

      <PageFooter go={go} link={{ href: ABOUT_PATH, label: COPY.about }} />
    </div>
  )
}
