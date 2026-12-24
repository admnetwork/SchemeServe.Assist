import { describe, expect, it } from "vitest";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { makeProposal } from "../../../test/make-proposal";
import { buildNameIndex } from "../question-set/names";
import { parseQuestionSet } from "../question-set/parse";
import type { QuestionSet } from "../question-set/types";
import { validateProposal } from "../validate-proposal";
import { ALL_CHECKS, checkIssues, checksForVersion, runChecks } from "./run-checks";
import { failed, notEvaluated, passed, type Check, type CheckInput, type CheckOutcome, type CheckResult } from "./types";

function validSet(): QuestionSet {
  const parsed = parseQuestionSet(JSON.parse(validRaw));
  if (!parsed.ok) throw new Error("The fixture does not parse.");
  return parsed.set;
}

function input(overrides: Partial<CheckInput> = {}): CheckInput {
  const set = validSet();
  return { set, nameIndex: buildNameIndex(set), version: "saved", savedNames: new Set<string>(), riskGroupsRead: true, ...overrides };
}

function check(overrides: Partial<Check> = {}): Check {
  return { id: "test-check", level: "fail", source: "Core.cs:1-2", title: "A test check", run: () => passed(), ...overrides };
}

const finding = { target: "riskGroups", message: "A synthetic finding." };

describe("runChecks", () => {
  it("gives each finding a message without page ids, and keeps the slice 1 message for Debug", () => {
    const withId = 'Question trigger 1 on the page "Shop details" (Page1) points to "X".';
    const results = runChecks(input(), [check({ run: () => failed([{ target: "X", message: withId }, finding]) })]);
    expect(results[0].findings).toEqual([
      { target: "X", message: 'Question trigger 1 on the page "Shop details" points to "X".', debug: withId },
      finding,
    ]);
  });

  it("returns one result for each check, with the id, level, title, and source of the check", () => {
    const results = runChecks(input(), [
      check({ id: "a" }),
      check({ id: "b", level: "warn", source: "Core.cs:3", title: "B", run: () => failed([finding]) }),
      check({ id: "c", run: () => notEvaluated("Not read.") }),
    ]);
    expect(results).toEqual([
      { id: "a", level: "fail", title: "A test check", source: "Core.cs:1-2", state: "passed", findings: [] },
      { id: "b", level: "warn", title: "B", source: "Core.cs:3", state: "failed", findings: [finding] },
      { id: "c", level: "fail", title: "A test check", source: "Core.cs:1-2", state: "not evaluated", findings: [], reason: "Not read." },
    ]);
  });

  it("gives not evaluated with a reason for a check that throws, and does not throw", () => {
    const throwing = check({
      id: "throws",
      run: () => {
        throw new Error("Synthetic secret value");
      },
    });
    let results: CheckResult[] = [];
    expect(() => {
      results = runChecks(input(), [throwing, check({ id: "after" })]);
    }).not.toThrow();
    expect(results.map((result) => [result.id, result.state])).toEqual([
      ["throws", "not evaluated"],
      ["after", "passed"],
    ]);
    const first = results[0];
    if (first.state !== "not evaluated") throw new Error("The throwing check was evaluated.");
    expect(first.reason).toBeTruthy();
    // The reason is fixed text. It never holds the error message.
    expect(first.reason).not.toContain("Synthetic secret value");
  });

  it("passes the input to each check", () => {
    const seen: CheckInput[] = [];
    const given = input({ version: "published", savedNames: null });
    runChecks(given, [check({ run: (value) => (seen.push(value), passed()) })]);
    expect(seen).toEqual([given]);
  });
});

describe("CheckOutcome", () => {
  it("requires a reason when the state is not evaluated", () => {
    // @ts-expect-error A "not evaluated" outcome without a reason is not a CheckOutcome.
    const outcome: CheckOutcome = { state: "not evaluated", findings: [] };
    expect(outcome.state).toBe("not evaluated");
  });
});

