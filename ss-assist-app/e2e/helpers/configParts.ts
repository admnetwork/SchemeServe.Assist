import { delimiter, dirname, join } from "node:path";
import { workerVarFlags } from "../global-setup";
import type { CorpusEntry } from "./corpusEntry";

// The parts of e2e/playwright.config.ts that change with the mode (slice 5 Task 29). e2e/config.test.ts tests them.
// - pnpm e2e (refuse mode) and the replay tier: each entry project runs the specs of the corpus except live.spec.ts. The
//   web server is e2e/wrangler.toml with --local: no AI binding, no remote binding, no Cloudflare value, no token.
// - pnpm e2e:live (record mode, which only the launcher e2e/scripts/live.mjs sets): each entry project runs live.spec.ts
//   only. The web server is e2e/wrangler.live.toml, the same Worker with a remote AI binding. wrangler dev runs on the
//   machine with no --local, because --local turns the remote bindings off. --remote would run the Worker on Cloudflare,
//   where it cannot reach the recorder on 127.0.0.1. The token and the account reach the wrangler child in its env only.

type ProcessEnv = Record<string, string | undefined>;

// The specs that check the harness, not a corpus entry.
export const HARNESS_SPECS = /.*\/strictMocks\.spec\.ts$/;

// The live tier. Only record mode runs it.
export const LIVE_SPEC = /.*\/live\.spec\.ts$/;

const CORPUS_SPECS = /.*\.spec\.ts$/;

// The mode of pnpm e2e (slice 5 Task 30). With no ASSIST_E2E_AI_MODE, an entry with recordings gives replay mode, with
// the recordings folder of each such entry. With no recordings, the mode stays refuse. A mode in the env stays as it
// is. The result holds only the values to add to the env. It never gives record mode, so pnpm e2e never calls a model.
// The config gives the result to the web server, and to the global setup in its metadata. It does not change
// process.env.
export function defaultAiEnvOf(env: ProcessEnv, entries: readonly CorpusEntry[]): Record<string, string> {
  if (env.ASSIST_E2E_AI_MODE !== undefined && env.ASSIST_E2E_AI_MODE !== "") return {};
  const folders = entries.map((entry) => entry.recordings).filter((folder): folder is string => folder !== null);
  if (folders.length === 0) return {};
  return { ASSIST_E2E_AI_MODE: "replay", ASSIST_E2E_RECORDINGS_DIR: folders.join(delimiter) };
}

export function isLiveMode(env: ProcessEnv): boolean {
  return env.ASSIST_E2E_AI_MODE === "record";
}

// The modes that call the real model: the live tier, and the start-to-end run of e2e/spec-live, which has its own config.
export function callsModel(env: ProcessEnv): boolean {
  return isLiveMode(env) || env.ASSIST_E2E_AI_MODE === "watch";
}

// A run with a real entry (slice 5 Task 31). A snapshot, a report, an attachment, or the page text of a failed test then
// holds case data. So these outputs go to inputs/e2e-output/ of the primary checkout, for the whole run.
function hasReal(entries: readonly CorpusEntry[]): boolean {
  return entries.some((entry) => entry.corpus === "real");
}

// The values of the env that Playwright 1.64.1 reads before the report folder or the reporters of the config.
const REPORT_SETTINGS = ["PLAYWRIGHT_HTML_OUTPUT_DIR", "PLAYWRIGHT_HTML_REPORT", "PW_TEST_REPORTER"];

// inputsDir runs only for a run with a real entry.
export function outputsOf(entries: readonly CorpusEntry[], env: ProcessEnv, inputsDir: () => string): { outputDir: string; reportDir: string } {
  if (!hasReal(entries)) return { outputDir: "./test-results", reportDir: "playwright-report" };
  const set = REPORT_SETTINGS.find((name) => (env[name] ?? "") !== "");
  if (set !== undefined) throw new Error(`Remove ${set} from the env. The report of a real entry must stay in inputs/.`);
  const root = join(inputsDir(), "e2e-output");
  return { outputDir: join(root, "test-results"), reportDir: join(root, "playwright-report") };
}

const NO_CAPTURE_OF_PAGE = { trace: "off", video: "off", screenshot: "off" } as const;

// The options of a project that runs on one entry.
function useOf<Use extends object>(use: Use, entry: CorpusEntry | undefined): Use & { entry: CorpusEntry | undefined } {
  return { ...use, entry, ...(entry?.corpus === "real" ? NO_CAPTURE_OF_PAGE : {}) };
}

export type E2eProject<Use> = { name: string; testMatch: RegExp; snapshotPathTemplate?: string; testIgnore?: RegExp[]; use?: Use & { entry: CorpusEntry | undefined }; dependencies?: string[] };

