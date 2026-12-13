// The four round-2 directions: tokens, marks, icons, per-direction CSS and social cards.
import { ico, spark } from "./icons.mjs"

let uid = 0
const id = () => `u${uid++}`

// A real card from the app, reused inside the social cards.
const miniCard = (theme, extra = "") => `
<div class="theme-${theme} mini ${extra}"><article class="qcard">
  <div class="meta"><i class="ptile sm">n</i><b>norte</b><i class="sep"></i><span class="k">${ico("design", 14)}Design &amp; UI</span><i class="sep"></i><span>A tap</span></div>
  <h2 class="ask">How should a deferred card come back?</h2>
  <div class="choices">
    <button class="ch pick"><span class="key">A</span><span class="radio"></span><span class="ct">At the time I pick</span><span class="tag">${spark(13)}agent’s pick</span></button>
    <button class="ch"><span class="key">B</span><span class="radio"></span><span class="ct">When I open that project</span></button>
  </div>
  <button class="cta" style="margin-top:12px">${ico("check", 20, 2.2)}Go with yours</button>
</article></div>`

// ---------- A. Aurora ----------
const LV = "M50 3Q67 62 50 97Q33 62 50 3Z"
const LH = "M10 62Q50 45 90 62Q50 79 10 62Z"
const lens = (v, h, x, cls = "mark") => {
  return `<svg class="${cls}" viewBox="0 0 100 100"><path d="${LV}" fill="${v}"/><path d="${LH}" fill="${h}"/><path d="M50 46Q52 59.5 62 62Q52 64.5 50 76Q48 64.5 38 62Q48 59.5 50 46Z" fill="${x}"/></svg>`
}
const aurora = {
  letter: "A", slug: "aurora", name: "Aurora",
  short: "North as the northern lights. Two beams of light cross; the tall one points north. Teal and green on deep ink.",
  concept: "<b>North as the northern lights.</b> The mark is two beams of light crossing: the tall one points north, and where they meet it glows. Deep teal ink, aurora green, a little rose for what is holding work up. The app is calm and dark-first, with a floating tab bar.",
  fonts: [{ family: "Funnel Display", file: "funnel-display" }, { family: "Funnel Sans", file: "funnel-sans" }],
  display: '"Funnel Display",system-ui,sans-serif', text: '"Funnel Sans",system-ui,sans-serif', mono: 'ui-monospace,"SF Mono",Menlo,monospace',
  displayWeight: 600, askWeight: 600, wmWeight: 700, wmTrack: "-.04em", wmSize: 104, wmSmall: 22, askSize: 28, greetSize: 32, askTrack: "-.025em",
  radius: 14, radiusLg: 20, ctaRadius: "99px",
  page: "#E6EDEA", pageInk: "#0B1B18", pageSub: "#4F6A63", pageLine: "#CBD8D3",
  light: { bg: "#F2F6F4", surface: "#FFFFFF", raised: "#E6EEEA", fg: "#0B1B18", muted: "#4F6A63", faint: "#7E948E", border: "#D9E4E0", primary: "#0A6B5B", "on-primary": "#FFFFFF", brand: "#0A7D69", soft: "#D5F2E6", "on-soft": "#064A3F", "pick-bg": "#D5F2E6", "pick-fg": "#064A3F", alert: "#C2255C", "alert-soft": "#FCE4EC", p1: "#0A6B5B", p1f: "#FFFFFF", p2: "#BFE9F0", p2f: "#0B4A56", p3: "#F9D5E1", p3f: "#8A1C45", iconbed: "#DCE7E3", iconcap: "#4F6A63" },
  dark: { bg: "#091412", surface: "#10201D", raised: "#182D29", fg: "#E7F3EF", muted: "#93ABA4", faint: "#6B827C", border: "#1F3632", primary: "#3DE0A8", "on-primary": "#04241B", brand: "#3DE0A8", soft: "#12382F", "on-soft": "#A9F5DA", "pick-bg": "#12382F", "pick-fg": "#A9F5DA", alert: "#FF7AA2", "alert-soft": "#3A1524", p1: "#3DE0A8", p1f: "#04241B", p2: "#123F49", p2f: "#9BE4F2", p3: "#45192B", p3f: "#FFB3CB", iconbed: "#DCE7E3", iconcap: "#4F6A63" },
  mark: (m) => (m === "dark" ? lens("#3DE0A8", "#17A38F", "#F0FFF9") : lens("#0A6B5B", "#19C690", "#E3FAF1")),
  markTiles: () => `
    <div style="background:#F2F6F4">${lens("#0A6B5B", "#19C690", "#E3FAF1")}</div>
    <div style="background:#091412">${lens("#3DE0A8", "#17A38F", "#F0FFF9")}</div>
    <div style="background:#0A6B5B">${lens("#FFFFFF", "#8EF0CE", "#0A6B5B")}</div>
    <div style="background:#3DE0A8">${lens("#04241B", "#0A6B5B", "#3DE0A8")}</div>
    <div style="background:#FFFFFF">${lens("#0B1B18", "#0B1B18", "#FFFFFF")}</div>
    <div style="background:#0B1B18">${lens("#FFFFFF", "#FFFFFF", "#0B1B18")}</div>`,
  markNote: "Mark on light, on dark, on the two brand colours, and in one colour. The crossing stays visible in every version.",
  appIcon: (small) => {
    const g = id()
    return `<svg viewBox="0 0 512 512" width="100%" height="100%"><defs><radialGradient id="${g}" cx="50%" cy="62%" r="60%"><stop offset="0" stop-color="#14594B"/><stop offset="1" stop-color="#081614"/></radialGradient></defs><rect width="512" height="512" rx="116" fill="url(#${g})"/><g transform="translate(${small ? 36 : 66} ${small ? 30 : 60}) scale(${small ? 4.4 : 3.8})"><path d="${small ? "M50 3Q74 62 50 97Q26 62 50 3Z" : LV}" fill="#3DE0A8"/><path d="${small ? "M8 62Q50 40 92 62Q50 84 8 62Z" : LH}" fill="#17A38F"/><path d="M50 ${small ? 40 : 46}Q52 59.5 ${small ? 66 : 62} 62Q52 64.5 50 ${small ? 80 : 76}Q48 64.5 ${small ? 34 : 38} 62Q48 59.5 50 ${small ? 40 : 46}Z" fill="#F0FFF9"/></g></svg>`
  },
  iconNote: "The only gradient in the system is the soft glow behind the icon. At 32 and 16 the beams get thicker so the cross still reads.",
  typeNote: "Funnel Display for questions and the wordmark, Funnel Sans for everything else. Both OFL.",
  monoSample: "Funnel Display 600 · Funnel Sans 400, 500, 600",
  css: `
.tabs{left:14px;right:14px;bottom:24px;height:60px;padding:0 7px;border-radius:30px;border:1px solid var(--border);background:var(--surface);align-items:center;gap:2px;box-shadow:0 14px 30px -14px rgba(0,0,0,.4)}
.tab{flex:0 0 46px;flex-direction:row;gap:7px;justify-content:center;height:46px;border-radius:23px}
.tab span{display:none}
.tab.on{flex:1;background:var(--soft);color:var(--on-soft)}
.tab.on span{display:inline;font-size:14px;font-weight:600}
.s-home .body,.s-browse .body{padding-bottom:90px}
.ch.pick{background:var(--pick-bg);border-color:transparent;box-shadow:none;color:var(--pick-fg)}
.ch.pick .tag{background:var(--bg);color:var(--fg)}
.theme-dark .hero .peek{background:var(--bg)}
/* social */
.sa{position:absolute;inset:0;background:#06110F;color:#E7F3EF;font-family:var(--ft)}
.sa>i{position:absolute;display:block}
.sa-r1{width:1100px;height:420px;left:240px;top:-190px;border-radius:50%;background:linear-gradient(100deg,transparent 5%,#19C690 35%,#3DE0C8 60%,transparent 92%);filter:blur(70px);opacity:.7;transform:rotate(-9deg)}
.sa-r2{width:760px;height:300px;left:520px;top:40px;border-radius:50%;background:linear-gradient(90deg,transparent,#0FA3B1 40%,#7CF5B5 70%,transparent);filter:blur(60px);opacity:.55;transform:rotate(-16deg)}
.sa-r3{width:420px;height:200px;left:860px;top:-60px;border-radius:50%;background:#FF5C93;filter:blur(80px);opacity:.32}
.sa-cur{inset:0 0 150px 0;background:repeating-linear-gradient(94deg,rgba(255,255,255,0) 0 22px,rgba(190,255,230,.07) 22px 25px,rgba(255,255,255,0) 25px 61px,rgba(190,255,230,.05) 61px 66px);-webkit-mask-image:linear-gradient(180deg,#000 0,transparent 78%),linear-gradient(90deg,transparent 22%,#000 60%);-webkit-mask-composite:source-in;mask-composite:intersect}
.sa-stars{inset:0;background:radial-gradient(1.6px 1.6px at 90px 70px,#fff 99%,transparent),radial-gradient(1.2px 1.2px at 300px 150px,#cfe 99%,transparent),radial-gradient(1.4px 1.4px at 520px 60px,#fff 99%,transparent),radial-gradient(1px 1px at 640px 210px,#fff 99%,transparent),radial-gradient(1.6px 1.6px at 1130px 240px,#fff 99%,transparent),radial-gradient(1.2px 1.2px at 420px 300px,#bfe 99%,transparent),radial-gradient(1.2px 1.2px at 180px 250px,#fff 99%,transparent),radial-gradient(1px 1px at 1010px 330px,#fff 99%,transparent);opacity:.75}
.sa-hill{position:absolute;left:0;right:0;bottom:0;width:1200px;height:170px}
.sa-beam{left:939px;top:150px;width:2px;height:330px;background:linear-gradient(180deg,#F0FFF9,rgba(61,224,168,0));opacity:.6}
.sa-star{position:absolute;left:810px;top:10px;width:260px;height:260px;filter:drop-shadow(0 0 34px rgba(61,224,168,.75))}
.sa-star svg{width:100%;height:100%}
.sa-l{position:absolute;left:64px;top:56px;width:680px}
.sa-brand{display:flex;align-items:center;gap:12px}
.sa-brand svg{width:44px;height:44px}
.sa-brand .wm{font-size:38px;color:#fff}
.sa-l h2{font-family:var(--fd);font-weight:600;font-size:68px;line-height:1;letter-spacing:-.035em;margin-top:118px;color:#fff;white-space:nowrap}
.sa-l p{font-size:25px;line-height:1.35;color:#A9C7BE;margin-top:26px;max-width:22em}
.sa .mini{position:absolute;left:748px;top:262px;width:386px;transform:rotate(-3deg);border-radius:24px;box-shadow:0 30px 60px -20px rgba(0,0,0,.7)}
.sa .mini .qcard{border-radius:24px;border-color:#28463F}
.sa-pill{position:absolute;left:64px;bottom:44px;display:flex;align-items:center;gap:10px;height:44px;padding:0 18px 0 14px;border-radius:22px;background:#10201D;border:1px solid #28463F;font-size:17px;color:#CFE5DD}
.sa-pill .ico{color:#3DE0A8}
`,
  social: () => `<div class="sa"><i class="sa-r1"></i><i class="sa-r2"></i><i class="sa-r3"></i><i class="sa-cur"></i><i class="sa-stars"></i>
    <svg class="sa-hill" viewBox="0 0 1200 170" preserveAspectRatio="none"><path d="M0 170V112Q160 64 330 98T650 84T940 104T1200 66V170Z" fill="#030B09"/><path d="M0 170V140Q200 104 420 128T820 120T1200 112V170Z" fill="#020706"/></svg>
    <i class="sa-beam"></i><div class="sa-star">${lens("#3DE0A8", "#17A38F", "#F0FFF9", "")}</div>
    <div class="sa-l"><div class="sa-brand">${lens("#3DE0A8", "#17A38F", "#F0FFF9", "")}<span class="wm">norte</span></div>
      <h2>Agents get lost.<br>This is the direction.</h2><p>Their questions wait for you. Answer in seconds, by tap, typing or voice.</p></div>
    ${miniCard("dark")}
    <div class="sa-pill">${ico("check", 20, 2.2)}Sent. It reaches the agent at its next check-in.</div></div>`,
}

