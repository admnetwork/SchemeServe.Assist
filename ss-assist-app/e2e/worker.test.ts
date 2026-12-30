import { readFileSync } from "node:fs";
import { parse } from "smol-toml";
import { describe, expect, it } from "vitest";
import { FakeAi, choicesReply } from "../test/fake-ai";
import { NO_RECORDING } from "./refusing-ai";
import worker, { type E2eEnv } from "./worker";

// The local e2e Worker (slice 5 Task 26). It wraps the real Worker entry and gives it an env.AI that refuses each model
// call. It has no route, no deploy environment, no AI binding, and no secret.

const ORIGIN = "http://127.0.0.1:8791";

// A key store that the Worker must not read: local dev mode skips the access check and loads no key.
const unusedStore = {
  get: async (): Promise<string> => {
    throw new Error("Local dev mode must not read a key.");
  },
};

function env(): E2eEnv {
  const assets = { fetch: async () => new Response("<!doctype html><title>Assist</title>", { status: 200, headers: { "Content-Type": "text/html" } }) };
  return {
    ASSETS: assets,
    DEPLOYMENT_ENV: "dev",
    AI_MODEL: "@cf/zai-org/glm-5.3",
    JWT_SIGNING_KEY_A_STORE: unusedStore,
    JWT_SIGNING_KEY_B_STORE: unusedStore,
    JWT_AUDIENCE_STORE: unusedStore,
    JWT_ISSUER_STORE: unusedStore,
  };
}

function act(body: unknown): Request {
  return new Request(`${ORIGIN}/apps/assist/api/act`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN },
    body: JSON.stringify(body),
  });
}

describe("the e2e Worker", () => {
  it("answers the session route in local dev mode, so the tool's own login shows", async () => {
    const response = await worker.fetch(new Request(`${ORIGIN}/apps/assist/api/session`), env());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ mode: "local" });
  });

  // Slice 14 Phase 0: the UI entry serves the page and sends each API path to the API entry, as the two Workers do.
  it("serves the built page in local dev mode through the UI entry", async () => {
    const response = await worker.fetch(new Request(`${ORIGIN}/apps/assist/`), env());
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("<title>Assist</title>");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });

  it("answers 404 for a path outside /apps/assist", async () => {
    const response = await worker.fetch(new Request(`${ORIGIN}/elsewhere`), env());
    expect(response.status).toBe(404);
  });

  it("refuses each model call, so an extract-facts request gets an error and no facts", async () => {
    const response = await worker.fetch(act({ task: "extract-facts", submission: "Synthetic submission text." }), env());
    expect(response.status).toBeGreaterThanOrEqual(500);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toHaveProperty("error");
    expect(body).not.toHaveProperty("facts");
  });

  it("refuses each model call for an unknown mode or a recorder URL that is not loopback, and never calls env.AI", async () => {
    for (const vars of [
      { E2E_AI_MODE: "live", E2E_RECORDER_URL: "http://127.0.0.1:8792" },
      { E2E_AI_MODE: "replay", E2E_RECORDER_URL: "http://10.0.0.5:8792" },
      { E2E_AI_MODE: "record", E2E_RECORDER_URL: "http://example.com:8792" },
    ]) {
      const ai = new FakeAi([{ reply: choicesReply('{"facts":[]}') }]);
      const response = await worker.fetch(act({ task: "extract-facts", submission: "Synthetic submission text." }), { ...env(), AI: ai, ...vars });
      expect(response.status).toBeGreaterThanOrEqual(500);
      expect(ai.calls).toEqual([]);
    }
  });

  it("names the refusal no-recording", () => {
    expect(NO_RECORDING).toBe("no-recording");
  });
});

describe("e2e/wrangler.toml", () => {
  const config = parse(readFileSync(new URL("./wrangler.toml", import.meta.url), "utf8")) as Record<string, unknown>;
  // The API Worker config holds the model (slice 14 Phase 0).
  const main = parse(readFileSync(new URL("../wrangler.api.toml", import.meta.url), "utf8")) as Record<string, unknown>;

  it("is local only: no route, no deploy environment, no workers.dev URL, and no preview URL", () => {
    expect(config.main).toBe("worker.ts");
    expect(config).not.toHaveProperty("routes");
    expect(config).not.toHaveProperty("env");
    expect(config.workers_dev).toBe(false);
    expect(config.preview_urls).toBe(false);
  });

  it("has no AI binding and no secret, so the e2e Worker never reaches Workers AI or a key", () => {
    expect(config).not.toHaveProperty("ai");
    expect(config).not.toHaveProperty("secrets_store_secrets");
  });

  it("uses DEPLOYMENT_ENV dev and the model of the dev environment, and serves the built UI", () => {
    const vars = config.vars as Record<string, string>;
    const devVars = (main.env as Record<string, { vars: Record<string, string> }>).dev.vars;
    expect(vars.DEPLOYMENT_ENV).toBe("dev");
    expect(vars.AI_MODEL).toBe(devVars.AI_MODEL);
    expect(config.assets).toMatchObject({ directory: "./.dist", binding: "ASSETS", run_worker_first: true });
  });
});
