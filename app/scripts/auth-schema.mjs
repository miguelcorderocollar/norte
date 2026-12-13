// Prints the SQL for Better Auth's tables (core, magic link, jwt, MCP/OAuth provider), for a new migration.
// Usage: node scripts/auth-schema.mjs > /tmp/all.sql, then keep only the tables that aren't in a migration yet.
// 0003_auth.sql has the core and magic-link tables; 0019_mcp_oauth.sql has jwks and the oauth* tables.
import { DatabaseSync } from "node:sqlite"
import { betterAuth } from "better-auth"
import { getMigrations } from "better-auth/db/migration"
import { jwt, magicLink } from "better-auth/plugins"
import { mcp } from "@better-auth/mcp"

const auth = betterAuth({
  database: new DatabaseSync(":memory:"),
  secret: "x".repeat(32),
  baseURL: "http://localhost:5173",
  plugins: [
    magicLink({ sendMagicLink: async () => {} }),
    jwt(),
    mcp({ resource: "http://localhost:5173/mcp", loginPage: "/", consentPage: "/oauth/consent", scopes: ["read", "write", "feedback", "offline_access"] }),
  ],
})
const { compileMigrations } = await getMigrations(auth.options)
console.log(await compileMigrations())