// ---------- B. Wayfinding ----------
const ARROW = "M34 82V38L20 52 12 44 40 16 68 44 60 52 46 38V82Z"
const SPK = "M73 42Q75 66 91 69Q75 72 73 89Q71 72 55 69Q71 66 73 42Z"
const sign = (tile, ink, cls = "mark") => `<svg class="${cls}" viewBox="0 0 100 100">${tile ? `<rect x="2" y="2" width="96" height="96" rx="22" fill="${tile}"/>` : ""}<path d="${ARROW}" fill="${ink}"/><path d="${SPK}" fill="${ink}"/></svg>`
const Y = "#FFD21F", K = "#151515"
const wayfinding = {
  letter: "B", slug: "wayfinding", name: "Wayfinding",
  short: "An airport sign for your agents. A bold arrow with the AI sparkle beside it, on signal yellow and ink.",
  concept: "<b>An airport sign for your agents.</b> When you are lost you look for the yellow sign. The mark is a sign tile: a bold arrow pointing up with the AI sparkle beside it. Signal yellow, ink and plain greys; Overpass, a typeface drawn from road signs. The app is dense and crisp, with square corners and A, B, C keys on the choices.",
  fonts: [{ family: "Overpass", file: "overpass" }, { family: "Overpass Mono", file: "overpass-mono" }],
  display: '"Overpass",system-ui,sans-serif', text: '"Overpass",system-ui,sans-serif', mono: '"Overpass Mono",ui-monospace,monospace',
  displayWeight: 800, askWeight: 800, wmWeight: 900, wmTrack: "-.035em", wmSize: 100, wmSmall: 22, askSize: 27, greetSize: 31, askTrack: "-.02em",
  radius: 8, radiusLg: 10, ctaRadius: "8px",
  page: "#E7E7E2", pageInk: K, pageSub: "#5C5C56", pageLine: "#CFCFC8",
  light: { bg: "#F3F3F0", surface: "#FFFFFF", raised: "#E8E8E3", fg: K, muted: "#5C5C56", faint: "#8A8A82", border: "#DADAD3", primary: K, "on-primary": Y, brand: K, soft: Y, "on-soft": K, "pick-bg": Y, "pick-fg": K, alert: "#C8320F", "alert-soft": "#FDE5DC", p1: K, p1f: Y, p2: "#D7E4FF", p2f: "#0F3D99", p3: "#DDEBD9", p3f: "#1F5A2B", iconbed: "#D9D9D3", iconcap: "#5C5C56" },
  dark: { bg: "#121211", surface: "#1B1B19", raised: "#272724", fg: "#F3F2EC", muted: "#A5A49B", faint: "#77766E", border: "#30302C", primary: Y, "on-primary": K, brand: Y, soft: Y, "on-soft": K, "pick-bg": Y, "pick-fg": K, alert: "#FF7A55", "alert-soft": "#3A1A10", p1: Y, p1f: K, p2: "#1A2C52", p2f: "#B5CCFF", p3: "#1F3323", p3f: "#B5E0BC", iconbed: "#D9D9D3", iconcap: "#5C5C56" },
  mark: () => sign(Y, K),
  markTiles: () => `
    <div style="background:#F3F3F0">${sign(Y, K)}</div>
    <div style="background:#121211">${sign(Y, K)}</div>
    <div style="background:${Y}">${sign("", K)}</div>
    <div style="background:${K}">${sign("", Y)}</div>
    <div style="background:#FFFFFF">${sign(K, "#FFFFFF")}</div>
    <div style="background:#FFFFFF">${sign("", K)}</div>`,
  markNote: "The sign tile is the same in light and dark. Without the tile, the arrow and sparkle work in ink or yellow.",
  heroIcon: ico("up", 24, 2.6),
  appIcon: () => `<svg viewBox="0 0 512 512" width="100%" height="100%"><rect width="512" height="512" rx="116" fill="${Y}"/><g transform="translate(46 46) scale(4.2)"><path d="${ARROW}" fill="${K}"/><path d="${SPK}" fill="${K}"/></g></svg>`,
  iconNote: "Yellow fills the whole icon, so it is easy to find on a busy home screen. The same drawing holds at 16.",
  typeNote: "Overpass for everything, Overpass Mono for times and codes. Both OFL.",
  monoSample: "Overpass 400, 600, 800 · Overpass Mono 500 · PR #31 · 23 h",
  css: `
.avatar,.ib,.mic,.lnk,.chip,.tag{border-radius:6px}
.ptile{border-radius:5px;font-family:var(--fm)}.ptile.sm{border-radius:4px}
.hero .tile{background:${K};color:${Y};width:44px;height:44px;border-radius:6px}
.hero .peek{background:${K};color:#F3F2EC;border-radius:6px}
.hero .peek em{color:#A5A49B}
.hero .peek .ptile{background:${Y};color:${K}}
.rows .t span,.crow .r,.deflt,.status{font-variant-numeric:tabular-nums}
.crow .kt{border-radius:5px}
.pips i{border-radius:1px}
.fbar .pips i{border-radius:0}
.ch .radio{display:none}
.ch .key{display:grid;place-items:center;width:26px;height:26px;border-radius:5px;background:var(--raised);font-family:var(--fm);font-size:13px;font-weight:700}
.ch.pick{border-color:var(--fg);box-shadow:inset 0 0 0 1px var(--fg)}
.ch.pick .key{background:${Y};color:${K}}
.sec,.grp{font-weight:700;color:var(--fg);font-size:13px}
.grp.al{color:var(--alert)}
.tab{position:relative}
.tab.on{color:var(--fg)}
.tab.on .ico{background:${Y};color:${K};border-radius:6px;padding:4px;box-sizing:content-box;margin:-4px 0 -4px}
.seg .on{box-shadow:none;background:var(--fg);color:var(--bg)}
.stack::before,.stack::after{display:none}
.qcard{box-shadow:5px 5px 0 var(--raised)}
/* social */
.sb{position:absolute;inset:0;background:${Y};color:${K};font-family:var(--ft)}
.sb-top{position:absolute;left:0;right:0;top:0;height:96px;background:${K};color:${Y};display:flex;align-items:center;padding:0 48px;gap:16px}
.sb-top svg{width:52px;height:52px}
.sb-top .wm{font-size:44px;color:#fff}
.sb-top .g{margin-left:auto;display:flex;align-items:center;gap:16px;font-family:var(--fm);font-size:22px;font-weight:500;color:#F3F2EC}
.sb-top .g b{display:grid;place-items:center;width:52px;height:52px;border-radius:8px;background:${Y};color:${K};font-family:var(--ft);font-weight:900;font-size:34px}
.sb-arrow{position:absolute;left:48px;top:140px;width:232px;height:232px;border-radius:26px;background:${K};display:grid;place-items:center}
.sb-arrow svg{width:150px;height:150px}
.sb h2{position:absolute;left:316px;top:136px;font-weight:900;font-size:84px;line-height:.95;letter-spacing:-.04em;width:700px}
.sb-big{position:absolute;right:-84px;top:104px;width:296px;height:296px}
.sb-rule{position:absolute;left:48px;right:48px;top:412px;height:6px;background:${K}}
.sb-rows{position:absolute;left:48px;right:48px;top:446px;display:grid;grid-template-columns:repeat(3,1fr);gap:28px}
.sb-row{display:flex;gap:16px;align-items:center}
.sb-row .t{width:76px;height:76px;flex:none;border-radius:12px;background:${K};color:${Y};display:grid;place-items:center}
.sb-row div b{display:block;font-size:30px;font-weight:800;letter-spacing:-.02em;line-height:1.05}
.sb-row div span{display:block;font-size:18px;font-weight:500;margin-top:4px;opacity:.78}
.sb-foot{position:absolute;left:0;right:0;bottom:0;height:62px;background:#fff;display:flex;align-items:center;gap:26px;padding:0 48px;font-size:20px;font-weight:600}
.sb-foot span{display:inline-flex;align-items:center;gap:8px}
.sb-foot .m{margin-left:auto;font-family:var(--fm);font-weight:500;font-size:18px;color:#5C5C56}
`,
  social: () => `<div class="sb">
    <div class="sb-top">${sign(Y, K, "")}<span class="wm">norte</span><span class="g">Answers, this way <b>N</b></span></div>
    <div class="sb-arrow"><svg viewBox="0 0 100 100"><path d="M41 92V36L22 55 10 43 50 3 90 43 78 55 59 36V92Z" fill="${Y}"/></svg></div>
    <h2>Agents get lost. This is the direction.</h2>
    <svg class="sb-big" viewBox="0 0 100 100"><path d="M50 0Q54 56 96 64Q54 70 50 100Q46 70 4 64Q46 56 50 0Z" fill="${K}"/></svg>
    <i class="sb-rule"></i>
    <div class="sb-rows">
      <div class="sb-row"><span class="t">${ico("up", 44, 2.4)}</span><div><b>Questions</b><span>Wait here until you answer</span></div></div>
      <div class="sb-row"><span class="t">${ico("upright", 44, 2.4)}</span><div><b>Answers</b><span>Go back to the work</span></div></div>
      <div class="sb-row"><span class="t">${ico("east", 44, 2.4)}</span><div><b>Defaults</b><span>Apply if you stay quiet</span></div></div>
    </div>
    <div class="sb-foot"><span>${ico("tap", 24, 2)}Tap</span><span>${ico("keyboard", 24, 2)}Type</span><span>${ico("mic", 24, 2)}Talk</span><span class="m">Your agents’ questions, answered from your phone</span></div>
  </div>`,
}

