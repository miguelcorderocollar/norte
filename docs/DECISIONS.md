# Decisions for Miguel

## Status: round 1 answered (2026-12-13)

Miguel answered by voice note. What was decided:

| # | Decision | Answer |
|---|---|---|
| 1 | Where answers go | **B.** Mailbox addressed to the work. |
| 2 | How agents get answers | **A/B.** A skill installed in every harness that checks at coordination points, and Miguel saying "check the answers" when he sits down. Hooks are a nice-to-have. |
| 3 | What to do first | **Changed.** No probe with an ugly page. Build a real first version with every area working (inbox, categories, projects, settings, feedback), a complete MCP tool set (as many tools as are useful), and a good UI on shadcn/ui + Base UI. Run locally first; deploy later. |
| 4 | Where it runs | **A.** Cloudflare free tier. Miguel wants to try it (he usually uses Convex + Vercel). He'll create the account when we deploy. |
| 5 | Phone app | **A.** PWA. **Android** is his phone, and Android is where a native app would start later. React, so a later app can share code. |
| 6 | Voice | **Both typing and voice notes.** Transcribed through **OpenRouter** (his key) with a cheap model. **Audio is not kept**, only the text. |
| 7 | Notifications | **B as default**, but configurable: every card, hourly, digests at set times, off, plus **free windows** (e.g. evenings) when things may arrive. |
| 8 | Mood | **Mine to decide on kinds.** Projects are created automatically through MCP. Keep the "what do you feel like" entry, but it alone feels too thin: also a **full browse view** with project and filters. |

**New, from Miguel:** **feedback threads.** A long-running thread per topic where Miguel adds feedback over a week. Agents check it, mark items as seen or addressed, and reply. Comments an agent hasn't seen yet are highlighted. First use: feedback on Norte itself.

**Also from Miguel (2026-12-13, later message):** **levels of context.** A card carries a short why, plus more context he can open. If that's still not enough, he can **ask for more**, and the card goes back to the agents as *needs more context*, not closed. Later, a **cloud agent with GitHub access** could answer those follow-ups straight away. Built: the first two. The cloud agent is a card in round 2.

