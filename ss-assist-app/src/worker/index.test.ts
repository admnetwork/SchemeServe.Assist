import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { AUDIENCE, ISSUER, bundle, makeKeyPair, secret, signToken, validClaims, type TestKeyPair } from "../../test/jwt";
import worker, { type Env } from "./index";

const BASES = {
  dev: "https://api.dev.schemeserve.com",
  labs: "https://api.labs.schemeserve.com",
  beta: "https://api.beta.schemeserve.com",
  live: "https://api.schemeserve.com",
} as const;

function csp(connect: string): string {
  return [
    "default-src 'self'",
    `connect-src ${connect}`,
    "font-src 'self' https://frontend.schemeserve.com",
    "style-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "object-src 'none'",
    "form-action 'self'",
  ].join("; ");
}

// The template export reads each template file from a signed link to the storage account of the environment (slice 7
// Task 13, DocumentTemplatesApi/DAL/DocumentTemplateData.cs:81-85). connect-src allows only the account of each API
// base that it allows (SchemeServe.BaseApi/appsettings.<env>.base.json:19). Labs and live share one account.
const FILES = {
  dev: "https://schemeservedevuk.blob.core.windows.net",
  labs: "https://schemeservelive.blob.core.windows.net",
  beta: "https://schemeservebetauk.blob.core.windows.net",
  live: "https://schemeservelive.blob.core.windows.net",
} as const;
const CSP_DEV = csp(`'self' ${BASES.dev} ${FILES.dev}`);
// The own-login page allows every base, so it allows the union of the accounts, each once.
const CSP_LOCAL = csp(`'self' ${BASES.dev} ${BASES.labs} ${BASES.beta} ${BASES.live} ${FILES.dev} ${FILES.labs} ${FILES.beta}`);
const CSP_NONE = csp("'self'");

let pair: TestKeyPair;
let token: string;

beforeAll(async () => {
  pair = await makeKeyPair("a".repeat(40));
  token = await signToken(pair);
});

type Fake = { env: Env; seen: string[] };

function fakeEnv(
  deployment = "dev",
  assets: (request: Request) => Promise<Response> = async () =>
    new Response("<!doctype html>", { status: 200, headers: { "Content-Type": "text/html" } }),
  slotA?: string,
): Fake {
  const seen: string[] = [];
  const env: Env = {
    ASSETS: {
      async fetch(request: Request): Promise<Response> {
        seen.push(new URL(request.url).pathname);
        return assets(request);
      },
    },
    DEPLOYMENT_ENV: deployment,
    JWT_SIGNING_KEY_A_STORE: secret(slotA ?? bundle(pair, "public")),
    JWT_SIGNING_KEY_B_STORE: secret("null"),
    JWT_ISSUER_STORE: secret(ISSUER),
    JWT_AUDIENCE_STORE: secret(AUDIENCE),
  };
  return { env, seen };
}

function get(url: string, cookieToken: string | null = token): Request {
  const headers = new Headers();
  if (cookieToken !== null) headers.set("Cookie", `ss_access=${cookieToken}`);
  return new Request(url, { headers });
}

const DEV = "https://acme.dev.schemeserve.com";

