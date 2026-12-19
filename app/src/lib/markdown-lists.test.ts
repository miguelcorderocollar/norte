import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"
import { describe, expect, it } from "vitest"
import { splitListsFromText } from "./markdown-lists"

const html = (md: string) => renderToStaticMarkup(createElement(ReactMarkdown, { remarkPlugins: [remarkGfm] }, splitListsFromText(md)))

describe("splitListsFromText", () => {
  it("renders a list that starts at 8 after a line of text", () => {
    const out = html("About the place:\n8. Does fog really come down\n9. Whose PC had the pinball")
    expect(out).toContain('<ol start="8">')
    expect(out).toContain("<li>Does fog really come down</li>")
    expect(out).toContain("<li>Whose PC had the pinball</li>")
  })
  it("leaves code fences untouched", () => {
    const md = "Intro\n```\ntext\n8. not a list\n```\n~~~\nmore\n3) nope\n~~~"
    expect(splitListsFromText(md)).toBe(md)
  })
  it("leaves a number mid-sentence untouched", () => {
    const md = "We met on the\n8 of May and paid 9. Then left."
    expect(splitListsFromText(md)).toBe(md)
    expect(html(md)).not.toContain("<ol")
  })
  it("keeps a normal list after text and consecutive items as they are", () => {
    expect(html("Steps:\n1. one\n2. two")).toContain("<ol>")
    const list = "8. a\n9. b\n- c\n10. d"
    expect(splitListsFromText(list)).toBe(list)
  })
})