describe("ALL_CHECKS", () => {
  it("holds the main risk group check, the name checks, the type and field checks, the rule and modifier checks, and the warn checks", () => {
    expect(ALL_CHECKS.map((item) => item.id)).toEqual([
      "main-risk-group",
      "unique-form-name",
      "composite-suffix-conflict",
      "reserved-form-name",
      "form-name-whitespace",
      "control-type-known",
      "required-fields",
      "no-load-discount-on-page",
      "rule-test-type",
      "modifier-insurer-values",
      "risk-group-exists",
      "trigger-target-exists",
      "validator-target-exists",
      "test-question-exists",
    ]);
  });

  it("gives every check a source, a title, and a unique id", () => {
    for (const item of ALL_CHECKS) {
      expect(item.source.trim()).not.toBe("");
      expect(item.title.trim()).not.toBe("");
    }
    const ids = ALL_CHECKS.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("checksForVersion", () => {
  it("runs every check on the saved version, and leaves out none", () => {
    expect(checksForVersion("saved", ALL_CHECKS)).toEqual({ checks: ALL_CHECKS, note: null });
  });

  it("leaves out the two saved-only checks on the published version, and gives a note", () => {
    const { checks, note } = checksForVersion("published", ALL_CHECKS);
    expect(checks.map((item) => item.id)).toEqual([
      "main-risk-group",
      "unique-form-name",
      "composite-suffix-conflict",
      "control-type-known",
      "required-fields",
      "no-load-discount-on-page",
      "rule-test-type",
      "modifier-insurer-values",
      "risk-group-exists",
      "trigger-target-exists",
      "validator-target-exists",
      "test-question-exists",
    ]);
    expect(note).toBe("Two checks apply to the saved version only.");
  });

  it("says one check when one saved-only check is left out", () => {
    const savedOnly = check({ id: "saved-only", savedOnly: true });
    const { checks, note } = checksForVersion("published", [savedOnly, check()]);
    expect(checks.map((item) => item.id)).toEqual(["test-check"]);
    expect(note).toBe("One check applies to the saved version only.");
  });
});

describe("checkIssues", () => {
  const results = runChecks(input(), [
    check({ id: "fail-passed" }),
    check({ id: "fail-failed", run: () => failed([finding, finding]) }),
    check({ id: "fail-not-evaluated", run: () => notEvaluated("Not read.") }),
    check({ id: "warn-failed", level: "warn", run: () => failed([finding]) }),
  ]);

  it("adds a blocking issue for a failed fail check and an issue that does not block for a failed warn check", () => {
    expect(checkIssues(results).map((issue) => [issue.id, issue.blocking])).toEqual([
      ["check:fail-failed", true],
      ["check:fail-not-evaluated", false],
      ["check:warn-failed", false],
    ]);
  });

  it("adds an issue that does not block for a fail check that was not evaluated", () => {
    const issue = checkIssues(results).find((item) => item.id === "check:fail-not-evaluated");
    expect(issue).toEqual({ id: "check:fail-not-evaluated", title: "A check did not run: A test check", reason: "Not read.", blocking: false });
  });

  it("adds no issue for a warn check that was not evaluated", () => {
    const warn = runChecks(input(), [check({ id: "warn-not-evaluated", level: "warn", run: () => notEvaluated("Not read.") })]);
    expect(checkIssues(warn)).toEqual([]);
  });

  it("gives each issue a plain title and reason, with the count of the findings", () => {
    expect(checkIssues(results).map((issue) => [issue.title, issue.reason])).toEqual([
      ["A check found a problem: A test check", "The check found 2 problems. Each problem blocks sign-off."],
      ["A check did not run: A test check", "Not read."],
      ["A check found a note: A test check", "The check found 1 note. SchemeServe changes the scheme and shows no error."],
    ]);
  });

  it("puts no finding message in the issue", () => {
    for (const issue of checkIssues(results)) {
      expect(issue.title + issue.reason).not.toContain(finding.message);
    }
  });

  it("blocks Confirm for a failed fail check through validateProposal", () => {
    const failing = runChecks(input(), [check({ id: "fail-failed", run: () => failed([finding]) })]);
    const p = makeProposal();
    p.action = { ...p.action, checks: failing, issues: checkIssues(failing) };
    const issues = validateProposal(p, { readOnly: false });
    expect(issues.map((issue) => [issue.id, issue.blocking])).toEqual([["check:fail-failed", true]]);
  });

  it("does not block Confirm for a failed warn check", () => {
    const warning = runChecks(input(), [check({ id: "warn-failed", level: "warn", run: () => failed([finding]) })]);
    const p = makeProposal();
    p.action = { ...p.action, checks: warning, issues: checkIssues(warning) };
    expect(p.action.issues).toHaveLength(1);
    expect(validateProposal(p, { readOnly: false })).toEqual([]);
  });
});