**Kinds, six (2026-12-13, from Miguel's answer on card #1):** Code folded into Architecture. Practical is now **Only you** (`only_you`): accounts, keys, money. Old `code` and `practical` values from agents are still accepted and mapped.

## Snooze and tasks (2026-12-13, #34)

- **Snooze is one tap** on every waiting card: Tomorrow (9:00 local), Next week (Monday 9:00), or Pick a time. It's optimistic, and the app moves on to the next card.
- **`task` is a fourth card type**: a to-do only Miguel can do. He taps Done, or Can't do (with an optional note), or snoozes it. Agents read the outcome in `check` like any answer. Kind `only_you` is still the area; `task` is the shape.
- The type shows as a small label on rows (not for plain questions) and on the card.
- **Tasks sit apart from decisions (#108).** Focus, the waiting count, project doors, calls and pushes cover questions, offers and approvals only. Tasks get a "Tasks · N" row on Home and a Tasks tab in Cards, each row with Done, Can't do and Snooze. The digest adds one line ("3 tasks for you."). The MCP is unchanged.

## Users and shared projects (2026-12-14, #88)

Approved on Norte card #25. The admin (the `ADMINS` secret, or else the oldest user) invites people by email or GitHub login. Projects belong to their owner, who can share them; members see and answer cards and notes only in shared projects. Agent keys and connected apps act as the person who made them. Settings are per person. Access is checked on the server in the API, MCP, search, the changes feed, push and voice. Choices made to keep it simple: project ids stay global (a taken id gets a clear error), project settings are owner-only, a removed person's projects stay but are hidden, and seen flags are shared.

**Profile and the Admin area (#192, Miguel's note 82).** Settings starts with your profile for everyone: name (editable), email, picture, sign-in methods, role, member since, your projects and the ones shared with you, and Sign out (it replaced Account). The admin's sections sit last under an "Admin" heading: People (everyone with last active and visible projects, invites with Resend and Cancel, Remove on tap) and Usage (today's call minutes and model uses per person against their limits). The admin's own model uses are now counted too, with no limit, so Usage shows everyone.

## Images on notes, cards and answers (2026-12-14, #91, #31)

From Miguel's note 24 ("this is key") and card #24; R2 turned on by Miguel (task card #27). Then: "make sure cost does not go crazy, we need limits in the app, I don't want to pay."

- **Where:** a private R2 bucket, `norte-attachments`. Only the Worker reads or writes it: no public bucket, no S3 tokens, no presigned URLs. D1 keeps the index (`attachments`, migration `0030`).
- **What:** Miguel adds photos (camera or library) to a note, a comment or a card answer. The phone resizes to about 1600 px, WebP (JPEG where it can't), and the server checks the magic bytes (PNG, JPEG, WebP, GIF only). Agents attach images to a card (`ask`) or a reply (`feedback_reply`) in base64, and read images by URL with their own token or with `get_attachment`.
- **Who sees an image:** whoever can see what it belongs to (the card's project, the note's thread), checked on every request. A pending upload is its uploader's only. Moving a note or sharing a project needs no change.
- **Cost guard:** Norte is the spending cap, because R2 has none. 5 GB stored, 20,000 uploads a month, 200 a day for the admin and 30 for others, 3 MB a file, 10 images per item, a kill switch (`ATTACHMENTS_ENABLED`). Details and reasoning: [RUNNING.md, Cost guard](RUNNING.md#cost-guard-images-and-r2).
- **Made on my own (easy to change):** an image-only note or comment gets the text "Photo" (or "3 photos"); a new answer replaces the old answer's images (deleted); uploads not attached within a day, and images on notes deleted 30 days ago, are deleted by the scheduler; the storage line sits in Settings → Usage (admin only).

## Promo page and where sign-in sends you (2026-12-14, #201)

From Miguel's note 84. Copy, the full table and how to remake the pictures: [promo-page.md](promo-page.md).

- **`/` signed out is the promo page.** Signed in it is Home, as before. The address stays `/`.
- **`/about` is the promo page for everyone.** Its button says **Sign in** when signed out and **Open app** when signed in. Signed-in people reach it from Settings → Profile → About Norte.
- **`/signin` is sign-in.** Signed in, it goes to Home.
- **A signed-out deep link shows sign-in on that address**, never the promo page, and signing in comes back to it (`/cards/12` returns to `/cards/12`). Before, everything but a share landed on Home.
- **Unchanged:** "Connect Norte" (OAuth) still signs in on `/` with the app's signed request and carries on to the Connect screen. Invite emails (`/?email=`) and failed sign-ins (`?error=`) still open sign-in. Shares still survive sign-in.
- **The installed app skips the promo page.** Signed out, it opens sign-in.
- **Access is by invite, said plainly.** No sign-up and no waiting-list form.
- **`/privacy` is the privacy page for everyone** (#212), linked from the promo page's footer, the sign-in screen and Settings → Profile. Plain words that state what the code does; when a table, an outside service or account deletion changes, change `app/src/pages/privacy-copy.ts` too. Account deletion is still "ask the person who invited you".
- **The headline is "Your agents ask. You answer, wherever you are."** (#212, Miguel on card 84: the phone is the main place, not the only one.)
- **The page loads without the app.** The first file is small and loads the promo page or the app, not both; a device that has signed in before goes straight to the app. Pictures are real screens of the demo data.

Why `/about` and not `/welcome`: it reads right for someone already inside, and it can't be mistaken for onboarding. Easy to change: the path is one constant (`app/src/lib/entry.ts`).

## Voice calls with the screen locked (2026-12-14, #194)

Miguel's test (note 80): a call stops hearing him once the Android screen is locked. This is Chrome, not Norte, and a PWA can't fix it.

- **Why.** Chrome keeps the mic going in the background only behind a feature (`AndroidEnableBackgroundMediaCapturing`) that is off by default and switched on just for desktop-class Android. The code says there is "no conclusion whether to enable this on mobile phones yet" ([media_switches.cc](https://source.chromium.org/chromium/chromium/src/+/main:media/base/media_switches.cc), [chrome_browser_field_trials.cc](https://source.chromium.org/chromium/chromium/src/+/main:chrome/browser/chrome_browser_field_trials.cc)). Without that foreground service, Android gives a background app silence from the mic ([Android docs](https://developer.android.com/media/platform/sharing-audio-input)). The track stays live and unmuted, so the page can't tell ([crbug 40660229](https://issues.chromium.org/issues/40660229), [41480843](https://issues.chromium.org/issues/41480843)). An installed PWA and a TWA both run on Chrome, so the same applies.
- **What works locked:** the connection and, most likely, Norte's voice. **What doesn't:** the mic. Norte hears silence.
- **Doesn't help:** the screen wake lock (it keeps the screen on, but the power button still locks), Media Session (controls only), Document Picture-in-Picture (desktop only). Video Picture-in-Picture keeps the mic while you switch apps ([crbug 491996749](https://issues.chromium.org/issues/491996749)), but not with the screen off.
- **iPhone:** the same or worse. Installed web apps lose the mic in the background or locked ([WebKit 239602](https://bugs.webkit.org/show_bug.cgi?id=239602)).
- **How Meet, Discord and WhatsApp do it:** on phones they send you to their native apps.

**Built (#194):** pocket mode, a moon button during a call. The screen stays on (wake lock), black and full screen, and ignores taps; hold it to come back. The page stays visible, so the mic keeps working. The call also notices when the mic was cut (no mic energy at all while hidden), tells the model so it asks Miguel to repeat, and remembers it on that phone to say "use pocket mode instead" next time. A short network blip (`disconnected`) no longer ends the call; it gets 15 seconds.

**Options for real locked-screen calls, later:**
- **A. Pocket mode only (now).** Free. Costs some battery (a black OLED screen uses little) and the power button must stay untouched.
- **B. A thin native Android app** (for example Capacitor around the PWA) with its own microphone foreground service, started while the app is open. Works locked. About a day of agent work plus Play Store or sideloading. Would also bring native push.
- **C. A phone number** (Twilio, about $1 a month plus about $0.01 a minute). Works anywhere, even with no app open. More moving parts.
- **D. Wait for Chrome** to switch the feature on for phones. No date.

**Recommendation:** A now. If Miguel wants to cycle with the phone locked, B, since the native app is where the phone app was going anyway (decision 5).

## Renaming a project's slug (2026-12-21, #255)

- **The slug is the project's id, and the owner can change it:** in project settings (the Slug field) or with MCP `set_project` and `new_slug`. Members can't. Text is slugified ("Star Runner" becomes `star-runner`).
- **Everything moves in one D1 batch** (one transaction): the project row is copied to the new id (every column, read from `PRAGMA table_info`, so later columns come along), then cards, notes threads, members, the icon, events, agent check-ins and voice call actions move, and the old row is deleted. Foreign keys stay valid at each step, so no deferred checks are needed. Search follows through the existing project triggers.
- **The old slug becomes an alias** (`project_aliases`). MCP tools, `/api/projects/<old>`, `?project=<old>` and `/projects/<old>` in the app all reach the renamed project; the app moves to the new address. Replies to agents that used the old slug say the new one.
- **Reads resolve aliases inside their own query** (an alias is never also a project id, so "the alias's project, else the slug itself" is right). No extra D1 round trip for `check`, `list_cards`, `search` and the like (#83).
- **A live alias is taken**: no new project and no rename can use it. The owner sees old slugs in settings and can remove one; then it is free again. Taking back the project's own old slug just swaps them.

## The plugin (2026-12-30, #260)

Miguel: "build the plugin as one install".

- **Claude Code gets a plugin** with the MCP server and the `norte` skill. This repo is the marketplace. People type their own address once and sign in; there is no default address and no key.
- **No version number:** every commit on `main` is an update, like the app itself.
- **No session-start hook in it,** because the hook needs a key. The setup script still offers it.
- **No Codex plugin:** Codex can't ask for an address at install, so the plugin couldn't carry the server. Codex keeps two steps: add the server, copy the skill.
- **Image uploads work with the sign-in** since #262, below.

## Image uploads without a key (2026-12-30, #262)

Miguel: "can't image upload be added to mcp?" and "research best practices and implement". The sources are in the PR.

- **A one-time upload link.** The MCP tool `upload_link` gives it, the agent sends the file from its shell, and gets the image id. The bytes never pass through the model.
- **The secret travels in a header, not in the address.** The link is `…/api/attachments#nup_…`: programs never send the part after `#`, and the helper moves it to the `Authorization` header. So it can't reach a request log.
- **It is only a credential.** The upload goes to the same `POST /api/attachments` with the same checks. The Worker still handles every byte: no presigned R2 URLs, because they skip the caps, can be used again until they expire, and need S3 keys.
- **Not the MCP files extension yet.** It is still an experiment, and Claude only uses it for connectors listed in its directory at a fixed address. Everyone runs their own Norte, so it can't apply. Look again when it is stable and open to any server.
- **Made on my own (easy to change):** 10 minutes, 60 links an hour per person, up to 10 links per call, and a refused upload uses the link up.

## No answer means still waiting (2026-12-30, #264)

Miguel: "this hopefully is a setting, this should not be the default but opt in".

- **Off for every project, new and existing.** A card waits until it's answered, declined or withdrawn. Before, every card went with the agent's default when its wait ran out.
- **"Go ahead if I don't answer"** in project settings turns it on, with the wait beside it. Only the owner can, in the app. `set_project` refuses.
- **Turning it on starts the wait then** for cards already waiting. Turning it off stops it for all of them. Cards that already went with their default stay as they are.
- **When it's off, the app doesn't show the agent's plan or a date.** The pick already says what the agent would do. Agents may still send `default_action`; it never applies by itself.
- **When it's on, `ask` needs `default_action`,** as before.

## Status: v0 built, running locally (2026-12-13)

Every area works on your laptop: Home (doors), one-card focus, Cards (was Browse; search, project, kind, effort, status), card detail with history, Projects (per-project stage, guidelines and interrupt), Notes (was Feedback; threads, with a General thread per project that quick notes land in), Settings (notifications, push, voice, agent keys, theme). The MCP server has 18 tools. Search is in the header on every screen (also `/` or Ctrl/Cmd+K) and each feedback page has a filter box. The agent skill and an install script are in the repo. How to run it: [RUNNING.md](RUNNING.md).

Checked: typecheck and production build pass. All pages render at phone width in light and dark with no console errors. Tested end to end:
- answering in the app;
- an agent picking the answer up and acking it;
- declines remembered;
- duplicates merged;
- the feedback loop (seen, reply, addressed);
- "Ask for more" → `add_context` → back to waiting.

**Not checked yet:**
- voice transcription (no OpenRouter key yet);
- push on a real phone (needs HTTPS: a tunnel or deploy);
- deploying to Cloudflare (no account yet).

## Round 2: in the app

Run it (`cd app && npm run dev`, then `npm run seed`) and open http://localhost:5173. The Norte project has 9 cards. Each has my pick:

| Card | My pick | If you don't answer |
|---|---|---|
| Keep the 7 kinds? | Keep the 7 | Keep them; revisit after two weeks |
| What should the app open on? | Doors (as now) | Doors, Browse one tap away |
| Post answers into the T3 thread that asked? (offer) | Yes | Not in v0; agents use `check` |
| Can agents add feedback items? | Yes, marked as theirs | Allowed |
| Install the skill + MCP on this laptop? (offer) | Yes | You run `scripts/install-agent-setup.sh` |
| When to deploy to Cloudflare? | After a few days of local use | Keep iterating locally |
| Whisper Turbo via OpenRouter? (approval) | Approve | Use it |
| How does a snoozed card come back? | At the time I pick | Time-based snooze |
| A cloud follow-up agent with GitHub access? (offer) | Yes, after v0 settles | Documented as a future feature |

**What I need from you** (only you can do these):
1. An **OpenRouter API key**, for voice notes. Put it in `app/.dev.vars`, or I'll ask for it in a private prompt.
2. Later, a **Cloudflare account**, when you want it on your phone for real.

Feedback on anything goes in the **"Norte v0: first impressions"** thread in the app. Type it, or say it once the OpenRouter key is in.

## After you answer (round 2)

- **Is this the last round?** No more decision sheets. From here, questions arrive as cards in Norte, and your feedback goes in the feedback thread. I read it, mark items seen, and say what I addressed.
- **If you say "Yes, next" to the cloud follow-up agent:** one short research round first: how the agent runs (Anthropic API from the Worker, or a managed agent), GitHub access (fine-grained read-only token or a GitHub App), and a spend cap. Then 2 decisions: which GitHub access, and a monthly cap.
- **If you want it deployed now:** I need you for about 30 minutes: create the Cloudflare account, `npx cf login`, and set up Cloudflare Access. I do the rest (steps in RUNNING.md).
- **If you change the kinds or the home screen:** these are settings in the code. No new round.
- **If you install the agent setup:** agents start asking real questions through Norte. Expect the first real cards within a day of normal work.

---

## Round 1 (as originally sent)

**Bottom line:** build Norte as a **mailbox addressed to the work**, not to the agent. Start with a **one-week probe** that tests the riskiest part: does an answer reach a *later* agent that never asked? Only then build the phone app.

**What I need from you:** reply like `1B 2B 3A 4A 5A 6B 7B 8A`, or "all yours". And tell me **iPhone or Android**.
**If you don't answer:** I go with every recommendation below.

| # | Decision | My pick | Default |
|---|---|---|---|
| 1 | Where an answer goes when the asker is gone | **B** mailbox for the work | B |
| 2 | How agents reliably get answers | **B** skill + hook + piggyback | B |
| 3 | What to do first | **A** one-week probe | A |
| 4 | Where it runs | **A** Cloudflare | A, free tier |
| 5 | Phone app | **A** web app on Home Screen | A |
| 6 | Voice | **B** voice notes, transcribed | B |
| 7 | Notifications | **B** 2 calm digests a day | B |
| 8 | Mood | **A** fixed list, agents fill it | A |

---

## 1. Where does an answer go when the agent that asked is gone?

- **A.** Only to the live session (like Happy, Codex mobile). Answers die with the process.
- **B. ✅ To the *work*.** The card is stored and addressed to project + branch/thread. Whoever works there next picks it up. Every card says what the agent does if nobody answers. (Changed in #264: a card waits unless the project turns this on.)
- **C.** Norte relaunches an agent to act on the answer.

**Why B:** it's the only option that survives a sleeping laptop and a closed session without Norte running agents.
**Strongest case against:** if nobody ever returns to that project, the answer just sits. VISION.md says the loop should close "by itself". Only C does that fully.
**If wrong:** the probe shows it within a week. Adding a "wake the T3 thread" adapter on top costs days. *Hard to undo later: the card model depends on this.*

## 2. How do agents reliably get answers back?

- **A.** The skill only: agents check at coordination points (what VISION.md says).
- **B. ✅ Skill + automatic start hook + answers attached to every Norte reply.** Push adapters later, where needed.
- **C.** Push first: wake agents through T3 threads, PR comments, MCP Tasks.

**Why B:** models skip instructions. Hooks and piggybacking turn the habit into a mechanism.
**Strongest case against:** this goes against "discipline on their side is what makes this reliable". Hooks are per host, so there's some per-tool setup VISION.md wanted to avoid.
**If wrong:** if pickup is still low, move to C. The probe measures it.

## 3. What to do first

- **A. ✅ One-week probe:** 3 MCP tools, a store, the skill, an ugly answer page. Measure pickup on 2 real projects.
- **B.** Build the v0 phone app straight away (~4 weeks).
- **C.** Don't build. Use Happy or Codex mobile for live sessions and Linear for durable questions.

**Why A:** it tests the one thing that could change the architecture, for about a week of effort.
**Strongest case against:** a probe without the nice app won't tell you if you'll *enjoy* it, and enjoyment is half the vision.
**If wrong:** you lose a week, not a month. C stays open: Happy and Codex mobile already cover the live case well.

## 4. Where it runs (costs money, needs an account)

- **A. ✅ Cloudflare** (Workers + D1 + R2 + Access). Likely free tier.
- **B.** A small VPS or home server, SQLite, Tailscale. ~€5/month, you look after it.
- **C.** The laptop. Free, but it sleeps, which breaks the whole idea.

**Why A:** always on, nothing to patch, login and transcription built in.
**Strongest case against:** you're tied to Cloudflare's runtime, and it's harder to debug than a box you can SSH into. If you already have a VPS, B costs nothing extra.
**If wrong:** data is SQLite either way. Moving is an export plus a weekend.

## 5. Phone app

- **A. ✅ Web app on the Home Screen (PWA).** Ships in days; push works on Android, and on iPhone once added to the Home Screen.
- **B.** Native app (Expo). Best push and mic, weeks of work, app store accounts.
- **C.** Telegram or WhatsApp bot. Voice and push for free, but it's a chat, and VISION.md says no chat.

**Why A:** fastest way to the real experience.
**Strongest case against:** on an iPhone in the EU, web push may be unreliable (one unverified source). If so, B.
**If wrong:** the server doesn't change; only the client is rewritten.

## 6. Voice

- **A.** Keyboard dictation only. Free and private, but it doesn't feel like WhatsApp.
- **B. ✅ Hold-to-talk voice notes**, transcribed on the server, audio kept 30 days. Typing always works too.
- **C.** Live voice conversation (like Happy). Expensive, and a conversation isn't a 40-second answer.

**Why B:** it's the "answered by voice from the sofa" moment in VISION.md.
**Strongest case against:** your voice leaves the phone to a transcription model. A is fully private.
**If wrong:** switch the transcription model, or drop to A. One setting.

## 7. Notifications

- **A.** Ping on every card.
- **B. ✅ Two calm digests a day (09:00, 19:00).** Interrupts only for blocking cards in projects you mark "interrupt me". No unread counts, ever.
- **C.** Never push. You open it when you feel like it.

**Why B:** research on notifications: batching 3 times a day improved mood and focus; hourly didn't help; *no* notifications raised anxiety ([RESEARCH §7](RESEARCH.md#7-research-on-attention-interruptions-and-approvals)).
**Strongest case against:** a blocking question can wait up to 12 hours. With many agents, that's idle work.
**If wrong:** change the times or mark more projects "interrupt me". Settings, not code.

## 8. "Meet me in my mood"

- **A. ✅ A small fixed list that agents fill in:** project (automatic), kind (six kinds: direction, architecture, design & UI, review, ideas, only you), effort (tap, a minute, real thinking). The app opens with 3–5 doors. See the [mockup](diagrams/phone.svg).
- **B.** You tag and file things yourself.
- **C.** AI groups tonight's cards into themes.

**Why A:** nothing for you to maintain, and predictable.
**Strongest case against:** five kinds may feel coarse, and agents will mislabel some. C feels more like "meeting you where you are".
**If wrong:** add C on top later. The labels stay useful either way.

---

## Calls I made myself

Small, easy to undo: 7-field card, 7-day default expiry, 5 open cards per project, offers are cards, one follow-up per card, TypeScript, private repo. Full list and assumptions: [ASSUMPTIONS.md](ASSUMPTIONS.md).

## What I checked and what I didn't

- **Verified:** what each existing tool does and its status (`agent-inbox` archived Sep 2026, Conductor joining Meta Nov 2026, Vibe Kanban community-run since Apr 2026, Happy 25.1k stars). MCP Tasks can hold a question durably. Research on notification batching.
- **Assumed:** you're the only user, in Spain, 5–30 cards a day, agents on a sleeping laptop plus an always-on box.
- **Not checked:** iPhone web push in the EU today; which hosts besides Claude Code have start hooks.

## Where the rest is

[RESEARCH.md](RESEARCH.md) · [OPTIONS.md](OPTIONS.md) · [ARCHITECTURE.md](ARCHITECTURE.md) · [PLAN.md](PLAN.md) · diagrams: [components](diagrams/components.svg), [sequence](diagrams/sequence.svg), [phone](diagrams/phone.svg)

## After you answer

**Is this the last round?** If you take the recommendations, yes until the probe ends: one week of building and use, then **one short round of 1–2 decisions** based on the pickup numbers.

- **If 1B, 2B, 3A (or "all yours"):** I build the one-week probe. No questions until it ends. Then 1–2 decisions: go on to the v0 app, or switch to push-first if pickup is under 80%. Decisions 4–8 don't block the probe; they apply from Phase 2.
- **If 1A:** Norte becomes a live-session tool, which Happy and Codex mobile already do. One more decision: adopt one of them or build a thin layer on top. Probably no building.
- **If 1C:** Norte starts running agents. One research round on sandboxes and credentials per machine, then about 3 decisions (which hosts, where agents run, what they may do).
- **If 2A:** no extra round. The probe runs with the skill only and will show whether that's enough.
- **If 2C:** one research round on waking each host (T3 threads, hooks, MCP Tasks), then about 2 decisions on which hosts come first.
- **If 3B:** I start the v0 app straight away. Decisions 4–6 then apply immediately. No questions until a first usable version (~4 weeks).
- **If 3C:** no more rounds. I write a short setup guide for Happy or Codex mobile plus Linear, and Norte stops here.
- **If 4B:** one factual question (which box), no new round. **If 4C:** I'll push back once, because a sleeping laptop breaks the core use case.
- **If 5B:** one more decision: an Apple developer account (~$99/year) and the app-store route.
- **Other answers to 6, 7 or 8:** these are settings. No new round.
- **iPhone or Android:** with an iPhone in the EU, if push fails during the probe, one decision follows: native app or live without push.
