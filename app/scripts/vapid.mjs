// Generates Web Push (VAPID) keys for .dev.vars or `wrangler secret put`.
const { subtle } = globalThis.crypto
const pair = await subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])
const raw = new Uint8Array(await subtle.exportKey("raw", pair.publicKey))
const jwk = await subtle.exportKey("jwk", pair.privateKey)
const b64url = (b) => Buffer.from(b).toString("base64url")
console.log(`VAPID_PUBLIC_KEY=${b64url(raw)}`)
console.log(`VAPID_PRIVATE_JWK=${JSON.stringify({ kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, d: jwk.d })}`)
