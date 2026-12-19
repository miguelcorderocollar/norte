import { memo, useEffect, useState } from "react"
import ReactMarkdown, { type Components } from "react-markdown"
import remarkGfm from "remark-gfm"
import { cn } from "cn"
import { splitListsFromText } from "@/lib/markdown-lists"
import { Viewer, type ViewerItem } from "./markdown-viewer"

type Open = (item: ViewerItem) => void

/** Only https images load. Anything else shows its alt text. */
function Img({ src, alt, open }: { src?: string; alt?: string; open: Open }) {
  if (!src || !/^https:\/\//i.test(src)) return <span className="text-muted-foreground">{alt || "image"}</span>
  return (
    <button type="button" className="my-1 block max-w-full cursor-zoom-in rounded-xl" aria-label={`View ${alt || "image"} full screen`} onClick={() => open({ src, alt: alt ?? "" })}>
      <img src={src} alt={alt ?? ""} loading="lazy" referrerPolicy="no-referrer" className="max-h-80 max-w-full rounded-xl border border-border object-contain" />
    </button>
  )
}

let seq = 0
let ready = false

/** Mermaid loads only when a block exists. Always the light theme, on a white card, so it reads in dark mode too. Strict security level; the SVG shows as an image, never injected as HTML. */
function Mermaid({ code, open }: { code: string; open: Open }) {
  const [state, setState] = useState<{ src: string } | { error: string } | null>(null)
  useEffect(() => {
    let live = true
    const id = `mmd-${++seq}`
    import("mermaid")
      .then(async ({ default: mermaid }) => {
        if (!ready) {
          mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: "default", flowchart: { htmlLabels: false }, htmlLabels: false })
          ready = true
        }
        const { svg } = await mermaid.render(id, code)
        if (live) setState({ src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` })
      })
      .catch((e) => {
        document.getElementById(`d${id}`)?.remove()
        if (live) setState({ error: e instanceof Error ? e.message : "Could not draw it" })
      })
    return () => {
      live = false
    }
  }, [code])
  if (!state) return <pre className="my-2 overflow-x-auto rounded-xl bg-muted p-3 text-xs opacity-60">{code}</pre>
  if ("error" in state)
    return (
      <div className="my-2">
        <p className="text-xs text-muted-foreground">Diagram could not be drawn.</p>
        <pre className="overflow-x-auto rounded-xl bg-muted p-3 text-xs">{code}</pre>
      </div>
    )
  return (
    <button type="button" className="my-2 block w-full cursor-zoom-in rounded-xl bg-white p-2" aria-label="View diagram full screen" onClick={() => open({ src: state.src, alt: "Diagram" })}>
      <img src={state.src} alt="Diagram" className="mx-auto max-h-80 max-w-full" />
    </button>
  )
}

function build(open: Open): Components {
  return {
    img: ({ src, alt }) => <Img src={typeof src === "string" ? src : undefined} alt={alt} open={open} />,
    a: ({ href, children }) => {
      const external = !!href && /^(https?:|mailto:)/i.test(href)
      return (
        <a href={href} {...(external ? { target: "_blank", rel: "noopener noreferrer nofollow" } : {})} className="text-primary underline underline-offset-2">
          {children}
        </a>
      )
    },
    pre: ({ children }) => <>{children}</>,
    code: ({ className, children }) => {
      const text = String(children).replace(/\n$/, "")
      if (/language-mermaid/.test(className ?? "")) return <Mermaid code={text} open={open} />
      if (/language-/.test(className ?? "") || text.includes("\n"))
        return <pre className="my-2 overflow-x-auto rounded-xl bg-muted p-3 text-xs"><code>{text}</code></pre>
      return <code className="rounded bg-muted px-1 py-0.5 text-[0.9em]">{children}</code>
    },
    table: ({ children }) => (
      <div className="my-2 overflow-x-auto rounded-xl border border-border">
        <table className="w-full border-collapse text-left text-xs [&_tr:last-child_td]:border-b-0">{children}</table>
      </div>
    ),
    th: ({ children }) => <th className="border-b border-border bg-muted/60 px-2.5 py-1.5 font-medium">{children}</th>,
    td: ({ children }) => <td className="border-b border-border px-2.5 py-1.5">{children}</td>,
    p: ({ children }) => <p className="my-1.5 first:mt-0 last:mb-0">{children}</p>,
    ul: ({ children }) => <ul className="my-1.5 list-disc pl-5">{children}</ul>,
    ol: ({ children }) => <ol className="my-1.5 list-decimal pl-5">{children}</ol>,
    h1: ({ children }) => <h3 className="mt-3 mb-1 text-base font-semibold">{children}</h3>,
    h2: ({ children }) => <h3 className="mt-3 mb-1 text-base font-semibold">{children}</h3>,
    h3: ({ children }) => <h4 className="mt-2 mb-1 font-semibold">{children}</h4>,
    h4: ({ children }) => <h4 className="mt-2 mb-1 font-semibold">{children}</h4>,
    blockquote: ({ children }) => <blockquote className="my-2 border-l-2 border-border pl-3 text-muted-foreground">{children}</blockquote>,
    hr: () => <hr className="my-3 border-border" />,
  }
}

function MarkdownRender({ children, className }: { children: string; className?: string }) {
  const [item, setItem] = useState<ViewerItem | null>(null)
  const [components] = useState(() => build(setItem))
  return (
    <div className={cn("break-words", className)}>
      {/* No rehype-raw: HTML in the text is shown as text, never run. Default URL filtering drops javascript: links. */}
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {splitListsFromText(children)}
      </ReactMarkdown>
      {item && <Viewer item={item} onClose={() => setItem(null)} />}
    </div>
  )
}

export default memo(MarkdownRender)
