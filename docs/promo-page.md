# Promo page

The page a signed-out visitor sees (#201, Miguel's note 84), and the privacy page next to it (#212). This file is the copy and the flow. The promo page reads its words from `app/src/pages/promo-copy.ts`: change both together.

Status: **reviewed by Miguel** (card 84). His two changes are in: the headline isn't only about the phone, and there is a footer with a privacy page (#212).

## Copy

### Top bar

- Logo. Button: **Sign in** (signed out) or **Open app** (signed in).

### Hero

- **Headline:** Your agents ask. You answer, wherever you are.
- **Text:** Norte is where your coding agents' questions wait for you, on your phone or at your desk. Tap an answer and it goes back to the work.
- The phone is the main place, not the only one: the words name it first and every picture is a phone.
- **Button:** Sign in (signed out) · Open app (signed in)
- **Under the button, signed out only:** Access is by invite.
- **Picture:** one card on the phone, with the robot on the agent's pick.

### Works with

- Works with **Claude Code**, **Codex**, **Claude**, **ChatGPT** and any agent that speaks MCP.

### How it works

1. **An agent asks.** It sends a card: the question, why it matters, what it would choose, and what it will do if you don't answer.
2. **You answer.** One tap to agree. Or choose another, type, or talk.
3. **The work carries on.** The agent picks up your answer at its next check. Nothing sits in a terminal waiting for you.

### Cards

- **Title:** Everything that waits, in one list.
- **Text:** Grouped by project, with what's blocking first. Answer now, or snooze what can wait.
- **Picture:** the Cards list.

### Home

- **Title:** See what is holding work up.
- **Text:** Home starts with what's blocking. Then each project, with how many decisions wait.
- **Picture:** Home.

### Notes

- **Title:** Notes go the other way.
- **Text:** Noticed something? Leave a note. Agents read it, reply, and mark it done.
- **Picture:** a notes thread.

### Also

- **Talk instead of typing.** Record a voice note and Norte writes it down. Or start a call and go through your cards out loud. Audio is never kept.
- **Built for agents.** One MCP server. Agents ask, check for answers and read your notes with a few tools.
- **Quiet by default.** A push for what blocks work. The rest arrives as a digest, at the times you choose.
- **Share a project.** Invite someone to a project. They see and answer only what is shared with them.

### Closing

- **Title:** Agents get lost. This is the direction.
- **Button:** Sign in (signed out) · Open app (signed in)
- **Under the button, signed out only:** Access is by invite. Sign in with the email or GitHub account your invite was sent to.
- **Below that, signed out only:** No invite? Norte is open source: **host your own** (opens the self-host steps in the README).

### Footer

- © the year, Norte. Links: **GitHub** (the repository), **Privacy** (on the privacy page: **About**).

### Privacy page

- `/privacy`. Title **Privacy**, then five parts: what Norte keeps, who else handles it, audio isn't kept, what Norte doesn't do, removing things.
- The words are in `app/src/pages/privacy-copy.ts`. Every line states what the code does. The comment at the top of that file lists where to look when the code changes (a new table, a new outside service, account deletion).
- No names, emails or links to a person. For removing an account it says to ask the person who invited you.

### Things the page does not say

- No sign-up, no waiting list, no prices.
- No names, emails or links to a person. The GitHub links go to the repository.

## Flow

| You open | Signed out | Signed in |
| --- | --- | --- |
| `/` | The promo page (the address stays `/`) | Home |
| `/about` | The promo page, button **Sign in** | The promo page, button **Open app** |
| `/privacy` | The privacy page, button **Sign in** | The privacy page, button **Open app** |
| `/signin` | Sign-in | Goes to Home |
| Any other page (`/cards/12`, `/notes/3`, `/share?…`) | Sign-in, on that address | That page |
| `/oauth/consent?…` or any address with an app's signed request | Sign-in ("Sign in to connect an app") | The Connect screen |

Details:

- **Sign in** on the promo page opens `/signin`. **Open app** opens `/`.
- **After signing in** you land where you were going: a deep link returns to that page, a share returns to the share, "Connect Norte" returns to the Connect screen, and everything else lands on Home.
- **`/` still shows sign-in, not the promo page, when** the address carries an app's signed request (OAuth), an invite's `?email=`, or a sign-in error (`?error=`). Invite emails and "Connect Norte" keep working as they did.
- **The installed app** (opened from the home screen) skips the promo page: signed out, it opens sign-in.
- **Signing out** lands on the promo page.
- **Access is by invite.** The page says so next to the button. There is no form. Someone without an invite who tries to sign in sees "This account isn't allowed in Norte."
- **Signed-in people** find the pages at `/about` and `/privacy` (Settings → Profile → About Norte, Privacy). The sign-in screen links to both too.
- **Promo and privacy swap in place.** The footer link changes the page without loading the app.

## How it loads

- The first file is small. It asks the server who you are, then loads either the promo page or the app, not both. The privacy page comes with the promo page. The app's code loads in the background a moment later, so **Sign in** opens at once.
- A device that has signed in before skips the question and loads the app straight away.
- The pictures are real screens of the seeded demo data, in light and dark. Only the hero picture loads with the page; the rest load as you scroll.

## Remaking the pictures

From `app/`, with the seeded dev server (`npm run dev:up -- --reset`):

```bash
node scripts/promo-shots.mjs
```

It takes the four screens (390 px wide, 2x, light and dark) with the toolkit's `shot` and writes WebP files to `app/public/promo/`.

## Seeing it locally

Dev mode has no sign-in, so the app always thinks you are signed in. Add `?signed-out` to any address to see it signed out for that tab (`?signed-out=0` turns it off). Dev only.

```bash
npm run shot -- "/?signed-out" "/about" "/privacy" --width 390,1280 --full \
  --do "eval:Promise.all([...document.querySelectorAll('img')].filter(i=>i.offsetParent).map(i=>{i.loading='eager';return i.decode()})).then(a=>a.length)"
```

The `eval` step loads the pictures below the first screen, which otherwise wait for a scroll.
