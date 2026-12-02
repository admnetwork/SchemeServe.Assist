import { defineConfig, devices } from "@playwright/test";

// The Playwright config of the ingestion e2e tests (slice 5 spec "Tech Stack"). Run it from ss-assist-app/ with
// `pnpm e2e`. It follows the Mono config (SchemeServe.Frontend.Mono/tests/playwright.config.ts): a setup project and a
// chromium project. Chromium only, because the tests check ingestion, not browser support.
//
// The web server is the local e2e Worker (e2e/wrangler.toml) in local `wrangler dev`. It serves the built UI from
// dist/ and refuses each model call. It gets no Cloudflare token, and wrangler sends no metrics.

const port = Number(process.env.ASSIST_E2E_PORT ?? 8791);
const baseURL = `http://127.0.0.1:${port}`;

// The web server env: no Cloudflare credentials, no metrics, and no version check.
const serverEnv: Record<string, string> = Object.fromEntries(
  Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined && !entry[0].startsWith("CLOUDFLARE_")),
);
serverEnv.WRANGLER_SEND_METRICS = "false";
// The banner of wrangler runs an npm version check. Hide it, so wrangler sends no request off the machine.
serverEnv.WRANGLER_HIDE_BANNER = "true";

export default defineConfig({
  testDir: "./tests",
  outputDir: "./test-results",
  // A missing or changed transcript.txt fails. Only `pnpm e2e:transcript <entry-id>` writes it (--update-snapshots).
  updateSnapshots: "none",
  snapshotPathTemplate: "{testDir}/../corpus/{arg}{ext}",
  forbidOnly: process.env.CI === "true",
  retries: 0,
  workers: 1,
  reporter: [["html", { open: "never", outputFolder: "playwright-report" }], ["list", { printSteps: true }]],
  use: {
    baseURL,
    trace: "retain-on-failure",
  },
  webServer: {
    command: `../node_modules/.bin/wrangler dev --config wrangler.toml --local --ip 127.0.0.1 --port ${port} --infer-origin-from-routes=false`,
    url: `${baseURL}/apps/assist/api/session`,
    reuseExistingServer: false,
    env: serverEnv,
    stdout: "ignore",
    stderr: "pipe",
  },
  projects: [
    { name: "setup", testMatch: /.*\.setup\.ts$/ },
    {
      name: "chromium",
      testMatch: /.*\.spec\.ts$/,
      use: {
        ...devices["Desktop Chrome"],
        contextOptions: { serviceWorkers: "block" },
        viewport: { width: 1680, height: 900 },
        permissions: ["clipboard-read", "clipboard-write"],
      },
      dependencies: ["setup"],
    },
  ],
});
