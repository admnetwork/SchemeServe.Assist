import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parse } from "smol-toml";
import { describe, expect, it } from "vitest";
import config from "./playwright.config";
import { HARNESS_SPECS, LIVE_SPEC, projectsOf, takeLiveToken, webServerOf } from "./helpers/configParts";
import { recorderUrlOf } from "./global-setup";
import type { CorpusEntry } from "./helpers/corpusEntry";

// The Playwright config of the e2e tests (slice 5 Task 29). pnpm e2e never runs live.spec.ts and never gets a token. Its
// web server is the local Worker of wrangler.toml with --local, which has no AI binding. Only record mode, which the
// launcher of pnpm e2e:live sets, runs live.spec.ts with wrangler.live.toml and the keychain token.

const TOKEN = "fake-token-for-test-only";
const ACCOUNT = "synthetic-account";
const XDG = "/pkg/.wrangler/xdg";

function entry(id: string): CorpusEntry {
  return { id, dir: `/corpus/${id}`, name: id, schemeId: 1, schemeName: "Synthetic", submissionPath: `/corpus/${id}/submission.pdf`, mocks: [] };
}

const ENTRIES = [entry("alpha"), entry("presentation")];
const LIVE_ENV = { ASSIST_E2E_AI_MODE: "record", ASSIST_E2E_RECORD_DIR: "/runs/out", ASSIST_E2E_LIVE_ACCOUNT: ACCOUNT, ASSIST_E2E_LIVE_XDG: XDG };

function matches(pattern: RegExp | RegExp[] | string | string[] | undefined, file: string): boolean {
  const list = pattern === undefined ? [] : Array.isArray(pattern) ? pattern : [pattern];
  return list.some((item) => (typeof item === "string" ? file.endsWith(item) : item.test(file)));
}

describe("projectsOf", () => {
  it("leaves live.spec.ts out of each project of pnpm e2e", () => {
    const projects = projectsOf(ENTRIES, {}, {});
    expect(projects.map((project) => project.name)).toEqual(["setup", "chromium-alpha", "chromium-presentation", "chromium-harness"]);
    for (const project of projects) {
      const runsLive = matches(project.testMatch, "/e2e/tests/ingest/live.spec.ts") && !matches(project.testIgnore, "/e2e/tests/ingest/live.spec.ts");
      expect(runsLive, project.name).toBe(false);
    }
    const presentation = projects.find((project) => project.name === "chromium-presentation");
    expect(matches(presentation?.testMatch, "/e2e/tests/ingest/replay.spec.ts") && !matches(presentation?.testIgnore, "/e2e/tests/ingest/replay.spec.ts")).toBe(true);
  });

  it("runs live.spec.ts only, in the project of each entry, in record mode", () => {
    const projects = projectsOf(ENTRIES, LIVE_ENV, {});
    expect(projects.map((project) => project.name)).toEqual(["setup", "chromium-alpha", "chromium-presentation"]);
    const presentation = projects.find((project) => project.name === "chromium-presentation");
    expect(matches(presentation?.testMatch, "/e2e/tests/ingest/live.spec.ts")).toBe(true);
    expect(matches(presentation?.testMatch, "/e2e/tests/ingest/replay.spec.ts")).toBe(false);
    expect(LIVE_SPEC.test("/e2e/tests/ingest/live.spec.ts")).toBe(true);
    expect(HARNESS_SPECS.test("/e2e/tests/ingest/strictMocks.spec.ts")).toBe(true);
  });
});

