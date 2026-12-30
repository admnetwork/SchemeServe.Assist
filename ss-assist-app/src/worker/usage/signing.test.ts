import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { AUDIENCE, ISSUER, bundle, makeKeyPair, secret, type TestKeyPair } from "../../../test/jwt";
import { checkAccess } from "../access";
import { loadAccessConfig, type KeyEnv } from "../keys";
import { signSystemToken } from "./signing";

const NOW = 1_800_000_000;
const NAME_CLAIM = "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name";
const USER = { userId: 42, accountId: 7 };

let a: TestKeyPair;
let b: TestKeyPair;

beforeAll(async () => {
  a = await makeKeyPair("a".repeat(40));
  b = await makeKeyPair("b".repeat(40));
});

afterEach(() => vi.restoreAllMocks());

function keyEnv(slotA: string, slotB = "null", issuer = ISSUER, audience = AUDIENCE): KeyEnv {
  return {
    JWT_SIGNING_KEY_A_STORE: secret(slotA),
    JWT_SIGNING_KEY_B_STORE: secret(slotB),
    JWT_ISSUER_STORE: secret(issuer),
    JWT_AUDIENCE_STORE: secret(audience),
  };
}

const iso = (seconds: number): string => new Date(seconds * 1000).toISOString();

function part(token: string | null, index: number): Record<string, unknown> {
  const segment = token!.split(".")[index]!.replace(/-/g, "+").replace(/_/g, "/");
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(segment), (c) => c.charCodeAt(0)))) as Record<string, unknown>;
}

const spyConsole = () => (["log", "info", "warn", "error", "debug"] as const).map((level) => vi.spyOn(console, level).mockImplementation(() => {}));

const kid = (token: string | null): unknown => (token === null ? null : part(token, 0).kid);

describe("signSystemToken claims", () => {
  it("gives exactly the System claims, the two sink permissions, and a life of 120 s", async () => {
    const token = await signSystemToken(keyEnv(bundle(a, "private")), USER, NOW);
    expect(part(token, 0)).toEqual({ alg: "RS512", kid: a.keyId, typ: "JWT" });
    expect(part(token, 1)).toEqual({
      UserId: "42",
      Username: "SchemeServe-ss-assist",
      [NAME_CLAIM]: "SchemeServe-ss-assist",
      MasterAccountId: "7",
      AccountId: "7",
      ClientId: "0",
      TokenType: "FULL",
      AccessGroup: "System",
      "INCLUDE/SYSTEM/LogsApi/logs/sink": "CS",
      "INCLUDE/GLOBAL/LogsApi/logs/sink": "CS",
      iss: ISSUER,
      aud: AUDIENCE,
      iat: NOW,
      nbf: NOW,
      exp: NOW + 120,
    });
  });

  it("uses the user name when it has text", async () => {
    const env = keyEnv(bundle(a, "private"));
    const named = part(await signSystemToken(env, { ...USER, username: "Zoë" }, NOW), 1);
    expect([named.Username, named[NAME_CLAIM]]).toEqual(["Zoë", "Zoë"]);
    expect(part(await signSystemToken(env, { ...USER, username: "  " }, NOW), 1).Username).toBe("SchemeServe-ss-assist");
  });

  it("takes no other field of the caller into the token", async () => {
    const user = { ...USER, AccessGroup: "AdmSuperUsers", "INCLUDE/GLOBAL/CasesApi/cases": "CRUD" };
    const claims = part(await signSystemToken(keyEnv(bundle(a, "private")), user, NOW), 1);
    expect(claims.AccessGroup).toBe("System");
    expect(Object.keys(claims).filter((name) => name.startsWith("INCLUDE/"))).toEqual([
      "INCLUDE/SYSTEM/LogsApi/logs/sink",
      "INCLUDE/GLOBAL/LogsApi/logs/sink",
    ]);
  });

  it.each([
    ["userId", 0],
    ["userId", 1.5],
    ["userId", NaN],
    ["accountId", 0],
    ["accountId", -1],
    ["userId", 2147483648],
    ["accountId", 2147483648],
  ])("gives no token for the %s %s", async (field, value) => {
    expect(await signSystemToken(keyEnv(bundle(a, "private")), { ...USER, [field]: value }, NOW)).toBeNull();
  });

  it("starts at a whole second when the clock has a fraction", async () => {
    const claims = part(await signSystemToken(keyEnv(bundle(a, "private")), USER, NOW + 0.9), 1);
    expect([claims.iat, claims.exp]).toEqual([NOW, NOW + 120]);
  });

  it("signs a new token for each call", async () => {
    const env = keyEnv(bundle(a, "private"));
    const first = await signSystemToken(env, USER, NOW);
    expect(await signSystemToken(env, USER, NOW + 1)).not.toBe(first);
  });
});

