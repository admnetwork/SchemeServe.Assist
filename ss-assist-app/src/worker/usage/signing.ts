// The System JWT for one delivery to the Arden sink (slice 14, spec "Delivery to Arden").
// The method follows signToken in workers/api-framework/src/security.ts of the Workers repo.
//
// This is the only code that imports a private key to sign. The key is not extractable, and it can only sign.
// The caller gives a user and a site, and no claim. The token can write to the sink and has no other permission.
// Never log a slot value, a token, or an error of a store or of Web Crypto: each can hold key text.
// Never cache or store the token.

import type { KeyEnv, SecretBinding } from "../keys";

// The verified user and site of the request.
export type SystemTokenUser = { userId: number; accountId: number; username?: string };

type SigningSlot = { keyId: string; notBefore: number; expiresAt: number; alg: Algorithm; pem: string };

const TOKEN_LIFE_SECONDS = 120;
const KEY_MARGIN_SECONDS = 60;
const SERVICE_NAME = "SchemeServe-ss-assist";
// Core sets this .NET name claim on its own tokens (SchemeServe.BaseApi/Auth/Services/JwtTokenService.cs:508).
const NAME_CLAIM = "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name";

// The algorithms that Assist may sign with, by the `alg` of the key record. A record with no `alg` is RS512, because
// the slots hold RSA keys only today.
const ALGORITHMS = { RS512: { name: "RSASSA-PKCS1-v1_5", hash: "SHA-512" } } as const;
type Algorithm = keyof typeof ALGORITHMS;

const PRIVATE_PEM = /^-----BEGIN PRIVATE KEY-----\s+([A-Za-z0-9+/=\s]+?)\s+-----END PRIVATE KEY-----\s*$/;
// Each signer of the platform needs this form (signing-key-bundle.ts in api-framework).
const KEY_ID = /^[A-Fa-f0-9]{40}$/;
const RAW_BASE64 = /^\s*([A-Za-z0-9+/=\s]+?)\s*$/;
const UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;

function utcSeconds(value: unknown): number {
  return typeof value === "string" && UTC.test(value) ? Date.parse(value) / 1000 : NaN;
}

function base64Url(bytes: Uint8Array): string {
  const text = btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));
  return text.replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

const jsonPart = (value: unknown): string => base64Url(new TextEncoder().encode(JSON.stringify(value)));

// Core reads each id as a 32-bit integer.
const positiveId = (value: number): boolean => Number.isSafeInteger(value) && value > 0 && value <= 2147483647;

// Read one slot. Null means that the slot has no key to sign with. One bad slot does not stop the other one.
async function readSlot(store: SecretBinding): Promise<SigningSlot | null> {
  try {
    const slot = JSON.parse(await store.get()) as Record<string, unknown> | null;
    if (slot === null || slot.approvedForSigning !== true || slot.publicKeyPem !== undefined) return null;
    const { keyId, privateKeyPem: pem, alg = "RS512" } = slot;
    if (typeof keyId !== "string" || !KEY_ID.test(keyId) || typeof pem !== "string") return null;
    if (typeof alg !== "string" || !Object.hasOwn(ALGORITHMS, alg)) return null;
    return { keyId, pem, alg: alg as Algorithm, notBefore: utcSeconds(slot.notBefore), expiresAt: utcSeconds(slot.expiresAt) };
  } catch {
    return null;
  }
}

async function importPrivate(slot: SigningSlot): Promise<CryptoKey | null> {
  const match = PRIVATE_PEM.exec(slot.pem) ?? (slot.pem.includes("-----") ? null : RAW_BASE64.exec(slot.pem));
  if (match === null) return null;
  try {
    const der = Uint8Array.from(atob(match[1]!.replace(/\s/g, "")), (c) => c.charCodeAt(0));
    return await crypto.subtle.importKey("pkcs8", der, ALGORITHMS[slot.alg], false, ["sign"]);
  } catch {
    return null;
  }
}

// Sign a token for one delivery. Null means that there is no token: no usable key, no issuer or audience, or a user or
// site that is not a positive id. It never throws.
export async function signSystemToken(env: KeyEnv, user: SystemTokenUser, now: number = Date.now() / 1000): Promise<string | null> {
  if (!positiveId(user.userId) || !positiveId(user.accountId)) return null;
  try {
    const [a, b, audience, issuer] = await Promise.all([
      readSlot(env.JWT_SIGNING_KEY_A_STORE),
      readSlot(env.JWT_SIGNING_KEY_B_STORE),
      env.JWT_AUDIENCE_STORE.get(),
      env.JWT_ISSUER_STORE.get(),
    ]);
    if (!audience.trim() || !issuer.trim()) return null;

    // The oldest key first, as every signer of the platform does. NaN dates fail both compares.
    const start = Math.floor(now);
    const eligible = [a, b]
      .filter((slot): slot is SigningSlot => slot !== null)
      .filter((slot) => slot.notBefore <= start && slot.expiresAt > start + TOKEN_LIFE_SECONDS + KEY_MARGIN_SECONDS)
      .sort((x, y) => x.notBefore - y.notBefore || x.keyId.localeCompare(y.keyId));

    const username = user.username?.trim() || SERVICE_NAME;
    const claims = {
      UserId: String(user.userId),
      Username: username,
      [NAME_CLAIM]: username,
      MasterAccountId: String(user.accountId),
      AccountId: String(user.accountId),
      ClientId: "0",
      TokenType: "FULL",
      AccessGroup: "System",
      "INCLUDE/SYSTEM/LogsApi/logs/sink": "CS",
      "INCLUDE/GLOBAL/LogsApi/logs/sink": "CS",
      iss: issuer,
      aud: audience,
      iat: start,
      nbf: start,
      exp: start + TOKEN_LIFE_SECONDS,
    };

    for (const slot of eligible) {
      const key = await importPrivate(slot);
      if (key === null) continue;
      const data = `${jsonPart({ alg: slot.alg, kid: slot.keyId, typ: "JWT" })}.${jsonPart(claims)}`;
      const signature = await crypto.subtle.sign(ALGORITHMS[slot.alg].name, key, new TextEncoder().encode(data));
      return `${data}.${base64Url(new Uint8Array(signature))}`;
    }
    return null;
  } catch {
    return null;
  }
}