describe("worker assets", () => {
  it("adds the CSP and nosniff headers to an ASSETS response", async () => {
    const { env } = fakeEnv();
    const response = await worker.fetch(get(`${DEV}/apps/assist/`), env);
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Security-Policy")).toBe(CSP_DEV);
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(response.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
    expect(await response.text()).toBe("<!doctype html>");
  });

  it.each(["/apps/assist", "/apps/assist/", "/apps/assist/index.html"])(
    "renders the entry page at %s even when the asset headers mark it as a download",
    async (path) => {
      const { env } = fakeEnv("dev", async () => new Response("<!doctype html>", {
        headers: {
          "Content-Type": "application/octet-stream",
          "Content-Disposition": 'attachment; filename="assist"',
        },
      }));
      const response = await worker.fetch(get(`${DEV}${path}`), env);
      expect(response.status).toBe(200);
      expect(response.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
      expect(response.headers.has("Content-Disposition")).toBe(false);
      expect(response.headers.get("Cache-Control")).toBe("private, no-store");
      expect(await response.text()).toBe("<!doctype html>");
    },
  );

  it("preserves the type and disposition on non-entry assets", async () => {
    const { env } = fakeEnv("dev", async () => new Response("asset", {
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": 'attachment; filename="sample.zip"',
      },
    }));
    const response = await worker.fetch(get(`${DEV}/apps/assist/assets/sample.zip`), env);
    expect(response.headers.get("Content-Type")).toBe("application/octet-stream");
    expect(response.headers.get("Content-Disposition")).toBe('attachment; filename="sample.zip"');
  });

  it("removes the /apps/assist prefix before the ASSETS lookup", async () => {
    const { env, seen } = fakeEnv();
    await worker.fetch(get(`${DEV}/apps/assist`), env);
    await worker.fetch(get(`${DEV}/apps/assist/assets/app.js`), env);
    expect(seen).toEqual(["/", "/assets/app.js"]);
  });

  it("sends no Cookie header to ASSETS", async () => {
    const cookies: (string | null)[] = [];
    const { env } = fakeEnv("dev", async (request) => {
      cookies.push(request.headers.get("Cookie"));
      return new Response("ok");
    });
    const response = await worker.fetch(get(`${DEV}/apps/assist/`), env);
    expect(response.status).toBe(200);
    expect(cookies).toEqual([null]);
  });

  it("adds the /apps/assist prefix to a root-relative ASSETS redirect", async () => {
    const { env } = fakeEnv("dev", async () => new Response(null, { status: 307, headers: { Location: "/" } }));
    const response = await worker.fetch(get(`${DEV}/apps/assist/index.html`), env);
    expect(response.status).toBe(307);
    expect(response.headers.get("Location")).toBe("/apps/assist/");
  });

  it("keeps a protocol-relative or absolute ASSETS redirect", async () => {
    for (const location of ["//other.example/", "https://other.example/"]) {
      const { env } = fakeEnv("dev", async () => new Response(null, { status: 307, headers: { Location: location } }));
      const response = await worker.fetch(get(`${DEV}/apps/assist/x`), env);
      expect(response.headers.get("Location")).toBe(location);
    }
  });

  it("returns 404 with the headers for a path outside /apps/assist", async () => {
    const { env, seen } = fakeEnv();
    const response = await worker.fetch(get(`${DEV}/apps/assistant`), env);
    expect(response.status).toBe(404);
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(response.headers.get("Content-Security-Policy")).toBeTruthy();
    expect(seen).toEqual([]);
  });
});

describe("worker access", () => {
  it("answers 401 with a text body and no ASSETS call when no cookie is sent", async () => {
    const { env, seen } = fakeEnv();
    const response = await worker.fetch(get(`${DEV}/apps/assist/`, null), env);
    expect(response.status).toBe(401);
    expect(await response.text()).toBe("Sign in to SchemeServe first.");
    expect(response.headers.get("Content-Security-Policy")).toBe(CSP_DEV);
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(seen).toEqual([]);
  });

  it("answers 403 with a text body for the wrong group", async () => {
    const { env, seen } = fakeEnv();
    const users = await signToken(pair, validClaims({ AccessGroup: "Users" }));
    const response = await worker.fetch(get(`${DEV}/apps/assist/assets/app.js`, users), env);
    expect(response.status).toBe(403);
    expect(await response.text()).toBe("You do not have access to SchemeServe Assist.");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(seen).toEqual([]);
  });

  it("answers 403 with a two-factor text for a GRACE token", async () => {
    const { env, seen } = fakeEnv();
    const grace = await signToken(pair, validClaims({ TokenType: "GRACE" }));
    const page = await worker.fetch(get(`${DEV}/apps/assist/`, grace), env);
    expect(page.status).toBe(403);
    expect(await page.text()).toBe(
      "Your SchemeServe sign-in is limited. Set up two-factor sign-in in SchemeServe, sign in again, then reload this page.",
    );
    const api = await worker.fetch(get(`${DEV}/apps/assist/api/session`, grace), env);
    expect(api.status).toBe(403);
    expect(await api.json()).toEqual({ error: "limited-token" });
    expect(seen).toEqual([]);
  });

  it("answers JSON for a denied API request", async () => {
    const { env } = fakeEnv();
    const none = await worker.fetch(get(`${DEV}/apps/assist/api/session`, null), env);
    expect(none.status).toBe(401);
    expect(none.headers.get("Content-Type")).toContain("application/json");
    expect(await none.json()).toEqual({ error: "unauthenticated" });
    const users = await signToken(pair, validClaims({ AccessGroup: "Users" }));
    const wrong = await worker.fetch(get(`${DEV}/apps/assist/api/session`, users), env);
    expect(wrong.status).toBe(403);
    expect(await wrong.json()).toEqual({ error: "forbidden" });
  });

  it("answers 404 for a host of another environment", async () => {
    for (const [deployment, url] of [
      ["dev", "https://acme.labs.schemeserve.com/apps/assist/"],
      ["labs", "https://acme.dev.schemeserve.com/apps/assist/"],
      ["live", "https://acme.beta.schemeserve.com/apps/assist/"],
      ["dev", "https://assist.example.com/apps/assist/"],
    ] as const) {
      const { env, seen } = fakeEnv(deployment);
      const response = await worker.fetch(get(url), env);
      expect(response.status).toBe(404);
      expect(response.headers.get("Content-Security-Policy")).toBe(CSP_NONE);
      expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
      expect(seen).toEqual([]);
    }
  });

  it("limits connect-src to the API base of the environment", async () => {
    for (const [deployment, host] of [
      ["dev", "acme.dev.schemeserve.com"],
      ["labs", "acme.labs.schemeserve.com"],
      ["beta", "acme.beta.schemeserve.com"],
      ["live", "acme.schemeserve.com"],
    ] as const) {
      const { env } = fakeEnv(deployment);
      const response = await worker.fetch(get(`https://${host}/apps/assist/`), env);
      expect(response.status).toBe(200);
      expect(response.headers.get("Content-Security-Policy")).toBe(csp(`'self' ${BASES[deployment]} ${FILES[deployment]}`));
      expect(response.headers.get("Content-Security-Policy")).not.toContain("*");
    }
  });

  it("answers 503 when the key configuration is unavailable", async () => {
    const { env, seen } = fakeEnv("dev", undefined, "null");
    const page = await worker.fetch(get(`${DEV}/apps/assist/`), env);
    expect(page.status).toBe(503);
    const api = await worker.fetch(get(`${DEV}/apps/assist/api/session`), env);
    expect(api.status).toBe(503);
    expect(await api.json()).toEqual({ error: "access_unavailable" });
    expect(seen).toEqual([]);
  });
});

describe("worker local dev mode", () => {
  it("skips the access check and the host check for dev over HTTP on loopback", async () => {
    for (const host of ["localhost:5173", "127.0.0.1:8787", "[::1]:5173"]) {
      const { env, seen } = fakeEnv("dev", undefined, "null");
      const response = await worker.fetch(get(`http://${host}/apps/assist/`, null), env);
      expect(response.status).toBe(200);
      expect(response.headers.get("Content-Security-Policy")).toBe(CSP_LOCAL);
      expect(seen).toEqual(["/"]);
    }
  });

  it("still checks for labs on loopback", async () => {
    const { env, seen } = fakeEnv("labs");
    const response = await worker.fetch(get("http://localhost:5173/apps/assist/", null), env);
    expect(response.status).toBe(404);
    expect(seen).toEqual([]);
    const api = await worker.fetch(get("http://localhost:5173/apps/assist/api/session", null), env);
    expect(api.status).toBe(404);
  });

  it("still checks for dev on a non-loopback host", async () => {
    const { env, seen } = fakeEnv("dev");
    const response = await worker.fetch(get("http://acme.dev.schemeserve.com/apps/assist/", null), env);
    expect(response.status).toBe(401);
    expect(seen).toEqual([]);
    const https = await worker.fetch(get("https://localhost/apps/assist/", null), env);
    expect(https.status).toBe(404);
  });
});

describe("worker API", () => {
  it("returns the session from the verified claims", async () => {
    const { env, seen } = fakeEnv();
    const response = await worker.fetch(get(`${DEV}/apps/assist/api/session`), env);
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toContain("application/json");
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(await response.json()).toEqual({ environment: "dev", accessGroup: "Administrators", userId: 42 });
    expect(seen).toEqual([]);
  });

  it("returns local mode for the session in local dev mode", async () => {
    const { env } = fakeEnv("dev", undefined, "null");
    const response = await worker.fetch(get("http://localhost:5173/apps/assist/api/session", null), env);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ mode: "local" });
  });

  it("returns 404 JSON for any other API path", async () => {
    const { env, seen } = fakeEnv();
    for (const path of ["/apps/assist/api", "/apps/assist/api/", "/apps/assist/api/other", "/apps/assist/api/act/x", "/apps/assist/api/session/x"]) {
      const response = await worker.fetch(get(`${DEV}${path}`), env);
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: "not_found" });
    }
    expect(seen).toEqual([]);
  });
});

