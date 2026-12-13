// Prints the SQL for Better Auth's tables, for a new migration.
// Usage: node scripts/auth-schema.mjs > migrations/000X_auth.sql
import { DatabaseSync } from "node:sqlite"
import { betterAuth } from "better-auth"
import { getMigrations } from "better-auth/db/migration"
import { magicLink } from "better-auth/plugins"

const auth = betterAuth({
  database: new DatabaseSync(":memory:"),
  secret: "x".repeat(32),
  plugins: [magicLink({ sendMagicLink: async () => {} })],
})
const { compileMigrations } = await getMigrations(auth.options)
console.log(await compileMigrations())
