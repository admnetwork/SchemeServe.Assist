import { beforeAll, describe, expect, it } from "vitest";
import { AUDIENCE, ISSUER, bundle, makeKeyPair, secret, type TestKeyPair } from "../../test/jwt";
import { KeyConfigError, loadAccessConfig, type KeyEnv } from "./keys";

let a: TestKeyPair;
let b: TestKeyPair;

beforeAll(async () => {
  a = await makeKeyPair("a".repeat(40));
  b = await makeKeyPair("b".repeat(40));
});

function keyEnv(slotA: string, slotB: string, issuer = ISSUER, audience = AUDIENCE): KeyEnv {
  return {
    JWT_SIGNING_KEY_A_STORE: secret(slotA),
    JWT_SIGNING_KEY_B_STORE: secret(slotB),
    JWT_ISSUER_STORE: secret(issuer),
    JWT_AUDIENCE_STORE: secret(audience),
  };
}

describe("loadAccessConfig", () => {
  it("loads a public key (SPKI PEM) bundle", async () => {
    const config = await loadAccessConfig(keyEnv(bundle(a, "public"), "null"));
    expect(config.issuer).toBe(ISSUER);
    expect(config.audience).toBe(AUDIENCE);
    expect(config.keys).toHaveLength(1);
    expect(config.keys[0]!.keyId).toBe(a.keyId);
    expect(config.keys[0]!.key.type).toBe("public");
    expect(config.keys[0]!.key.usages).toEqual(["verify"]);
  });

  it("derives a public key from a PKCS#8 private key bundle", async () => {
    const config = await loadAccessConfig(keyEnv(bundle(a, "private"), bundle(b, "private")));
    expect(config.keys.map((key) => key.keyId)).toEqual([a.keyId, b.keyId]);
    for (const key of config.keys) {
      expect(key.key.type).toBe("public");
      expect(key.key.usages).toEqual(["verify"]);
    }
  });

  it("accepts raw base64 with no armor lines for both key kinds", async () => {
    const raw = (pem: string) => pem.split("\n").filter((line) => line && !line.startsWith("-----")).join("");
    for (const field of ["publicKeyPem", "privateKeyPem"] as const) {
      const value = JSON.parse(bundle(a, field === "publicKeyPem" ? "public" : "private")) as Record<string, string>;
      value[field] = raw(value[field]!);
      const config = await loadAccessConfig(keyEnv(JSON.stringify(value), "null"));
      expect(config.keys[0]!.key.type).toBe("public");
      expect(config.keys[0]!.key.usages).toEqual(["verify"]);
    }
  });

  it("fails when the PEM kind does not match the field", async () => {
    const swapped = [
      { ...JSON.parse(bundle(a, "public")), publicKeyPem: a.privatePem },
      { ...JSON.parse(bundle(a, "private")), privateKeyPem: a.publicPem },
    ];
    for (const value of swapped) {
      await expect(loadAccessConfig(keyEnv(JSON.stringify(value), "null"))).rejects.toBeInstanceOf(KeyConfigError);
    }
  });

  it("keeps the validity window of each key in seconds", async () => {
    const config = await loadAccessConfig(
      keyEnv(bundle(a, "public", { notBefore: "2030-01-01T00:00:00Z", expiresAt: "2031-01-01T00:00:00Z" }), "null"),
    );
    expect(config.keys[0]!.notBefore).toBe(Date.parse("2030-01-01T00:00:00Z") / 1000);
    expect(config.keys[0]!.expiresAt).toBe(Date.parse("2031-01-01T00:00:00Z") / 1000);
  });

  it("caches the imported key for the isolate", async () => {
    const first = await loadAccessConfig(keyEnv(bundle(a, "public"), "null"));
    const second = await loadAccessConfig(keyEnv(bundle(a, "public"), "null"));
    expect(second.keys[0]!.key).toBe(first.keys[0]!.key);
  });

  it("fails when both slots are empty", async () => {
    await expect(loadAccessConfig(keyEnv("null", "null"))).rejects.toBeInstanceOf(KeyConfigError);
  });

  it("fails when the issuer or the audience is empty", async () => {
    await expect(loadAccessConfig(keyEnv(bundle(a, "public"), "null", " "))).rejects.toBeInstanceOf(KeyConfigError);
    await expect(loadAccessConfig(keyEnv(bundle(a, "public"), "null", ISSUER, ""))).rejects.toBeInstanceOf(KeyConfigError);
  });

  it("fails without key text in the error for a bad bundle", async () => {
    const bad = JSON.stringify({ keyId: a.keyId, privateKeyPem: "-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----" });
    for (const slot of [bad, a.privatePem, "{", JSON.stringify({ keyId: "", publicKeyPem: a.publicPem })]) {
      const error = await loadAccessConfig(keyEnv(slot, "null")).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(KeyConfigError);
      expect(String((error as Error).message)).not.toContain("AAAA");
      expect(String((error as Error).message)).not.toContain(a.privatePem.split("\n")[1]!);
    }
  });

  it("fails without the store text in the error when a binding throws", async () => {
    const env = keyEnv(bundle(a, "public"), "null");
    env.JWT_SIGNING_KEY_B_STORE = { get: async () => { throw new Error("store said: secret-material"); } };
    const error = await loadAccessConfig(env).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(KeyConfigError);
    expect((error as Error).message).not.toContain("secret-material");
  });
});