describe("worker cache headers", () => {
  it("sets private, no-store and Vary: Cookie on HTML after a passed check", async () => {
    const { env } = fakeEnv();
    for (const path of ["/apps/assist/", "/apps/assist/index.html", "/apps/assist/cases/1"]) {
      const response = await worker.fetch(get(`${DEV}${path}`), env);
      expect(response.status).toBe(200);
      expect(response.headers.get("Cache-Control")).toBe("private, no-store");
      expect(response.headers.get("Vary")).toContain("Cookie");
      expect(response.headers.get("Content-Security-Policy")).toBe(CSP_DEV);
      expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    }
  });

  it("sets private, no-store and Vary: Cookie on an API response", async () => {
    const { env } = fakeEnv();
    const response = await worker.fetch(get(`${DEV}/apps/assist/api/session`), env);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get("Vary")).toContain("Cookie");
    const missing = await worker.fetch(get(`${DEV}/apps/assist/api/act`), env);
    expect(missing.headers.get("Cache-Control")).toBe("private, no-store");
    expect(missing.headers.get("Vary")).toContain("Cookie");
  });

  it("lets a hashed file under /assets/ be cached privately", async () => {
    const { env } = fakeEnv("dev", async () =>
      new Response("x", { headers: { "Content-Type": "text/javascript", "Cache-Control": "public, max-age=0" } }),
    );
    const response = await worker.fetch(get(`${DEV}/apps/assist/assets/index-cs2PTc38.js`), env);
    expect(response.headers.get("Cache-Control")).toBe("private, max-age=31536000, immutable");
    expect(response.headers.get("Vary")).toContain("Cookie");
    expect(response.headers.get("Content-Security-Policy")).toBe(CSP_DEV);
  });

  it("sets private, no-store on HTML that ASSETS serves for a path under /assets/", async () => {
    const { env } = fakeEnv();
    const response = await worker.fetch(get(`${DEV}/apps/assist/assets/missing.js`), env);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  });
});

