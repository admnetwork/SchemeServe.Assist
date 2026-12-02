import { defineConfig, devices } from "@playwright/test";
import { defaultAiEnvOf, liveTokenOfProcess, projectsOf, webServerOf } from "./helpers/configParts";
import { syntheticEntries } from "./helpers/corpus";
import type { CorpusEntry } from "./helpers/corpusEntry";

// The Playwright config of the ingestion e2e tests (slice 5 spec "Tech Stack"). Run it from ss-assist-app/ with
// `pnpm e2e`. It follows the Mono config (SchemeServe.Frontend.Mono/tests/playwright.config.ts): a setup project, a
// chromium project for each corpus entry, named chromium-<entry-id>, with the entry as the `entry` option, and the
// project chromium-harness for the specs of the harness. So the specs need no Node module to read the corpus. Chromium
// only, because the tests check ingestion, not browser support.
//
// The web server is the local e2e Worker (e2e/wrangler.toml) in local `wrangler dev`. It serves the built UI from
// e2e/.dist, which `pnpm e2e` builds, and refuses each model call. It gets no Cloudflare token, and wrangler sends no
// metrics.
//
// ASSIST_E2E_AI_MODE record or replay starts the recorder in the global setup (e2e/global-setup.ts), and gives the mode and
// the recorder URL to the Worker as --var flags. With no mode, the config chooses replay mode when an entry has
// recordings/, with the recordings folder of each such entry (defaultAiEnvOf, slice 5 Task 30). It gives that choice to
// the web server and, in the metadata, to the global setup and to the specs. It does not change process.env. With no
// recordings in the corpus, the mode stays refuse: the global setup does nothing and the command has no flag.
//
// Record mode is the live tier (slice 5 Task 29). Only its launcher, `pnpm e2e:live <entry-id>` (e2e/scripts/live.mjs),
// sets it, with the keychain token. Then each entry project runs live.spec.ts only, and the web server is
// e2e/wrangler.live.toml with a remote AI binding. In every other mode, no project runs live.spec.ts. The parts that
// change with the mode are in e2e/helpers/configParts.ts.

const port = Number(process.env.ASSIST_E2E_PORT ?? 8791);
const baseURL = `http://127.0.0.1:${port}`;

// The web server: no Cloudflare credentials, no metrics, and no version check, except the token of the live tier. Each
// inherited Cloudflare value is set to "", because Playwright merges process.env into the web server env. A test worker
// loads this config again, with no token. It starts no web server.
const entries = syntheticEntries();
const aiEnv = defaultAiEnvOf(process.env, entries);
const env = { ...process.env, ...aiEnv };

const webServer = webServerOf(env, { port, token: liveTokenOfProcess(), worker: process.env.TEST_WORKER_INDEX !== undefined });

const chromium = {
  ...devices["Desktop Chrome"],
  contextOptions: { serviceWorkers: "block" as const },
  viewport: { width: 1680, height: 900 },
  // The browser runs in UTC, so the local date that the UI reads follows from the clock of the entry on each machine.
  timezoneId: "UTC",
  permissions: ["clipboard-read", "clipboard-write"],
};

export default defineConfig<{ entry: CorpusEntry | undefined }>({
  testDir: "./tests",
  outputDir: "./test-results",
  // A missing or changed transcript.txt fails. Only `pnpm e2e:transcript <entry-id>` writes it (--update-snapshots).
  updateSnapshots: "none",
  snapshotPathTemplate: "{testDir}/../corpus/{arg}{ext}",
  forbidOnly: process.env.CI === "true",
  retries: 0,
  workers: 1,
  globalSetup: "./global-setup.ts",
  // The mode that the config chose. The global setup and replay.spec.ts read it.
  metadata: { aiEnv },
  // The live tier keeps these reporters: its launcher drops PW_TEST_REPORTER and PWTEST_* from the env and passes no
  // --reporter, so no blob report can hold the web server env with the token (review O2 of Task 29).
  reporter: [["html", { open: "never", outputFolder: "playwright-report" }], ["list", { printSteps: true }]],
  use: {
    baseURL,
    trace: "retain-on-failure",
  },
  webServer: {
    command: webServer.command,
    url: `${baseURL}/apps/assist/api/session`,
    reuseExistingServer: false,
    env: webServer.env,
    stdout: "ignore",
    stderr: "pipe",
  },
  projects: projectsOf(entries, env, chromium),
});
