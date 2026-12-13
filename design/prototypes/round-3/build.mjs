// Builds the round-3 brand direction pages as static HTML.
// Run: node design/prototypes/round-3/build.mjs
// Output: e-bearing.html, f-quarters.html, g-needle.html, index.html (same folder).
// No network: fonts load from ../fonts, everything else is inline. No gradients anywhere.
import { writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { ico, spark } from "../round-2/icons.mjs"

const here = dirname(fileURLToPath(import.meta.url))
let uid = 0

// ---------- marks: one shape each ----------
// A four-point sparkle; n/e/s/w are the ray lengths, p/q how pinched the waist is.
const star = (cx, cy, n, e, s, w, p = 4, q = 4) =>
  `M${cx} ${cy - n}Q${cx + p} ${cy - q} ${cx + e} ${cy}Q${cx + p} ${cy + q} ${cx} ${cy + s}Q${cx - p} ${cy + q} ${cx - w} ${cy}Q${cx - p} ${cy - q} ${cx} ${cy - n}Z`
const cut = (shape, hole, fill) => {
  const m = `m${uid++}`
  return `<mask id="${m}"><rect width="100" height="100" fill="#fff"/>${hole}</mask><g mask="url(#${m})" fill="${fill}">${shape}</g>`
}
const MARKS = {
  // A disc with the sparkle cut out. The north ray is long enough to break the rim.
  bearing: (c) => cut('<circle cx="50" cy="52" r="46"/>', `<path d="${star(50, 58, 70, 30, 28, 30, 4, 5)}" fill="#000"/>`, c),
  // A square split into four by a sparkle-shaped gap, longer to the north.
  quarters: (c) => cut('<rect x="6" y="6" width="88" height="88" rx="14"/>', `<path d="${star(50, 60, 70, 60, 50, 60, 3.5, 3.5)}" fill="#000" stroke="#000" stroke-width="4" stroke-linejoin="round"/>`, c),
  // The sparkle itself, with flat-cut tips and a long north ray.
  needle: (c) => `<path d="M46 4H54Q58 50 92 58V66Q58 68 54 96H46Q42 68 8 66V58Q42 50 46 4Z" fill="${c}"/>`,
}
const svg = (kind, c, cls = "mark") => `<svg class="${cls}" viewBox="0 0 100 100">${MARKS[kind](c)}</svg>`

// ---------- directions ----------
const DIRS = [
  {
    letter: "E", slug: "bearing", name: "Bearing", mark: "bearing",
    short: "A compass disc with the sparkle cut out of it; the north ray breaks the rim. Warm greys and one orange.",
    concept: "<b>One disc, one cut.</b> The sparkle is cut out of a compass disc, and its north ray is long enough to break the rim. Warm greys with a single orange, used for the mark, the main button and the place you are.",
    page: "#E9E7E2", ink: "#1A1917", sub: "#5F5C55", line: "#D2CFC7",
    brand: { light: "#E8591A", dark: "#FF7A3C" },
    light: { bg: "#F6F5F2", surface: "#FFFFFF", raised: "#ECEAE5", fg: "#1A1917", muted: "#5F5C55", faint: "#8D8A82", border: "#E0DDD6", primary: "#C4470F", "on-primary": "#FFFFFF", soft: "#FDE8DC", "on-soft": "#7A2A06", alert: "#B42318" },
    dark: { bg: "#141312", surface: "#1D1C1A", raised: "#292724", fg: "#F3F1EC", muted: "#A8A49B", faint: "#78756D", border: "#32302C", primary: "#FF7A3C", "on-primary": "#2A0E00", soft: "#3A1D0E", "on-soft": "#FFC9A8", alert: "#FF8A7A" },
    icon: { bg: "#E8591A", fg: "#FFFFFF" },
    social: { bg: "#F6F5F2", fg: "#1A1917", sub: "#5F5C55", block: "#E8591A", big: "#C4470F", chip: "#ECEAE5", theme: "light" },
  },
  {
    letter: "F", slug: "quarters", name: "Quarters", mark: "quarters",
    short: "Round 2's Quarters, squared up: four pieces, and the sparkle is the gap between them. Cool greys and one deep sea blue.",
    concept: "<b>Four agents, and the direction between them.</b> This is the round 2 mark you called “not bad”, squared up to match the corners you liked. Cool greys with a single deep sea blue, lighter in dark mode.",
    page: "#E4E8EA", ink: "#14191C", sub: "#55626A", line: "#CBD3D7",
    brand: { light: "#0B6A8C", dark: "#66C7E8" },
    light: { bg: "#F3F5F6", surface: "#FFFFFF", raised: "#E6EAEC", fg: "#14191C", muted: "#55626A", faint: "#84919A", border: "#DAE0E3", primary: "#0B6A8C", "on-primary": "#FFFFFF", soft: "#DCEFF6", "on-soft": "#084B64", alert: "#B5381F" },
    dark: { bg: "#101416", surface: "#181D20", raised: "#232A2E", fg: "#EDF2F4", muted: "#9AA7AE", faint: "#6B7880", border: "#2A3237", primary: "#66C7E8", "on-primary": "#04222E", soft: "#123442", "on-soft": "#B6E6F6", alert: "#FF8E76" },
    icon: { bg: "#0B6A8C", fg: "#FFFFFF" },
    social: { bg: "#101416", fg: "#EDF2F4", sub: "#9AA7AE", block: "#0B6A8C", big: "#085572", chip: "#232A2E", theme: "dark" },
  },
  {
    letter: "G", slug: "needle", name: "Needle", mark: "needle",
    short: "The sparkle on its own, with flat-cut tips and a long north ray. Black, white and greys; red only for what holds work up.",
    concept: "<b>The sparkle, nothing else.</b> Your round 1 favourite drawn as one sturdy shape: flat-cut tips like sign lettering, and a north ray twice as long as the others. Black, white and greys, as calm as it gets; red appears only when something is holding work up.",
    page: "#ECECEA", ink: "#161616", sub: "#5E5E5C", line: "#D6D6D3",
    brand: { light: "#161616", dark: "#F4F4F2" },
    light: { bg: "#FFFFFF", surface: "#FFFFFF", raised: "#EFEFED", fg: "#161616", muted: "#5E5E5C", faint: "#8C8C89", border: "#DEDEDB", primary: "#161616", "on-primary": "#FFFFFF", soft: "#EFEFED", "on-soft": "#161616", alert: "#C8291A" },
    dark: { bg: "#111111", surface: "#1A1A1A", raised: "#272727", fg: "#F4F4F2", muted: "#A3A3A0", faint: "#747472", border: "#2E2E2D", primary: "#F4F4F2", "on-primary": "#161616", soft: "#272727", "on-soft": "#F4F4F2", alert: "#FF6B5A" },
    icon: { bg: "#161616", fg: "#F4F4F2" },
    social: { bg: "#FFFFFF", fg: "#161616", sub: "#5E5E5C", block: "#161616", big: "#2B2B2B", chip: "#EFEFED", theme: "dark" },
  },
]

// ---------- CSS ----------
const vars = (t) => Object.entries(t).map(([k, v]) => `--${k}:${v}`).join(";")
const css = (d) => `
@font-face{font-family:"Overpass";src:url("../fonts/overpass.woff2") format("woff2");font-weight:100 900;font-display:block}
*{box-sizing:border-box;margin:0}
html{-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
body{font-family:"Overpass",system-ui,sans-serif;background:${d.page};color:${d.ink};padding:48px 0 96px}
.theme-light{${vars(d.light)};--brand:${d.brand.light}}
.theme-dark{${vars(d.dark)};--brand:${d.brand.dark}}
:root{--r:8px;--rl:12px;--sub:${d.sub};--line:${d.line}}
.wrap{width:1250px;margin:0 auto}
.ico{flex:none;display:block}

/* board */
.intro{display:grid;grid-template-columns:1fr 1fr;gap:48px;align-items:end;margin-bottom:36px}
.intro h1{font-size:68px;line-height:1;letter-spacing:-.035em;font-weight:900}
.intro .k{font-size:15px;color:var(--sub);margin-bottom:12px}
.intro p{font-size:19px;line-height:1.5;color:var(--sub)}
.intro p b{color:${d.ink};font-weight:700}
.h{font-weight:800;font-size:28px;letter-spacing:-.02em;margin:60px 0 18px}
.h small{font-size:15px;font-weight:400;color:var(--sub);letter-spacing:0;margin-left:12px}
.logos{display:grid;grid-template-columns:1fr 1fr;gap:20px}
.lock{height:260px;border-radius:14px;display:flex;align-items:center;justify-content:center;gap:24px;background:var(--bg);color:var(--fg);border:1px solid var(--line)}
.lock svg{width:108px;height:108px}
.wm{font-weight:900;letter-spacing:-.04em;line-height:1}
.lock .wm{font-size:108px;margin-top:10px}
.row{display:grid;grid-template-columns:repeat(4,1fr) 2.2fr;gap:20px;margin-top:20px}
.row>div{height:170px;border-radius:14px;display:flex;align-items:center;justify-content:center;border:1px solid var(--line)}
.row svg{width:84px;height:84px}
.row .icons{gap:28px;align-items:flex-end;background:#fff;padding-bottom:26px}
.row .icons figure{display:flex;flex-direction:column;align-items:center;gap:8px;font-size:13px;color:#666}
.row .icons svg{width:100%;height:100%}
.sw{display:grid;grid-template-columns:repeat(9,1fr);gap:10px}
.sw+.sw{margin-top:14px}
.sw div{font-size:12.5px;line-height:1.35;color:var(--sub)}
.sw i{display:block;height:64px;border-radius:8px;border:1px solid var(--line);margin-bottom:8px}
.sw b{display:block;color:${d.ink};font-weight:700}

/* phones */
.phones{display:flex;gap:40px;padding:10px}
.phone{width:390px;height:844px;flex:none;border-radius:46px;background:var(--bg);color:var(--fg);position:relative;overflow:hidden;box-shadow:0 0 0 10px #0c0c0d,0 0 0 11px #3a3a3d;font-size:16px;line-height:1.4;display:flex;flex-direction:column}
.status{height:50px;flex:none;display:flex;align-items:center;justify-content:space-between;padding:6px 30px 0;font-weight:700;font-size:15px}
.status .isl{position:absolute;left:50%;top:11px;width:112px;height:32px;margin-left:-56px;border-radius:20px;background:#000}
.status .sig{display:flex;gap:5px}
.status .sig i{display:block;width:17px;height:11px;border-radius:2px;background:currentColor}
.status .sig i+i{width:24px;border-radius:3.5px}
.top{height:52px;flex:none;display:flex;align-items:center;justify-content:space-between;padding:0 24px}
.brand{display:flex;align-items:center;gap:9px}
.brand svg{width:26px;height:26px}
.brand .wm{font-size:23px;margin-top:3px}
.av{width:32px;height:32px;border-radius:var(--r);background:var(--raised);display:grid;place-items:center;font-weight:700;font-size:14px}
.ib{width:40px;height:40px;display:grid;place-items:center;color:var(--fg)}
.body{flex:1;min-height:0;padding:0 24px;overflow:hidden}
h1.big{font-weight:800;font-size:32px;line-height:1.1;letter-spacing:-.025em;margin-top:22px}
.sline{font-size:17px;color:var(--muted);margin-top:8px}
.lbl{font-size:14px;font-weight:700;color:var(--muted);margin:26px 0 10px}
.block{border-radius:var(--rl);background:var(--surface);border:1px solid var(--border);padding:18px;margin-top:22px}
.flag{display:flex;align-items:center;gap:8px;font-size:14px;font-weight:700;color:var(--alert)}
.flag i{width:8px;height:8px;border-radius:50%;background:var(--alert)}
.block h2{font-size:21px;font-weight:800;line-height:1.2;letter-spacing:-.015em;margin-top:10px}
.block p{font-size:14.5px;color:var(--muted);margin-top:6px}
.btn{height:52px;border-radius:var(--r);background:var(--primary);color:var(--on-primary);display:flex;align-items:center;justify-content:center;gap:8px;font-size:16.5px;font-weight:700;width:100%;border:0;font-family:inherit}
.block .btn{margin-top:16px}
.list{border-radius:var(--rl);background:var(--surface);border:1px solid var(--border)}
.li{display:flex;align-items:center;gap:14px;padding:15px 14px 15px 16px}
.li+.li{border-top:1px solid var(--border)}
.li .ico{color:var(--muted)}
.li .t{flex:1;min-width:0}
.li .t b{display:block;font-weight:700;font-size:16.5px}
.li .t span{display:block;font-size:14.5px;color:var(--muted)}
.li .chev{color:var(--faint)}
.tabs{position:absolute;left:0;right:0;bottom:0;height:88px;padding:10px 20px 34px;display:flex;justify-content:space-between;align-items:center;background:var(--bg);border-top:1px solid var(--border)}
.tab{width:56px;height:44px;border-radius:10px;display:grid;place-items:center;color:var(--faint);position:relative}
.tab.on{width:84px;background:var(--primary);color:var(--on-primary)}
.tab .dot{position:absolute;top:8px;right:12px;width:8px;height:8px;border-radius:50%;background:var(--alert);box-shadow:0 0 0 2px var(--bg)}
.homebar{position:absolute;left:50%;bottom:8px;width:134px;height:5px;margin-left:-67px;border-radius:3px;background:var(--fg);z-index:5}

/* focus */
.fbar{height:52px;flex:none;display:flex;align-items:center;justify-content:space-between;padding:0 12px}
.fbar span.t{font-size:15px;font-weight:700;color:var(--muted)}
.meta{font-size:14.5px;color:var(--muted);margin-top:14px}
.meta b{color:var(--fg);font-weight:700}
.ask{font-weight:800;font-size:29px;line-height:1.12;letter-spacing:-.025em;margin-top:10px;text-wrap:balance}
.why{font-size:16.5px;line-height:1.5;color:var(--muted);margin-top:12px}
.more{display:inline-flex;align-items:center;gap:4px;font-size:15px;font-weight:700;margin-top:12px;color:var(--fg)}
.choices{display:flex;flex-direction:column;gap:8px;margin-top:24px}
.ch{display:flex;align-items:center;gap:10px;min-height:54px;padding:0 14px 0 16px;border-radius:var(--r);border:1px solid var(--border);background:var(--surface);font-size:16.5px;font-weight:600}
.ch span.c{flex:1}
.ch.pick{border-color:var(--fg);box-shadow:inset 0 0 0 1px var(--fg)}
.pk{display:inline-flex;align-items:center;gap:5px;font-size:13.5px;font-weight:700;color:var(--brand)}
.dock{flex:none;padding:0 24px 34px;display:flex;flex-direction:column;gap:10px}
.dflt{font-size:14px;color:var(--muted);text-align:center}
.say{height:52px;border-radius:var(--r);border:1px solid var(--border);background:var(--surface);display:flex;align-items:center;padding:0 14px 0 16px;color:var(--faint);font-size:16px}
.say span{flex:1}
.say .ico{color:var(--fg)}
.dim{position:absolute;inset:0;background:rgba(0,0,0,.45);z-index:2}
.sheet{position:absolute;left:0;right:0;bottom:0;z-index:3;background:var(--bg);border-radius:16px 16px 0 0;padding:10px 24px 40px}
.sheet .grab{width:40px;height:5px;border-radius:3px;background:var(--border);margin:0 auto 18px}
.sheet h3{font-size:20px;font-weight:800;letter-spacing:-.015em;margin-bottom:14px}
.sheet .li{padding:15px 0;align-items:flex-start}
.sheet .li .ico{color:var(--fg);margin-top:2px}

/* browse */
.fl{display:flex;gap:8px;margin-top:18px}
.dd{display:inline-flex;align-items:center;gap:6px;height:40px;padding:0 12px 0 14px;border-radius:var(--r);border:1px solid var(--border);background:var(--surface);font-size:15px;font-weight:600}
.dd .ico{color:var(--muted)}
.crow{padding:15px 0;border-bottom:1px solid var(--border)}
.crow b{display:block;font-weight:700;font-size:16.5px;line-height:1.3}
.crow span{display:block;font-size:14.5px;color:var(--muted);margin-top:3px}
.crow .flag{margin-bottom:5px;font-size:13.5px}
.rows{margin-top:10px}

/* social: flat blocks, no gradients */
.social{width:1200px;height:630px;position:relative;overflow:hidden;margin:0 25px;background:${d.social.bg};color:${d.social.fg}}
.s-l{position:absolute;left:64px;top:56px;width:640px}
.s-l .brand svg{width:48px;height:48px}
.s-l .brand .wm{font-size:44px;margin-top:5px}
.s-l h2{font-weight:900;font-size:82px;line-height:.96;letter-spacing:-.04em;margin-top:92px}
.s-l p{font-size:25px;line-height:1.35;color:${d.social.sub};margin-top:24px;max-width:21em}
.s-chips{position:absolute;left:64px;bottom:52px;display:flex;gap:10px}
.s-chips span{display:inline-flex;align-items:center;gap:8px;height:46px;padding:0 18px 0 14px;border-radius:8px;background:${d.social.chip};font-size:19px;font-weight:700}
.s-block{position:absolute;right:0;top:0;bottom:0;width:440px;background:${d.social.block};overflow:hidden}
.s-block svg.bigm{position:absolute;left:-90px;top:-150px;width:760px;height:760px}
.s-card{position:absolute;right:64px;top:176px;width:400px;border-radius:14px;background:var(--bg);color:var(--fg);padding:22px;box-shadow:0 0 0 1px var(--border)}
.s-card .meta{margin-top:0}
.s-card .ask{font-size:27px}
.s-card .choices{margin-top:16px}
.s-card .btn{margin-top:12px}
`

// ---------- screens ----------
const statusBar = `<div class="status"><span>9:41</span><i class="isl"></i><span class="sig"><i></i><i></i></span></div>`
const tabs = (on) =>
  `<nav class="tabs">${[["home", "Home"], ["list", "Browse"], ["chat", "Feedback"], ["folder", "Projects"]].map(([i, l]) => `<span class="tab${l === on ? " on" : ""}">${ico(i, 24, l === on ? 2 : 1.75)}${l === "Feedback" ? '<i class="dot"></i>' : ""}</span>`).join("")}</nav><i class="homebar"></i>`
const li = (icon, title, hint) => `<div class="li">${icon ? ico(icon, 22) : ""}<div class="t"><b>${title}</b><span>${hint}</span></div><span class="chev">${ico("right", 18)}</span></div>`

const home = (d, m) => `
<div class="phone theme-${m}">
  ${statusBar}
  <header class="top"><span class="brand">${svg(d.mark, d.brand[m])}<span class="wm">norte</span></span><span class="av">M</span></header>
  <div class="body">
    <h1 class="big">Good evening</h1>
    <p class="sline">A few things are waiting. One is holding work up.</p>
    <div class="block">
      <div class="flag"><i></i>Holding work up</div>
      <h2>When do we put Norte on Cloudflare?</h2>
      <p>norte, asked 2 h ago</p>
      <button class="btn">Answer it</button>
    </div>
    <div class="lbl">Or pick by mood</div>
    <div class="list">
      ${li("bolt", "Something quick", "Taps, seconds each")}
      ${li("folder", "A project", "norte, cancha and one more")}
      ${li("shuffle", "Surprise me", "One card, any kind")}
    </div>
  </div>
  ${tabs("Home")}
</div>`

const card = `
    <p class="meta"><b>norte</b>, design</p>
    <h2 class="ask">How should a deferred card come back?</h2>`
const choices = `
    <div class="choices">
      <div class="ch pick"><span class="c">At the time I pick</span><span class="pk">${spark(14)}agent’s pick</span></div>
      <div class="ch"><span class="c">When I open that project</span></div>
      <div class="ch"><span class="c">Both</span></div>
    </div>`
const focusInner = `
  ${statusBar}
  <header class="fbar"><span class="ib">${ico("left", 24)}</span><span class="t">Something quick</span><span class="ib">${ico("more", 24)}</span></header>
  <div class="body">${card}
    <p class="why">“Not now” hides a card until a time you pick. It could also come back when you next open that project.</p>
    <span class="more">More context${ico("down", 18)}</span>
    ${choices}
  </div>
  <div class="dock">
    <button class="btn">Go with the agent’s pick</button>
    <div class="say"><span>Or say it in your own words</span>${ico("mic", 22)}</div>
    <p class="dflt">If you don’t answer, the agent’s pick applies in 23 h.</p>
  </div>`
const focus = (d, m) => `<div class="phone theme-${m}">${focusInner}<i class="homebar"></i></div>`
const sheet = (d, m) => `<div class="phone theme-${m}">${focusInner}
  <i class="dim"></i>
  <div class="sheet"><i class="grab" style="display:block"></i><h3>Not ready to answer?</h3>
    <div class="li">${ico("clock", 22)}<div class="t"><b>Not now</b><span>Bring it back tonight, tomorrow or at the weekend</span></div></div>
    <div class="li">${ico("chat", 22)}<div class="t"><b>Ask for more</b><span>An agent adds context, then the card comes back</span></div></div>
    <div class="li">${ico("x", 22)}<div class="t"><b>Decline</b><span>Remembered. Agents won’t ask this again</span></div></div>
  </div><i class="homebar"></i></div>`
const crow = (q, meta, flag) => `<div class="crow">${flag ? '<div class="flag"><i></i>Holding work up</div>' : ""}<b>${q}</b><span>${meta}</span></div>`
const browse = (d, m) => `
<div class="phone theme-${m}">
  ${statusBar}
  <header class="top"><h1 class="big" style="margin:0;font-size:28px">Everything</h1><span class="ib" style="margin-right:-8px">${ico("search", 23)}</span></header>
  <div class="body">
    <div class="fl"><span class="dd">Waiting${ico("down", 16)}</span><span class="dd">All projects${ico("down", 16)}</span></div>
    <div class="rows">
      ${crow("When do we put Norte on Cloudflare?", "norte, a minute", true)}
      ${crow("How should a deferred card come back?", "norte, a tap, 23 h left")}
      ${crow("What should the app open on?", "norte, a tap, 2 days left")}
      ${crow("Postgres or SQLite for the sync service?", "cancha, real thinking, no rush")}
      ${crow("Can agents add items to feedback threads?", "norte, a minute, 3 days left")}
      ${crow("PR #12 is green and ready. Merge?", "personal-skills, a tap, 4 days left")}
    </div>
  </div>
  ${tabs("Browse")}
</div>`

// ---------- page ----------
const swatches = (d, m) => {
  const t = d[m]
  const n = [["bg", "Background"], ["surface", "Surface"], ["raised", "Raised"], ["border", "Border"], ["fg", "Text"], ["muted", "Muted text"], ["primary", "Primary"], ["soft", "Soft"], ["alert", "Holding up"]]
  return `<div class="sw">${n.map(([k, l]) => `<div><i style="background:${t[k]}"></i><b>${l}</b>${t[k]}</div>`).join("")}</div>`
}
const appIcon = (d) => `<svg viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="${d.icon.bg}"/><g transform="translate(86 86) scale(3.4)">${MARKS[d.mark](d.icon.fg)}</g></svg>`

const page = (d) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Norte brand round 3: ${d.letter}. ${d.name}</title>
<style>${css(d)}</style></head>
<body><div class="wrap">
  <section class="intro"><div><div class="k">Norte brand, round 3, direction ${d.letter}</div><h1>${d.name}</h1></div><p>${d.concept}</p></section>

  <section id="board">
    <div class="logos">
      <div class="lock theme-light">${svg(d.mark, d.brand.light)}<span class="wm">norte</span></div>
      <div class="lock theme-dark">${svg(d.mark, d.brand.dark)}<span class="wm">norte</span></div>
    </div>
    <div class="row">
      <div style="background:${d.brand.light}">${svg(d.mark, d.light["on-primary"])}</div>
      <div style="background:${d.dark.bg}">${svg(d.mark, d.brand.dark)}</div>
      <div style="background:#FFFFFF">${svg(d.mark, "#161616")}</div>
      <div style="background:#161616">${svg(d.mark, "#FFFFFF")}</div>
      <div class="icons">
        <figure><div style="width:112px;height:112px">${appIcon(d)}</div>512 (shown small)</figure>
        <figure><div style="width:64px;height:64px">${appIcon(d)}</div>64</figure>
        <figure><div style="width:32px;height:32px">${appIcon(d)}</div>32</figure>
        <figure><div style="width:16px;height:16px">${appIcon(d)}</div>16</figure>
      </div>
    </div>
    <h2 class="h">Colour <small>light, then dark. Flat fills only.</small></h2>
    ${swatches(d, "light")}${swatches(d, "dark")}
  </section>

  <h2 class="h">The app, light <small>home, one card, and what sits behind the three dots</small></h2>
  <section class="phones" id="phones-light">${home(d, "light")}${focus(d, "light")}${sheet(d, "light")}</section>
  <h2 class="h">The app, dark <small>home, one card, the full list</small></h2>
  <section class="phones" id="phones-dark">${home(d, "dark")}${focus(d, "dark")}${browse(d, "dark")}</section>

  <h2 class="h">Social card <small>1200 × 630</small></h2>
  <section class="social" id="social">
    <div class="s-block"><svg class="bigm" viewBox="0 0 100 100">${MARKS[d.mark](d.social.big)}</svg></div>
    <div class="s-l"><span class="brand">${svg(d.mark, d.social.theme === "dark" && d.slug !== "needle" ? d.brand.dark : d.brand.light)}<span class="wm">norte</span></span>
      <h2>Agents get lost. This is the direction.</h2>
      <p>Their questions wait for you. Answer in seconds, from your phone.</p></div>
    <div class="s-chips"><span>${ico("tap", 24, 2)}Tap</span><span>${ico("keyboard", 24, 2)}Type</span><span>${ico("mic", 24, 2)}Talk</span></div>
    <div class="s-card theme-${d.social.theme}">${card}
      <div class="choices"><div class="ch pick"><span class="c">At the time I pick</span><span class="pk">${spark(14)}agent’s pick</span></div><div class="ch"><span class="c">When I open that project</span></div></div>
      <button class="btn">Go with the agent’s pick</button></div>
  </section>
</div></body></html>`

for (const d of DIRS) writeFileSync(join(here, `${d.letter.toLowerCase()}-${d.slug}.html`), page(d))
writeFileSync(
  join(here, "index.html"),
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Norte brand round 3</title>
<style>body{font:17px/1.5 system-ui,sans-serif;max-width:720px;margin:64px auto;padding:0 20px;color:#16181c}a{color:inherit}li{margin:14px 0}h1{font-size:32px}</style></head><body>
<h1>Norte brand, round 3</h1><p>Three calmer directions. Same type (Overpass), same corners, same screens; the mark and the colour change.</p>
<ul>${DIRS.map((d) => `<li><a href="${d.letter.toLowerCase()}-${d.slug}.html"><b>${d.letter}. ${d.name}</b></a><br>${d.short}</li>`).join("")}</ul></body></html>`,
)
console.log("built", DIRS.map((d) => d.slug).join(", "))
