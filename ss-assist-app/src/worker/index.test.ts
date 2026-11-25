import { describe, expect, it } from "vitest";
import worker, { type Env } from "./index";

const CSP = [
  "default-src 'self'",
  "connect-src 'self' https://api.dev.schemeserve.com https://api.labs.schemeserve.com https://api.beta.schemeserve.com https://api.schemeserve.com",
  "font-src 'self' https://frontend.schemeserve.com",
  "style-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "object-src 'none'",
  "form-action 'self'",
].join("; ");

function fakeEnv(): { env: Env; seen: string[] } {
  const seen: string[] = [];
  const env: Env = {
    ASSETS: {
      async fetch(request: Request): Promise<Response> {
        seen.push(new URL(request.url).pathname);
        return new Response("<!doctype html>", {
          status: 200,
          headers: { "Content-Type": "text/html" },
        });
      },
    },
  };
  return { env, seen };
}

describe("worker", () => {
  it("adds the CSP and nosniff headers to an ASSETS response", async () => {
    const { env } = fakeEnv();
    const response = await worker.fetch(new Request("https://acme.dev.schemeserve.com/apps/assist/"), env);
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Security-Policy")).toBe(CSP);
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(response.headers.get("Content-Type")).toBe("text/html");
    expect(await response.text()).toBe("<!doctype html>");
  });

  it("removes the /apps/assist prefix before the ASSETS lookup", async () => {
    const { env, seen } = fakeEnv();
    await worker.fetch(new Request("https://acme.dev.schemeserve.com/apps/assist"), env);
    await worker.fetch(new Request("https://acme.dev.schemeserve.com/apps/assist/assets/app.js"), env);
    expect(seen).toEqual(["/", "/assets/app.js"]);
  });

  it("adds the /apps/assist prefix to a root-relative ASSETS redirect", async () => {
    const env: Env = {
      ASSETS: {
        async fetch(): Promise<Response> {
          return new Response(null, { status: 307, headers: { Location: "/" } });
        },
      },
    };
    const response = await worker.fetch(new Request("https://acme.dev.schemeserve.com/apps/assist/index.html"), env);
    expect(response.status).toBe(307);
    expect(response.headers.get("Location")).toBe("/apps/assist/");
  });

  it("keeps a protocol-relative or absolute ASSETS redirect", async () => {
    for (const location of ["//other.example/", "https://other.example/"]) {
      const env: Env = {
        ASSETS: {
          async fetch(): Promise<Response> {
            return new Response(null, { status: 307, headers: { Location: location } });
          },
        },
      };
      const response = await worker.fetch(new Request("https://acme.dev.schemeserve.com/apps/assist/x"), env);
      expect(response.headers.get("Location")).toBe(location);
    }
  });

  it("returns 404 with the headers for a path outside /apps/assist", async () => {
    const { env, seen } = fakeEnv();
    const response = await worker.fetch(new Request("https://acme.dev.schemeserve.com/apps/assistant"), env);
    expect(response.status).toBe(404);
    expect(response.headers.get("Content-Security-Policy")).toBe(CSP);
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(seen).toEqual([]);
  });
});