describe("worker logging", () => {
  afterEach(() => vi.restoreAllMocks());

  it("writes no token text and no key text to the console", async () => {
    const methods = ["log", "info", "warn", "error", "debug", "trace"] as const;
    const spies = methods.map((method) => vi.spyOn(console, method).mockImplementation(() => {}));
    const users = await signToken(pair, validClaims({ AccessGroup: "Users" }));
    const expired = await signToken(pair, validClaims({ exp: 1 }));
    const badKey = JSON.stringify({ keyId: pair.keyId, privateKeyPem: pair.privatePem.replace(/[A-Z]{4}/, "!!!!") });

    for (const [cookieToken, slot] of [
      [token, undefined],
      [users, undefined],
      [expired, undefined],
      ["not.a.token", undefined],
      [token, badKey],
      [token, bundle(pair, "private")],
    ] as const) {
      const { env } = fakeEnv("dev", undefined, slot);
      await worker.fetch(get(`${DEV}/apps/assist/`, cookieToken), env);
      await worker.fetch(get(`${DEV}/apps/assist/api/session`, cookieToken), env);
    }

    const secrets = [token, users, expired, ...token.split("."), ...pair.publicPem.split("\n"), ...pair.privatePem.split("\n")]
      .filter((text) => text.length > 20 && !text.startsWith("-----"));
    for (const spy of spies) {
      for (const call of spy.mock.calls) {
        const text = call.map((arg) => (arg instanceof Error ? `${arg.message} ${arg.stack}` : String(arg))).join(" ");
        for (const value of secrets) expect(text).not.toContain(value);
      }
    }
  });
});

