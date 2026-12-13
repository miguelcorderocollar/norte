// Builds the round-2 brand direction pages as static HTML.
// Run: node design/prototypes/round-2/build.mjs
// Output: a-aurora.html, b-wayfinding.html, c-quarters.html, d-daybreak.html, index.html (same folder).
// The pages need no network: fonts load from ../fonts, everything else is inline.
import { writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { DIRS } from "./directions.mjs"
import { ico, spark } from "./icons.mjs"

const here = dirname(fileURLToPath(import.meta.url))

// ---------- shared CSS ----------
const vars = (t) => Object.entries(t).map(([k, v]) => `--${k}:${v}`).join(";")
const fontFace = (fam, file, weight = "100 900") =>
  `@font-face{font-family:"${fam}";src:url("../fonts/${file}.woff2") format("woff2");font-weight:${weight};font-display:block}`

const baseCss = (d) => `
${d.fonts.map((f) => fontFace(f.family, f.file, f.weight)).join("\n")}
*{box-sizing:border-box;margin:0}
html{-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
body{font-family:var(--ft);background:var(--page);color:var(--ink);padding:48px 0 96px}
.theme-light{${vars(d.light)}}
.theme-dark{${vars(d.dark)}}
:root{--fd:${d.display};--ft:${d.text};--fm:${d.mono};--r:${d.radius}px;--rl:${d.radiusLg}px;--page:${d.page};--ink:${d.pageInk};--sub:${d.pageSub};--line:${d.pageLine}}
.wrap{width:1250px;margin:0 auto}
.ico{flex:none;display:block}
button{font:inherit;color:inherit;background:none;border:0;padding:0;text-align:left}

/* board */
.intro{display:grid;grid-template-columns:1fr 1fr;gap:48px;align-items:end;margin-bottom:40px}
.intro h1{font-family:var(--fd);font-size:64px;line-height:1;letter-spacing:-.03em;font-weight:${d.displayWeight}}
.intro .tagl{font-size:15px;color:var(--sub);margin-bottom:14px}
.intro p{font-size:18px;line-height:1.5;color:var(--sub);max-width:56ch}
.intro p b{color:var(--ink);font-weight:600}
.cap{font-size:13px;color:var(--sub);margin:10px 2px 0}
.h{font-family:var(--fd);font-weight:${d.displayWeight};font-size:28px;letter-spacing:-.02em;margin:64px 0 20px}
.h small{font-family:var(--ft);font-size:14px;font-weight:400;color:var(--sub);letter-spacing:0;margin-left:12px}
.logos{display:grid;grid-template-columns:1fr 1fr;gap:20px}
.lock{height:250px;border-radius:20px;display:flex;align-items:center;justify-content:center;gap:22px;background:var(--bg);color:var(--fg);border:1px solid var(--line)}
.lock svg.mark{width:104px;height:104px}
.wm{font-family:var(--fd);font-weight:${d.wmWeight};letter-spacing:${d.wmTrack};line-height:1}
.lock .wm{font-size:${d.wmSize}px}
.marks{display:grid;grid-template-columns:repeat(6,1fr);gap:20px;margin-top:20px}
.marks>div{height:150px;border-radius:20px;display:flex;align-items:center;justify-content:center;border:1px solid var(--line)}
.marks svg{width:76px;height:76px}
.icons{display:flex;align-items:flex-end;gap:36px;padding:36px;border-radius:20px;border:1px solid var(--line);background:var(--iconbed)}
.icons figure{display:flex;flex-direction:column;align-items:center;gap:10px;font-size:13px;color:var(--iconcap)}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:20px}
.sw{display:grid;grid-template-columns:repeat(8,1fr);gap:10px}
.sw div{font-size:12px;line-height:1.35;color:var(--sub)}
.sw i{display:block;height:72px;border-radius:12px;border:1px solid var(--line);margin-bottom:8px}
.sw b{display:block;color:var(--ink);font-weight:600}
.sw code{font-family:var(--fm);font-size:11.5px}
.type{border:1px solid var(--line);border-radius:20px;padding:32px;background:var(--bg);color:var(--fg)}
.type .big{font-family:var(--fd);font-weight:${d.displayWeight};font-size:56px;line-height:1.02;letter-spacing:${d.askTrack}}
.type .mid{font-size:19px;line-height:1.5;margin-top:16px;color:var(--muted);max-width:52ch}
.type .meta{font-size:13px;margin-top:18px;color:var(--faint)}
.type .mono{font-family:var(--fm)}

/* phones */
.phones{display:flex;gap:40px;padding:10px}
.phone{width:390px;height:844px;flex:none;border-radius:46px;background:var(--bg);color:var(--fg);position:relative;overflow:hidden;box-shadow:0 0 0 10px #0c0c0d,0 0 0 11px #3a3a3d,0 40px 70px -30px rgba(0,0,0,.45);font-size:15px;line-height:1.4;display:flex;flex-direction:column}
.status{height:50px;flex:none;display:flex;align-items:center;justify-content:space-between;padding:6px 30px 0;font-family:var(--ft);font-weight:600;font-size:15px}
.status .isl{position:absolute;left:50%;top:11px;width:112px;height:32px;margin-left:-56px;border-radius:20px;background:#000}
.status .sig{display:flex;gap:5px;align-items:center}
.status .sig i{display:block;width:17px;height:11px;border-radius:2px;background:currentColor;opacity:.9}
.status .sig i+i{width:24px;border-radius:3.5px}
.top{height:48px;flex:none;display:flex;align-items:center;justify-content:space-between;padding:0 20px}
.brand{display:flex;align-items:center;gap:8px}
.brand svg.mark{width:26px;height:26px}
.brand .wm{font-size:${d.wmSmall}px}
.top-r{display:flex;align-items:center;gap:6px}
.ib{width:36px;height:36px;border-radius:50%;display:grid;place-items:center;color:var(--muted)}
.avatar{width:30px;height:30px;border-radius:50%;background:var(--raised);display:grid;place-items:center;font-weight:600;font-size:13px;color:var(--fg)}
.body{flex:1;min-height:0;padding:8px 20px 0;overflow:hidden}
.greet{font-family:var(--fd);font-weight:${d.displayWeight};font-size:${d.greetSize}px;line-height:1.05;letter-spacing:${d.askTrack};margin-top:10px}
.sline{font-size:16px;color:var(--muted);margin-top:8px}
.sline b{font-weight:500;color:var(--alert)}
.sec{font-size:13px;font-weight:500;color:var(--muted);margin:22px 0 10px;display:flex;justify-content:space-between;align-items:baseline}
.sec span{color:var(--faint);font-weight:400}
.hero{display:block;border-radius:var(--rl);background:var(--soft);color:var(--on-soft);padding:16px 16px 14px;position:relative;overflow:hidden}
.hero .hrow{display:flex;align-items:center;gap:12px}
.hero .tile{width:40px;height:40px;border-radius:calc(var(--r) - 2px);background:var(--primary);color:var(--on-primary);display:grid;place-items:center}
.hero h3{font-size:17px;font-weight:600;letter-spacing:-.01em}
.hero p{font-size:13.5px;opacity:.8}
.hero .peek{margin-top:14px;background:var(--bg);color:var(--fg);border-radius:var(--r);padding:11px 12px;display:flex;gap:10px;align-items:center;font-size:14px}
.hero .peek span{flex:1;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.hero .peek em{font-style:normal;font-size:12.5px;color:var(--muted);font-variant-numeric:tabular-nums}
.duo{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:10px}
.door{border-radius:var(--rl);background:var(--surface);border:1px solid var(--border);padding:14px;display:flex;flex-direction:column;gap:14px;min-height:104px}
.door .ic{color:var(--brand)}
.door h3{font-size:15.5px;font-weight:600;letter-spacing:-.01em}
.door p{font-size:13px;color:var(--muted)}
.rows{list-style:none;padding:0;border-radius:var(--rl);background:var(--surface);border:1px solid var(--border)}
.rows li{display:flex;align-items:center;gap:12px;padding:11px 12px 11px 12px}
.rows li+li{border-top:1px solid var(--border)}
.ptile{width:34px;height:34px;flex:none;border-radius:calc(var(--r) - 4px);display:grid;place-items:center;font-family:var(--fd);font-weight:700;font-size:16px;background:var(--p1);color:var(--p1f)}
.ptile.p2{background:var(--p2);color:var(--p2f)}.ptile.p3{background:var(--p3);color:var(--p3f)}
.ptile.sm{width:22px;height:22px;font-size:12px;border-radius:6px}
.rows .t{flex:1;min-width:0}
.rows .t b{display:block;font-weight:600;font-size:15.5px}
.rows .t span{display:block;font-size:13px;color:var(--muted)}
.pips{display:flex;gap:3px}
.pips i{width:6px;height:6px;border-radius:50%;background:var(--border)}
.pips i.on{background:var(--brand)}
.rows .chev{color:var(--faint)}
.chips{display:flex;gap:8px;flex-wrap:nowrap;margin-right:-20px;overflow:hidden}
.chip{display:inline-flex;align-items:center;gap:6px;height:36px;padding:0 13px;border-radius:99px;border:1px solid var(--border);background:var(--surface);font-size:14px;font-weight:500;white-space:nowrap;flex:none}
.chip .ico{color:var(--muted)}
.chip.on{background:var(--fg);color:var(--bg);border-color:var(--fg)}
.chip.on .ico{color:inherit}
.tabs{position:absolute;left:0;right:0;bottom:0;height:84px;padding:8px 14px 26px;display:flex;justify-content:space-around;background:var(--bg);border-top:1px solid var(--border)}
.tab{position:relative;flex:1;display:flex;flex-direction:column;align-items:center;gap:3px;font-size:11px;font-weight:500;color:var(--faint)}
.tab.on{color:var(--brand)}
.tab .dot{position:absolute;top:-2px;left:50%;margin-left:5px;width:7px;height:7px;border-radius:50%;background:var(--alert);box-shadow:0 0 0 2px var(--bg)}
.homebar{position:absolute;left:50%;bottom:8px;width:134px;height:5px;margin-left:-67px;border-radius:3px;background:var(--fg);opacity:.9}

/* focus */
.fbar{height:48px;flex:none;display:flex;align-items:center;gap:6px;padding:0 10px}
.fbar .ft{font-size:15px;font-weight:600;flex:1}
.fbar .pips{margin-right:6px}
.fbar .pips i{width:16px;height:4px;border-radius:2px}
.stack{position:relative;margin-top:6px}
.stack::before,.stack::after{content:"";position:absolute;left:14px;right:14px;top:-7px;height:30px;border-radius:var(--rl);background:var(--surface);border:1px solid var(--border);opacity:.7}
.stack::before{left:28px;right:28px;top:-13px;opacity:.4}
.qcard{position:relative;z-index:1;border-radius:var(--rl);background:var(--surface);border:1px solid var(--border);padding:18px 16px 14px}
.meta{display:flex;align-items:center;gap:8px;font-size:13px;color:var(--muted);flex-wrap:wrap}
.meta b{color:var(--fg);font-weight:600}
.meta .k{display:inline-flex;align-items:center;gap:4px}
.meta .sep{width:3px;height:3px;border-radius:50%;background:var(--faint)}
.ask{font-family:var(--fd);font-weight:${d.askWeight};font-size:${d.askSize}px;line-height:1.1;letter-spacing:${d.askTrack};margin-top:14px;text-wrap:balance}
.why{font-size:15px;line-height:1.5;color:var(--muted);margin-top:10px}
.ctx{display:flex;align-items:center;gap:6px;margin-top:12px;font-size:13px}
.ctx .cl{display:inline-flex;align-items:center;gap:3px;font-weight:500;color:var(--fg);margin-right:auto}
.lnk{display:inline-flex;align-items:center;gap:4px;height:26px;padding:0 8px;border-radius:7px;background:var(--raised);color:var(--muted);font-weight:500;font-size:12.5px}
.choices{display:flex;flex-direction:column;gap:8px;margin-top:16px}
.ch{display:flex;align-items:center;gap:10px;min-height:50px;padding:0 12px 0 14px;border-radius:var(--r);border:1px solid var(--border);background:var(--bg);font-size:15px;font-weight:500;width:100%}
.ch .key{display:none}
.ch .ct{flex:1}
.ch .radio{width:20px;height:20px;border-radius:50%;border:1.5px solid var(--faint);flex:none}
.ch.pick{border-color:var(--brand);box-shadow:inset 0 0 0 1px var(--brand)}
.ch.pick .radio{border-color:var(--brand);background:radial-gradient(circle,var(--brand) 0 5px,transparent 5.6px)}
.tag{display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 8px 0 6px;border-radius:99px;background:var(--pick-bg);color:var(--pick-fg);font-size:12px;font-weight:600;white-space:nowrap}
.deflt{display:flex;align-items:center;gap:7px;margin-top:14px;font-size:13px;color:var(--muted)}
.deflt b{font-weight:600;color:var(--fg)}
.deflt .bar{flex:1;height:3px;border-radius:2px;background:var(--border);overflow:hidden;min-width:30px}
.deflt .bar i{display:block;height:100%;width:22%;background:var(--muted);border-radius:2px}
.dock{flex:none;padding:10px 20px 30px;display:flex;flex-direction:column;gap:10px}
.cta{height:54px;border-radius:${d.ctaRadius};background:var(--primary);color:var(--on-primary);display:flex;align-items:center;justify-content:center;gap:8px;font-size:16px;font-weight:600;letter-spacing:-.005em}
.composer{height:50px;border-radius:${d.ctaRadius};border:1px solid var(--border);background:var(--surface);display:flex;align-items:center;padding:0 6px 0 16px;color:var(--faint);font-size:15px}
.composer span:first-child{flex:1}
.mic{width:38px;height:38px;border-radius:50%;background:var(--raised);color:var(--fg);display:grid;place-items:center}
.acts{display:flex;justify-content:space-between;font-size:13.5px;font-weight:500;color:var(--muted);padding:2px 4px 0}
.acts span{display:inline-flex;align-items:center;gap:5px}

/* browse */
.btitle{display:flex;align-items:center;justify-content:space-between;margin-top:6px}
.btitle h1{font-family:var(--fd);font-weight:${d.displayWeight};font-size:${d.greetSize - 2}px;letter-spacing:${d.askTrack};line-height:1.1}
.searchf{height:42px;border-radius:var(--r);background:var(--raised);display:flex;align-items:center;gap:8px;padding:0 12px;color:var(--faint);font-size:15px;margin-top:14px}
.seg{display:grid;grid-template-columns:repeat(3,1fr);padding:3px;border-radius:var(--r);background:var(--raised);margin-top:10px;font-size:13.5px;font-weight:500;color:var(--muted)}
.seg span{height:32px;display:grid;place-items:center;border-radius:calc(var(--r) - 3px)}
.seg .on{background:var(--bg);color:var(--fg);box-shadow:0 1px 2px rgba(0,0,0,.12)}
.fl{display:flex;gap:8px;margin-top:10px}
.fl .chip{height:32px;font-size:13px;padding:0 10px}
.grp{font-size:12.5px;font-weight:600;color:var(--muted);margin:18px 0 4px;display:flex;align-items:center;gap:6px}
.grp.al{color:var(--alert)}
.crow{display:flex;gap:12px;padding:11px 0;border-bottom:1px solid var(--border)}
.crow .kt{width:32px;height:32px;flex:none;border-radius:calc(var(--r) - 4px);background:var(--raised);color:var(--muted);display:grid;place-items:center;margin-top:1px}
.crow.al .kt{background:var(--alert-soft);color:var(--alert)}
.crow .t{flex:1;min-width:0}
.crow .t b{display:block;font-weight:600;font-size:15px;line-height:1.3;letter-spacing:-.005em}
.crow .t span{display:flex;gap:6px;align-items:center;font-size:12.5px;color:var(--muted);margin-top:3px}
.crow .t span i{width:3px;height:3px;border-radius:50%;background:var(--faint)}
.crow .r{font-size:12.5px;color:var(--faint);font-variant-numeric:tabular-nums;white-space:nowrap;padding-top:2px;text-align:right}
.crow .ans{display:inline-flex;align-items:center;gap:4px;color:var(--brand);font-weight:500}
.crow.done .t b{color:var(--muted);font-weight:500}

/* social */
.mini{color:var(--fg)}.mini .cta{width:100%}
.social{width:1200px;height:630px;position:relative;overflow:hidden;border-radius:0;margin:0 25px}
.index a{color:inherit}
${d.css}
`

// ---------- screens ----------
const statusBar = `<div class="status"><span>9:41</span><i class="isl"></i><span class="sig"><i></i><i></i></span></div>`
const tabs = (on) => {
  const t = [["home", "Home"], ["focus", "Focus"], ["list", "Browse"], ["chat", "Feedback"], ["folder", "Projects"]]
  return `<nav class="tabs">${t.map(([i, l]) => `<span class="tab${l === on ? " on" : ""}">${ico(i, 23)}${l === "Feedback" ? '<i class="dot"></i>' : ""}<span>${l}</span></span>`).join("")}</nav><i class="homebar"></i>`
}
const pips = (n, of) => `<span class="pips">${Array.from({ length: of }, (_, i) => `<i${i < n ? ' class="on"' : ""}></i>`).join("")}</span>`

const home = (d, mode) => `
<div class="phone theme-${mode} s-home">
  ${statusBar}
  <header class="top"><span class="brand">${d.mark(mode)}<span class="wm">norte</span></span><span class="top-r"><span class="ib">${ico("search", 21)}</span><span class="avatar">M</span></span></header>
  <div class="body">
    <h1 class="greet">Good evening</h1>
    <p class="sline">A few waiting. <b>One is holding work up.</b></p>
    <div class="sec">What do you feel like?</div>
    <div class="hero">
      <div class="hrow"><span class="tile">${d.heroIcon ?? ico("bolt", 22)}</span><div><h3>Unblock something</h3><p>Work is stopped until you answer</p></div></div>
      <div class="peek"><i class="ptile sm">n</i><span>When do we put Norte on Cloudflare?</span><em>2 h</em></div>
    </div>
    <div class="duo">
      <div class="door"><span class="ic">${ico("tap", 24)}</span><div><h3>Something quick</h3><p>Taps, seconds each</p></div></div>
      <div class="door"><span class="ic">${ico("shuffle", 24)}</span><div><h3>Surprise me</h3><p>One card, any kind</p></div></div>
    </div>
    <div class="sec">Or by the kind of thinking</div>
    <div class="chips"><span class="chip">${ico("direction", 16)}Direction</span><span class="chip">${ico("design", 16)}Design &amp; UI</span><span class="chip">${ico("architecture", 16)}Architecture</span><span class="chip">${ico("code", 16)}Code</span></div>
    <div class="sec">Projects <span>active first</span></div>
    <ul class="rows">
      <li><i class="ptile">n</i><div class="t"><b>norte</b><span>A few waiting · 12 min ago</span></div>${pips(4, 5)}<span class="chev">${ico("right", 18)}</span></li>
      <li><i class="ptile p2">c</i><div class="t"><b>cancha</b><span>A couple waiting · 3 h ago</span></div>${pips(2, 5)}<span class="chev">${ico("right", 18)}</span></li>
      <li><i class="ptile p3">p</i><div class="t"><b>personal-skills</b><span>One waiting · yesterday</span></div>${pips(1, 5)}<span class="chev">${ico("right", 18)}</span></li>
    </ul>
  </div>
  ${tabs("Home")}
</div>`

const focus = (d, mode) => `
<div class="phone theme-${mode} s-focus">
  ${statusBar}
  <header class="fbar"><span class="ib">${ico("left", 22)}</span><span class="ft">Something quick</span>${pips(2, 4)}<span class="ib">${ico("more", 22)}</span></header>
  <div class="body">
    <div class="stack"><article class="qcard">
      <div class="meta"><i class="ptile sm">n</i><b>norte</b><i class="sep"></i><span class="k">${ico("design", 14)}Design &amp; UI</span><i class="sep"></i><span>A tap</span></div>
      <h2 class="ask">How should a deferred card come back?</h2>
      <p class="why">“Not now” hides a card until a time you pick. It could also come back when you next open that project.</p>
      <div class="ctx"><span class="cl">${ico("down", 16)}More context</span><span class="lnk">${ico("pr", 13)}PR #31</span><span class="lnk">${ico("link", 13)}Thread</span></div>
      <div class="choices">
        <button class="ch pick"><span class="key">A</span><span class="radio"></span><span class="ct">At the time I pick</span><span class="tag">${spark(13)}agent’s pick</span></button>
        <button class="ch"><span class="key">B</span><span class="radio"></span><span class="ct">When I open that project</span></button>
        <button class="ch"><span class="key">C</span><span class="radio"></span><span class="ct">Both</span></button>
      </div>
      <div class="deflt">${ico("clock", 15)}<span>Goes with <b>the agent’s pick</b> in 23 h</span><span class="bar"><i></i></span></div>
    </article></div>
  </div>
  <div class="dock">
    <button class="cta">${ico("check", 20, 2.2)}Go with yours: At the time I pick</button>
    <div class="composer"><span>Or say it in your own words</span><span class="mic">${ico("mic", 20)}</span></div>
    <div class="acts"><span>${ico("clock", 16)}Not now</span><span>${ico("chat", 16)}Ask for more</span><span>${ico("x", 16)}Decline</span></div>
  </div>
  <i class="homebar"></i>
</div>`

const crow = (kind, ask, meta, right, cls = "") =>
  `<div class="crow ${cls}"><span class="kt">${ico(kind, 17)}</span><div class="t"><b>${ask}</b><span>${meta.map((m) => `<em style="font-style:normal">${m}</em>`).join("<i></i>")}</span></div><div class="r">${right}</div></div>`

const browse = (d, mode) => `
<div class="phone theme-${mode} s-browse">
  ${statusBar}
  <div class="body">
    <div class="btitle"><h1>Everything</h1><span class="ib">${ico("sliders", 21)}</span></div>
    <div class="searchf">${ico("search", 18)}Search cards</div>
    <div class="seg"><span class="on">Waiting</span><span>Answered</span><span>All</span></div>
    <div class="fl"><span class="chip on">norte ${ico("x", 13, 2.2)}</span><span class="chip">Kind ${ico("down", 14)}</span><span class="chip">Effort ${ico("down", 14)}</span><span class="chip">Type ${ico("down", 14)}</span></div>
    <div class="grp al">${ico("hold", 14, 2)}Holding work up</div>
    ${crow("practical", "When do we put Norte on Cloudflare?", ["Practical", "A minute"], "2 h", "al")}
    <div class="grp">Waiting</div>
    ${crow("design", "How should a deferred card come back?", ["Design &amp; UI", "A tap"], "23 h left")}
    ${crow("direction", "What should the app open on?", ["Direction", "A tap"], "2 d left")}
    ${crow("architecture", "Can agents add items to feedback threads, or only you?", ["Architecture", "A minute"], "3 d left")}
    ${crow("ideas", "A follow-up agent in the cloud that digs into GitHub?", ["Ideas", "Real thinking"], "No rush")}
    <div class="grp">Answered today</div>
    ${crow("review", "PR #12 is green and ready. Merge?", [`<span class="ans">${ico("check", 13, 2.4)}Approve</span>`, "picked up 40 min ago"], "", "done")}
    ${crow("code", "Transcription through OpenRouter: OK?", [`<span class="ans">${ico("check", 13, 2.4)}Approve</span>`, "picked up 1 h ago"], "", "done")}
  </div>
  ${tabs("Browse")}
</div>`

// ---------- board pieces ----------
const swatches = (d, mode) => {
  const t = d[mode]
  const names = [["bg", "Background"], ["surface", "Surface"], ["raised", "Raised"], ["border", "Border"], ["fg", "Text"], ["muted", "Muted text"], ["primary", "Primary"], ["soft", "Soft"], ["pick-bg", "Agent’s pick"], ["alert", "Holding up"], ["p1", "Project 1"], ["p2", "Project 2"], ["p3", "Project 3"]]
  return `<div class="sw">${names.slice(0, 8).map(([k, n]) => `<div><i style="background:${t[k]}"></i><b>${n}</b><code>${t[k]}</code></div>`).join("")}</div>
  <div class="sw" style="margin-top:14px">${names.slice(8).map(([k, n]) => `<div><i style="background:${t[k]}"></i><b>${n}</b><code>${t[k]}</code></div>`).join("")}${(d.extraSwatches ?? []).map(([n, c]) => `<div><i style="background:${c}"></i><b>${n}</b><code>${c}</code></div>`).join("")}</div>`
}

const page = (d) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Norte brand round 2: ${d.letter}. ${d.name}</title>
<style>${baseCss(d)}</style></head>
<body><div class="wrap">
  <section class="intro" id="intro">
    <div><div class="tagl">Norte brand, round 2 · direction ${d.letter}</div><h1>${d.name}</h1></div>
    <p>${d.concept}</p>
  </section>

  <section id="board">
    <div class="logos">
      <div class="lock theme-light">${d.mark("light")}<span class="wm">norte</span></div>
      <div class="lock theme-dark">${d.mark("dark")}<span class="wm">norte</span></div>
    </div>
    <div class="marks">${d.markTiles()}</div>
    <p class="cap">${d.markNote}</p>

    <h2 class="h">App icon <small>512 shown at 192, then 64, 32 and 16 at real size</small></h2>
    <div class="icons">
      <figure><div style="width:192px;height:192px">${d.appIcon()}</div>512</figure>
      <figure><div style="width:64px;height:64px">${d.appIcon()}</div>64</figure>
      <figure><div style="width:32px;height:32px">${d.appIcon(true)}</div>32</figure>
      <figure><div style="width:16px;height:16px">${d.appIcon(true)}</div>16</figure>
      <figure style="margin-left:auto;align-items:flex-start;max-width:420px;font-size:14px;line-height:1.5">${d.iconNote}</figure>
    </div>

    <h2 class="h">Colour <small>light, then dark</small></h2>
    ${swatches(d, "light")}
    <div style="height:22px"></div>
    ${swatches(d, "dark")}

    <h2 class="h">Type <small>${d.typeNote}</small></h2>
    <div class="grid2">
      ${["light", "dark"].map((m) => `<div class="type theme-${m}"><div class="big">How should a deferred card come back?</div><div class="mid">“Not now” hides a card until a time you pick. It could also come back when you next open that project.</div><div class="meta"><span class="mono">${d.monoSample}</span></div></div>`).join("")}
    </div>
  </section>

  <h2 class="h">The app, light <small>home, focus, browse at 390 px</small></h2>
  <section class="phones" id="phones-light">${home(d, "light")}${focus(d, "light")}${browse(d, "light")}</section>
  <h2 class="h">The app, dark</h2>
  <section class="phones" id="phones-dark">${home(d, "dark")}${focus(d, "dark")}${browse(d, "dark")}</section>

  <h2 class="h">Social card <small>1200 × 630</small></h2>
  <section class="social" id="social">${d.social()}</section>
</div></body></html>`

for (const d of DIRS) writeFileSync(join(here, `${d.letter.toLowerCase()}-${d.slug}.html`), page(d))

writeFileSync(
  join(here, "index.html"),
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Norte brand round 2</title>
<style>body{font:17px/1.5 system-ui,sans-serif;max-width:720px;margin:64px auto;padding:0 20px;color:#16181c}a{color:inherit}li{margin:14px 0}h1{font-size:32px}</style></head><body class="index">
<h1>Norte brand, round 2</h1><p>Four fresh directions. Each page shows the logo, colour, type, the app in light and dark, app icons and a social card.</p>
<ul>${DIRS.map((d) => `<li><a href="${d.letter.toLowerCase()}-${d.slug}.html"><b>${d.letter}. ${d.name}</b></a><br>${d.short}</li>`).join("")}</ul></body></html>`,
)
console.log("built", DIRS.map((d) => d.slug).join(", "))
