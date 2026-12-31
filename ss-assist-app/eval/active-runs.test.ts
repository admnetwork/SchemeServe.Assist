import { describe, expect, it } from "vitest";
import { refuseOtherRuns } from "./active-runs";

// The process list is the output of ps -eo pid=,args=. Each path is synthetic.

describe("refuseOtherRuns", () => {
  it.each([
    ["vitest", "node /repo/node_modules/vitest/vitest.mjs run"],
    ["vitest", "/usr/bin/node --no-warnings /repo/node_modules/.bin/vitest"],
    ["vitest", "node (vitest 3)"],
    ["vitest", "/opt/node/bin/node /repo/node_modules/vitest/dist/workers/forks.js"],
    ["playwright", "node /repo/node_modules/.bin/../@playwright/test/cli.js test -c e2e"],
    ["playwright", "node /repo/node_modules/.bin/playwright test"],
    ["another evaluation", "node eval/run-e1.mjs --set e3"],
    ["another evaluation", "node /repo/ss-assist-app/eval/run-vision.mjs --pdf a.pdf"],
    ["another evaluation", "node eval/run-chat-probe.mjs --smoke"],
    ["another evaluation", "node eval/run-personal.mjs --runs 3"],
    ["another evaluation", "node eval/run-options.mjs --runs 3"],
    ["another evaluation", "node eval/run-summary.mjs --only normal"],
    ["another evaluation", "node eval/run-e4-rules.mjs --effort high"],
    ["another evaluation", "node eval/run-e4-ratings.mjs --effort high"],
    ["another evaluation", "node eval/run-round-trip.mjs --out /repo/out"],
    ["another evaluation", "node eval/run-submission.mjs --only long"],
    ["another evaluation", "node eval/run-transcribe-probe.mjs"],
    ["another evaluation", "node eval/run-dictation-probe.mjs"],
  ])("refuses to start while %s runs: %s", (name, args) => {
    expect(() => refuseOtherRuns(`    1 /sbin/init\n  77 ${args}\n`, 10)).toThrow(`Another test run is active: ${name} (process 77).`);
  });

  it("names each kind of run once, with its first process", () => {
    expect(() => refuseOtherRuns("7 node (vitest)\n8 node eval/run-e1.mjs\n9 node (vitest 1)\n", 10)).toThrow("vitest (process 7 and 1 more), another evaluation (process 8)");
  });

  it.each([
    ["its own process", "10 node eval/run-e1.mjs --set e4"],
    ["the shell and the package manager that started it", "8 node /usr/bin/pnpm eval:e4\n9 sh -c node eval/run-e1.mjs --set e4"],
    ["the eval Worker", "77 node /repo/node_modules/wrangler/bin/wrangler.js dev --config eval/wrangler.toml --remote --port 8790"],
    ["the dev server", "77 node /repo/node_modules/vite/bin/vite.js"],
    ["an editor or a search that names a test file", "77 vim eval/run-e1.mjs\n78 grep vitest"],
    ["a Playwright browser server", "77 node /repo/node_modules/.bin/playwright run-server"],
  ])("starts with %s", (_name, list) => {
    expect(() => refuseOtherRuns(list, 10)).not.toThrow();
  });
});
