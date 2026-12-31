import { describe, expect, it } from "vitest";
import type { StepResult, StepState } from "../domain/proposal";
import { runBanner, signOffText } from "./run-result";

const banner = (states: readonly StepState[], { leftOut = [], check }: { leftOut?: number[]; check?: StepResult["check"] } = {}) =>
  runBanner({
    steps: states.map((_, index) => ({ n: index + 1 })),
    results: states.map((state, index) => ({ n: index + 1, state, message: `Made-up message ${index + 1}.\nDetail.`, ...(check ? { check } : {}) })),
    isIncluded: (n) => !leftOut.includes(n),
    environment: "labs",
    unit: "step",
  });

describe("runBanner", () => {
  it("is a success only when each included step is done", () => {
    expect(banner(["done", "done"])).toEqual({ tone: "all-done", text: "2 of 2 steps done on labs." });
  });

  it("names a step that the person left out", () => {
    expect(banner(["done", "not run"], { leftOut: [2] })).toEqual({ tone: "all-done", text: "1 of 2 steps done on labs. You left out step 2, so it did not run." });
  });

  it.each([
    [["failed", "not run"], "stop", "Failed at step 1 of 2. Step 2 did not run."],
    [["done", "failed"], "stop", "Failed at step 2 of 2. Step 1 is done, and Assist did not undo it."],
    [["done", "not run"], "stop", "Step 2 of 2 did not run. Step 1 is done, and Assist did not undo it."],
    [["held", "not run"], "warning", "Held at step 1 of 2. Step 2 did not run."],
    [["outcome unknown", "not run"], "unknown-outcome", "Outcome unknown at step 1 of 2. Step 2 did not run."],
    [["done", "outcome unknown"], "unknown-outcome", "Outcome unknown at step 2 of 2. Step 1 is done, and Assist did not undo it."],
    [["done", "done", "outcome unknown", "failed"], "stop", "Outcome unknown at step 3 of 4. 2 steps are done, and Assist did not undo them. Step 4 failed."],
  ] as const)("never looks like a success for %j", (states, tone, text) => {
    expect(banner(states)).toEqual({ tone, text });
  });

  it.each([
    ["done", "all-done", "1 of 1 step done on labs. Made-up message 1."],
    ["failed", "stop", "Failed. Made-up message 1."],
    ["held", "warning", "Held. Made-up message 1."],
    ["not run", "stop", "Not run. Made-up message 1."],
    ["outcome unknown", "unknown-outcome", "Outcome unknown. Made-up message 1."],
  ] as const)("has the message of the only step: %s", (state, tone, text) => {
    expect(banner([state])).toEqual({ tone, text });
  });

  it("is not a success when a read-back differs", () => {
    expect(banner(["done"], { check: "differs" })).toEqual({ tone: "warning", text: "1 of 1 step done on labs. Made-up message 1. The read-back of step 1 differs." });
  });

  it("says that a step with no result did not run", () => {
    expect(runBanner({ steps: [{ n: 1 }, { n: 2 }], results: [{ n: 1, state: "done" }], isIncluded: () => true, environment: "labs", unit: "step" }).tone).toBe("stop");
  });
});

describe("signOffText", () => {
  it("names the person only when Assist read the name", () => {
    expect(signOffText("Priya Nair", "10:41:00", "beta", 1, 1, "change")).toBe("Confirmed by Priya Nair at 10:41:00 on beta. 1 of 1 change was included.");
    expect(signOffText(undefined, "10:41:00", "labs", 1, 2, "step")).toBe("Confirmed at 10:41:00 on labs. 1 of 2 steps were included.");
  });
});
