import type { Env } from "./env"

/**
 * Sends one email with Resend. Locally, without a key, it's logged instead (the text holds the link to follow).
 * Returns false when Resend refused it.
 */
export async function sendEmail(env: Env, m: { to: string; subject: string; text: string; html: string; log: string }) {
  if (!env.RESEND_API_KEY) {
    console.log(m.log)
    return true
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: env.EMAIL_FROM, to: [m.to], subject: m.subject, text: m.text, html: m.html }),
  })
  return res.ok
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** A button email in Norte's look: one line of text and one link. */
export function buttonEmail(lead: string, label: string, url: string, foot: string) {
  return `<div style="font-family:Overpass,system-ui,-apple-system,'Segoe UI',sans-serif;color:#14191C;font-size:16px;line-height:1.5"><p style="font-size:22px;font-weight:800;letter-spacing:-0.01em;margin:0 0 12px">norte</p><p>${escape(lead)}</p><p><a href="${escape(url)}" style="display:inline-block;padding:12px 20px;border-radius:8px;background:#0B6A8C;color:#fff;text-decoration:none;font-weight:700">${escape(label)}</a></p><p style="color:#4F5C64;font-size:13px">${escape(foot)}</p></div>`
}

/** The invite (#88): a link to the sign-in screen with the address filled in. The magic link itself comes when they ask for it. */
export function sendInvite(env: Env, email: string, origin: string, by: string) {
  const url = `${origin}/?email=${encodeURIComponent(email)}`
  const lead = `${by} invited you to Norte.`
  const foot = "Sign in with this email address. If you weren't expecting this, ignore it."
  return sendEmail(env, {
    to: email,
    subject: "You're invited to Norte",
    text: `${lead}\n\nSign in here:\n\n${url}\n\n${foot}`,
    html: buttonEmail(lead, "Open Norte", url, foot),
    log: `[norte] invite for ${email}: ${url}`,
  })
}
