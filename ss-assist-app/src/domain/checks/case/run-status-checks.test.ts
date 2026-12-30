import { describe, expect, it } from "vitest";
import { makeProposal } from "../../../../test/make-proposal";
import { validateProposal } from "../../validate-proposal";
import { STATUS_CHECKS, runStatusChecks } from "./run-status-checks";
import { statusInput } from "./test-input";
import type { StatusCheck } from "./types";

// An input that gives all seven warnings at once is not possible, because ends-the-case and back-to-draft need
// other targets. This input gives four: a referred record on labs, from Draft to On Cover, with an open rule test.
const MANY = statusInput({ target: "On Cover", status: "Draft", referred: true, environment: "labs", consequences: { mayRun: 1, unanswered: 0 } });

describe("runStatusChecks", () => {
  it("runs the seven warnings in the order of the spec", () => {
    expect(runStatusChecks(statusInput()).map((result) => result.id)).toEqual([
      "referred-to-on-cover",
      "on-cover-from-status",
      "ends-the-case",
      "back-to-draft",
      "same-status",
      "emails-are-real",
      "rule-test-open",
    ]);
  });

  it("gives each result level warn, a title, and a source", () => {
    for (const result of runStatusChecks(MANY)) {
      expect(result.level).toBe("warn");
      expect(result.title).not.toBe("");
      expect(result.source.trim()).not.toBe("");
    }
  });

  it("shows only the warnings whose condition holds", () => {
    const shown = runStatusChecks(MANY).filter((result) => result.state === "failed").map((result) => result.id);
    expect(shown).toEqual(["referred-to-on-cover", "on-cover-from-status", "emails-are-real", "rule-test-open"]);
  });

  it("never blocks: validateProposal gives no issue for a proposal with every warning shown", () => {
    const checks = [...runStatusChecks(MANY), ...runStatusChecks(statusInput({ target: "Draft", status: "Draft" })), ...runStatusChecks(statusInput({ target: "NTU" }))];
    const shown = new Set(checks.filter((check) => check.state === "failed").map((check) => check.id));
    expect([...shown].sort()).toEqual(STATUS_CHECKS.map((check) => check.id).sort());
    const p = makeProposal();
    expect(validateProposal({ ...p, action: { ...p.action, checks } }, { readOnly: false })).toEqual([]);
  });

  it("gives not evaluated with fixed words for a check that throws", () => {
    const broken: StatusCheck = {
      id: "broken",
      title: "A broken check",
      source: "Test.",
      run: () => {
        throw new Error("case value");
      },
    };
    const [result] = runStatusChecks(statusInput(), [broken]);
    expect(result.state).toBe("not evaluated");
    expect(result.state === "not evaluated" && result.reason).not.toContain("case value");
  });
});
