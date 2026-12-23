// Test helpers for RS512 tokens. Each key pair is generated with Web Crypto for the test run.
// No real key or real token is used.

export const ISSUER = "https://issuer.test";
export const AUDIENCE = "assist-test";

const ALGORITHM = {
  name: "RSASSA-PKCS1-v1_5",
  hash: "SHA-512",
  modulusLength: 2048,
  publicExponent: new Uint8Array([1, 0, 1]),
} as const;

export type TestKeyPair = {
  keyId: string;
  privateKey: CryptoKey;
  publicPem: string;
  privatePem: string;
};

function base64(bytes: ArrayBuffer | Uint8Array): string {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return btoa(Array.from(view, (byte) => String.fromCharCode(byte)).join(""));
}

export function base64Url(value: string | Uint8Array | ArrayBuffer): string {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  return base64(bytes).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function pem(label: string, der: ArrayBuffer): string {
  const body = base64(der).match(/.{1,64}/g)!.join("\n");
  return `-----BEGIN ${label}-----\n${body}\n-----END ${label}-----\n`;
}

export async function makeKeyPair(keyId: string): Promise<TestKeyPair> {
  const pair = (await crypto.subtle.generateKey(ALGORITHM, true, ["sign", "verify"])) as CryptoKeyPair;
  const spki = (await crypto.subtle.exportKey("spki", pair.publicKey)) as ArrayBuffer;
  const pkcs8 = (await crypto.subtle.exportKey("pkcs8", pair.privateKey)) as ArrayBuffer;
  return {
    keyId,
    privateKey: pair.privateKey,
    publicPem: pem("PUBLIC KEY", spki),
    privatePem: pem("PRIVATE KEY", pkcs8),
  };
}

export const now = (): number => Math.floor(Date.now() / 1000);

export function validClaims(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    iss: ISSUER,
    aud: AUDIENCE,
    exp: now() + 600,
    nbf: now() - 10,
    UserId: "42",
    AccessGroup: "Administrators",
    TokenType: "FULL",
    ...overrides,
  };
}

// Sign a token with RS512. `header` replaces or adds header fields. A field set to undefined is removed.
export async function signToken(
  pair: TestKeyPair,
  claims: Record<string, unknown> = validClaims(),
  header: Record<string, unknown> = {},
): Promise<string> {
  const fullHeader: Record<string, unknown> = { alg: "RS512", typ: "JWT", kid: pair.keyId, ...header };
  for (const key of Object.keys(fullHeader)) if (fullHeader[key] === undefined) delete fullHeader[key];
  const data = `${base64Url(JSON.stringify(fullHeader))}.${base64Url(JSON.stringify(claims))}`;
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, new TextEncoder().encode(data));
  return `${data}.${base64Url(signature)}`;
}

// A Secrets Store slot value in the api-framework bundle shape, with the public or the private key.
// `fields` replaces or adds slot fields. A field set to undefined is removed.
export function bundle(
  pair: TestKeyPair,
  kind: "public" | "private",
  window: { notBefore?: string; expiresAt?: string } = {},
  fields: Record<string, unknown> = {},
): string {
  return JSON.stringify({
    keyId: pair.keyId,
    notBefore: window.notBefore ?? "2020-01-01T00:00:00Z",
    expiresAt: window.expiresAt ?? "2099-01-01T00:00:00Z",
    approvedForSigning: true,
    ...(kind === "public" ? { publicKeyPem: pair.publicPem } : { privateKeyPem: pair.privatePem }),
    ...fields,
  });
}

export function secret(value: string): { get(): Promise<string> } {
  return { get: async () => value };
}
