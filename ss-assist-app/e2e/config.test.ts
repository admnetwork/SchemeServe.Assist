import { readFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "smol-toml";
import { describe, expect, it } from "vitest";
import config from "./playwright.config";
import { defaultAiEnvOf, HARNESS_SPECS, LIVE_SPEC, outputsOf, projectsOf, takeLiveToken, webServerOf } from "./helpers/configParts";
import { recorderUrlOf } from "./global-setup";
import type { CorpusEntry } from "./helpers/corpusEntry";

// The Playwright config of the e2e tests (slice 5 Task 29). pnpm e2e never runs live.spec.ts and never gets a token. Its
// web server is the local Worker of wrangler.toml with --local, which has no AI binding. Only record mode, which the
// launcher of pnpm e2e:live sets, runs live.spec.ts with wrangler.live.toml and the keychain token.

const TOKEN = "fake-token-for-test-only";
const ACCOUNT = "synthetic-account";
const XDG = "/pkg/.wrangler/xdg";

function entry(id: string, recordings: string | null = null): CorpusEntry {
  return { corpus: "synthetic", id, dir: `/corpus/${id}`, name: id, schemeId: 1, schemeName: "Synthetic", submissionPath: `/corpus/${id}/submission.pdf`, mocks: [], clock: "2026-01-15T09:00:00Z", recordings, baseline: null };
}

const ENTRIES = [entry("alpha"), entry("presentation")];
const LIVE_ENV = { ASSIST_E2E_AI_MODE: "record", ASSIST_E2E_RECORD_DIR: "/runs/out", ASSIST_E2E_LIVE_ACCOUNT: ACCOUNT, ASSIST_E2E_LIVE_XDG: XDG };

function matches(pattern: RegExp | string | (RegExp | string)[] | undefined, file: string): boolean {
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

// The env that the wrangler child gets. Playwright 1.64.1 starts the web server with
// { ...DEFAULT_ENVIRONMENT_VARIABLES, ...process.env, ...webServer.env } (review O1 of Task 29), so a name that the
// web server env leaves out still comes from process.env. Only a name set to "" in webServer.env is blank.
function childEnv(inherited: Record<string, string>, server: { env: Record<string, string> }): Record<string, string> {
  return { ...inherited, ...server.env };
}

function cloudflareValues(env: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(env).filter(([name]) => name.startsWith("CLOUDFLARE_")));
}

describe("webServerOf", () => {
  it("runs wrangler.toml with --local and blanks each inherited Cloudflare value and the token for pnpm e2e", () => {
    const inherited = { PATH: "/usr/bin", CLOUDFLARE_API_TOKEN: "inherited", CLOUDFLARE_ACCOUNT_ID: "x", ASSIST_E2E_LIVE_TOKEN: TOKEN };
    const server = webServerOf(inherited, { port: 8791, token: undefined, worker: false });
    expect(server.command).toBe("../node_modules/.bin/wrangler dev --config wrangler.toml --local --ip 127.0.0.1 --port 8791 --inspector-port 8793 --infer-origin-from-routes=false");
    const child = childEnv(inherited, server);
    expect(cloudflareValues(child)).toEqual({ CLOUDFLARE_API_TOKEN: "", CLOUDFLARE_ACCOUNT_ID: "" });
    expect(child.ASSIST_E2E_LIVE_TOKEN).toBe("");
    expect(JSON.stringify(child)).not.toContain(TOKEN);
    expect(JSON.stringify(child)).not.toContain("inherited");
    expect(server.env).toMatchObject({ PATH: "/usr/bin", WRANGLER_SEND_METRICS: "false", WRANGLER_HIDE_BANNER: "true" });
  });

  it("gives two runs with different ports different debugger ports, so that they can start at the same time", () => {
    const command = (port: number): string => webServerOf({}, { port, token: undefined, worker: false }).command;
    expect(command(8791)).toContain(" --port 8791 --inspector-port 8793 ");
    expect(command(8891)).toContain(" --port 8891 --inspector-port 8893 ");
  });

  it("keeps --local and wrangler.toml in replay mode, with the vars of the recorder", () => {
    const server = webServerOf({ ASSIST_E2E_AI_MODE: "replay", ASSIST_E2E_RECORDINGS_DIR: "/rec" }, { port: 8791, token: TOKEN, worker: false });
    expect(server.command).toContain("--config wrangler.toml --local ");
    expect(server.command).toContain("--var E2E_AI_MODE:replay");
    expect(JSON.stringify(server)).not.toContain(TOKEN);
  });

  it("runs wrangler.live.toml with remote bindings in record mode, and gives the token in the env only", () => {
    const server = webServerOf({ ...LIVE_ENV, CLOUDFLARE_API_BASE_URL: "https://example.invalid" }, { port: 8791, token: TOKEN, worker: false });
    expect(cloudflareValues(childEnv({ ...LIVE_ENV, CLOUDFLARE_API_BASE_URL: "https://example.invalid" }, server))).toEqual({
      CLOUDFLARE_API_TOKEN: TOKEN,
      CLOUDFLARE_ACCOUNT_ID: ACCOUNT,
      CLOUDFLARE_API_BASE_URL: "",
    });
    expect(server.command).toBe(
      "../node_modules/.bin/wrangler dev --config wrangler.live.toml --ip 127.0.0.1 --port 8791 --inspector-port 8793 --infer-origin-from-routes=false --var E2E_AI_MODE:record --var E2E_RECORDER_URL:http://127.0.0.1:8792",
    );
    expect(server.command).not.toContain(TOKEN);
    expect(server.env).toMatchObject({ CLOUDFLARE_API_TOKEN: TOKEN, CLOUDFLARE_ACCOUNT_ID: ACCOUNT, XDG_CONFIG_HOME: XDG });
    expect(server.env.ASSIST_E2E_LIVE_TOKEN).toBe("");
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

describe("the browser of the corpus projects", () => {
  it("runs in UTC, so the local date follows from the clock of the entry on each machine", () => {
    const projects = (config.projects ?? []).filter((project) => project.name?.startsWith("chromium-"));
    expect(projects.length).toBeGreaterThan(0);
    for (const project of projects) expect(project.use?.timezoneId, project.name).toBe("UTC");
  });
});

// The mode of pnpm e2e (slice 5 Task 30). With no ASSIST_E2E_AI_MODE, the config chooses replay mode when an entry has
// recordings, with the recordings folder of each such entry. It never chooses record mode. A mode in the env wins.
describe("defaultAiEnvOf", () => {
  it("chooses replay mode with the recordings folder of each entry that has one", () => {
    const entries = [entry("alpha"), entry("beta", "/corpus/beta/recordings"), entry("presentation", "/corpus/presentation/recordings")];
    expect(defaultAiEnvOf({}, entries)).toEqual({ ASSIST_E2E_AI_MODE: "replay", ASSIST_E2E_RECORDINGS_DIR: ["/corpus/beta/recordings", "/corpus/presentation/recordings"].join(delimiter) });
    expect(defaultAiEnvOf({ ASSIST_E2E_AI_MODE: "" }, entries)).toMatchObject({ ASSIST_E2E_AI_MODE: "replay" });
  });

  it("keeps refuse mode when no entry has recordings", () => {
    expect(defaultAiEnvOf({}, ENTRIES)).toEqual({});
  });

  it("leaves a mode of the env as it is", () => {
    const entries = [entry("presentation", "/corpus/presentation/recordings")];
    expect(defaultAiEnvOf({ ASSIST_E2E_AI_MODE: "refuse" }, entries)).toEqual({});
    expect(defaultAiEnvOf({ ASSIST_E2E_AI_MODE: "record" }, entries)).toEqual({});
    expect(defaultAiEnvOf({ ASSIST_E2E_AI_MODE: "replay", ASSIST_E2E_RECORDINGS_DIR: "/other" }, entries)).toEqual({});
  });
});

describe("the config of pnpm e2e", () => {
  // The config as Playwright loads it. The vitest run sets no ASSIST_E2E_AI_MODE. The presentation entry has recordings,
  // so the config chooses replay mode, gives it to the global setup in the metadata, and leaves process.env as it is.
  it("leaves live.spec.ts out and runs wrangler.toml with --local, in replay mode with the recordings of presentation", () => {
    expect(process.env.ASSIST_E2E_AI_MODE ?? "").toBe("");
    const server = Array.isArray(config.webServer) ? config.webServer[0] : config.webServer;
    expect(server?.command).toContain("--config wrangler.toml --local ");
    expect(server?.command).toContain(` --var E2E_AI_MODE:replay --var E2E_RECORDER_URL:${recorderUrlOf(process.env)}`);
    const recordings = join(fileURLToPath(new URL("./corpus/presentation", import.meta.url)), "recordings");
    expect(config.metadata).toEqual({ aiEnv: { ASSIST_E2E_AI_MODE: "replay", ASSIST_E2E_RECORDINGS_DIR: recordings } });
    const inherited = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined));
    expect(Object.values(cloudflareValues(childEnv(inherited, { env: server?.env ?? {} }))).every((value) => value === "")).toBe(true);
    for (const project of config.projects ?? []) {
      expect(matches(project.testMatch, "/e2e/tests/ingest/live.spec.ts") && !matches(project.testIgnore, "/e2e/tests/ingest/live.spec.ts"), project.name).toBe(false);
    }
  });
});

// The real corpus (slice 5 Task 31). A snapshot, a report, or a trace of a real entry holds case data, so it stays in
// inputs/ of the primary checkout.
describe("a run with a real entry", () => {
  const REAL: CorpusEntry = { ...entry("case-1"), corpus: "real", dir: "/repo/inputs/e2e-corpus/case-1" };
  const never = (): string => {
    throw new Error("read inputs/");
  };

  it("reads and writes transcript.txt in the folder of the entry, for both corpora", () => {
    const projects = projectsOf([entry("alpha"), REAL], {}, {});
    expect(projects.find((project) => project.name === "chromium-alpha")?.snapshotPathTemplate).toBe("/corpus/{arg}{ext}");
    expect(projects.find((project) => project.name === "chromium-case-1")?.snapshotPathTemplate).toBe("/repo/inputs/e2e-corpus/{arg}{ext}");
    const presentation = (config.projects ?? []).find((project) => project.name === "chromium-presentation");
    expect(presentation?.snapshotPathTemplate).toBe(join(fileURLToPath(new URL("./corpus", import.meta.url)), "{arg}{ext}"));
  });

  it("turns the trace, the video, and the screenshot off for each project of a real entry", () => {
    const off = { trace: "off", video: "off", screenshot: "off" };
    const projects = projectsOf([entry("alpha"), REAL], {}, {});
    expect(projects.find((project) => project.name === "chromium-case-1")?.use).toMatchObject(off);
    expect(projects.find((project) => project.name === "chromium-alpha")?.use).not.toHaveProperty("trace");
    expect(projectsOf([REAL], {}, {}).find((project) => project.name === "chromium-harness")?.use).toMatchObject(off);
    expect(projectsOf([REAL], LIVE_ENV, {}).find((project) => project.name === "chromium-case-1")?.use).toMatchObject(off);
  });

  it("sends the test results and the report to inputs/ only when the run includes a real entry", () => {
    expect(outputsOf([entry("alpha")], {}, never)).toEqual({ outputDir: "./test-results", reportDir: "playwright-report" });
    expect(outputsOf([entry("alpha"), REAL], {}, () => "/repo/inputs")).toEqual({ outputDir: "/repo/inputs/e2e-output/test-results", reportDir: "/repo/inputs/e2e-output/playwright-report" });
    expect(config.outputDir).toBe("./test-results");
  });

  it("refuses a value of the env that sends the report of a real entry to another place", () => {
    for (const name of ["PLAYWRIGHT_HTML_OUTPUT_DIR", "PLAYWRIGHT_HTML_REPORT", "PW_TEST_REPORTER"]) {
      expect(() => outputsOf([REAL], { [name]: "/tmp/x" }, () => "/repo/inputs"), name).toThrow(new RegExp(name));
      expect(() => outputsOf([entry("alpha")], { [name]: "/tmp/x" }, never), name).not.toThrow();
    }
  });

  it("keeps the log file of wrangler off the disk for a real entry", () => {
    const options = { port: 8791, token: undefined, worker: false };
    expect(webServerOf({}, { ...options, real: true }).env.WRANGLER_WRITE_LOGS).toBe("false");
    expect(webServerOf({}, options).env).not.toHaveProperty("WRANGLER_WRITE_LOGS");
  });
});
