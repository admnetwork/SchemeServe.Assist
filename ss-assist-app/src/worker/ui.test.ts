import { describe, expect, it } from "vitest";
import worker, { type UiEnv } from "./ui";

const BASES = {
  dev: "https://api.dev.schemeserve.com",
  labs: "https://api.labs.schemeserve.com",
  beta: "https://api.beta.schemeserve.com",
  live: "https://api.schemeserve.com",
} as const;

const FILES = {
  dev: "https://schemeservedevuk.blob.core.windows.net",
  labs: "https://schemeservelive.blob.core.windows.net",
  beta: "https://schemeservebetauk.blob.core.windows.net",
  live: "https://schemeservelive.blob.core.windows.net",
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

const CSP_DEV = csp(`'self' ${BASES.dev} ${FILES.dev}`);
const CSP_LOCAL = csp(`'self' ${BASES.dev} ${BASES.labs} ${BASES.beta} ${BASES.live} ${FILES.dev} ${FILES.labs} ${FILES.beta}`);
const CSP_NONE = csp("'self'");
const CLARITY_HOSTS = "https://*.clarity.ms https://c.bing.com";

const DEV = "https://acme.dev.schemeserve.com";
const COOKIE = "ss_access=opaque-token-text";

type Seen = { method: string; url: string; headers: Headers; body: string };

type Fake = { env: UiEnv; api: Seen[]; assets: Seen[] };

async function record(request: Request): Promise<Seen> {
  return { method: request.method, url: request.url, headers: new Headers(request.headers), body: await request.text() };
}

function session(status: number, body: unknown = status === 200 ? { environment: "dev", accessGroup: "Administrators", userId: 42 } : {}): () => Promise<Response> {
  return async () => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8" } });
}

function fake(
  deployment = "dev",
  apiReply: (request: Request) => Promise<Response> = session(200),
  assetReply: (request: Request) => Promise<Response> = async () =>
    new Response("<!doctype html>", { status: 200, headers: { "Content-Type": "text/html" } }),
): Fake {
  const api: Seen[] = [];
  const assets: Seen[] = [];
  const env: UiEnv = {
    API: {
      async fetch(request: Request): Promise<Response> {
        api.push(await record(request.clone()));
        return apiReply(request);
      },
    },
    ASSETS: {
      async fetch(request: Request): Promise<Response> {
        assets.push(await record(request.clone()));
        return assetReply(request);
      },
    },
    DEPLOYMENT_ENV: deployment,
  };
  return { env, api, assets };
}

function get(url: string, cookie: string | null = COOKIE): Request {
  const headers = new Headers();
  if (cookie !== null) headers.set("Cookie", cookie);
  return new Request(url, { headers });
}

describe("ui worker page gate", () => {
  it("serves the asset with the security headers after a 200 from the session route", async () => {
    const { env, api, assets } = fake();
    const response = await worker.fetch(get(`${DEV}/apps/assist/`), env);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("<!doctype html>");
    expect(response.headers.get("Content-Security-Policy")).toBe(CSP_DEV);
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(response.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
    // Cloudflare must not add its analytics script to the page, because the policy refuses it.
    expect(response.headers.get("Cache-Control")).toBe("private, no-store, no-transform");
    expect(response.headers.get("Vary")).toContain("Cookie");
    expect(api).toHaveLength(1);
    expect(api[0].method).toBe("GET");
    expect(api[0].url).toBe(`${DEV}/apps/assist/api/session`);
    expect(api[0].headers.get("Cookie")).toBe(COOKIE);
    expect(assets.map((seen) => new URL(seen.url).pathname)).toEqual(["/"]);
  });

  it("sends no Cookie header to ASSETS", async () => {
    const { env, assets } = fake();
    await worker.fetch(get(`${DEV}/apps/assist/assets/app.js`), env);
    expect(assets).toHaveLength(1);
    expect(assets[0].headers.get("Cookie")).toBeNull();
  });

  it("removes the /apps/assist prefix before the ASSETS lookup", async () => {
    const { env, assets } = fake();
    await worker.fetch(get(`${DEV}/apps/assist`), env);
    await worker.fetch(get(`${DEV}/apps/assist/assets/app.js`), env);
    expect(assets.map((seen) => new URL(seen.url).pathname)).toEqual(["/", "/assets/app.js"]);
  });

  it("lets a hashed file under /assets/ be cached privately", async () => {
    const { env } = fake("dev", session(200), async () => new Response("js", { headers: { "Content-Type": "text/javascript" } }));
    const response = await worker.fetch(get(`${DEV}/apps/assist/assets/app-1a2b.js`), env);
    expect(response.headers.get("Cache-Control")).toBe("private, max-age=31536000, immutable");
  });

  it("adds the /apps/assist prefix to a root-relative ASSETS redirect", async () => {
    const { env } = fake("dev", session(200), async () => new Response(null, { status: 307, headers: { Location: "/" } }));
    const response = await worker.fetch(get(`${DEV}/apps/assist/index.html`), env);
    expect(response.status).toBe(307);
    expect(response.headers.get("Location")).toBe("/apps/assist/");
  });

  // Moved from index.test.ts when the API entry stopped serving the static files (slice 14 Phase 0).
  it.each(["/apps/assist", "/apps/assist/", "/apps/assist/index.html"])(
    "renders the entry page at %s even when the asset headers mark it as a download",
    async (path) => {
      const { env } = fake("dev", session(200), async () =>
        new Response("<!doctype html>", {
          headers: { "Content-Type": "application/octet-stream", "Content-Disposition": 'attachment; filename="assist"' },
        }),
      );
      const response = await worker.fetch(get(`${DEV}${path}`), env);
      expect(response.status).toBe(200);
      expect(response.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
      expect(response.headers.has("Content-Disposition")).toBe(false);
      expect(response.headers.get("Cache-Control")).toBe("private, no-store");
      expect(await response.text()).toBe("<!doctype html>");
    },
  );

  it("preserves the type and disposition of an asset that is not an entry page", async () => {
    const { env } = fake("dev", session(200), async () =>
      new Response("asset", {
        headers: { "Content-Type": "application/octet-stream", "Content-Disposition": 'attachment; filename="sample.zip"' },
      }),
    );
    const response = await worker.fetch(get(`${DEV}/apps/assist/assets/sample.zip`), env);
    expect(response.headers.get("Content-Type")).toBe("application/octet-stream");
    expect(response.headers.get("Content-Disposition")).toBe('attachment; filename="sample.zip"');
  });

  it("keeps a protocol-relative or absolute ASSETS redirect", async () => {
    for (const location of ["//other.example/", "https://other.example/"]) {
      const { env } = fake("dev", session(200), async () => new Response(null, { status: 307, headers: { Location: location } }));
      const response = await worker.fetch(get(`${DEV}/apps/assist/x`), env);
      expect(response.headers.get("Location")).toBe(location);
    }
  });

  it("sets private, no-store and Vary: Cookie on HTML after a passed gate", async () => {
    const { env } = fake();
    for (const path of ["/apps/assist/", "/apps/assist/index.html", "/apps/assist/cases/1", "/apps/assist/assets/missing.js"]) {
      const response = await worker.fetch(get(`${DEV}${path}`), env);
      expect(response.status).toBe(200);
      expect(response.headers.get("Cache-Control")).toBe("private, no-store, no-transform");
      expect(response.headers.get("Vary")).toContain("Cookie");
    }
  });

  it("limits connect-src to the API base of the environment", async () => {
    for (const [deployment, host] of [
      ["dev", "acme.dev.schemeserve.com"],
      ["labs", "acme.labs.schemeserve.com"],
      ["beta", "acme.beta.schemeserve.com"],
      ["live", "acme.schemeserve.com"],
    ] as const) {
      const { env } = fake(deployment);
      const response = await worker.fetch(get(`https://${host}/apps/assist/`), env);
      expect(response.status).toBe(200);
      expect(response.headers.get("Content-Security-Policy")).toBe(csp(`'self' ${BASES[deployment]} ${FILES[deployment]}`));
    }
  });
});

// Slice 2a Task 22: the UI Worker writes the Clarity project id into the page, after the page gate. No id means off.
describe("ui worker Clarity", () => {
  const ID = "synthid42";
  const META = `<meta name="clarity-project-id" content="${ID}" />`;
  const PAGE = "<!doctype html><html><head><title>Assist</title></head><body></body></html>";
  const PAGE_WITH_ID = `<!doctype html><html><head><title>Assist</title>${META}</head><body></body></html>`;
  const page = async () =>
    new Response(PAGE, { headers: { "Content-Type": "text/html", "Content-Length": String(PAGE.length), ETag: '"built"' } });

  it.each(["/apps/assist", "/apps/assist/", "/apps/assist/index.html", "/apps/assist/cases/1"])("writes the id into the page at %s", async (path) => {
    const { env } = fake("dev", session(200), page);
    env.CLARITY_PROJECT_ID = ID;
    const response = await worker.fetch(get(`${DEV}${path}`), env);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(PAGE_WITH_ID);
  });

  it("removes the length and the tag of the built page, because the body changed", async () => {
    const { env } = fake("dev", session(200), page);
    env.CLARITY_PROJECT_ID = ID;
    const response = await worker.fetch(get(`${DEV}/apps/assist/`), env);
    expect(response.headers.has("Content-Length")).toBe(false);
    expect(response.headers.has("ETag")).toBe(false);
  });

  it.each([undefined, "", "  ", "bad id", "a/b", '"><script>', "x".repeat(33)])("treats the var %j as no id", async (value) => {
    const { env } = fake("dev", session(200), page);
    env.CLARITY_PROJECT_ID = value;
    const response = await worker.fetch(get(`${DEV}/apps/assist/`), env);
    expect(await response.text()).toBe(PAGE);
    expect(response.headers.get("Content-Security-Policy")).toBe(CSP_DEV);
  });

  it("does not change an asset that is not a page", async () => {
    const script = "const page = '<head></head>';";
    const { env } = fake("dev", session(200), async () => new Response(script, { headers: { "Content-Type": "text/javascript" } }));
    env.CLARITY_PROJECT_ID = ID;
    const response = await worker.fetch(get(`${DEV}/apps/assist/assets/app-1a2b.js`), env);
    expect(await response.text()).toBe(script);
  });

  it("gives no id and no Clarity host to a denied request", async () => {
    const { env } = fake("dev", session(401), page);
    env.CLARITY_PROJECT_ID = ID;
    const response = await worker.fetch(get(`${DEV}/apps/assist/`), env);
    expect(response.status).toBe(401);
    expect(await response.text()).not.toContain(ID);
    expect(response.headers.get("Content-Security-Policy")).toBe(CSP_DEV);
  });

  it("gives the full CSP with an id: the Clarity hosts added, no unsafe source, other directives unchanged", async () => {
    const { env } = fake("dev", session(200), page);
    env.CLARITY_PROJECT_ID = ID;
    const response = await worker.fetch(get(`${DEV}/apps/assist/`), env);
    expect(response.headers.get("Content-Security-Policy")).toBe(
      [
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
      ].join("; "),
    );
  });
});

// Slice 13 Task 10: the UI Worker writes the chat flag into the page. Only the text "true" turns the chat on.
describe("ui worker chat flag", () => {
  const PAGE = "<!doctype html><html><head><title>Assist</title></head><body></body></html>";
  const META = '<meta name="assist-chat" content="on" />';
  const page = async () => new Response(PAGE, { headers: { "Content-Type": "text/html" } });

  it("writes the flag into the page, and does not change the CSP", async () => {
    const { env } = fake("dev", session(200), page);
    env.CHAT_ENABLED = "true";
    const response = await worker.fetch(get(`${DEV}/apps/assist/`), env);
    expect(await response.text()).toBe(PAGE.replace("</head>", `${META}</head>`));
    expect(response.headers.get("Content-Security-Policy")).toBe(CSP_DEV);
  });

  it("writes the flag beside the Clarity id", async () => {
    const { env } = fake("dev", session(200), page);
    env.CHAT_ENABLED = "true";
    env.CLARITY_PROJECT_ID = "synthid42";
    const text = await (await worker.fetch(get(`${DEV}/apps/assist/`), env)).text();
    expect(text).toContain(META);
    expect(text).toContain('<meta name="clarity-project-id" content="synthid42" />');
  });

  it.each([undefined, "", "false", "TRUE", "1"])("gives the page as it is for the var %j", async (value) => {
    const { env } = fake("dev", session(200), page);
    env.CHAT_ENABLED = value;
    expect(await (await worker.fetch(get(`${DEV}/apps/assist/`), env)).text()).toBe(PAGE);
  });
});

// Clarity loads the CSS of a recorded page from our host with no session, so the built CSS files are public
// (Nic, 2026-12-22). Every other path stays behind the page gate.
describe("ui worker public CSS", () => {
  const CSS = "/apps/assist/assets/index-Omh_wMgi.css";
  const css = async () => new Response("body{}", { headers: { "Content-Type": "text/css; charset=utf-8" } });

  it("serves a built CSS file without a session and without a call to the API Worker", async () => {
    const { env, api, assets } = fake("dev", session(401), css);
    const response = await worker.fetch(get(`${DEV}${CSS}`, null), env);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("body{}");
    expect(response.headers.get("Content-Type")).toBe("text/css; charset=utf-8");
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=31536000, immutable");
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(response.headers.has("Vary")).toBe(false);
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(response.headers.get("Content-Security-Policy")).toBe(CSP_DEV);
    expect(api).toEqual([]);
    expect(assets).toHaveLength(1);
  });

  it("sends no Cookie header to ASSETS for a CSS file", async () => {
    const { env, assets } = fake("dev", session(200), css);
    await worker.fetch(get(`${DEV}${CSS}`), env);
    expect(assets).toHaveLength(1);
    expect(assets[0].headers.get("Cookie")).toBeNull();
  });

  // The assets layer serves the page for a path that is no file.
  it("does not serve the page without a session for a CSS file that does not exist", async () => {
    const { env } = fake("dev", session(401));
    env.CLARITY_PROJECT_ID = "synthid42";
    const response = await worker.fetch(get(`${DEV}/apps/assist/assets/old-1a2b.css`, null), env);
    expect(response.status).toBe(401);
    expect(await response.text()).toBe("Sign in to SchemeServe first.");
    expect(response.headers.has("Access-Control-Allow-Origin")).toBe(false);
  });

  it.each([
    "/apps/assist/",
    "/apps/assist/assets/index-1a2b.js",
    "/apps/assist/assets/index-1a2b.css.map",
    "/apps/assist/assets/index-1a2b.css/x",
    "/apps/assist/assets/a%2Fb.css",
    "/apps/assist/cases/1.css",
    "/apps/assist/index.css",
  ])("keeps %s behind the page gate", async (path) => {
    const { env, assets } = fake("dev", session(401), css);
    const response = await worker.fetch(get(`${DEV}${path}`, null), env);
    expect(response.status).toBe(401);
    expect(assets).toEqual([]);
  });

  it("keeps a CSS request that is not a GET or a HEAD behind the page gate", async () => {
    const { env, assets } = fake("dev", session(401), css);
    const response = await worker.fetch(new Request(`${DEV}${CSS}`, { method: "POST" }), env);
    expect(response.status).toBe(401);
    expect(assets).toEqual([]);
  });

  it("keeps the host check for a CSS file", async () => {
    const { env, assets } = fake("dev", session(200), css);
    const response = await worker.fetch(get(`https://acme.labs.schemeserve.com${CSS}`, null), env);
    expect(response.status).toBe(404);
    expect(assets).toEqual([]);
  });
});

describe("ui worker denials", () => {
  it.each([
    [401, { error: "unauthenticated" }, "Sign in to SchemeServe first."],
    [403, { error: "forbidden" }, "You do not have access to SchemeServe Assist."],
    [
      403,
      { error: "limited-token" },
      "Your SchemeServe sign-in is limited. Set up two-factor sign-in in SchemeServe, sign in again, then reload this page.",
    ],
    [503, { error: "access_unavailable" }, "SchemeServe Assist is not available now."],
  ] as const)("answers %i with the denial text for %j and serves no asset", async (status, body, expected) => {
    const { env, assets } = fake("dev", session(status, body));
    const response = await worker.fetch(get(`${DEV}/apps/assist/`), env);
    expect(response.status).toBe(status);
    expect(await response.text()).toBe(expected);
    expect(response.headers.get("Content-Type")).toBe("text/plain; charset=utf-8");
    expect(response.headers.get("Content-Security-Policy")).toBe(CSP_DEV);
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(assets).toEqual([]);
  });

  it("answers 503 with the unavailable text when the API call throws", async () => {
    const { env, assets } = fake("dev", async () => {
      throw new Error("binding failed");
    });
    const response = await worker.fetch(get(`${DEV}/apps/assist/`), env);
    expect(response.status).toBe(503);
    expect(await response.text()).toBe("SchemeServe Assist is not available now.");
    expect(assets).toEqual([]);
  });

  // A failed cancel of the session reply body must not stop the reply to the person.
  it.each([
    [200, 200, "<!doctype html>"],
    [401, 401, "Sign in to SchemeServe first."],
    [500, 503, "SchemeServe Assist is not available now."],
  ] as const)("gives the intended reply when the cancel of a %i session body fails", async (status, expectedStatus, expectedText) => {
    const { env } = fake("dev", async () => {
      const body = new ReadableStream({
        cancel() {
          throw new Error("cancel failed");
        },
      });
      return new Response(body, { status });
    });
    const response = await worker.fetch(get(`${DEV}/apps/assist/`), env);
    expect(response.status).toBe(expectedStatus);
    expect(await response.text()).toBe(expectedText);
  });

  it("answers 503 with the unavailable text for another status from the session route", async () => {
    const { env, assets } = fake("dev", session(500, { error: "internal" }));
    const response = await worker.fetch(get(`${DEV}/apps/assist/`), env);
    expect(response.status).toBe(503);
    expect(await response.text()).toBe("SchemeServe Assist is not available now.");
    expect(assets).toEqual([]);
  });

  it("sends exactly the Cookie and the Origin of the page request to the session route", async () => {
    const { env, api } = fake();
    const request = new Request(`${DEV}/apps/assist/`, {
      headers: { Cookie: COOKIE, Origin: "https://evil.example", Accept: "text/html", "X-Other": "x" },
    });
    await worker.fetch(request, env);
    expect(api).toHaveLength(1);
    expect([...api[0].headers.keys()].sort()).toEqual(["cookie", "origin"]);
    expect(api[0].headers.get("Cookie")).toBe(COOKIE);
    expect(api[0].headers.get("Origin")).toBe("https://evil.example");
  });

  it("sends the Origin null to the session route as sent", async () => {
    const { env, api } = fake();
    await worker.fetch(new Request(`${DEV}/apps/assist/`, { headers: { Cookie: COOKIE, Origin: "null" } }), env);
    expect(api[0].headers.get("Origin")).toBe("null");
  });

  it("sends only the Cookie to the session route when the page request has no Origin", async () => {
    const { env, api } = fake();
    await worker.fetch(get(`${DEV}/apps/assist/`), env);
    expect([...api[0].headers.keys()]).toEqual(["cookie"]);
  });

  it("serves no asset when the session route refuses an untrusted Origin", async () => {
    const { env, assets } = fake("dev", async (request) =>
      request.headers.get("Origin") === "https://evil.example" ? session(401, { error: "unauthenticated" })() : session(200)(),
    );
    const response = await worker.fetch(
      new Request(`${DEV}/apps/assist/`, { headers: { Cookie: COOKIE, Origin: "https://evil.example" } }),
      env,
    );
    expect(response.status).toBe(401);
    expect(await response.text()).toBe("Sign in to SchemeServe first.");
    expect(assets).toEqual([]);
  });

  it.each([
    ["a body that is not JSON", "Forbidden"],
    ["a JSON body with no error field", "{}"],
  ])("answers 403 with the forbidden text for %s", async (_name, body) => {
    const { env, assets } = fake("dev", async () => new Response(body, { status: 403 }));
    const response = await worker.fetch(get(`${DEV}/apps/assist/`), env);
    expect(response.status).toBe(403);
    expect(await response.text()).toBe("You do not have access to SchemeServe Assist.");
    expect(assets).toEqual([]);
  });

  it("sends a GET to the session route for a POST page request", async () => {
    const { env, api } = fake();
    await worker.fetch(new Request(`${DEV}/apps/assist/`, { method: "POST", headers: { Cookie: COOKIE }, body: "x" }), env);
    expect(api).toHaveLength(1);
    expect(api[0].method).toBe("GET");
    expect(api[0].url).toBe(`${DEV}/apps/assist/api/session`);
    expect(api[0].body).toBe("");
  });

  it("answers 401 with the sign-in text when no cookie is sent", async () => {
    const { env, api, assets } = fake("dev", session(401, { error: "unauthenticated" }));
    const response = await worker.fetch(get(`${DEV}/apps/assist/`, null), env);
    expect(response.status).toBe(401);
    expect(await response.text()).toBe("Sign in to SchemeServe first.");
    expect(api[0].headers.get("Cookie")).toBeNull();
    expect(assets).toEqual([]);
  });
});

describe("ui worker API forward", () => {
  it.each(["chat", "act"])("gives a streamed reply of %s to the browser part by part", async (route) => {
    let api!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({ start: (controller) => void (api = controller) });
    const { env } = fake("dev", async () => new Response(body, { headers: { "Content-Type": "application/x-ndjson" } }));
    const response = await worker.fetch(new Request(`${DEV}/apps/assist/api/${route}`, { method: "POST", body: "{}" }), env);
    expect(response.headers.get("Content-Type")).toBe("application/x-ndjson");
    const reader = response.body!.getReader();
    for (const part of [1, 2]) {
      api.enqueue(new Uint8Array([part]));
      expect(await reader.read()).toEqual({ done: false, value: new Uint8Array([part]) });
    }
    api.close();
    expect((await reader.read()).done).toBe(true);
  });

  it("sends an API request to API with its method, headers, and body as sent", async () => {
    const { env, api, assets } = fake("dev", async () => new Response("{}", { status: 200 }));
    const request = new Request(`${DEV}/apps/assist/api/act`, {
      method: "POST",
      headers: { Cookie: COOKIE, Origin: DEV, "Content-Type": "application/json", "X-Assist-Job": "job-1" },
      body: JSON.stringify({ task: "scheme-edit", text: "abc" }),
    });
    await worker.fetch(request, env);
    expect(api).toHaveLength(1);
    expect(api[0].method).toBe("POST");
    expect(api[0].url).toBe(`${DEV}/apps/assist/api/act`);
    expect(api[0].headers.get("Cookie")).toBe(COOKIE);
    expect(api[0].headers.get("Origin")).toBe(DEV);
    expect(api[0].headers.get("Content-Type")).toBe("application/json");
    expect(api[0].headers.get("X-Assist-Job")).toBe("job-1");
    expect(api[0].body).toBe(JSON.stringify({ task: "scheme-edit", text: "abc" }));
    expect(assets).toEqual([]);
  });

  it("gives back the reply as the API Worker gave it", async () => {
    const { env } = fake("dev", async () =>
      new Response('{"error":"forbidden"}', { status: 403, headers: { "Content-Type": "application/json", "X-From-Api": "yes" } }),
    );
    const response = await worker.fetch(get(`${DEV}/apps/assist/api/session`), env);
    expect(response.status).toBe(403);
    expect(response.headers.get("X-From-Api")).toBe("yes");
    expect(response.headers.get("Content-Type")).toBe("application/json");
    expect(await response.text()).toBe('{"error":"forbidden"}');
    expect(response.headers.get("Content-Security-Policy")).toBeNull();
    expect(response.headers.get("X-Content-Type-Options")).toBeNull();
    expect(response.headers.get("Vary")).toBeNull();
    expect(response.headers.get("Cache-Control")).toBeNull();
  });

  it("forwards the bare API path and every path under it", async () => {
    const { env, api } = fake("dev", async () => new Response("{}"));
    for (const path of ["/apps/assist/api", "/apps/assist/api/", "/apps/assist/api/convert"]) {
      await worker.fetch(get(`${DEV}${path}`), env);
    }
    expect(api.map((seen) => new URL(seen.url).pathname)).toEqual(["/apps/assist/api", "/apps/assist/api/", "/apps/assist/api/convert"]);
  });

  it("answers 503 JSON when the API call throws for an API path", async () => {
    const { env } = fake("dev", async () => {
      throw new Error("binding failed");
    });
    const response = await worker.fetch(get(`${DEV}/apps/assist/api/session`), env);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "access_unavailable" });
  });
});

describe("ui worker host check", () => {
  it("answers 404 for a host of another environment and calls neither binding", async () => {
    for (const [deployment, url] of [
      ["dev", "https://acme.labs.schemeserve.com/apps/assist/"],
      ["labs", "https://acme.dev.schemeserve.com/apps/assist/"],
      ["live", "https://acme.beta.schemeserve.com/apps/assist/"],
      ["dev", "https://assist.example.com/apps/assist/"],
      ["dev", "https://acme.labs.schemeserve.com/apps/assist/api/session"],
    ] as const) {
      const { env, api, assets } = fake(deployment);
      const response = await worker.fetch(get(url), env);
      expect(response.status).toBe(404);
      expect(response.headers.get("Content-Security-Policy")).toBe(CSP_NONE);
      expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
      expect(api).toEqual([]);
      expect(assets).toEqual([]);
    }
  });

  it("answers 404 for a path outside /apps/assist", async () => {
    const { env, api, assets } = fake();
    const response = await worker.fetch(get(`${DEV}/apps/assistant`), env);
    expect(response.status).toBe(404);
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(api).toEqual([]);
    expect(assets).toEqual([]);
  });
});

describe("ui worker local dev mode", () => {
  it("skips the page gate for dev over HTTP on loopback", async () => {
    for (const host of ["localhost:5173", "127.0.0.1:8787", "[::1]:5173"]) {
      const { env, api, assets } = fake("dev", session(401, { error: "unauthenticated" }));
      const response = await worker.fetch(get(`http://${host}/apps/assist/`, null), env);
      expect(response.status).toBe(200);
      expect(response.headers.get("Content-Security-Policy")).toBe(CSP_LOCAL);
      expect(api).toEqual([]);
      expect(assets.map((seen) => new URL(seen.url).pathname)).toEqual(["/"]);
    }
  });

  it("still forwards an API path to API in local dev mode", async () => {
    const { env, api } = fake("dev", async () => new Response('{"mode":"local"}'));
    const response = await worker.fetch(get("http://localhost:5173/apps/assist/api/session", null), env);
    expect(await response.text()).toBe('{"mode":"local"}');
    expect(api).toHaveLength(1);
  });

  it("still checks the host for labs on loopback", async () => {
    const { env, api, assets } = fake("labs");
    const response = await worker.fetch(get("http://localhost:5173/apps/assist/", null), env);
    expect(response.status).toBe(404);
    expect(api).toEqual([]);
    expect(assets).toEqual([]);
  });
});