// The projects: a setup project, a chromium project for each corpus entry, and, except in record mode, the project of
// the harness specs.
export function projectsOf<Use extends object>(entries: readonly CorpusEntry[], env: ProcessEnv, use: Use): E2eProject<Use>[] {
  const live = isLiveMode(env);
  const entryProjects = entries.map((entry) => ({
    name: `chromium-${entry.id}`,
    testMatch: live ? LIVE_SPEC : CORPUS_SPECS,
    ...(live ? {} : { testIgnore: [HARNESS_SPECS, LIVE_SPEC] }),
    // The snapshot name is <entry-id>/transcript.txt, so the template starts at the corpus of the entry.
    snapshotPathTemplate: join(dirname(entry.dir), "{arg}{ext}"),
    use: useOf(use, entry),
    dependencies: ["setup"],
  }));
  // The specs of the harness, such as the strict mocks, need one entry only. They run once, on the first entry.
  const harness = { name: "chromium-harness", testMatch: HARNESS_SPECS, use: useOf(use, entries[0]), dependencies: ["setup"] };
  return [{ name: "setup", testMatch: /.*\.setup\.ts$/ }, ...entryProjects, ...(live ? [] : [harness])];
}

// The token of the live tier, taken out of the env. The launcher gives it as ASSIST_E2E_LIVE_TOKEN. Playwright spawns its
// test workers, and they spawn the browser, after the config loads. So no worker and no browser inherits the token.
// Playwright loads the config again in each worker, with no token, so the token is kept for a second load in this
// process.
const LIVE_TOKEN = Symbol.for("ss-assist.e2e.liveToken");

export function takeLiveToken(env: ProcessEnv): string | undefined {
  const token = env.ASSIST_E2E_LIVE_TOKEN;
  delete env.ASSIST_E2E_LIVE_TOKEN;
  return token === undefined || token === "" ? undefined : token;
}

// takeLiveToken for process.env, with the token kept for a second load of the config in the same process.
export function liveTokenOfProcess(): string | undefined {
  const store = globalThis as unknown as Record<symbol, string | undefined>;
  const token = takeLiveToken(process.env) ?? store[LIVE_TOKEN];
  if (token !== undefined) store[LIVE_TOKEN] = token;
  return token;
}

// worker is true in a Playwright test worker. A worker loads the config with no token and starts no web server.
// real is true when the run includes a real entry.
export type WebServerOptions = { port: number; token: string | undefined; worker: boolean; real?: boolean };

// Playwright 1.64.1 starts the web server with { ...DEFAULT_ENVIRONMENT_VARIABLES, ...process.env, ...webServer.env }
// (playwright/lib/runner/index.js, WebServerPlugin). So a name that webServer.env leaves out still comes from
// process.env. To keep an inherited Cloudflare value or the token of the live tier from wrangler, webServer.env sets the
// name to "" (review O1 of Task 29). Record mode then sets the token and the account.
export function webServerOf(env: ProcessEnv, options: WebServerOptions): { command: string; env: Record<string, string> } {
  const blanked = (name: string): boolean => name.startsWith("CLOUDFLARE_") || name === "ASSIST_E2E_LIVE_TOKEN";
  const serverEnv: Record<string, string> = Object.fromEntries(
    Object.entries(env)
      .filter((entry): entry is [string, string] => entry[1] !== undefined)
      .map(([name, value]) => [name, blanked(name) ? "" : value]),
  );
  serverEnv.ASSIST_E2E_LIVE_TOKEN = "";
  serverEnv.WRANGLER_SEND_METRICS = "false";
  // The banner of wrangler runs an npm version check. Hide it, so wrangler sends no request off the machine.
  serverEnv.WRANGLER_HIDE_BANNER = "true";
  // wrangler also writes its output to a log file in ~/.config/.wrangler/logs. A line of the Worker could hold case data.
  if (options.real === true) serverEnv.WRANGLER_WRITE_LOGS = "false";
  const live = callsModel(env);
  const config = live ? "--config wrangler.live.toml" : "--config wrangler.toml --local";
  // Two runs that start together both choose the default debugger port 9229, and one of them fails. So the port follows
  // the port of the run. The recorder has the port between them by default.
  const command = `../node_modules/.bin/wrangler dev ${config} --ip 127.0.0.1 --port ${options.port} --inspector-port ${options.port + 2} --infer-origin-from-routes=false${workerVarFlags(env)}`;
  if (live && !options.worker) {
    if (options.token === undefined) throw new Error("The live tier needs the keychain token. Run it with pnpm e2e:live <entry-id>, which looks the token up.");
    const account = env.ASSIST_E2E_LIVE_ACCOUNT;
    const xdg = env.ASSIST_E2E_LIVE_XDG;
    if (account === undefined || account === "") throw new Error("ASSIST_E2E_LIVE_ACCOUNT must name the Cloudflare account. Run the live tier with pnpm e2e:live <entry-id>.");
    if (xdg === undefined || xdg === "") throw new Error("ASSIST_E2E_LIVE_XDG must name the wrangler config folder. Run the live tier with pnpm e2e:live <entry-id>.");
    serverEnv.CLOUDFLARE_API_TOKEN = options.token;
    serverEnv.CLOUDFLARE_ACCOUNT_ID = account;
    // wrangler keeps its config here, so it does not read the OAuth login in ~/.config (scripts/dev-env.mjs).
    serverEnv.XDG_CONFIG_HOME = xdg;
  }
  return { command, env: serverEnv };
}
