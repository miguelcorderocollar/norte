import { betterAuth, type BetterAuthPlugin } from "better-auth"
import { APIError, createAuthMiddleware } from "better-auth/api"
import { jwt, magicLink } from "better-auth/plugins"
import { mcp } from "@better-auth/mcp"
import { MCP_SCOPE_IDS } from "@shared/model"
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
      html: `<p>Tap to sign in to Norte:</p><p><a href="${url}" style="display:inline-block;padding:12px 20px;border-radius:999px;background:#e0662a;color:#fff;text-decoration:none;font-weight:600">Sign in</a></p><p style="color:#777;font-size:13px">The link works once and expires in 10 minutes. If you didn't ask for it, ignore this email.</p>`,
    }),
  })
  if (!res.ok) throw new APIError("INTERNAL_SERVER_ERROR", { message: `Couldn't send the email (${res.status}).` })
}

/** The MCP server's address: the protected resource that OAuth tokens are bound to. */
export const mcpResource = (env: Env, origin: string) => `${new URL(env.BETTER_AUTH_URL || origin).origin}/mcp`

/** How long an access token lives. A revoked connection stops working at once anyway: every call checks it. */
const ACCESS_TOKEN_SECONDS = 60 * 60
const REFRESH_TOKEN_SECONDS = 60 * 60 * 24 * 90

/**
 * Refresh tokens are only issued when the app asks for `offline_access`, and Claude.ai and ChatGPT
 * don't always. Without one the app would have to sign in again every hour, so every request gets it.
 */
const staysConnected = {
  id: "norte-stays-connected",
  hooks: {
    before: [
      {
        matcher: (ctx: { path?: string }) => ctx.path === "/oauth2/authorize",
        handler: createAuthMiddleware(async (ctx) => {
          const scope = typeof ctx.query?.scope === "string" ? ctx.query.scope : ""
          if (!scope || scope.split(/\s+/).includes("offline_access")) return
          return { context: { query: { ...ctx.query, scope: `${scope} offline_access` } } }
        }),
      },
    ],
  },
} satisfies BetterAuthPlugin

/**
 * Better Auth, one instance per request (env differs per isolate only in tests, but it's cheap).
 * Only allow-listed people get in: GitHub by login, magic links by email.
 */
export function getAuth(env: Env, origin: string) {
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
      // MCP sign-in (#85): Norte is an OAuth 2.1 server for its own /mcp, so Claude.ai, ChatGPT and other
      // remote MCP clients can connect. Sign-in during the flow is the sign-in above, so the allow-list applies.
      jwt({ jwks: { keyPairConfig: { alg: "ES256" } } }),
      mcp({
        resource: mcpResource(env, origin),
        resources: [{ identifier: mcpResource(env, origin), signingAlgorithm: "ES256" }],
        loginPage: "/",
        consentPage: "/oauth/consent",
        scopes: [...MCP_SCOPE_IDS, "offline_access"],
        clientRegistrationDefaultScopes: [...MCP_SCOPE_IDS],
        clientRegistrationAllowedScopes: [...MCP_SCOPE_IDS, "offline_access"],
        grantTypes: ["authorization_code", "refresh_token"],
        // Claude.ai and ChatGPT register themselves. A registration alone gives no access: only
        // an allow-listed person can approve it on the consent screen.
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        accessTokenExpiresIn: ACCESS_TOKEN_SECONDS,
        refreshTokenExpiresIn: REFRESH_TOKEN_SECONDS,
      }),
      staysConnected,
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
