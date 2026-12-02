import { defineConfig, devices } from "@playwright/test";
import { workerVarFlags } from "./global-setup";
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
// the recorder URL to the Worker as --var flags. With no mode, the global setup does nothing and the command has no flag,
// so pnpm e2e does not change.

const port = Number(process.env.ASSIST_E2E_PORT ?? 8791);
const baseURL = `http://127.0.0.1:${port}`;

// The web server env: no Cloudflare credentials, no metrics, and no version check.
const serverEnv: Record<string, string> = Object.fromEntries(
  Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined && !entry[0].startsWith("CLOUDFLARE_")),
);
serverEnv.WRANGLER_SEND_METRICS = "false";
// The banner of wrangler runs an npm version check. Hide it, so wrangler sends no request off the machine.
serverEnv.WRANGLER_HIDE_BANNER = "true";

// The specs that check the harness, not a corpus entry.
const HARNESS_SPECS = /.*\/strictMocks\.spec\.ts$/;

const entries = syntheticEntries();

const chromium = {
  ...devices["Desktop Chrome"],
  contextOptions: { serviceWorkers: "block" as const },
  viewport: { width: 1680, height: 900 },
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
  reporter: [["html", { open: "never", outputFolder: "playwright-report" }], ["list", { printSteps: true }]],
  use: {
    baseURL,
    trace: "retain-on-failure",
  },
  webServer: {
    command: `../node_modules/.bin/wrangler dev --config wrangler.toml --local --ip 127.0.0.1 --port ${port} --infer-origin-from-routes=false${workerVarFlags(process.env)}`,
    url: `${baseURL}/apps/assist/api/session`,
    reuseExistingServer: false,
    env: serverEnv,
    stdout: "ignore",
    stderr: "pipe",
  },
  projects: [
    { name: "setup", testMatch: /.*\.setup\.ts$/ },
    // The specs of the corpus run once for each entry.
    ...entries.map((entry) => ({
      name: `chromium-${entry.id}`,
      testMatch: /.*\.spec\.ts$/,
      testIgnore: HARNESS_SPECS,
      use: { ...chromium, entry },
      dependencies: ["setup"],
    })),
    // The specs of the harness, such as the strict mocks, need one entry only. They run once, on the first entry.
    {
      name: "chromium-harness",
      testMatch: HARNESS_SPECS,
      use: { ...chromium, entry: entries[0] },
      dependencies: ["setup"],
    },
  ],
});
