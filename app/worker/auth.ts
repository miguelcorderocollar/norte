import { betterAuth, type BetterAuthPlugin } from "better-auth"
import { APIError, createAuthMiddleware } from "better-auth/api"
import { jwt, magicLink } from "better-auth/plugins"
import { mcp } from "@better-auth/mcp"
import { MCP_SCOPE_IDS } from "@shared/model"
import { MAX_UNAPPROVED_CLIENTS, registrationOpen } from "./connections"
import { buttonEmail, sendEmail } from "./email"
import type { Env } from "./env"
import { claimOwner, emailInvited, githubInvited, markEmailInviteUsed } from "./people"
import { mcpResource } from "./mcp-resource"
import { SESSION_EXPIRES_IN, SESSION_UPDATE_AGE } from "./session"

/** Sends the sign-in link with Resend. Locally, without a key, the link is logged instead. */
async function sendLink(env: Env, email: string, url: string) {
  const foot = "The link works once and expires in 10 minutes. If you didn't ask for it, ignore this email."
  const ok = await sendEmail(env, {
    to: email,
    subject: "Sign in to Norte",
    text: `Tap to sign in to Norte:\n\n${url}\n\n${foot}`,
    html: buttonEmail("Tap to sign in to Norte:", "Sign in", url, foot),
    log: `[norte] magic link for ${email}: ${url}`,
  })
  if (!ok) throw new APIError("INTERNAL_SERVER_ERROR", { message: "Couldn't send the email." })
}

export { mcpResource }
export { requireMcpAuth } from "@better-auth/mcp"

/** How long an access token lives. A revoked connection stops working at once anyway: every call checks it. */
const ACCESS_TOKEN_SECONDS = 60 * 60
const REFRESH_TOKEN_SECONDS = 60 * 60 * 24 * 90

/** Registration is open, and the name is what the consent screen shows. Keep it a name. */
const MAX_CLIENT_NAME = 200

/**
 * Once registration is full, this isolate refuses without asking D1 again for this long (the sweep's interval),
 * so a flood of refused requests can't spend the daily D1 reads instead of the writes.
 */
const REGISTRATION_SHUT_MS = 15 * 60 * 1000

/**
 * Two small rules for the OAuth endpoints.
 * - Registration refuses an absurd `client_name`, and answers 429 once too many unapproved clients
 *   registered in the last day (#116): anyone can register, and each one is a D1 write.
 * - Refresh tokens are only issued when the app asks for `offline_access`, and Claude.ai and ChatGPT
 *   don't always. Without one the app would have to sign in again every hour, so every request gets it.
 */
const oauthRules = (env: Env) => {
  let shutUntil = 0
  const full = () =>
    new APIError("TOO_MANY_REQUESTS", { error: "too_many_registrations", error_description: `More than ${MAX_UNAPPROVED_CLIENTS} unapproved apps registered in the last day. Try again later.` })
  return {
    id: "norte-oauth-rules",
    hooks: {
      before: [
        {
          matcher: (ctx: { path?: string }) => ctx.path === "/oauth2/register",
          handler: createAuthMiddleware(async (ctx) => {
            const name = (ctx.body as { client_name?: unknown } | undefined)?.client_name
            if (typeof name === "string" && name.length > MAX_CLIENT_NAME)
              throw new APIError("BAD_REQUEST", { error: "invalid_client_metadata", error_description: `client_name is longer than ${MAX_CLIENT_NAME} characters` })
            if (Date.now() < shutUntil) throw full()
            if (!(await registrationOpen(env))) {
              shutUntil = Date.now() + REGISTRATION_SHUT_MS
              throw full()
            }
          }),
        },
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
}

/**
 * Better Auth, one instance per isolate and configuration.
 * Only allow-listed or invited people get in (#88): GitHub by login, magic links by email. The env lists
 * (ALLOWED_GITHUB, ALLOWED_EMAILS) are the bootstrap; invites from the admin add to them, read from D1 each time.
 *
 * Building it costs CPU (plugins, adapter, option checks), and its context also holds what the MCP route
 * reuses on every call: the cached signing keys (`jwksCacheKey` is the adapter), so a token check
 * doesn't read `jwks` from D1 or import the key again. So it is cached at module level, keyed on what the
 * config reads. Keying on the `env` object doesn't work: workerd and the dev server hand out a new one per request.
 */
export function getAuth(env: Env, origin: string) {
  const key = [origin, env.BETTER_AUTH_URL, env.BETTER_AUTH_SECRET, env.ALLOWED_GITHUB, env.ALLOWED_EMAILS, env.GITHUB_CLIENT_ID, env.EMAIL_FROM].join("\u0000")
  let auth = cache.get(key)
  if (!auth) cache.set(key, (auth = buildAuth(env, origin)))
  return auth
}

const cache = new Map<string, ReturnType<typeof buildAuth>>()

function buildAuth(env: Env, origin: string) {
  return betterAuth({
    appName: "Norte",
    baseURL: env.BETTER_AUTH_URL || origin,
    basePath: "/api/auth",
    secret: env.BETTER_AUTH_SECRET,
    database: env.DB,
    trustedOrigins: [origin],
    // Names change only through PATCH /api/profile, which checks them (#192). Better Auth's own update-user would let
    // anyone set any name or image URL (a tracking pixel in the admin's People list), so it's off.
    disabledPaths: ["/update-user"],
    session: {
      expiresIn: SESSION_EXPIRES_IN,
      updateAge: SESSION_UPDATE_AGE,
      cookieCache: { enabled: true, maxAge: 5 * 60 },
    },
    // Our migrations own the schema. Better Auth's runtime check reads every table's layout from D1
    // (PRAGMA per table) in each new isolate, which is CPU and D1 reads on every cold request (#83).
    advanced: { database: { validateSchema: false } },
    // GitHub isn't trusted for linking (#88): a GitHub sign-in joins an existing account only when GitHub says the
    // email is verified, so an invited GitHub account can't take over someone else's account by its email.
    account: { accountLinking: { enabled: true, trustedProviders: ["magic-link"] } },
    socialProviders:
      env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET
        ? {
            github: {
              clientId: env.GITHUB_CLIENT_ID,
              clientSecret: env.GITHUB_CLIENT_SECRET,
              mapProfileToUser: async (profile) => {
                if (!(await githubInvited(env, String(profile.login), String(profile.id)))) {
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
      // The app reads its session from the cookie, so get-session doesn't sign a `set-auth-jwt` header too (#83).
      jwt({ jwks: { keyPairConfig: { alg: "ES256" } }, disableSettingJwtHeader: true }),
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
      oauthRules(env),
      magicLink({
        expiresIn: 600,
        sendMagicLink: async ({ email, url }) => {
          // Don't reveal who's allowed: unknown emails get the same response, just no email.
          if (!(await emailInvited(env, email))) return
          await sendLink(env, email, url)
        },
      }),
    ],
    databaseHooks: {
      user: {
        create: {
          before: async (user, ctx) => {
            const viaGithub = ctx?.path?.startsWith("/callback/") ?? false
            if (viaGithub || (await emailInvited(env, user.email))) return { data: user }
            throw new APIError("FORBIDDEN", { message: "Not allowed in Norte." })
          },
          after: async (user) => {
            await claimOwner(env, user.id).catch(() => {})
            await markEmailInviteUsed(env, user.email).catch(() => {})
          },
        },
      },
    },
  })
}

export type Auth = ReturnType<typeof getAuth>
