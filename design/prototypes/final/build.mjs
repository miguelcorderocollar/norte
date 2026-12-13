// Builds design/prototypes/final.html: the chosen Norte brand on one page.
// Run: node design/prototypes/final/build.mjs
// The page needs no network. The toggle, or ?theme=dark, switches the mode.
import { readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { TOKENS } from "../../brand/tokens.mjs"
import { ico, spark } from "../round-2/icons.mjs"

const here = dirname(fileURLToPath(import.meta.url))
const brandDir = join(here, "..", "..", "brand")
const MARK = readFileSync(join(brandDir, "mark-light.svg"), "utf8").match(/ d="([^"]+)"/)[1]
const WORD = readFileSync(join(brandDir, "logo-light.svg"), "utf8").match(/<path fill="#14191C" transform="([^"]+)" d="([^"]+)"/)
const LOGO_W = readFileSync(join(brandDir, "logo-light.svg"), "utf8").match(/viewBox="0 0 (\d+)/)[1]

const mark = (cls = "mark", fill = "var(--brand)") => `<svg class="${cls}" viewBox="0 0 100 100" aria-hidden="true"><path fill="${fill}" d="${MARK}"/></svg>`
const logo = (cls = "logo") => `<svg class="${cls}" viewBox="0 0 ${LOGO_W} 100" role="img" aria-label="Norte"><path fill="var(--brand)" d="${MARK}"/><path fill="var(--foreground)" transform="${WORD[1]}" d="${WORD[2]}"/></svg>`
const appIcon = `<svg viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="#101416"/><path fill="#66C7E8" transform="translate(102.4 102.4) scale(3.072)" d="${MARK}"/></svg>`

const vars = (t) => Object.entries(t).map(([k, v]) => `--${k}:${v}`).join(";")

const css = `
@font-face{font-family:"Overpass";src:url("fonts/overpass.woff2") format("woff2");font-weight:100 900;font-display:block}
@font-face{font-family:"Overpass Mono";src:url("fonts/overpass-mono.woff2") format("woff2");font-weight:300 700;font-display:block}
*{box-sizing:border-box;margin:0}
html{-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility;${vars(TOKENS.light)};--page:#E4E8EA;color-scheme:light}
html.dark{${vars(TOKENS.dark)};--page:#080A0B;color-scheme:dark}
:root{--r:8px;--rl:12px}
body{font-family:"Overpass",system-ui,sans-serif;background:var(--page);color:var(--foreground);padding:40px 0 96px}
.wrap{width:1250px;max-width:calc(100vw - 32px);margin:0 auto}
.ico{flex:none;display:block}
button{font:inherit}
code{font-family:"Overpass Mono",ui-monospace,monospace;font-size:.92em}

.bar{display:flex;align-items:center;justify-content:space-between;margin-bottom:56px}
.bar .logo{height:34px}
.toggle{height:40px;padding:0 14px;border-radius:var(--r);border:1px solid var(--input);background:var(--card);color:var(--foreground);font-weight:700;cursor:pointer}
.toggle:focus-visible{outline:3px solid var(--ring);outline-offset:2px}
.intro h1{font-size:64px;line-height:1;letter-spacing:-.035em;font-weight:900;max-width:14em}
.intro p{font-size:19px;line-height:1.5;color:var(--muted-foreground);margin-top:18px;max-width:60ch}
.h{font-weight:800;font-size:28px;letter-spacing:-.02em;margin:64px 0 18px}
.h small{font-size:15px;font-weight:400;color:var(--muted-foreground);letter-spacing:0;margin-left:12px}
.panel{border-radius:14px;background:var(--background);border:1px solid var(--border);padding:28px}

.logos{display:grid;grid-template-columns:1.6fr 1fr 1fr 1fr;gap:20px}
.logos>div{height:220px;border-radius:14px;display:grid;place-items:center;border:1px solid var(--border);background:var(--background)}
.logos .logo{height:92px}
.logos .mark{width:96px;height:96px}
.icons{display:flex;align-items:flex-end;gap:32px;margin-top:20px}
.icons figure{display:flex;flex-direction:column;align-items:center;gap:8px;font-size:13px;color:var(--muted-foreground)}
.icons svg{width:100%;height:100%;display:block}
.icons .round svg{border-radius:50%}

.sw{display:grid;grid-template-columns:repeat(8,1fr);gap:12px}
.sw div{font-size:12.5px;line-height:1.35;color:var(--muted-foreground)}
.sw i{display:block;height:60px;border-radius:8px;border:1px solid var(--border);margin-bottom:8px}
.sw b{display:block;color:var(--foreground);font-weight:700}

.type{display:grid;grid-template-columns:1.2fr 1fr;gap:28px}
.type .t1{font-weight:800;font-size:44px;line-height:1.08;letter-spacing:-.025em}
.type .t2{font-size:17px;line-height:1.5;color:var(--muted-foreground);margin-top:14px;max-width:46ch}
.type table{border-collapse:collapse;font-size:14.5px;width:100%}
.type td{padding:9px 0;border-bottom:1px solid var(--border);vertical-align:baseline}
.type td:last-child{color:var(--muted-foreground);text-align:right}

.comps{display:grid;grid-template-columns:repeat(3,1fr);gap:28px 36px;align-items:start}
.comps h4{font-size:13.5px;font-weight:700;color:var(--muted-foreground);margin-bottom:12px}
.stack{display:flex;flex-direction:column;gap:10px}
.inline{display:flex;flex-wrap:wrap;gap:10px;align-items:center}
.btn{height:48px;padding:0 18px;border-radius:var(--r);background:var(--primary);color:var(--primary-foreground);display:inline-flex;align-items:center;justify-content:center;gap:8px;font-size:16px;font-weight:700;border:0}
.btn.sec{background:var(--secondary);color:var(--secondary-foreground)}
.btn.out{background:var(--card);color:var(--foreground);box-shadow:inset 0 0 0 1px var(--input)}
.btn.ghost{background:none;color:var(--foreground)}
.btn.del{background:var(--destructive);color:var(--primary-foreground)}
.btn.wide{width:100%;height:52px}
.field{height:48px;border-radius:var(--r);border:1px solid var(--input);background:var(--card);display:flex;align-items:center;padding:0 14px;color:var(--muted-foreground);font-size:16px;gap:8px}
.field span{flex:1}
.field .ico{color:var(--foreground)}
.field.focus{outline:3px solid var(--ring);outline-offset:1px;color:var(--foreground)}
.switch{width:40px;height:24px;border-radius:12px;background:var(--input);position:relative;flex:none}
.switch::after{content:"";position:absolute;top:2px;left:2px;width:20px;height:20px;border-radius:50%;background:#fff}
.switch.on{background:var(--primary)}
.switch.on::after{left:18px;background:var(--primary-foreground)}
.check{width:20px;height:20px;border-radius:5px;border:1.5px solid var(--input);display:grid;place-items:center;flex:none}
.check.on{background:var(--primary);border-color:var(--primary);color:var(--primary-foreground)}
.badge{display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 9px;border-radius:6px;font-size:13px;font-weight:700;background:var(--secondary);color:var(--secondary-foreground)}
.badge.soft{background:var(--brand-soft);color:var(--accent-foreground)}
.flag{display:inline-flex;align-items:center;gap:8px;font-size:14px;font-weight:700;color:var(--destructive)}
.flag i{width:8px;height:8px;border-radius:50%;background:var(--destructive)}
.ch{display:flex;align-items:center;gap:10px;min-height:54px;padding:0 14px 0 16px;border-radius:var(--r);border:1px solid var(--border);background:var(--card);font-size:16.5px;font-weight:600}
.ch span.c{flex:1}
.ch.pick{border-color:var(--foreground);box-shadow:inset 0 0 0 1px var(--foreground)}
.ch.sel{border-color:var(--primary);box-shadow:inset 0 0 0 1px var(--primary);background:var(--accent);color:var(--accent-foreground)}
.pk{display:inline-flex;align-items:center;gap:5px;font-size:13.5px;font-weight:700;color:var(--brand)}
.toast{display:flex;gap:12px;align-items:flex-start;padding:14px 16px;border-radius:var(--rl);background:var(--popover);color:var(--popover-foreground);border:1px solid var(--border);box-shadow:0 8px 24px -12px rgba(0,0,0,.35);font-size:15px}
.toast b{display:block;font-weight:700}
.toast span{color:var(--muted-foreground)}
.toast .ico{color:var(--brand);margin-top:1px}
.seg{display:grid;grid-template-columns:repeat(3,1fr);padding:3px;border-radius:var(--r);background:var(--muted);font-size:14.5px;font-weight:600;color:var(--muted-foreground)}
.seg span{height:34px;display:grid;place-items:center;border-radius:6px}
.seg .on{background:var(--card);color:var(--foreground);box-shadow:0 1px 2px rgba(0,0,0,.14)}
.rules{display:grid;grid-template-columns:repeat(3,1fr);gap:20px}
.rules div{font-size:15.5px;line-height:1.5;color:var(--muted-foreground)}
.rules b{display:block;color:var(--foreground);font-size:17px;margin-bottom:4px}

/* phones */
.phones{display:flex;gap:28px;padding:10px 12px}
.phone{width:390px;height:844px;flex:none;border-radius:46px;background:var(--background);color:var(--foreground);position:relative;overflow:hidden;box-shadow:0 0 0 10px #0c0c0d,0 0 0 11px #3a3a3d;font-size:16px;line-height:1.4;display:flex;flex-direction:column}
.status{height:50px;flex:none;display:flex;align-items:center;justify-content:space-between;padding:6px 30px 0;font-weight:700;font-size:15px}
.status .isl{position:absolute;left:50%;top:11px;width:112px;height:32px;margin-left:-56px;border-radius:20px;background:#000}
.status .sig{display:flex;gap:5px}
.status .sig i{display:block;width:17px;height:11px;border-radius:2px;background:currentColor}
.status .sig i+i{width:24px;border-radius:3.5px}
.top{height:52px;flex:none;display:flex;align-items:center;justify-content:space-between;padding:0 24px}
.top .logo{height:27px}
.av{width:32px;height:32px;border-radius:var(--r);background:var(--secondary);display:grid;place-items:center;font-weight:700;font-size:14px}
.ib{width:40px;height:40px;display:grid;place-items:center;color:var(--foreground)}
.body{flex:1;min-height:0;padding:0 24px;overflow:hidden}
h1.big{font-weight:800;font-size:32px;line-height:1.1;letter-spacing:-.025em;margin-top:22px}
.sline{font-size:17px;color:var(--muted-foreground);margin-top:8px}
.lbl{font-size:14px;font-weight:700;color:var(--muted-foreground);margin:26px 0 10px}
.block{border-radius:var(--rl);background:var(--card);border:1px solid var(--border);padding:18px;margin-top:22px}
.block h2{font-size:21px;font-weight:800;line-height:1.2;letter-spacing:-.015em;margin-top:10px}
.block p{font-size:14.5px;color:var(--muted-foreground);margin-top:6px}
.block .btn{margin-top:16px}
.list{border-radius:var(--rl);background:var(--card);border:1px solid var(--border)}
.li{display:flex;align-items:center;gap:14px;padding:15px 14px 15px 16px}
.li+.li{border-top:1px solid var(--border)}
.li>.ico{color:var(--muted-foreground)}
.li .t{flex:1;min-width:0}
.li .t b{display:block;font-weight:700;font-size:16.5px}
.li .t span{display:block;font-size:14.5px;color:var(--muted-foreground)}
.li .chev{color:var(--muted-foreground)}
.li .val{font-size:15px;color:var(--muted-foreground)}
.tabs{position:absolute;left:0;right:0;bottom:0;height:88px;padding:10px 20px 34px;display:flex;justify-content:space-between;align-items:center;background:var(--background);border-top:1px solid var(--border)}
.tab{width:56px;height:44px;border-radius:10px;display:grid;place-items:center;color:var(--muted-foreground);position:relative}
.tab.on{width:84px;background:var(--primary);color:var(--primary-foreground)}
.tab .dot{position:absolute;top:8px;right:12px;width:8px;height:8px;border-radius:50%;background:var(--destructive);box-shadow:0 0 0 2px var(--background)}
.homebar{position:absolute;left:50%;bottom:8px;width:134px;height:5px;margin-left:-67px;border-radius:3px;background:var(--foreground);z-index:5}
.fbar{height:52px;flex:none;display:flex;align-items:center;justify-content:space-between;padding:0 12px}
.fbar span.t{font-size:15px;font-weight:700;color:var(--muted-foreground)}
.meta{font-size:14.5px;color:var(--muted-foreground);margin-top:14px}
.meta b{color:var(--foreground);font-weight:700}
.ask{font-weight:800;font-size:29px;line-height:1.12;letter-spacing:-.025em;margin-top:10px;text-wrap:balance}
.why{font-size:16.5px;line-height:1.5;color:var(--muted-foreground);margin-top:12px}
.more{display:inline-flex;align-items:center;gap:4px;font-size:15px;font-weight:700;margin-top:12px}
.choices{display:flex;flex-direction:column;gap:8px;margin-top:24px}
.dock{flex:none;padding:0 24px 34px;display:flex;flex-direction:column;gap:10px}
.dflt{font-size:14px;color:var(--muted-foreground);text-align:center}
.dim{position:absolute;inset:0;background:rgba(0,0,0,.45);z-index:2}
.sheet{position:absolute;left:0;right:0;bottom:0;z-index:3;background:var(--popover);color:var(--popover-foreground);border-radius:16px 16px 0 0;padding:10px 24px 40px}
.sheet .grab{display:block;width:40px;height:5px;border-radius:3px;background:var(--border);margin:0 auto 18px}
.sheet h3{font-size:20px;font-weight:800;letter-spacing:-.015em;margin-bottom:14px}
.sheet .li{padding:15px 0;align-items:flex-start}
.sheet .li>.ico{color:var(--foreground);margin-top:2px}
.fl{display:flex;gap:8px;margin-top:18px}
.dd{display:inline-flex;align-items:center;gap:6px;height:40px;padding:0 12px 0 14px;border-radius:var(--r);border:1px solid var(--border);background:var(--card);font-size:15px;font-weight:600}
.dd .ico{color:var(--muted-foreground)}
.crow{padding:15px 0;border-bottom:1px solid var(--border)}
.crow b{display:block;font-weight:700;font-size:16.5px;line-height:1.3}
.crow span{display:block;font-size:14.5px;color:var(--muted-foreground);margin-top:3px}
.crow .flag{display:flex;margin:0 0 5px;font-size:13.5px}
.crow .row2{display:flex;align-items:center;gap:8px;margin-top:8px}
.rows{margin-top:10px}
.say{margin:0 24px 100px}

/* social, flat */
.social{width:1200px;height:630px;position:relative;overflow:hidden;background:#101416;color:#EDF2F4;${vars(TOKENS.dark)}}
.s-block{position:absolute;right:0;top:0;bottom:0;width:440px;background:#0B6A8C;overflow:hidden}
.s-block svg{position:absolute;left:-150px;top:-90px;width:820px;height:820px}
.s-l{position:absolute;left:64px;top:56px;width:640px}
.s-l .logo{height:50px}
.s-l h2{font-weight:900;font-size:82px;line-height:.96;letter-spacing:-.04em;margin-top:92px}
.s-l p{font-size:25px;line-height:1.35;color:#9AA7AE;margin-top:24px;max-width:21em}
.s-chips{position:absolute;left:64px;bottom:52px;display:flex;gap:10px}
.s-chips span{display:inline-flex;align-items:center;gap:8px;height:46px;padding:0 18px 0 14px;border-radius:8px;background:#232A2E;font-size:19px;font-weight:700}
.s-card{position:absolute;right:64px;top:150px;width:400px;border-radius:14px;background:var(--background);color:var(--foreground);padding:22px;box-shadow:0 0 0 1px var(--border)}
.s-card .meta{margin-top:0}.s-card .ask{font-size:27px}.s-card .choices{margin-top:16px}.s-card .btn{margin-top:12px}
.square{width:1080px;height:1080px}
.square .s-block{width:auto;left:0;top:auto;height:400px}
.square .s-block svg{left:420px;top:-120px;width:900px;height:900px}
.square .s-l{top:72px;left:72px;width:900px}
.square .s-l .logo{height:60px}
.square .s-l h2{font-size:112px;margin-top:84px}
.square .s-l p{font-size:32px}
.square .s-card{left:72px;right:auto;top:auto;bottom:72px;width:520px}
.square .s-chips{display:none}
.dodont{display:grid;grid-template-columns:1fr 1fr;gap:28px}
.dodont ul{padding-left:20px;font-size:16.5px;line-height:1.6}
.dodont h4{font-size:18px;margin-bottom:8px}
`

// ---------- screens ----------
const statusBar = `<div class="status"><span>9:41</span><i class="isl"></i><span class="sig"><i></i><i></i></span></div>`
const tabs = (on) =>
  `<nav class="tabs">${[["home", "Home"], ["list", "Browse"], ["chat", "Feedback"], ["folder", "Projects"]].map(([i, l]) => `<span class="tab${l === on ? " on" : ""}">${ico(i, 24, l === on ? 2 : 1.75)}${l === "Feedback" && on !== "Feedback" ? '<i class="dot"></i>' : ""}</span>`).join("")}</nav><i class="homebar"></i>`
const li = (icon, title, hint, right = `<span class="chev">${ico("right", 18)}</span>`) => `<div class="li">${icon ? ico(icon, 22) : ""}<div class="t"><b>${title}</b>${hint ? `<span>${hint}</span>` : ""}</div>${right}</div>`
const flag = `<div class="flag"><i></i>Holding work up</div>`

const home = `<div class="phone">${statusBar}
  <header class="top">${logo()}<span class="av">M</span></header>
  <div class="body">
    <h1 class="big">Good evening</h1>
    <p class="sline">A few things are waiting. One is holding work up.</p>
    <div class="block">${flag}<h2>When do we put Norte on Cloudflare?</h2><p>norte, asked 2 h ago</p><button class="btn wide">Answer it</button></div>
    <div class="lbl">Or pick by mood</div>
    <div class="list">${li("bolt", "Something quick", "Taps, seconds each")}${li("folder", "A project", "norte, cancha and one more")}${li("shuffle", "Surprise me", "One card, any kind")}</div>
  </div>${tabs("Home")}</div>`

const cardHead = `<p class="meta"><b>norte</b>, design</p><h2 class="ask">How should a deferred card come back?</h2>`
const choices = (n = 3) => `<div class="choices"><div class="ch pick"><span class="c">At the time I pick</span><span class="pk">${spark(14)}agent’s pick</span></div><div class="ch"><span class="c">When I open that project</span></div>${n > 2 ? '<div class="ch"><span class="c">Both</span></div>' : ""}</div>`
const focusInner = `${statusBar}
  <header class="fbar"><span class="ib">${ico("left", 24)}</span><span class="t">Something quick</span><span class="ib">${ico("more", 24)}</span></header>
  <div class="body">${cardHead}<p class="why">“Not now” hides a card until a time you pick. It could also come back when you next open that project.</p><span class="more">More context${ico("down", 18)}</span>${choices()}</div>
  <div class="dock"><button class="btn wide">Go with the agent’s pick</button><div class="field"><span>Or say it in your own words</span>${ico("mic", 22)}</div><p class="dflt">If you don’t answer, the agent’s pick applies in 23 h.</p></div>`
const focus = `<div class="phone">${focusInner}<i class="homebar"></i></div>`
const sheet = `<div class="phone">${focusInner}<i class="dim"></i>
  <div class="sheet"><i class="grab"></i><h3>Not ready to answer?</h3>
    ${li("clock", "Not now", "Bring it back tonight, tomorrow or at the weekend", "")}${li("chat", "Ask for more", "An agent adds context, then the card comes back", "")}${li("x", "Decline", "Remembered. Agents won’t ask this again", "")}
  </div><i class="homebar"></i></div>`
const crow = (q, meta, f) => `<div class="crow">${f ? flag : ""}<b>${q}</b><span>${meta}</span></div>`
const browse = `<div class="phone">${statusBar}
  <header class="top"><h1 class="big" style="margin:0;font-size:28px">Everything</h1><span class="ib" style="margin-right:-8px">${ico("search", 23)}</span></header>
  <div class="body"><div class="fl"><span class="dd">Waiting${ico("down", 16)}</span><span class="dd">All projects${ico("down", 16)}</span></div>
    <div class="rows">${crow("When do we put Norte on Cloudflare?", "norte, a minute", true)}${crow("How should a deferred card come back?", "norte, a tap, 23 h left")}${crow("What should the app open on?", "norte, a tap, 2 days left")}${crow("Postgres or SQLite for the sync service?", "cancha, real thinking, no rush")}${crow("Can agents add items to feedback threads?", "norte, a minute, 3 days left")}${crow("PR #12 is green and ready. Merge?", "personal-skills, a tap, 4 days left")}</div>
  </div>${tabs("Browse")}</div>`
const fitem = (text, status, replies, soft) => `<div class="crow"><b style="font-weight:600">${text}</b><div class="row2"><span class="badge${soft ? " soft" : ""}">${status}</span><span style="margin:0">${replies}</span></div></div>`
const feedback = `<div class="phone">${statusBar}
  <header class="fbar"><span class="ib">${ico("left", 24)}</span><span class="t">Feedback</span><span class="ib">${ico("more", 24)}</span></header>
  <div class="body"><h1 class="big" style="margin-top:10px;font-size:28px">Norte v0: first impressions</h1><p class="sline" style="font-size:15px">norte, 4 items, 1 new reply</p>
    <div class="rows">${fitem("The home screen should show what I can do in under a minute first.", "Doing", "1 new reply from an agent", true)}${fitem("Voice notes cut off after about twenty seconds.", "Open", "No replies yet")}${fitem("I want to see what an agent did with my answer.", "Done", "2 replies")}</div>
  </div>
  <div class="field say"><span>Add feedback: type or talk</span>${ico("mic", 22)}</div>${tabs("Feedback")}</div>`
const settings = `<div class="phone">${statusBar}
  <header class="fbar"><span class="ib">${ico("left", 24)}</span><span class="t">Settings</span><span class="ib"></span></header>
  <div class="body">
    <div class="lbl" style="margin-top:10px">Appearance</div><div class="seg"><span>System</span><span class="on">Light</span><span>Dark</span></div>
    <div class="lbl">Notifications</div>
    <div class="list">${li("", "Two digests a day", "Morning and evening", '<i class="switch on"></i>')}${li("", "Tell me at once", "Only when work is held up", '<i class="switch"></i>')}</div>
    <div class="lbl">Answers</div>
    <div class="list">${li("", "Default applies after", "", `<span class="val">3 days</span><span class="chev">${ico("right", 18)}</span>`)}${li("", "Voice notes", "", `<span class="val">On</span><span class="chev">${ico("right", 18)}</span>`)}</div>
    <div class="lbl">Account</div>
    <div class="list">${li("", "Agents and keys", "")}${li("", "Sign out", "", "")}</div>
  </div><i class="homebar"></i></div>`

const social = (cls = "") => `<section class="social ${cls}" id="social${cls ? "-" + cls : ""}">
    <div class="s-block"><svg viewBox="0 0 100 100"><path fill="#085572" d="${MARK}"/></svg></div>
    <div class="s-l">${logo()}<h2>Agents get lost. This is the direction.</h2><p>Their questions wait for you. Answer in seconds, from your phone.</p></div>
    <div class="s-chips"><span>${ico("tap", 24, 2)}Tap</span><span>${ico("keyboard", 24, 2)}Type</span><span>${ico("mic", 24, 2)}Talk</span></div>
    <div class="s-card">${cardHead}${choices(2)}<button class="btn wide">Go with the agent’s pick</button></div>
  </section>`

const swNames = [["background", "Background"], ["card", "Card"], ["secondary", "Secondary / muted"], ["border", "Border"], ["input", "Input outline"], ["foreground", "Text"], ["muted-foreground", "Muted text"], ["primary", "Primary / brand"], ["primary-foreground", "On primary"], ["accent", "Accent / brand soft"], ["accent-foreground", "On accent"], ["destructive", "Destructive"], ["chart-2", "Chart 2"], ["chart-4", "Chart 4"]]
const sw = (m) => `<div class="sw">${swNames.map(([k, l]) => `<div><i style="background:${TOKENS[m][k]}"></i><b>${l}</b><code>${TOKENS[m][k]}</code></div>`).join("")}</div>`

const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Norte brand</title>
<script>if(new URLSearchParams(location.search).get("theme")==="dark")document.documentElement.classList.add("dark")</script>
<style>${css}</style></head>
<body><div class="wrap">
  <div class="bar">${logo()}<button class="toggle" onclick="document.documentElement.classList.toggle('dark')">Switch light / dark</button></div>
  <section class="intro"><h1>One disc, one cut, pointing north.</h1>
    <p>The Norte brand: the Bearing mark in sea blue and cool greys, set in Overpass. Flat colour, moderate corners, one thing per screen. The source of truth is <code>docs/brand.md</code>.</p></section>

  <h2 class="h">Logo <small>the mark is one path; the wordmark is Overpass 900 as outlines</small></h2>
  <section id="logo">
    <div class="logos"><div>${logo()}</div><div>${mark()}</div><div style="background:var(--primary)">${mark("mark", "var(--primary-foreground)")}</div><div style="background:var(--foreground)">${mark("mark", "var(--background)")}</div></div>
    <div class="panel icons" style="margin-top:20px">
      <figure><div style="width:160px;height:160px">${appIcon}</div>App icon, 512</figure>
      <figure><div style="width:96px;height:96px" class="round">${appIcon.replace('rx="112"', 'rx="0"')}</div>Maskable, round crop</figure>
      <figure><div style="width:64px;height:64px">${appIcon}</div>64</figure>
      <figure><div style="width:32px;height:32px">${mark()}</div>Favicon 32</figure>
      <figure><div style="width:16px;height:16px">${mark()}</div>16</figure>
    </div>
  </section>

  <h2 class="h">Colour <small>light, then dark; every pair is measured by <code>design/brand/contrast.mjs</code></small></h2>
  <section id="colour"><div class="panel" style="${vars(TOKENS.light)};background:#F3F5F6;color:#14191C">${sw("light")}</div><div class="panel" style="${vars(TOKENS.dark)};background:#101416;color:#EDF2F4;margin-top:16px">${sw("dark")}</div></section>

  <h2 class="h">Type, corners, depth, motion</h2>
  <section id="type" class="panel">
    <div class="type"><div><div class="t1">How should a deferred card come back?</div><div class="t2">“Not now” hides a card until a time you pick. It could also come back when you next open that project.</div></div>
      <table><tr><td><b style="font-weight:800;font-size:22px">Titles and questions</b></td><td>Overpass 800</td></tr><tr><td><b style="font-weight:700">Buttons, labels, row titles</b></td><td>Overpass 700</td></tr><tr><td>Body and secondary text</td><td>Overpass 400 and 600</td></tr><tr><td><code>PR #31, 23 h, a1b2c3d</code></td><td>Overpass Mono 500</td></tr></table></div>
    <div class="rules" style="margin-top:28px"><div><b>Corners</b>8 px on buttons, fields and choices. 12 px on blocks and lists. 16 px on the top of sheets. Nothing fully round except dots and the switch.</div><div><b>Depth</b>Flat. Surfaces are told apart by fill and a hairline. One soft shadow, only under things that float: toasts, menus, sheets.</div><div><b>Motion</b>150 ms ease-out for presses and colour; 250 ms for sheets sliding up. Nothing moves unless you touched something. Honour reduced motion.</div></div>
  </section>

  <h2 class="h">Components</h2>
  <section id="components" class="panel"><div class="comps">
    <div><h4>Buttons</h4><div class="stack"><button class="btn wide">Go with the agent’s pick</button><div class="inline"><button class="btn sec">Secondary</button><button class="btn out">Outline</button><button class="btn ghost">Ghost</button></div><div class="inline"><button class="btn del">Decline</button></div></div></div>
    <div><h4>Choices</h4><div class="stack"><div class="ch pick"><span class="c">At the time I pick</span><span class="pk">${spark(14)}agent’s pick</span></div><div class="ch sel"><span class="c">When I open that project</span>${ico("check", 20, 2.2)}</div><div class="ch"><span class="c">Both</span></div></div></div>
    <div><h4>Fields</h4><div class="stack"><div class="field"><span>Or say it in your own words</span>${ico("mic", 22)}</div><div class="field focus"><span>Both, but ask me first</span>${ico("up", 22)}</div></div></div>
    <div><h4>Switch, checkbox, tabs</h4><div class="stack"><div class="inline"><i class="switch"></i><i class="switch on"></i><span class="check"></span><span class="check on">${ico("check", 14, 3)}</span></div><div class="seg"><span>System</span><span class="on">Light</span><span>Dark</span></div></div></div>
    <div><h4>Status</h4><div class="stack"><div class="inline">${flag}</div><div class="inline"><span class="badge">Open</span><span class="badge soft">Doing</span><span class="badge">Done</span><span class="pk">${spark(14)}agent’s pick</span></div></div></div>
    <div><h4>Toast</h4><div class="toast">${ico("check", 20, 2.2)}<div><b>Sent</b><span>It reaches the agent at its next check-in.</span></div></div></div>
  </div></section>

  <h2 class="h">The app <small>390 px wide</small></h2>
  <section class="phones" id="phones-a">${home}${focus}${sheet}</section>
  <div style="height:40px"></div>
  <section class="phones" id="phones-b">${browse}${feedback}${settings}</section>

  <h2 class="h">Social card and OG image <small>1200 × 630, and a 1080 square</small></h2>
  ${social()}
  <div style="height:32px"></div>
  ${social("square")}

  <h2 class="h">Do and don’t</h2>
  <section id="dodont" class="panel dodont">
    <div><h4>Do</h4><ul><li>Use flat fills and 1 px hairlines.</li><li>Show one main thing per screen and one main button.</li><li>Put extra detail and rare actions one tap away: “More context”, the three dots, a sheet.</li><li>Use sea blue for the mark, the main button and where you are.</li><li>Use red only for what is holding work up, and for errors.</li><li>Keep icons to places where they speed up reading: the bottom bar, the doors, the mic.</li><li>Write in plain, short sentences.</li></ul></div>
    <div><h4>Don’t</h4><ul><li>No gradients, glass or blur.</li><li>No coloured strips or accent borders on cards.</li><li>No green, yellow, orange, pink or purple.</li><li>No fully rounded buttons or cards.</li><li>No labels under the bottom bar icons.</li><li>No counts that go up; use words (“a few waiting”).</li><li>Don’t redraw, stretch, recolour or outline the mark, and don’t fill its cut.</li></ul></div>
  </section>
</div></body></html>`

writeFileSync(join(here, "..", "final.html"), html)
console.log("built final.html")