// ---------- C. Quarters ----------
const GAP = "M50 -6Q54 52 106 60Q54 64 50 106Q46 64 -6 60Q46 52 50 -6Z"
const quarters = (fill, cls = "mark", inset = 6, sw = 4.5) => {
  const m = id()
  const s = 100 - inset * 2
  return `<svg class="${cls}" viewBox="0 0 100 100"><mask id="${m}"><rect width="100" height="100" fill="#fff"/><path d="${GAP}" fill="#000" stroke="#000" stroke-width="${sw}" stroke-linejoin="round"/></mask><rect x="${inset}" y="${inset}" width="${s}" height="${s}" rx="${s * 0.3}" fill="${fill}" mask="url(#${m})"/></svg>`
}
const B1 = "#1463FF"
const quartersDir = {
  letter: "C", slug: "quarters", name: "Quarters",
  short: "Four agents, and the direction between them. The sparkle is the gap left by four pieces. Bright blue, white and a sun yellow.",
  concept: "<b>Four agents, and the direction between them.</b> The sparkle is not drawn: it is the gap left by four pieces, and the gap is longer to the north. Bright daylight blue on white, with sun yellow for the agent’s pick. The app is light, soft and roomy, and its blocks split the way the mark does.",
  fonts: [{ family: "Red Hat Display", file: "red-hat-display" }, { family: "Red Hat Text", file: "red-hat-text" }],
  display: '"Red Hat Display",system-ui,sans-serif', text: '"Red Hat Text",system-ui,sans-serif', mono: 'ui-monospace,"SF Mono",Menlo,monospace',
  displayWeight: 800, askWeight: 800, wmWeight: 900, wmTrack: "-.045em", wmSize: 104, wmSmall: 23, askSize: 27, greetSize: 32, askTrack: "-.03em",
  radius: 16, radiusLg: 26, ctaRadius: "99px",
  page: "#EEF1F6", pageInk: "#12161D", pageSub: "#566070", pageLine: "#D8DEE8",
  light: { bg: "#FFFFFF", surface: "#F3F5F9", raised: "#E8ECF3", fg: "#12161D", muted: "#566070", faint: "#8791A1", border: "#E3E7EE", primary: B1, "on-primary": "#FFFFFF", brand: B1, soft: "#E3EDFF", "on-soft": "#0B3FB0", "pick-bg": "#FFD45C", "pick-fg": "#3D2A00", alert: "#D63A1E", "alert-soft": "#FDE7E2", p1: B1, p1f: "#FFFFFF", p2: "#FFD45C", p2f: "#3D2A00", p3: "#12161D", p3f: "#FFFFFF", iconbed: "#DDE3EC", iconcap: "#566070" },
  dark: { bg: "#0E1116", surface: "#171B22", raised: "#222832", fg: "#EEF1F6", muted: "#9AA4B2", faint: "#6C7686", border: "#262D38", primary: "#5C97FF", "on-primary": "#051630", brand: "#7AAAFF", soft: "#15264A", "on-soft": "#BFD6FF", "pick-bg": "#FFD45C", "pick-fg": "#3D2A00", alert: "#FF8A6E", "alert-soft": "#3B1810", p1: "#5C97FF", p1f: "#051630", p2: "#FFD45C", p2f: "#3D2A00", p3: "#EEF1F6", p3f: "#12161D", iconbed: "#DDE3EC", iconcap: "#566070" },
  mark: (m) => quarters(m === "dark" ? "#5C97FF" : B1),
  markTiles: () => `
    <div style="background:#FFFFFF">${quarters(B1)}</div>
    <div style="background:#0E1116">${quarters("#5C97FF")}</div>
    <div style="background:${B1}">${quarters("#FFFFFF")}</div>
    <div style="background:#FFD45C">${quarters("#12161D")}</div>
    <div style="background:#FFFFFF">${quarters("#12161D")}</div>
    <div style="background:#12161D">${quarters("#FFFFFF")}</div>`,
  markNote: "One colour, always. The gap is see-through, so the mark sits on any surface without a tile.",
  appIcon: () => `<svg viewBox="0 0 512 512" width="100%" height="100%"><rect width="512" height="512" rx="116" fill="${B1}"/><g transform="translate(56 56) scale(4)">${quarters("#FFFFFF", "", 6).replace(/^<svg[^>]*>|<\/svg>$/g, "")}</g></svg>`,
  iconNote: "Four white pieces on blue. It reads as a shape first and a star second, which is what keeps it from looking like a plain star.",
  typeNote: "Red Hat Display for questions and the wordmark, Red Hat Text for everything else. Both OFL.",
  monoSample: "Red Hat Display 800 · Red Hat Text 400, 500, 600",
  css: `
.door,.rows,.qcard,.composer{border-color:transparent}
.chip{border-color:transparent;background:var(--surface)}
.chip.on{background:var(--fg)}
.rows li+li{border-top:2px solid var(--bg)}
.hero{background:var(--primary);color:var(--on-primary);border-radius:26px 26px 8px 8px}
.hero .tile{background:var(--on-primary);color:var(--primary);border-radius:50%}
.hero .peek{border-radius:14px}
.duo{gap:6px;margin-top:6px}
.duo .door:first-child{border-radius:8px 8px 8px 26px}
.duo .door:last-child{border-radius:8px 8px 26px 8px}
.ptile{border-radius:50%}.ptile.sm{border-radius:50%}
.crow .kt{border-radius:50%}
.stack::before,.stack::after{border-color:transparent;background:var(--raised)}
.ch{border-color:transparent;min-height:52px}
.ch.pick{box-shadow:inset 0 0 0 2px var(--primary);border-color:transparent}
.ch.pick .radio{border-color:var(--primary);background:radial-gradient(circle,var(--primary) 0 5px,transparent 5.6px)}
.tabs{border-top:0}
.tab{position:relative}
.tab .ico{position:relative}
.tab.on::before{content:"";position:absolute;top:-4px;width:58px;height:31px;border-radius:16px;background:var(--soft)}
.tab.on{color:var(--on-soft)}
.lnk{border-radius:99px;background:var(--bg)}
/* social */
.sc{position:absolute;inset:0;background:linear-gradient(125deg,#0A3BD0 0%,#1463FF 46%,#57A0FF 100%);color:#fff;font-family:var(--ft)}
.sc-bg{position:absolute;right:-180px;top:-260px;width:1100px;height:1100px;opacity:.1}
.sc-glow{position:absolute;left:640px;top:60px;width:560px;height:560px;border-radius:50%;background:radial-gradient(circle,rgba(255,212,92,.5),rgba(255,212,92,0) 65%)}
.sc-l{position:absolute;left:64px;top:56px;width:560px}
.sc-brand{display:flex;align-items:center;gap:12px}
.sc-brand svg{width:46px;height:46px}
.sc-brand .wm{font-size:40px}
.sc-l h2{font-family:var(--fd);font-weight:800;font-size:74px;line-height:.98;letter-spacing:-.04em;margin-top:104px}
.sc-l p{font-size:25px;line-height:1.35;margin-top:26px;color:#DCE8FF;max-width:20em}
.sc-m{position:absolute;left:668px;top:64px;width:470px;height:470px}
.sc-m svg{position:absolute;inset:0;width:100%;height:100%}
.sc-m .sun{transform:scale(1.02)}
.sc-q{position:absolute;color:#12161D;font-size:15px;line-height:1.25}
.sc-q b{display:block;font-family:var(--fd);font-weight:800;font-size:19px;letter-spacing:-.02em;margin-top:8px}
.sc-q .who{display:flex;align-items:center;gap:6px;color:#566070;font-weight:500;font-size:14px}
.sc-q .ptile{font-size:11px}
.sc-tag{position:absolute;left:918px;top:548px;display:flex;align-items:center;gap:8px;height:46px;padding:0 18px 0 14px;border-radius:23px;background:#FFD45C;color:#3D2A00;font-weight:600;font-size:19px;transform:rotate(-4deg);box-shadow:0 14px 30px -12px rgba(5,22,48,.5)}
.sc-chips{position:absolute;left:64px;bottom:48px;display:flex;gap:10px}
.sc-chips span{display:inline-flex;align-items:center;gap:8px;height:44px;padding:0 18px 0 14px;border-radius:22px;background:rgba(255,255,255,.16);font-size:18px;font-weight:600}
`,
  social: () => `<div class="sc">
    <svg class="sc-bg" viewBox="0 0 100 100">${quarters("#FFFFFF", "", 0).replace(/^<svg[^>]*>|<\/svg>$/g, "")}</svg>
    <i class="sc-glow"></i>
    <div class="sc-l"><div class="sc-brand">${quarters("#FFFFFF", "")}<span class="wm">norte</span></div>
      <h2>Agents get lost. This is the direction.</h2><p>Their questions wait for you. Answer in seconds, from your phone.</p></div>
    <div class="sc-m theme-light">
      <svg class="sun" viewBox="0 0 100 100"><rect x="7" y="7" width="86" height="86" rx="26" fill="#FFD45C"/></svg>
      ${quarters("#FFFFFF", "", 4, 2)}
      <div class="sc-q" style="left:44px;top:52px;width:150px"><span class="who"><i class="ptile sm">n</i>norte</span><b>How should a deferred card come back?</b></div>
      <div class="sc-q" style="left:282px;top:52px;width:150px"><span class="who"><i class="ptile sm p2">c</i>cancha</span><b>Postgres or SQLite for the sync service?</b></div>
      <div class="sc-q" style="left:44px;top:338px;width:160px"><span class="who"><i class="ptile sm p3">p</i>personal-skills</span><b>PR #12 is green. Merge?</b></div>
      <div class="sc-q" style="left:274px;top:338px;width:160px"><span class="who"><i class="ptile sm">n</i>norte</span><b>What should the app open on?</b></div>
    </div>
    <div class="sc-tag">${spark(18)}agent’s pick, one tap</div>
    <div class="sc-chips"><span>${ico("tap", 22, 2)}Tap</span><span>${ico("keyboard", 22, 2)}Type</span><span>${ico("mic", 22, 2)}Talk</span></div>
  </div>`,
}

