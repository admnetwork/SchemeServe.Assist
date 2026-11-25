import { describe, expect, it } from "vitest";
import { checkOneChange, parseOneChange, type OneChange } from "../../src/domain/change/one-change";
import { ALL_CHECKS, runChecks } from "../../src/domain/checks/run-checks";
import { CONTROL_TYPES } from "../../src/domain/question-set/control-types";
import { buildNameIndex, formNames } from "../../src/domain/question-set/names";
import { parseQuestionSet } from "../../src/domain/question-set/parse";
import type { QuestionSet } from "../../src/domain/question-set/types";
import casesRaw from "./cases.json?raw";
import { says, wordsOf } from "./request-text";
import setRaw from "./question-set.json?raw";

// One E1 case. README.md in this folder gives the case shape and the scoring rules for Task 12.
type FreeField = "question.formName" | "question.text" | "options.key" | "option.key";
type Case = { id: string; kind: string; request: string; expected: unknown; free?: FreeField[]; accept?: { controlType: string[] } };

const FREE_FIELDS: readonly string[] = ["question.formName", "question.text", "options.key", "option.key"];

// The words that a request can use for a control type. A type that is not listed uses its own name.
// A reviewer checks that the words mean the type. See README.md.
const TYPE_WORDS: Readonly<Record<string, readonly string[]>> = {
  DropDown: ["DropDown", "drop-down"],
  DatePicker: ["DatePicker", "date picker"],
};

function statesType(request: string, controlType: string): boolean {
  return (TYPE_WORDS[controlType] ?? [controlType]).some((words) => says(request, words));
}

// True when the request names the question: by its form name, the words of the form name, or its text.
function statesQuestion(request: string, set: QuestionSet, formName: string): boolean {
  const question = set.questionPages.flatMap((page) => page.questions).find((item) => item.formName === formName);
  return says(request, formName) || says(request, wordsOf(formName)) || (question?.text != null && says(request, question.text));
}

// True when the request states the page and the place of a new question.
// A question at the start: the request states the page, and "start" or "first".
// A question after another: the request names that question, or states the page and "end" when it is the last one.
function statesPlace(request: string, set: QuestionSet, expected: Extract<OneChange, { op: "add-question" }>): boolean {
  const page = set.questionPages.find((item) => item.questionPageId === expected.page);
  if (page === undefined) return false;
  const pageNamed = [page.questionPageId, page.pageTitle, page.stubTitle].some((name) => name !== null && says(request, name));
  if (expected.after === null) return pageNamed && (says(request, "start") || says(request, "first"));
  const last = page.questions[page.questions.length - 1]?.formName === expected.after;
  return statesQuestion(request, set, expected.after) || (last && pageNamed && says(request, "end"));
}

function change(c: Case): OneChange {
  const parsed = parseOneChange(c.expected);
  if (!parsed.ok) throw new Error("The expected change does not parse.");
  return parsed.change;
}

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

  it("declares only known free fields that apply to the op of the case", () => {
    for (const c of cases) {
      const expected = change(c);
      for (const field of c.free ?? []) {
        expect(FREE_FIELDS, c.id).toContain(field);
        if (field === "option.key") expect(expected.op, c.id).toBe("add-option");
        else expect(expected.op, c.id).toBe("add-question");
        if (field === "options.key" && expected.op === "add-question") expect(expected.question.options?.length ?? 0, c.id).toBeGreaterThan(0);
      }
    }
  });

  it("marks no field as free when the request states it", () => {
    for (const c of cases) {
      const expected = change(c);
      const free = new Set(c.free ?? []);
      if (expected.op === "add-question") {
        if (free.has("question.formName")) expect(says(c.request, expected.question.formName), c.id).toBe(false);
        if (free.has("question.text")) expect(says(c.request, expected.question.text), c.id).toBe(false);
      }
      if (expected.op === "add-question" && c.accept !== undefined) {
        // The request leaves the control type open, so it names none of the accepted types.
        for (const controlType of c.accept.controlType) expect(statesType(c.request, controlType), `${c.id} ${controlType}`).toBe(false);
      }
      const options = expected.op === "add-question" ? (expected.question.options ?? []) : expected.op === "add-option" ? [expected.option] : [];
      if (free.has("options.key") || free.has("option.key")) {
        // A key that equals its value is free when the request states only the value.
        for (const option of options) if (option.key !== option.value) expect(says(c.request, option.key), c.id).toBe(false);
      }
    }
  });

  it("states each compared field in the request, unless the case marks it as free", () => {
    const set = e1Set();
    for (const c of cases) {
      const expected = change(c);
      const free = new Set(c.free ?? []);
      if (expected.op === "add-question") {
        if (!free.has("question.formName")) expect(says(c.request, expected.question.formName), c.id).toBe(true);
        if (!free.has("question.text")) expect(says(c.request, expected.question.text), c.id).toBe(true);
        if (expected.question.required) expect(says(c.request, "required"), c.id).toBe(true);
        if (c.accept === undefined) expect(statesType(c.request, expected.question.controlType), c.id).toBe(true);
        expect(statesPlace(c.request, set, expected), c.id).toBe(true);
      }
      if (expected.op === "update-question" && expected.field === "required" && expected.value) expect(says(c.request, "required"), c.id).toBe(true);
      const options = expected.op === "add-question" ? (expected.question.options ?? []) : expected.op === "add-option" ? [expected.option] : [];
      for (const option of options) {
        expect(says(c.request, option.value), c.id).toBe(true);
        if (!free.has("options.key") && !free.has("option.key")) expect(says(c.request, option.key), c.id).toBe(true);
      }
      if (expected.op === "update-question" && typeof expected.value === "string") expect(says(c.request, expected.value), c.id).toBe(true);
    }
  });

  it("marks the cases that the review named", () => {
    const byId = new Map(cases.map((c) => [c.id, c]));
    const yesNo = { free: ["question.formName", "question.text", "options.key"], accept: { controlType: ["Radio", "YesNo"] } };
    expect(byId.get("e1-add-02")).toMatchObject(yesNo);
    expect(byId.get("e1-add-07")).toMatchObject(yesNo);
    for (const id of ["e1-add-04", "e1-add-10"]) expect(byId.get(id)?.free, id).toEqual(["options.key"]);
    for (const id of ["e1-option-01", "e1-option-02", "e1-option-05"]) expect(byId.get(id)?.free, id).toEqual(["option.key"]);
    expect(byId.get("e1-option-04")?.request).toContain("36 months");
  });

  it("accepts only known control types, and each accepted type gives a change that passes checkOneChange", () => {
    const set = e1Set();
    const index = buildNameIndex(set);
    const known: readonly string[] = CONTROL_TYPES;
    for (const c of cases.filter((item) => item.accept !== undefined)) {
      const expected = change(c);
      if (expected.op !== "add-question") throw new Error("Only an add-question case may accept other control types.");
      const accepted = c.accept?.controlType ?? [];
      expect(accepted, c.id).toContain(expected.question.controlType);
      for (const controlType of accepted) {
        expect(known, c.id).toContain(controlType);
        // An accepted type that is not the expected one has no options, as YesNo has.
        const { options: _options, ...rest } = expected.question;
        const question = controlType === expected.question.controlType ? expected.question : { ...rest, controlType };
        expect(checkOneChange({ ...expected, question }, set, index), `${c.id} ${controlType}`).toEqual([]);
      }
    }
  });
});