// Slice 2a Task 19: the Worker gives the Clarity project id from the var CLARITY_PROJECT_ID. No id means off.
describe("worker Clarity configuration", () => {
  const ID = "synthid42";
  // Microsoft's list of the Clarity hosts for a content security policy.
  const CLARITY_HOSTS = "https://*.clarity.ms https://c.bing.com";

  it("gives no Clarity id in the session when the var is absent", async () => {
    const { env } = fakeEnv();
    const response = await worker.fetch(get(`${DEV}/apps/assist/api/session`), env);
    expect(await response.json()).not.toHaveProperty("clarityProjectId");
  });

  it("gives the Clarity id in the session after a passed access check", async () => {
    const { env } = fakeEnv();
    env.CLARITY_PROJECT_ID = ID;
    const response = await worker.fetch(get(`${DEV}/apps/assist/api/session`), env);
    expect(await response.json()).toEqual({ environment: "dev", accessGroup: "Administrators", userId: 42, clarityProjectId: ID });
  });

  it("gives the Clarity id in local dev mode", async () => {
    const { env } = fakeEnv("dev", undefined, "null");
    env.CLARITY_PROJECT_ID = ID;
    const response = await worker.fetch(get("http://localhost:5173/apps/assist/api/session", null), env);
    expect(await response.json()).toEqual({ mode: "local", clarityProjectId: ID });
  });

  it("gives no Clarity id to a denied request", async () => {
    const { env } = fakeEnv();
    env.CLARITY_PROJECT_ID = ID;
    const response = await worker.fetch(get(`${DEV}/apps/assist/api/session`, null), env);
    expect(response.status).toBe(401);
    expect(await response.text()).not.toContain(ID);
  });

  it.each(["", "  ", "bad id", "a/b", "x".repeat(33)])("treats the var %j as no id", async (value) => {
    const { env } = fakeEnv();
    env.CLARITY_PROJECT_ID = value;
    const response = await worker.fetch(get(`${DEV}/apps/assist/api/session`), env);
    expect(await response.json()).not.toHaveProperty("clarityProjectId");
    expect(response.headers.get("Content-Security-Policy")).toBe(CSP_DEV);
  });

  it("keeps the CSP unchanged when the var is absent", async () => {
    const { env } = fakeEnv();
    const response = await worker.fetch(get(`${DEV}/apps/assist/`), env);
    expect(response.headers.get("Content-Security-Policy")).toBe(CSP_DEV);
    expect(response.headers.get("Content-Security-Policy")).not.toContain("clarity");
  });

  it("allows the Clarity hosts in the CSP only when the var holds an id", async () => {
    const { env } = fakeEnv();
    env.CLARITY_PROJECT_ID = ID;
    const response = await worker.fetch(get(`${DEV}/apps/assist/`), env);
    const policy = response.headers.get("Content-Security-Policy") ?? "";
    expect(policy).toContain(`script-src 'self' ${CLARITY_HOSTS}`);
    expect(policy).toContain(`connect-src 'self' ${BASES.dev} ${FILES.dev} ${CLARITY_HOSTS}`);
    expect(policy).toContain(`img-src 'self' ${CLARITY_HOSTS}`);
  });

  it("gives the full CSP with an id: the Clarity hosts added, no unsafe source, other directives unchanged", async () => {
    const { env } = fakeEnv();
    env.CLARITY_PROJECT_ID = ID;
    const response = await worker.fetch(get(`${DEV}/apps/assist/`), env);
    const expected = [
      "default-src 'self'",
      `script-src 'self' ${CLARITY_HOSTS}`,
      `img-src 'self' ${CLARITY_HOSTS}`,
      `connect-src 'self' ${BASES.dev} ${FILES.dev} ${CLARITY_HOSTS}`,
      "font-src 'self' https://frontend.schemeserve.com",
      "style-src 'self'",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "object-src 'none'",
      "form-action 'self'",
    ].join("; ");
    const policy = response.headers.get("Content-Security-Policy") ?? "";
    expect(policy).toBe(expected);
    expect(policy).not.toContain("unsafe-inline");
    expect(policy).not.toContain("unsafe-eval");
  });
});
