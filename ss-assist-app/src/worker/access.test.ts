import { beforeAll, describe, expect, it } from "vitest";
import {
  AUDIENCE,
  ISSUER,
  base64Url,
  bundle,
  makeKeyPair,
  now,
  secret,
  signToken,
  validClaims,
  type TestKeyPair,
} from "../../test/jwt";
import { checkAccess, isLocalDev } from "./access";
import { loadAccessConfig, type AccessConfig } from "./keys";

let a: TestKeyPair;
let b: TestKeyPair;
let other: TestKeyPair;
let config: AccessConfig;

beforeAll(async () => {
  a = await makeKeyPair("a".repeat(40));
  b = await makeKeyPair("b".repeat(40));
  other = await makeKeyPair("a".repeat(40));
  config = await loadAccessConfig({
    JWT_SIGNING_KEY_A_STORE: secret(bundle(a, "public")),
    JWT_SIGNING_KEY_B_STORE: secret(bundle(b, "private")),
    JWT_ISSUER_STORE: secret(ISSUER),
    JWT_AUDIENCE_STORE: secret(AUDIENCE),
  });
});

const ENV = { DEPLOYMENT_ENV: "dev" };
const URL_DEV = "https://acme.dev.schemeserve.com/apps/assist/";

function request(cookie?: string, headers: Record<string, string> = {}): Request {
  const all = new Headers(headers);
  if (cookie !== undefined) all.set("Cookie", cookie);
  return new Request(URL_DEV, { headers: all });
}

async function check(token: string | undefined, conf: AccessConfig = config) {
  return checkAccess(request(token === undefined ? undefined : `theme=dark; ss_access=${token}; other=1`), ENV, conf);
}

