import { betterAuth } from "better-auth"
import { APIError } from "better-auth/api"
import { magicLink } from "better-auth/plugins"
import type { Env } from "./env"

const list = (v?: string) =>
  (v ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)

/** Sends the sign-in link with Resend. Locally, without a key, the link is logged instead. */
async function sendLink(env: Env, email: string, url: string) {
  if (!env.RESEND_API_KEY) {
    console.log(`[norte] magic link for ${email}: ${url}`)
    return
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: env.EMAIL_FROM,
      to: [email],
      subject: "Sign in to Norte",
      text: `Tap to sign in to Norte:\n\n${url}\n\nThe link works once and expires in 10 minutes. If you didn't ask for it, ignore this email.`,
      html: `<div style="font-family:Overpass,system-ui,-apple-system,'Segoe UI',sans-serif;color:#14191C;font-size:16px;line-height:1.5"><p style="font-size:22px;font-weight:800;letter-spacing:-0.01em;margin:0 0 12px">norte</p><p>Tap to sign in to Norte:</p><p><a href="${url}" style="display:inline-block;padding:12px 20px;border-radius:8px;background:#0B6A8C;color:#fff;text-decoration:none;font-weight:700">Sign in</a></p><p style="color:#4F5C64;font-size:13px">The link works once and expires in 10 minutes. If you didn't ask for it, ignore this email.</p>`,
    }),
  })
  if (!res.ok) throw new APIError("INTERNAL_SERVER_ERROR", { message: `Couldn't send the email (${res.status}).` })
}

/**
 * Better Auth, cached per env and origin.
 * Only allow-listed people get in: GitHub by login, magic links by email.
 */
export function getAuth(env: Env, origin: string) {
  // Building Better Auth costs CPU on every call (plugins, adapter, option checks). The config only
  // depends on env and origin, so keep one instance per isolate and origin.
  let byOrigin = cache.get(env)
  if (!byOrigin) cache.set(env, (byOrigin = new Map()))
  let auth = byOrigin.get(origin)
  if (!auth) byOrigin.set(origin, (auth = buildAuth(env, origin)))
  return auth
}

const cache = new WeakMap<Env, Map<string, ReturnType<typeof buildAuth>>>()

function buildAuth(env: Env, origin: string) {
  const allowedGithub = list(env.ALLOWED_GITHUB)
  const allowedEmails = list(env.ALLOWED_EMAILS)
  return betterAuth({
    appName: "Norte",
    baseURL: env.BETTER_AUTH_URL || origin,
    basePath: "/api/auth",
    secret: env.BETTER_AUTH_SECRET,
    database: env.DB,
    trustedOrigins: [origin],
    session: {
      expiresIn: 60 * 60 * 24 * 90, // 90 days: it's your phone
      updateAge: 60 * 60 * 24,
      cookieCache: { enabled: true, maxAge: 5 * 60 },
    },
    account: { accountLinking: { enabled: true, trustedProviders: ["github", "magic-link"] } },
    socialProviders:
      env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET
        ? {
            github: {
              clientId: env.GITHUB_CLIENT_ID,
              clientSecret: env.GITHUB_CLIENT_SECRET,
              mapProfileToUser: (profile) => {
                if (!allowedGithub.includes(String(profile.login).toLowerCase())) {
                  throw new APIError("FORBIDDEN", { message: "This GitHub account isn't allowed in Norte." })
                }
                return {}
              },
            },
          }
        : undefined,
    plugins: [
      magicLink({
        expiresIn: 600,
        sendMagicLink: async ({ email, url }) => {
          // Don't reveal who's allowed: unknown emails get the same response, just no email.
          if (!allowedEmails.includes(email.toLowerCase())) return
          await sendLink(env, email, url)
        },
      }),
    ],
    databaseHooks: {
      user: {
        create: {
          before: async (user, ctx) => {
            const viaGithub = ctx?.path?.startsWith("/callback/") ?? false
            if (viaGithub || allowedEmails.includes(user.email.toLowerCase())) return { data: user }
            throw new APIError("FORBIDDEN", { message: "Not allowed in Norte." })
          },
        },
      },
    },
  })
}

export type Auth = ReturnType<typeof getAuth>