describe("webServerOf", () => {
  it("runs wrangler.toml with --local and no Cloudflare value or token for pnpm e2e", () => {
    const server = webServerOf({ PATH: "/usr/bin", CLOUDFLARE_API_TOKEN: "inherited", CLOUDFLARE_ACCOUNT_ID: "x", ASSIST_E2E_LIVE_TOKEN: TOKEN }, { port: 8791, token: undefined, worker: false });
    expect(server.command).toBe("../node_modules/.bin/wrangler dev --config wrangler.toml --local --ip 127.0.0.1 --port 8791 --infer-origin-from-routes=false");
    expect(Object.keys(server.env).filter((name) => name.startsWith("CLOUDFLARE_"))).toEqual([]);
    expect(JSON.stringify(server)).not.toContain(TOKEN);
    expect(server.env).toMatchObject({ PATH: "/usr/bin", WRANGLER_SEND_METRICS: "false", WRANGLER_HIDE_BANNER: "true" });
  });

  it("keeps --local and wrangler.toml in replay mode, with the vars of the recorder", () => {
    const server = webServerOf({ ASSIST_E2E_AI_MODE: "replay", ASSIST_E2E_RECORDINGS_DIR: "/rec" }, { port: 8791, token: TOKEN, worker: false });
    expect(server.command).toContain("--config wrangler.toml --local ");
    expect(server.command).toContain("--var E2E_AI_MODE:replay");
    expect(JSON.stringify(server)).not.toContain(TOKEN);
  });

  it("runs wrangler.live.toml with remote bindings in record mode, and gives the token in the env only", () => {
    const server = webServerOf(LIVE_ENV, { port: 8791, token: TOKEN, worker: false });
    expect(server.command).toBe(
      "../node_modules/.bin/wrangler dev --config wrangler.live.toml --ip 127.0.0.1 --port 8791 --infer-origin-from-routes=false --var E2E_AI_MODE:record --var E2E_RECORDER_URL:http://127.0.0.1:8792",
    );
    expect(server.command).not.toContain(TOKEN);
    expect(server.env).toMatchObject({ CLOUDFLARE_API_TOKEN: TOKEN, CLOUDFLARE_ACCOUNT_ID: ACCOUNT, XDG_CONFIG_HOME: XDG });
    expect(server.env).not.toHaveProperty("ASSIST_E2E_LIVE_TOKEN");
  });

  it("stops record mode with no token in the main process, before a browser starts", () => {
    expect(() => webServerOf(LIVE_ENV, { port: 8791, token: undefined, worker: false })).toThrow(/keychain token.*pnpm e2e:live <entry-id>/);
    expect(() => webServerOf({ ...LIVE_ENV, ASSIST_E2E_LIVE_ACCOUNT: "" }, { port: 8791, token: TOKEN, worker: false })).toThrow(/ASSIST_E2E_LIVE_ACCOUNT/);
  });

  it("does not stop a test worker, which loads the config again with no token and starts no web server", () => {
    expect(webServerOf(LIVE_ENV, { port: 8791, token: undefined, worker: true }).env).not.toHaveProperty("CLOUDFLARE_API_TOKEN");
  });
});

describe("takeLiveToken", () => {
  it("takes the token out of the env, so that the test workers and the browser do not inherit it", () => {
    const env: Record<string, string | undefined> = { ASSIST_E2E_LIVE_TOKEN: TOKEN, PATH: "/usr/bin" };
    expect(takeLiveToken(env)).toBe(TOKEN);
    expect(env).toEqual({ PATH: "/usr/bin" });
  });

  it("gives undefined with no token", () => {
    expect(takeLiveToken({ ASSIST_E2E_LIVE_TOKEN: "" })).toBeUndefined();
    expect(takeLiveToken({})).toBeUndefined();
  });
});

describe("recorderUrlOf", () => {
  it("gives the recorder on 127.0.0.1 with the port of the env, or the default port", () => {
    expect(recorderUrlOf({})).toBe("http://127.0.0.1:8792");
    expect(recorderUrlOf({ ASSIST_E2E_RECORDER_PORT: "9100" })).toBe("http://127.0.0.1:9100");
  });
});

describe("the e2e Worker configs", () => {
  const read = (name: string): Record<string, unknown> => parse(readFileSync(fileURLToPath(new URL(name, import.meta.url)), "utf8")) as Record<string, unknown>;

  it("gives wrangler.toml no AI binding, so pnpm e2e needs no credential and no network", () => {
    expect(read("./wrangler.toml")).not.toHaveProperty("ai");
  });

  it("gives wrangler.live.toml the same Worker plus a remote AI binding", () => {
    const { ai, ...rest } = read("./wrangler.live.toml");
    expect(ai).toEqual({ binding: "AI", remote: true });
    expect(rest).toEqual(read("./wrangler.toml"));
  });
});

describe("the config of pnpm e2e", () => {
  // The config as Playwright loads it. The vitest run sets no ASSIST_E2E_AI_MODE.
  it("leaves live.spec.ts out and runs wrangler.toml with --local", () => {
    expect(process.env.ASSIST_E2E_AI_MODE ?? "").toBe("");
    const server = Array.isArray(config.webServer) ? config.webServer[0] : config.webServer;
    expect(server?.command).toContain("--config wrangler.toml --local ");
    expect(Object.keys(server?.env ?? {}).filter((name) => name.startsWith("CLOUDFLARE_"))).toEqual([]);
    for (const project of config.projects ?? []) {
      expect(matches(project.testMatch, "/e2e/tests/ingest/live.spec.ts") && !matches(project.testIgnore, "/e2e/tests/ingest/live.spec.ts"), project.name).toBe(false);
    }
  });
});
