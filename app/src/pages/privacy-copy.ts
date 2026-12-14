/**
 * The privacy page's words (#212). Every line states what the code does, so check it when the code changes:
 * what's stored is `migrations/`; who else gets data is every `fetch` in `worker/` (OpenRouter in transcribe, titles,
 * tags and routing; OpenAI in voice; Resend in email), sign-in in `worker/auth.ts`, push in `worker/notify.ts` and
 * analytics in `src/lib/analytics.ts`; removing an account is `removePerson` in `worker/people.ts`.
 * No names, emails or links to a person here.
 */
export const PRIVACY = {
  title: "Privacy",
  updated: "Updated December 2026",
  lead: "What Norte keeps, who else handles it, and how to remove it.",
  sections: [
    {
      title: "What Norte keeps",
      items: [
        { lead: "Your account.", text: "Your name and email address. If you sign in with GitHub: your GitHub username, your picture and the token GitHub gives Norte at sign-in." },
        { lead: "Your work.", text: "Projects, cards and your answers, notes, comments, tags and links. That includes what your agents send for you." },
        { lead: "Sign-ins.", text: "Each session, with its browser and, when known, its IP address. The agent keys you create (stored scrambled) and the apps you connect, with when each was last used." },
        { lead: "Settings and devices.", text: "Your settings, the devices you switched notifications on for, and the notifications Norte sent you." },
        { lead: "Voice calls.", text: "When each call was, how long it lasted, a short summary, what it changed and what it cost. Not the audio." },
        { lead: "Counts.", text: "How many times a day you use the AI features, and a 30-day log of which card or note changed and when." },
        { lead: "On your device.", text: "A copy of your recent cards and notes, drafts and a few choices like the theme, so Norte opens fast and works offline. One cookie keeps you signed in." },
      ],
    },
    {
      title: "Who else handles it",
      items: [
        { lead: "Cloudflare", text: "runs Norte and its database. Everything above is stored there." },
        { lead: "OpenRouter", text: "gets the audio of a voice note to turn it into text, and the text of a note to give it a title, pick a tag and file a quick note under a project (your project names go along for that). It passes them to the model that does the job." },
        { lead: "OpenAI", text: "runs voice calls. During a call your phone talks straight to OpenAI: the audio, and the cards and notes the call reads out." },
        { lead: "Resend", text: "sends sign-in links and invites, so it sees your email address." },
        { lead: "GitHub", text: "if you sign in with it." },
        { lead: "Apple, Google or Mozilla", text: "deliver notifications to your device. The push is an empty signal: the words are fetched by Norte on your device." },
        { lead: "PostHog", text: "counts which screens and features get used, when usage analytics is set up. It gets ids, kinds and counts under an anonymous id, hosted in the EU. Never card text, notes, names or emails. Switch it off in Settings." },
        { lead: "Your agents and connected apps", text: "read and write your cards and notes with the keys and connections you make. Revoke them in Settings." },
        { lead: "People", text: "you share a project with see its cards and notes. The person who runs Norte sees who has an account, their projects' names and how much each person uses calls and AI features, and can reach the database." },
      ],
    },
    {
      title: "Audio isn't kept",
      items: [
        { text: "A voice note is sent to be written down and then dropped. Norte keeps the text only." },
        { text: "A call's audio goes between your phone and OpenAI and never passes through Norte." },
        { text: "The services above handle audio and text under their own terms." },
      ],
    },
    {
      title: "What Norte doesn't do",
      items: [{ text: "No ads." }, { text: "No selling or renting your data." }, { text: "No tracking on other sites." }],
    },
    {
      title: "Removing things",
      items: [
        { lead: "In the app.", text: "Delete a note, switch off a device, revoke an agent key or disconnect an app. A deleted note is hidden from you and from agents at once. It stays in the database until it's erased." },
        { lead: "Your account.", text: "There's no delete button yet. Ask the person who invited you. Removing your account deletes your sign-in, sessions, settings, devices and app connections, and revokes your agent keys." },
        { lead: "Your cards and notes.", text: "They aren't erased with the account. Ask the same person to erase them too." },
      ],
    },
  ],
} as const
