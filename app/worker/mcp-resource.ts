import type { Env } from "./env"

/** The MCP server's address: the protected resource that OAuth tokens are bound to. */
export const mcpResource = (env: Env, origin: string) => `${new URL(env.BETTER_AUTH_URL || origin).origin}/mcp`
