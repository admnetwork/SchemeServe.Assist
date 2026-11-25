// Load the ss_access verification keys, the issuer, and the audience from Secrets Store.
// The method follows workers/api-framework/src/security.ts in the Workers repo.
//
// Each key slot (A and B) holds JSON null or a bundle:
//   { keyId, notBefore, expiresAt, publicKeyPem }   - an SPKI public key, or
//   { keyId, notBefore, expiresAt, privateKeyPem }  - a PKCS#8 private key, as api-framework uses.
// Each PEM field takes an armored PEM of its own kind, or raw base64 with no armor lines.
// A PEM of the other kind is a KeyConfigError.
// For a private key, the loader derives the public key and keeps no reference to the private key.
// The verifier gets public keys only. Never log a slot value or an error from a store.

export interface SecretBinding {
  get(): Promise<string>;
}

export type KeyEnv = {
  JWT_SIGNING_KEY_A_STORE: SecretBinding;
  JWT_SIGNING_KEY_B_STORE: SecretBinding;
  JWT_AUDIENCE_STORE: SecretBinding;
  JWT_ISSUER_STORE: SecretBinding;
};

// Times are in seconds since the epoch.
export type VerificationKey = { keyId: string; notBefore: number; expiresAt: number; key: CryptoKey };

export type AccessConfig = { keys: VerificationKey[]; issuer: string; audience: string };

// The message never holds provider text or key text.
export class KeyConfigError extends Error {
  constructor() {
    super("The access configuration is unavailable.");
    this.name = "KeyConfigError";
  }
}

const RS512 = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-512" } as const;
const PUBLIC_PEM = /^-----BEGIN PUBLIC KEY-----\s+([A-Za-z0-9+/=\s]+?)\s+-----END PUBLIC KEY-----\s*$/;
const PRIVATE_PEM = /^-----BEGIN PRIVATE KEY-----\s+([A-Za-z0-9+/=\s]+?)\s+-----END PRIVATE KEY-----\s*$/;
const RAW_BASE64 = /^\s*([A-Za-z0-9+/=\s]+?)\s*$/;
const UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;
const CACHE_LIMIT = 4;

// Imported public keys for this isolate. The map key is a SHA-256 digest of the PEM text,
// so the cache holds no key text.
const cache = new Map<string, CryptoKey>();

function der(base64: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(base64.replace(/\s/g, "")), (c) => c.charCodeAt(0));
}

async function digest(text: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

// Return the base64 body of an armored PEM of the given kind, or of raw base64 with no armor lines,
// as privateDer in api-framework accepts. An armored PEM of the other kind is refused.
function body(text: string, armored: RegExp): string {
  const match = armored.exec(text) ?? (text.includes("-----") ? null : RAW_BASE64.exec(text));
  if (!match) throw new Error();
  return match[1]!;
}

async function importPublic(text: string, kind: "public" | "private"): Promise<CryptoKey> {
  const id = await digest(`${kind}:${text}`);
  const cached = cache.get(id);
  if (cached) return cached;
  let key: CryptoKey;
  if (kind === "public") {
    key = await crypto.subtle.importKey("spki", der(body(text, PUBLIC_PEM)), RS512, false, ["verify"]);
  } else {
    // The private key must be extractable to export n and e. It is a local value only.
    const privateKey = await crypto.subtle.importKey("pkcs8", der(body(text, PRIVATE_PEM)), RS512, true, ["sign"]);
    const { kty, n, e } = (await crypto.subtle.exportKey("jwk", privateKey)) as JsonWebKey;
    key = await crypto.subtle.importKey("jwk", { kty, n, e }, RS512, false, ["verify"]);
  }
  if (cache.size >= CACHE_LIMIT) cache.clear();
  cache.set(id, key);
  return key;
}

function utcSeconds(value: unknown): number {
  if (typeof value !== "string" || !UTC.test(value)) return NaN;
  return Date.parse(value) / 1000;
}

async function parseSlot(raw: string): Promise<VerificationKey | null> {
  const value: unknown = JSON.parse(raw);
  if (value === null) return null;
  if (typeof value !== "object" || Array.isArray(value)) throw new Error();
  const slot = value as Record<string, unknown>;
  const notBefore = utcSeconds(slot.notBefore);
  const expiresAt = utcSeconds(slot.expiresAt);
  const kind = slot.publicKeyPem !== undefined ? "public" : "private";
  const pem = kind === "public" ? slot.publicKeyPem : slot.privateKeyPem;
  if (
    typeof slot.keyId !== "string" ||
    !slot.keyId.trim() ||
    typeof pem !== "string" ||
    (slot.publicKeyPem !== undefined && slot.privateKeyPem !== undefined) ||
    !(notBefore < expiresAt)
  ) {
    throw new Error();
  }
  return { keyId: slot.keyId, notBefore, expiresAt, key: await importPublic(pem, kind) };
}

// Read the bindings for each request. Throw KeyConfigError for any fault.
export async function loadAccessConfig(env: KeyEnv): Promise<AccessConfig> {
  try {
    const [a, b, audience, issuer] = await Promise.all([
      env.JWT_SIGNING_KEY_A_STORE.get(),
      env.JWT_SIGNING_KEY_B_STORE.get(),
      env.JWT_AUDIENCE_STORE.get(),
      env.JWT_ISSUER_STORE.get(),
    ]);
    const keys = (await Promise.all([parseSlot(a), parseSlot(b)])).filter((key): key is VerificationKey => key !== null);
    if (!keys.length || !issuer.trim() || !audience.trim()) throw new Error();
    return { keys, issuer, audience };
  } catch {
    // A store error or a parser error can hold key text. Do not keep or show it.
    throw new KeyConfigError();
  }
}