describe("signSystemToken key choice", () => {
  const from = (seconds: number) => ({ notBefore: iso(seconds) });

  it("takes the oldest eligible key, in either slot", async () => {
    // The older key has the higher id, so the id rule alone gives the wrong key.
    const older = bundle(b, "private", from(NOW - 200));
    const newer = bundle(a, "private", from(NOW - 100));
    expect(kid(await signSystemToken(keyEnv(older, newer), USER, NOW))).toBe(b.keyId);
    expect(kid(await signSystemToken(keyEnv(newer, older), USER, NOW))).toBe(b.keyId);
  });

  it("takes the lower key id when two keys start together", async () => {
    expect(kid(await signSystemToken(keyEnv(bundle(b, "private"), bundle(a, "private")), USER, NOW))).toBe(a.keyId);
  });

  it("needs a key that is valid for the token life plus 60 s", async () => {
    const until = (seconds: number) => keyEnv(bundle(a, "private", { expiresAt: iso(seconds) }));
    expect(await signSystemToken(until(NOW + 180), USER, NOW)).toBeNull();
    expect(kid(await signSystemToken(until(NOW + 181), USER, NOW))).toBe(a.keyId);
  });

  it("accepts RS512 in the key record, and raw base64 with no armor lines", async () => {
    const raw = a.privatePem.split("\n").filter((line) => line && !line.startsWith("-----")).join("");
    for (const fields of [{ alg: "RS512" }, { privateKeyPem: raw }]) {
      expect(kid(await signSystemToken(keyEnv(bundle(a, "private", {}, fields)), USER, NOW))).toBe(a.keyId);
    }
  });

  const bad: [string, () => string][] = [
    ["an empty slot", () => "null"],
    ["a slot that is not JSON", () => "not json SECRETTEXT"],
    ["a slot that is a list", () => "[]"],
    ["a public key only", () => bundle(a, "public")],
    ["a public key in the private field", () => bundle(a, "private", {}, { privateKeyPem: a.publicPem })],
    ["both key fields", () => bundle(a, "private", {}, { publicKeyPem: a.publicPem })],
    ["a key that is not approved", () => bundle(a, "private", {}, { approvedForSigning: false })],
    ["no approval field", () => bundle(a, "private", {}, { approvedForSigning: undefined })],
    ["an approval that is text", () => bundle(a, "private", {}, { approvedForSigning: "true" })],
    ["an expired key", () => bundle(a, "private", { expiresAt: iso(NOW - 1) })],
    ["a key that has not started", () => bundle(a, "private", { notBefore: iso(NOW + 1) })],
    ["a date that is not UTC", () => bundle(a, "private", { notBefore: "2020-01-01" })],
    ["another algorithm", () => bundle(a, "private", {}, { alg: "ML-DSA-65" })],
    ["an algorithm that is null", () => bundle(a, "private", {}, { alg: null })],
    ["a key id that is not 40 hex characters", () => bundle(a, "private", {}, { keyId: "a".repeat(39) })],
    ["no key id", () => bundle(a, "private", {}, { keyId: " " })],
    ["a key that does not import", () => bundle(a, "private", {}, { privateKeyPem: "-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----\n" })],
  ];

  it.each(bad)("gives no token and writes no log line for %s", async (_name, slot) => {
    const lines = spyConsole();
    expect(await signSystemToken(keyEnv(slot()), USER, NOW)).toBeNull();
    for (const line of lines) expect(line).not.toHaveBeenCalled();
  });

  it.each(bad)("uses the other slot when one slot has %s", async (_name, slot) => {
    expect(kid(await signSystemToken(keyEnv(slot(), bundle(b, "private")), USER, NOW))).toBe(b.keyId);
  });

  it("uses the other slot when the store of one slot fails", async () => {
    const env = keyEnv("null", bundle(b, "private"));
    env.JWT_SIGNING_KEY_A_STORE = { get: () => Promise.reject(new Error("SECRETTEXT")) };
    const lines = spyConsole();
    expect(kid(await signSystemToken(env, USER, NOW))).toBe(b.keyId);
    for (const line of lines) expect(line).not.toHaveBeenCalled();
  });

  it("gives no token with no issuer, no audience, or a failed store", async () => {
    const slot = bundle(a, "private");
    expect(await signSystemToken(keyEnv(slot, "null", " "), USER, NOW)).toBeNull();
    expect(await signSystemToken(keyEnv(slot, "null", ISSUER, ""), USER, NOW)).toBeNull();
    const env = keyEnv(slot);
    env.JWT_ISSUER_STORE = { get: () => Promise.reject(new Error("SECRETTEXT")) };
    const lines = spyConsole();
    expect(await signSystemToken(env, USER, NOW)).toBeNull();
    for (const line of lines) expect(line).not.toHaveBeenCalled();
  });
});

describe("signSystemToken key use", () => {
  it("imports the private key for sign only, and not extractable", async () => {
    const spy = vi.spyOn(crypto.subtle, "importKey");
    await signSystemToken(keyEnv(bundle(a, "private")), USER, NOW);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0]![0]).toBe("pkcs8");
    expect(spy.mock.calls[0]!.slice(3)).toEqual([false, ["sign"]]);
  });

  // The access check verifies the signature first. A System token passes that check, and then its group gives 403.
  // So a System token never opens Assist. A bad signature gives 401.
  it("passes the token check of access.ts, and does not open Assist", async () => {
    const env = keyEnv(bundle(a, "private"), bundle(b, "private"));
    const token = (await signSystemToken(env, USER, NOW))!;
    const check = async (value: string, now = NOW) =>
      checkAccess(
        new Request("https://acme.dev.schemeserve.com/apps/assist/api/session", { headers: { Cookie: `ss_access=${value}` } }),
        { DEPLOYMENT_ENV: "dev" },
        await loadAccessConfig(env),
        now,
      );
    expect(await check(token)).toEqual({ ok: false, status: 403, error: "forbidden" });
    const [header, payload, signature] = token.split(".") as [string, string, string];
    const changed = `${header}.${payload}.${signature[0] === "A" ? "B" : "A"}${signature.slice(1)}`;
    expect(await check(changed)).toEqual({ ok: false, status: 401, error: "unauthenticated" });
    expect(await check(token, NOW + 120)).toEqual({ ok: false, status: 401, error: "unauthenticated" });
  });
});