// ---------- D. Daybreak ----------
const STAR = "M50 2Q53.5 52 78 60Q53.5 64 50 86Q46.5 64 22 60Q46.5 52 50 2Z"
const cardMark = (fill, cls = "mark", grad = false) => {
  const m = id(), c = id(), g = id()
  const f = grad ? `url(#${g})` : fill
  return `<svg class="${cls}" viewBox="0 0 100 100">${grad ? `<linearGradient id="${g}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FF3D6E"/><stop offset=".55" stop-color="#FF6A3D"/><stop offset="1" stop-color="#FFB03D"/></linearGradient>` : ""}<mask id="${m}"><rect width="100" height="100" fill="#fff"/><path d="${STAR}" fill="#000"/></mask><clipPath id="${c}"><rect width="100" height="26"/></clipPath><rect x="12" y="26" width="76" height="70" rx="19" fill="${f}" mask="url(#${m})"/><path d="${STAR}" fill="${f}" clip-path="url(#${c})"/></svg>`
}
const daybreak = {
  letter: "D", slug: "daybreak", name: "Daybreak",
  short: "A card with the sparkle cut out of it, its north ray breaking through the top. Sunrise pink to amber, with a serif for the questions.",
  concept: "<b>The answer breaks out of the card.</b> The mark is a Norte card with the sparkle cut out of it; its north ray pushes through the top edge. Sunrise colours, pink through orange to amber, only on the logo and on brand pieces. Instrument Serif gives questions a calm, grown-up voice; Instrument Sans does the rest.",
  fonts: [{ family: "Instrument Serif", file: "instrument-serif", weight: "400" }, { family: "Instrument Sans", file: "instrument-sans" }],
  display: '"Instrument Serif",Georgia,serif', text: '"Instrument Sans",system-ui,sans-serif', mono: 'ui-monospace,"SF Mono",Menlo,monospace',
  displayWeight: 400, askWeight: 400, wmWeight: 400, wmTrack: "-.02em", wmSize: 122, wmSmall: 28, askSize: 35, greetSize: 42, askTrack: "-.015em",
  radius: 12, radiusLg: 18, ctaRadius: "14px",
  page: "#F1EAEB", pageInk: "#21151A", pageSub: "#6D5A60", pageLine: "#E0D2D5",
  light: { bg: "#FBF8F8", surface: "#FFFFFF", raised: "#F3ECED", fg: "#21151A", muted: "#6D5A60", faint: "#9A878D", border: "#EBDFE2", primary: "#D8341F", "on-primary": "#FFFFFF", brand: "#D8341F", soft: "#FFE6DC", "on-soft": "#8A1D0E", "pick-bg": "#FFE6DC", "pick-fg": "#8A1D0E", alert: "#B4185A", "alert-soft": "#FBE1EC", p1: "#FF6A3D", p1f: "#2B0A04", p2: "#FFC76B", p2f: "#3D2A00", p3: "#F9C6D6", p3f: "#7A1240", iconbed: "#E6DADC", iconcap: "#6D5A60" },
  dark: { bg: "#161113", surface: "#20181B", raised: "#2D2226", fg: "#F8EEF0", muted: "#B5A2A7", faint: "#86747A", border: "#35292D", primary: "#FF7B5C", "on-primary": "#2B0A04", brand: "#FF8A6C", soft: "#3D1A12", "on-soft": "#FFC9B8", "pick-bg": "#3D1A12", "pick-fg": "#FFC9B8", alert: "#FF7FB0", "alert-soft": "#3B1326", p1: "#FF7B5C", p1f: "#2B0A04", p2: "#FFC76B", p2f: "#3D2A00", p3: "#4A1B2E", p3f: "#FFB8D0", iconbed: "#E6DADC", iconcap: "#6D5A60" },
  extraSwatches: [["Sunrise start", "#FF3D6E"], ["Sunrise mid", "#FF6A3D"], ["Sunrise end", "#FFB03D"]],
  mark: () => cardMark("", "mark", true),
  markTiles: () => `
    <div style="background:#FBF8F8">${cardMark("", "mark", true)}</div>
    <div style="background:#161113">${cardMark("", "mark", true)}</div>
    <div style="background:linear-gradient(135deg,#FF3D6E,#FF6A3D 55%,#FFB03D)">${cardMark("#FFFFFF")}</div>
    <div style="background:#FFE6DC">${cardMark("#D8341F")}</div>
    <div style="background:#FFFFFF">${cardMark("#21151A")}</div>
    <div style="background:#21151A">${cardMark("#FFFFFF")}</div>`,
  markNote: "The sunrise version is the main logo. Flat versions in coral, ink and white cover print, favicons and one-colour use.",
  appIcon: () => {
    const g = id(), g2 = id()
    return `<svg viewBox="0 0 512 512" width="100%" height="100%"><defs><linearGradient id="${g}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FF3D6E"/><stop offset=".55" stop-color="#FF6A3D"/><stop offset="1" stop-color="#FFB03D"/></linearGradient><radialGradient id="${g2}" cx="80%" cy="100%" r="70%"><stop offset="0" stop-color="#FFD36B" stop-opacity=".9"/><stop offset="1" stop-color="#FFD36B" stop-opacity="0"/></radialGradient></defs><rect width="512" height="512" rx="116" fill="url(#${g})"/><rect width="512" height="512" rx="116" fill="url(#${g2})"/><g transform="translate(66 60) scale(3.8)">${cardMark("#FFFFFF", "").replace(/^<svg[^>]*>|<\/svg>$/g, "")}</g></svg>`
  },
  iconNote: "A white card on the sunrise. The gradient lives here and on brand pieces; the app itself stays flat.",
  typeNote: "Instrument Serif for questions and the wordmark, Instrument Sans for everything else. Both OFL.",
  monoSample: "Instrument Serif 400 · Instrument Sans 400, 500, 600",
  css: `
.brand .wm{margin-top:-3px}
.hero{background:var(--surface);color:var(--fg);border:1px solid var(--border)}
.hero h3{font-family:var(--fd);font-weight:400;font-size:24px;letter-spacing:-.01em;line-height:1.1}
.hero .tile{border-radius:50%}
.hero .peek{background:var(--soft);color:var(--on-soft)}
.hero .peek em{color:inherit;opacity:.7}
.door h3{font-family:var(--fd);font-weight:400;font-size:22px;line-height:1.1}
.rows .t b{font-weight:600}
.ch.pick{background:var(--soft);border-color:transparent;box-shadow:none;color:var(--on-soft)}
.ch.pick .radio{border-color:var(--primary);background:radial-gradient(circle,var(--primary) 0 5px,transparent 5.6px)}
.ch.pick .tag{background:var(--primary);color:var(--on-primary)}
.tab.on{color:var(--fg)}
.tab.on .ico{color:var(--brand)}
.crow .t b{font-family:var(--fd);font-weight:400;font-size:20px;line-height:1.15;letter-spacing:-.005em}
.crow .kt{border-radius:50%}
.ptile{border-radius:50%;font-family:var(--ft);font-size:14px}
.mini .ask{font-size:31px}
/* social */
.sd{position:absolute;inset:0;color:#fff;font-family:var(--ft);background:radial-gradient(circle at 80% 118%,#FFE08A 0,#FFB03D 20%,rgba(255,176,61,0) 52%),radial-gradient(circle at 0% 0%,#C81658 0,rgba(200,22,88,0) 55%),linear-gradient(150deg,#E0245E 0%,#FF4F4F 38%,#FF7A3D 68%,#FFB03D 100%)}
.sd-rays{position:absolute;left:460px;top:160px;width:1000px;height:1000px;border-radius:50%;background:repeating-conic-gradient(from 0deg,rgba(255,255,255,.13) 0 4deg,rgba(255,255,255,0) 4deg 12deg);-webkit-mask-image:radial-gradient(circle,transparent 0 24%,#000 25%,transparent 68%);mask-image:radial-gradient(circle,transparent 0 24%,#000 25%,transparent 68%)}
.sd-ring{position:absolute;border-radius:50%;border:1.5px solid rgba(255,255,255,.3)}
.sd-grain{position:absolute;inset:0;width:100%;height:100%;opacity:.22;mix-blend-mode:overlay}
.sd-l{position:absolute;left:64px;top:52px;width:600px}
.sd-brand{display:flex;align-items:center;gap:12px}
.sd-brand svg{width:50px;height:50px}
.sd-brand .wm{font-size:54px;margin-top:-6px}
.sd-l h2{font-family:var(--fd);font-weight:400;font-size:98px;line-height:.93;letter-spacing:-.025em;margin-top:92px}
.sd-l p{font-size:25px;line-height:1.35;margin-top:26px;max-width:21em;color:#FFF1EA}
.sd-fan{position:absolute;left:740px;top:150px;width:386px}
.sd-fan .bk{position:absolute;inset:0;height:400px;border-radius:22px;background:#fff}
.sd-fan .mini{position:relative;transform:rotate(-2.5deg);border-radius:22px;box-shadow:0 34px 60px -22px rgba(120,20,30,.55)}
.sd-fan .mini .qcard{border-radius:22px;border-color:transparent}
.sd-tip{position:absolute;left:890px;top:26px;width:86px;height:150px}
.sd-chips{position:absolute;left:64px;bottom:46px;display:flex;gap:10px}
.sd-chips span{display:inline-flex;align-items:center;gap:8px;height:44px;padding:0 18px 0 14px;border-radius:22px;background:rgba(60,8,20,.28);font-size:18px;font-weight:600}
`,
  social: () => `<div class="sd">
    <i class="sd-rays"></i>
    <i class="sd-ring" style="left:660px;top:360px;width:600px;height:600px"></i><i class="sd-ring" style="left:560px;top:260px;width:800px;height:800px;opacity:.6"></i><i class="sd-ring" style="left:440px;top:140px;width:1040px;height:1040px;opacity:.35"></i>
    <svg class="sd-grain"><filter id="grain"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 .9 0"/></filter><rect width="100%" height="100%" filter="url(#grain)"/></svg>
    <div class="sd-l"><div class="sd-brand">${cardMark("#FFFFFF", "")}<span class="wm">norte</span></div>
      <h2>Agents get lost. This is the direction.</h2></div>
    <svg class="sd-tip" viewBox="0 0 86 150"><path d="M43 0Q47 96 54 150L32 150Q39 96 43 0Z" fill="#fff"/></svg>
    <div class="sd-fan"><i class="bk" style="transform:rotate(7deg) translate(26px,6px);opacity:.45"></i><i class="bk" style="transform:rotate(2.5deg) translate(10px,2px);opacity:.75"></i>${miniCard("light")}</div>
    <div class="sd-chips"><span>${ico("tap", 22, 2)}Tap</span><span>${ico("keyboard", 22, 2)}Type</span><span>${ico("mic", 22, 2)}Talk</span><span>${ico("clock", 22, 2)}Or let the default apply</span></div>
  </div>`,
}

export const DIRS = [aurora, wayfinding, quartersDir, daybreak]