describe("checkAccess", () => {
  it("allows a valid token from an allowed group", async () => {
    const result = await check(await signToken(a));
    expect(result).toEqual({ ok: true, userId: 42, accountId: null, accessGroup: "Administrators", environment: "dev" });
  });

  it("reads the account id from MasterAccountId", async () => {
    const result = await check(await signToken(a, validClaims({ MasterAccountId: "7" })));
    expect(result).toMatchObject({ ok: true, accountId: 7 });
  });

  it("gives no account id for a MasterAccountId that is not a positive id", async () => {
    for (const value of ["0", "-1", "abc", "1.5"]) {
      const result = await check(await signToken(a, validClaims({ MasterAccountId: value })));
      expect(result).toMatchObject({ ok: true, accountId: null });
    }
  });

  it("allows AdmSuperUsers", async () => {
    const result = await check(await signToken(a, validClaims({ AccessGroup: "AdmSuperUsers" })));
    expect(result.ok).toBe(true);
  });

  it("reads accessGroup when AccessGroup is absent", async () => {
    const claims = validClaims({ AccessGroup: undefined, accessGroup: "AdmSuperUsers" });
    expect((await check(await signToken(a, claims))).ok).toBe(true);
  });

  it("allows a group list with an allowed member", async () => {
    for (const group of ["Users,Administrators", "Users | AdmSuperUsers", "Users Administrators"]) {
      const result = await check(await signToken(a, validClaims({ AccessGroup: group })));
      expect(result).toMatchObject({ ok: true, accessGroup: group });
    }
  });

  it("answers 403 for a valid token with the wrong group", async () => {
    for (const group of ["Users", "AdministratorsX", "administrators", "Admin"]) {
      const result = await check(await signToken(a, validClaims({ AccessGroup: group })));
      expect(result).toEqual({ ok: false, status: 403, error: "forbidden" });
    }
  });

  it("answers 403 limited-token for a token that is not FULL", async () => {
    // Core gives AdmSuperUsers a GRACE token when two-factor sign-in is not set up.
    for (const type of ["GRACE", "PASSWORD", "2FA", "PIN", "full", undefined]) {
      const claims = validClaims({ AccessGroup: "AdmSuperUsers", TokenType: type });
      const result = await check(await signToken(a, claims));
      expect(result).toEqual({ ok: false, status: 403, error: "limited-token" });
    }
  });

  it("answers 401 for a token with no group", async () => {
    const result = await check(await signToken(a, validClaims({ AccessGroup: undefined })));
    expect(result).toMatchObject({ ok: false, status: 401 });
  });

  it("answers 401 for a token with no user id", async () => {
    const result = await check(await signToken(a, validClaims({ UserId: undefined })));
    expect(result).toMatchObject({ ok: false, status: 401 });
  });

  it("answers 401 for a user id that is not one positive id", async () => {
    for (const claims of [{ sub: "43" }, { UserId: true }, { UserId: "4e1" }, { UserId: "0" }, { UserId: "2147483648" }]) {
      expect(await check(await signToken(a, validClaims(claims)))).toMatchObject({ ok: false, status: 401 });
    }
  });

  it("answers 401 with no cookie", async () => {
    expect(await check(undefined)).toEqual({ ok: false, status: 401, error: "unauthenticated" });
    expect(await checkAccess(request("theme=dark"), ENV, config)).toMatchObject({ ok: false, status: 401 });
  });

  it("answers 401 for two or more ss_access cookie entries", async () => {
    const token = await signToken(a);
    for (const cookie of [
      `ss_access=${token}; ss_access=${token}`,
      `ss_access=${token}; theme=dark; ss_access=other`,
      `ss_access=; ss_access=${token}`,
    ]) {
      expect(await checkAccess(request(cookie), ENV, config)).toMatchObject({ ok: false, status: 401 });
    }
  });

  it("reads the token from the Cookie header only", async () => {
    const token = await signToken(a);
    const result = await checkAccess(request(undefined, { Authorization: `Bearer ${token}` }), ENV, config);
    expect(result).toMatchObject({ ok: false, status: 401 });
  });

  it("answers 401 for an expired token", async () => {
    expect(await check(await signToken(a, validClaims({ exp: now() - 1 })))).toMatchObject({ ok: false, status: 401 });
  });

  it("answers 401 for a token with no exp", async () => {
    expect(await check(await signToken(a, validClaims({ exp: undefined })))).toMatchObject({ ok: false, status: 401 });
  });

  it("allows nbf up to 30 s in the future and refuses it beyond", async () => {
    expect((await check(await signToken(a, validClaims({ nbf: now() + 20 })))).ok).toBe(true);
    expect(await check(await signToken(a, validClaims({ nbf: now() + 120 })))).toMatchObject({ ok: false, status: 401 });
  });

  it("allows a token with no nbf, answers 401 for an nbf that is not a date, and reads a date sent as text", async () => {
    expect((await check(await signToken(a, validClaims({ nbf: undefined })))).ok).toBe(true);
    expect(await check(await signToken(a, validClaims({ nbf: "soon" })))).toMatchObject({ ok: false, status: 401 });
    expect((await check(await signToken(a, validClaims({ nbf: String(now() - 10), exp: String(now() + 600) })))).ok).toBe(true);
  });

  it("answers 401 for a wrong iss", async () => {
    expect(await check(await signToken(a, validClaims({ iss: "https://other.test" })))).toMatchObject({ ok: false, status: 401 });
  });

  it("answers 401 for a wrong aud and allows an aud array with the expected value", async () => {
    expect(await check(await signToken(a, validClaims({ aud: "other" })))).toMatchObject({ ok: false, status: 401 });
    expect(await check(await signToken(a, validClaims({ aud: ["other"] })))).toMatchObject({ ok: false, status: 401 });
    expect((await check(await signToken(a, validClaims({ aud: ["other", AUDIENCE] })))).ok).toBe(true);
    expect(await check(await signToken(a, validClaims({ aud: `${AUDIENCE}-other` })))).toMatchObject({ ok: false, status: 401 });
    expect(await check(await signToken(a, validClaims({ aud: [AUDIENCE, 5] })))).toMatchObject({ ok: false, status: 401 });
  });

  it("answers 401 for alg HS256 and alg none", async () => {
    const body = base64Url(JSON.stringify(validClaims()));
    const hs = `${base64Url(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${body}.${base64Url("sig")}`;
    const none = `${base64Url(JSON.stringify({ alg: "none", typ: "JWT" }))}.${body}.`;
    expect(await check(hs)).toMatchObject({ ok: false, status: 401 });
    expect(await check(none)).toMatchObject({ ok: false, status: 401 });
    expect(await check(await signToken(a, validClaims(), { alg: "RS256" }))).toMatchObject({ ok: false, status: 401 });
  });

  it("answers 401 for a crit header", async () => {
    expect(await check(await signToken(a, validClaims(), { crit: ["exp"] }))).toMatchObject({ ok: false, status: 401 });
  });

  it("answers 401 for a bad signature", async () => {
    expect(await check(await signToken(other))).toMatchObject({ ok: false, status: 401 });
    const [h, p, s] = (await signToken(a)).split(".");
    const flipped = `${h}.${p}.${s!.startsWith("A") ? "B" : "A"}${s!.slice(1)}`;
    expect(await check(flipped)).toMatchObject({ ok: false, status: 401 });
  });

  it("answers 401 for a malformed cookie and never throws", async () => {
    for (const token of ["", "abc", "a.b", "a.b.c", "!!.??.%%", `${base64Url("[]")}.${base64Url("{}")}.x`, "x".repeat(70000)]) {
      expect(await check(token)).toMatchObject({ ok: false, status: 401 });
    }
  });

  it("answers 401 for a signed token that is too long or has a fourth part", async () => {
    expect(await check(await signToken(a, validClaims({ pad: "x".repeat(70000) })))).toMatchObject({ ok: false, status: 401 });
    expect(await check(`${await signToken(a)}.x`)).toMatchObject({ ok: false, status: 401 });
  });

  it("verifies with key B when the token names key B", async () => {
    expect((await check(await signToken(b))).ok).toBe(true);
  });

  it("tries both keys when the token has no kid", async () => {
    expect((await check(await signToken(b, validClaims(), { kid: undefined }))).ok).toBe(true);
  });

  it("answers 401 for an unknown kid or a non-string kid", async () => {
    expect(await check(await signToken(a, validClaims(), { kid: "c".repeat(40) }))).toMatchObject({ ok: false, status: 401 });
    expect(await check(await signToken(a, validClaims(), { kid: 7 }))).toMatchObject({ ok: false, status: 401 });
  });

  it("does not use a key outside its validity window", async () => {
    for (const dates of [
      { notBefore: "2020-01-01T00:00:00Z", expiresAt: "2021-01-01T00:00:00Z" },
      { notBefore: "2090-01-01T00:00:00Z", expiresAt: "2091-01-01T00:00:00Z" },
    ]) {
      const outside = await loadAccessConfig({
        JWT_SIGNING_KEY_A_STORE: secret(bundle(a, "public", dates)),
        JWT_SIGNING_KEY_B_STORE: secret("null"),
        JWT_ISSUER_STORE: secret(ISSUER),
        JWT_AUDIENCE_STORE: secret(AUDIENCE),
      });
      expect(await check(await signToken(a), outside)).toMatchObject({ ok: false, status: 401 });
    }
  });

  it("ignores the cookie from an untrusted Origin", async () => {
    const token = await signToken(a);
    const cookie = `ss_access=${token}`;
    expect((await checkAccess(request(cookie, { Origin: "https://acme.dev.schemeserve.com" }), ENV, config)).ok).toBe(true);
    expect((await checkAccess(request(cookie, { Origin: "http://localhost:5174" }), ENV, config)).ok).toBe(true);
    for (const origin of ["https://evil.example", "http://acme.dev.schemeserve.com", "https://acme.dev.schemeserve.com:8443", "https://acme.dev.schemeserve.com/x", "null"]) {
      expect(await checkAccess(request(cookie, { Origin: origin }), ENV, config)).toMatchObject({ ok: false, status: 401 });
    }
  });
});

describe("isLocalDev", () => {
  it("is true only for dev over HTTP on a loopback host", () => {
    for (const host of ["localhost:5173", "127.0.0.1:8787", "[::1]:5173", "localhost"]) {
      expect(isLocalDev(new URL(`http://${host}/apps/assist/`), { DEPLOYMENT_ENV: "dev" })).toBe(true);
    }
  });

  it("is false for labs, beta, or live on loopback", () => {
    for (const name of ["labs", "beta", "live", "", "DEV"]) {
      expect(isLocalDev(new URL("http://localhost:5173/apps/assist/"), { DEPLOYMENT_ENV: name })).toBe(false);
    }
  });

  it("is false for dev on HTTPS or a non-loopback host", () => {
    for (const url of [
      "https://localhost/apps/assist/",
      "http://acme.dev.schemeserve.com/apps/assist/",
      "http://localhost.evil.example/apps/assist/",
      "http://127.0.0.2/apps/assist/",
    ]) {
      expect(isLocalDev(new URL(url), { DEPLOYMENT_ENV: "dev" })).toBe(false);
    }
  });
});
