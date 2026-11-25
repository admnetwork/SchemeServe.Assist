import { describe, expect, it } from "vitest";
import { checkOneChange, parseOneChange } from "../../src/domain/change/one-change";
import { ALL_CHECKS, runChecks } from "../../src/domain/checks/run-checks";
import { buildNameIndex, formNames } from "../../src/domain/question-set/names";
import { parseQuestionSet } from "../../src/domain/question-set/parse";
import type { QuestionSet } from "../../src/domain/question-set/types";
import casesRaw from "./cases.json?raw";
import setRaw from "./question-set.json?raw";

type Case = { id: string; kind: string; request: string; expected: unknown };

function e1Set(): QuestionSet {
  const parsed = parseQuestionSet(JSON.parse(setRaw));
  if (!parsed.ok) throw new Error("The E1 question set does not parse.");
  return parsed.set;
}

const cases = JSON.parse(casesRaw) as Case[];

describe("the E1 question set", () => {
  it("parses", () => {
    expect(parseQuestionSet(JSON.parse(setRaw)).ok).toBe(true);
  });

  it("has at least 4 pages, 40 questions, one table, and select questions with options", () => {
    const set = e1Set();
    const questions = set.questionPages.flatMap((page) => page.questions);
    expect(set.questionPages.length).toBeGreaterThanOrEqual(4);
    expect(questions.length).toBeGreaterThanOrEqual(40);
    expect(questions.filter((q) => q.controlType === "TableControl" && q.columns.length > 0)).toHaveLength(1);
    const selects = questions.filter((q) => q.controlType === "Radio" || q.controlType === "DropDown");
    expect(selects.some((q) => q.controlType === "Radio")).toBe(true);
    expect(selects.some((q) => q.controlType === "DropDown")).toBe(true);
    for (const select of selects) expect(select.options?.length ?? 0).toBeGreaterThan(0);
    expect(set.riskGroups.map((group) => group.name)).toContain("Main");
  });

  it("passes every slice 1 check", () => {
    const set = e1Set();
    const input = { set, nameIndex: buildNameIndex(set), version: "saved" as const, savedNames: formNames(set), riskGroupsRead: true };
    const results = runChecks(input, ALL_CHECKS);
    expect(results.filter((result) => result.state !== "passed")).toEqual([]);
  });
});

describe("the E1 cases", () => {
  it("has 30 cases with unique ids", () => {
    expect(cases).toHaveLength(30);
    expect(new Set(cases.map((c) => c.id)).size).toBe(30);
  });

  it("has 12 add-question, 8 update-question, 6 add-option, and 4 duplicate cases", () => {
    const count = (kind: string) => cases.filter((c) => c.kind === kind).length;
    expect([count("add-question"), count("update-question"), count("add-option"), count("duplicate")]).toEqual([12, 8, 6, 4]);
  });

  it("covers each field of update-question", () => {
    const fields = new Set(cases.map((c) => parseOneChange(c.expected)).flatMap((r) => (r.ok && r.change.op === "update-question" ? [r.change.field] : [])));
    expect([...fields].sort()).toEqual(["controlType", "helpText", "required", "text"]);
  });

  it.each(cases.map((c) => [c.id, c] as const))("%s has a request and an expected change of its kind that parses", (_id, c) => {
    expect(c.request.trim().length).toBeGreaterThan(0);
    const parsed = parseOneChange(c.expected);
    expect(parsed).toEqual({ ok: true, change: c.expected });
    if (parsed.ok) expect(parsed.change.op).toBe(c.kind);
  });

  it.each(cases.map((c) => [c.id, c] as const))("%s has an expected change that passes checkOneChange", (_id, c) => {
    const set = e1Set();
    const parsed = parseOneChange(c.expected);
    if (!parsed.ok) throw new Error("The expected change does not parse.");
    expect(checkOneChange(parsed.change, set, buildNameIndex(set))).toEqual([]);
  });

  it("names a question that exists in each duplicate case", () => {
    const names = new Set(e1Set().questionPages.flatMap((page) => page.questions.map((q) => q.formName)));
    for (const c of cases.filter((item) => item.kind === "duplicate")) {
      const parsed = parseOneChange(c.expected);
      expect(parsed.ok && parsed.change.op === "duplicate" && names.has(parsed.change.formName)).toBe(true);
    }
  });
});
