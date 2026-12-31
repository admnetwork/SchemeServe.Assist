import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { recorderUrlOf } from "../global-setup";
import { browserScreen, fullPicture, guardTraffic } from "./browser";
import { CREDENTIALS, specCore } from "./core";
import { collectModelCalls } from "./model-calls";
import { reportText, runSteps } from "./runner";
import type { PolicyName } from "./policy";
import { QUIET_MS, stepsOf } from "./steps";

// "Build from a specification" from start to end, with the real model and a fake SchemeServe. Only pnpm e2e:spec-live runs it
// (e2e/scripts/spec-live.mjs). It scores nothing: it finds faults, and saves what a person needs to see them.

const required = (name: string): string => {
  const value = process.env[name];
  if (value === undefined || value === "") throw new Error(`${name} is not set. Run it with pnpm e2e:spec-live.`);
  return value;
};

test("builds and imports a scheme from a specification", async ({ page, context, baseURL }) => {
  const [file, folder] = [required("ASSIST_E2E_SPEC_FILE"), required("ASSIST_E2E_SPEC_DIR")];
  const policy: PolicyName = process.env.ASSIST_E2E_SPEC_POLICY === "first" ? "first" : "careful";
  const core = specCore();
  const collector = await collectModelCalls(Number(new URL(recorderUrlOf(process.env)).port));
  try {
    const traffic = await guardTraffic(context, page, new URL(baseURL!).origin, core);
    const report = await runSteps(stepsOf({ hasRatings: process.env.ASSIST_E2E_SPEC_RATINGS === "1", policy }), {
      policy,
      screen: browserScreen(page, "/apps/assist/"),
      file,
      core,
      credentials: CREDENTIALS,
      signs: collector.signs,
      check: () => {
        if (traffic.refused.length > 0) throw new Error(`The run refused a request: ${traffic.refused.join(", ")}`);
      },
      now: Date.now,
      pause: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      quietMs: QUIET_MS,
      calls: collector.calls,
      consoleErrors: traffic.consoleErrors,
      failedRequests: traffic.failedRequests,
      picture: (name) => fullPicture(page, join(folder, name)),
      save: (name, text) => writeFileSync(join(folder, name), text),
      log: (text) => console.log(text),
    });
    console.log(`${reportText(report)}\nResults: ${folder}`);
    expect(report.failedStep, report.steps.at(-1)?.error).toBeNull();
  } finally {
    await collector.stop();
  }
});
