/** The promo page's words (#201). The draft the user reviews is docs/promo-page.md: change both together. */
export const COPY = {
  signIn: "Sign in",
  openApp: "Open app",
  about: "About",
  privacy: "Privacy",
  source: { label: "GitHub", href: "https://github.com/miguelcorderocollar/norte" },
  invite: "Access is by invite.",
  hero: {
    ask: "Your agents ask.",
    answer: "You answer, wherever you are.",
    text: "Norte is where your coding agents' questions wait for you, on your phone or at your desk. Tap an answer and it goes back to the work.",
    alt: "A card in Norte: a question from an agent, three choices, and a robot on the one the agent would choose.",
  },
  worksWith: { lead: "Works with", names: ["Claude Code", "Codex", "Claude", "ChatGPT"], tail: "and any agent that speaks MCP." },
  how: {
    heading: "How it works",
    steps: [
      { title: "An agent asks.", text: "It sends a card: the question, why it matters and what it would choose." },
      { title: "You answer.", text: "One tap to agree. Or choose another, type, or talk." },
      { title: "The work carries on.", text: "The agent picks up your answer at its next check. Nothing sits in a terminal waiting for you." },
    ],
  },
  screens: [
    {
      shot: "cards",
      title: "Everything that waits, in one list.",
      text: "Grouped by project, with what's blocking first. Answer now, or snooze what can wait.",
      alt: "The Cards list: questions waiting, grouped by project.",
    },
    {
      shot: "home",
      title: "See what is holding work up.",
      text: "Home starts with what's blocking. Then each project, with how many decisions wait.",
      alt: "Home: two blocking cards, then projects with their counts.",
    },
    {
      shot: "notes",
      title: "Notes go the other way.",
      text: "Noticed something? Leave a note. Agents read it, reply, and mark it done.",
      alt: "A notes thread: notes marked new, seen, in progress and addressed.",
    },
  ],
  also: [
    { title: "Talk instead of typing.", text: "Record a voice note and Norte writes it down. Or start a call and go through your cards out loud. Audio is never kept." },
    { title: "Built for agents.", text: "One MCP server. Agents ask, check for answers and read your notes with a few tools." },
    { title: "Quiet by default.", text: "A push for what blocks work. The rest arrives as a digest, at the times you choose." },
    { title: "Share a project.", text: "Invite someone to a project. They see and answer only what is shared with them." },
  ],
  closing: {
    title: "Agents get lost. This is the direction.",
    invite: "Access is by invite. Sign in with the email or GitHub account your invite was sent to.",
    selfHost: { lead: "No invite? Norte is open source:", label: "host your own", href: "https://github.com/miguelcorderocollar/norte#self-host-on-cloudflare" },
  },
} as const
