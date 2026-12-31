import { defineConfig, devices } from "@playwright/test";
import { liveTokenOfProcess, webServerOf } from "./helpers/configParts";
import { limitMinutesOf } from "./scripts/spec-live-limit.mjs";

// The Playwright config of the start-to-end run of "Build from a specification" (e2e/spec-live). Only its launcher,
// pnpm e2e:spec-live (e2e/scripts/spec-live.mjs), uses it, in watch mode and with the keychain token. The web server is the Worker of the
// live tier (e2e/wrangler.live.toml). It is in e2e/, because the web server starts in the folder of its config.

if (process.env.ASSIST_E2E_AI_MODE !== "watch") throw new Error("Run the start-to-end run with pnpm e2e:spec-live.");

const port = Number(process.env.ASSIST_E2E_PORT ?? 8791);
const baseURL = `http://127.0.0.1:${port}`;
const webServer = webServerOf(process.env, { port, token: liveTokenOfProcess(), worker: process.env.TEST_WORKER_INDEX !== undefined });

export default defineConfig({
  testDir: "./spec-live",
  testMatch: "run.spec.ts",
  // Playwright empties this folder at the start, so it is not the folder of the results.
  outputDir: "./test-results/spec-live",
  // The run stops itself at its limit (ASSIST_E2E_SPEC_LIMIT_MINUTES) and saves its report. This limit is only for a run that cannot.
  timeout: (limitMinutesOf(process.env) + 5) * 60_000,
  retries: 0,
  workers: 1,
  reporter: [["list"]],
  use: {
    ...devices["Desktop Chrome"],
    baseURL,
    viewport: { width: 1680, height: 900 },
    timezoneId: "UTC",
    contextOptions: { serviceWorkers: "block" },
    trace: "off",
    // The second guard after the router (spec-live/browser.ts): the browser finds no address other than this machine.
    launchOptions: { args: ["--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1"] },
  },
  webServer: { command: webServer.command, url: `${baseURL}/apps/assist/api/session`, reuseExistingServer: false, env: webServer.env, stdout: "ignore", stderr: "pipe" },
});
