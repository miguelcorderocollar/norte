import { MCP_SCOPE_IDS } from "@shared/model"
import type { Env } from "./env"
import { mcpResource } from "./mcp-resource"
import { authIssuer } from "./oauth-token"

/**
 * The two OAuth discovery documents MCP clients read before they sign in or refresh (#83): protected-resource
 * metadata (RFC 9728) and authorization-server metadata (RFC 8414). They depend only on Norte's address, so
 * they're served here without loading Better Auth, which costs a new isolate about 40 ms of CPU.
 *
 * Only GET and HEAD on the exact paths Better Auth serves are answered; anything else (other methods, other
 * paths) returns null and goes to Better Auth as before. oauth-metadata.test.ts compares every answer with
 * Better Auth's, byte for byte, so a Better Auth upgrade that changes them fails the tests instead of drifting.
 */
export function oauthMetadata(env: Env, origin: string, method: string, path: string): Response | null {
  if (method !== "GET" && method !== "HEAD") return null
  const issuer = authIssuer(env, origin)
  const resource = mcpResource(env, origin)
  let doc: object
  if (path === PRM || path === PRM + new URL(resource).pathname) doc = protectedResource(resource, issuer)
  else if (path === `${ASM}${new URL(issuer).pathname}`) doc = authorizationServer(issuer)
  else return null
  const headers = { "cache-control": "public, max-age=15, stale-while-revalidate=15, stale-if-error=86400", "content-type": "application/json" }
  return new Response(method === "HEAD" ? null : JSON.stringify(doc), { status: 200, headers })
}

const PRM = "/.well-known/oauth-protected-resource"
const ASM = "/.well-known/oauth-authorization-server"

/** Better Auth's DPoP proof algorithms, and the client-authentication JWT algorithms it accepts. */
const DPOP_ALGS = ["EdDSA", "ES256", "ES512", "PS256", "RS256"]
const AUTH_JWT_ALGS = ["RS256", "RS384", "RS512", "PS256", "PS384", "PS512", "ES256", "ES384", "ES512", "EdDSA"]
const CLIENT_AUTH = ["client_secret_basic", "client_secret_post", "private_key_jwt"]

const protectedResource = (resource: string, issuer: string) => ({
  resource,
  authorization_servers: [issuer],
  bearer_methods_supported: ["header"],
  dpop_signing_alg_values_supported: DPOP_ALGS,
  scopes_supported: [...MCP_SCOPE_IDS],
})

const authorizationServer = (issuer: string) => ({
  scopes_supported: [...MCP_SCOPE_IDS, "offline_access"],
  issuer,
  authorization_endpoint: `${issuer}/oauth2/authorize`,
  token_endpoint: `${issuer}/oauth2/token`,
  jwks_uri: `${issuer}/jwks`,
  registration_endpoint: `${issuer}/oauth2/register`,
  introspection_endpoint: `${issuer}/oauth2/introspect`,
  revocation_endpoint: `${issuer}/oauth2/revoke`,
  response_types_supported: ["code"],
  response_modes_supported: ["query"],
  grant_types_supported: ["authorization_code", "refresh_token"],
  token_endpoint_auth_methods_supported: ["none", ...CLIENT_AUTH],
  token_endpoint_auth_signing_alg_values_supported: AUTH_JWT_ALGS,
  introspection_endpoint_auth_methods_supported: CLIENT_AUTH,
  introspection_endpoint_auth_signing_alg_values_supported: AUTH_JWT_ALGS,
  revocation_endpoint_auth_methods_supported: CLIENT_AUTH,
  revocation_endpoint_auth_signing_alg_values_supported: AUTH_JWT_ALGS,
  code_challenge_methods_supported: ["S256"],
  authorization_response_iss_parameter_supported: true,
  dpop_signing_alg_values_supported: DPOP_ALGS,
  backchannel_logout_supported: true,
  backchannel_logout_session_supported: true,
})
