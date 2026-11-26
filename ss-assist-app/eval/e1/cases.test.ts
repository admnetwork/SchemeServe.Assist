import { describe, expect, it } from "vitest";
import { lookupIds, shortlistLookups, type DataLookup } from "../../src/domain/change/lookups";
import { checkOneChange, parseOneChange, QUOTE_TYPE_FLAGS, type OneChange } from "../../src/domain/change/one-change";
import { ALL_CHECKS, runChecks } from "../../src/domain/checks/run-checks";
import { CONTROL_TYPES } from "../../src/domain/question-set/control-types";
import { buildNameIndex, formNames } from "../../src/domain/question-set/names";
import { parseQuestionSet } from "../../src/domain/question-set/parse";
import type { QuestionSet } from "../../src/domain/question-set/types";
import casesRaw from "./cases.json?raw";
import lookupsRaw from "./lookups.json?raw";
import { says, wordsOf } from "./request-text";
import setRaw from "./question-set.json?raw";

// One E1 case. README.md in this folder gives the case shape and the scoring rules for Task 12.
type FreeField = "question.formName" | "question.text" | "options.key" | "option.key" | "page.questionPageId";
type Case = { id: string; kind: string; request: string; expected: unknown; free?: FreeField[]; accept?: { controlType: string[] } };

const FREE_FIELDS: readonly string[] = ["question.formName", "question.text", "options.key", "option.key", "page.questionPageId"];

// The words that a request can use for a control type. A type that is not listed uses its own name.
// A reviewer checks that the words mean the type. See README.md.
const TYPE_WORDS: Readonly<Record<string, readonly string[]>> = {
  DropDown: ["DropDown", "drop-down"],
  DatePicker: ["DatePicker", "date picker"],
  FileLookup: ["FileLookup", "file lookup"],
  DataLookupCascade: ["DataLookupCascade", "cascade"],
};

// The words that a request can use for a quote type.
const QUOTE_TYPE_WORDS: readonly string[] = ["new business", "adjustment", "adjustments", "MTA", "renewal", "renewals"];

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

// True when the request states the place of a new page.
// A page at the start: the request says "start" or "first".
// A page after another: the request names that page by its id, its title, or its short title.
function statesPagePlace(request: string, set: QuestionSet, expected: Extract<OneChange, { op: "add-page" }>): boolean {
  if (expected.after === null) return says(request, "start") || says(request, "first");
  const page = set.questionPages.find((item) => item.questionPageId === expected.after);
  if (page === undefined) return false;
  return [page.questionPageId, page.pageTitle, page.stubTitle].some((name) => name !== null && says(request, name));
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
const lookups = JSON.parse(lookupsRaw) as DataLookup[];
const ids = lookupIds(lookups);

// The lookup id that the expected change sets, or undefined.
function fileLookupOf(expected: OneChange): string | undefined {
  if (expected.op === "add-question") return expected.question.fileLookup;
  if (expected.op !== "update-question") return undefined;
  if (expected.field === "fileLookup") return expected.value;
  return expected.field === "controlType" ? expected.fileLookup : undefined;
}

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

describe("the E1 lookups", () => {
  it("holds at least 10 synthetic lookups, each with a unique whole id and a name", () => {
    expect(lookups.length).toBeGreaterThanOrEqual(10);
    expect(ids.size).toBe(lookups.length);
    for (const lookup of lookups) {
      expect(Object.keys(lookup).sort()).toEqual(["dataLookupId", "displayName"]);
      expect(Number.isInteger(lookup.dataLookupId) && lookup.dataLookupId > 0).toBe(true);
      expect(lookup.displayName.trim().length).toBeGreaterThan(0);
    }
  });
});

describe("the E1 cases", () => {
  it("has 52 cases with unique ids", () => {
    expect(cases).toHaveLength(52);
    expect(new Set(cases.map((c) => c.id)).size).toBe(52);
  });

  it("has 16 add-question, 14 update-question, 4 remove-question, 6 add-option, 4 update-option, 4 duplicate, and 4 add-page cases", () => {
    const count = (kind: string) => cases.filter((c) => c.kind === kind).length;
    const kinds = ["add-question", "update-question", "remove-question", "add-option", "update-option", "duplicate", "add-page"];
    expect(kinds.map(count)).toEqual([16, 14, 4, 6, 4, 4, 4]);
  });

  it("has add-page cases after a named page, at the start, for one quote type, and with a title close to a page that exists", () => {
    const pages = cases.map(change).flatMap((item) => (item.op === "add-page" ? [item] : []));
    expect(pages.some((item) => item.after !== null)).toBe(true);
    expect(pages.some((item) => item.after === null)).toBe(true);
    expect(pages.some((item) => QUOTE_TYPE_FLAGS.filter((flag) => item.page[flag] !== false).length === 1)).toBe(true);
    // A new title that shares a word with the title of a page that exists, and is not that title.
    const titles = e1Set().questionPages.map((page) => (page.pageTitle ?? "").toLowerCase());
    const close = pages.filter((item) => {
      const title = item.page.pageTitle.toLowerCase();
      return !titles.includes(title) && titles.some((other) => title.split(" ").some((word) => other.split(" ").includes(word)));
    });
    expect(close.length).toBeGreaterThanOrEqual(1);
  });

  it("has the 30 slice 1 cases and 22 slice 2 cases, grouped by the id", () => {
    const count = (prefix: string) => cases.filter((c) => new RegExp(`^${prefix}-\\d+$`).test(c.id)).length;
    const groups = ["e1-add", "e1-update", "e1-option", "e1-duplicate", "e1-remove", "e1-update-option", "e1-info", "e1-flag", "e1-lookup", "e1-page"];
    expect(groups.map(count)).toEqual([12, 8, 6, 4, 4, 4, 2, 4, 4, 4]);
  });

  it("covers each field of update-question except showOnRenewalQuote, which an add covers", () => {
    const fields = new Set(cases.map((c) => parseOneChange(c.expected)).flatMap((r) => (r.ok && r.change.op === "update-question" ? [r.change.field] : [])));
    expect([...fields].sort()).toEqual(["controlType", "fileLookup", "helpText", "infoText", "required", "showOnFirstPremiumQuote", "showOnMtaQuote", "text"]);
  });

  it("sets each quote-type flag to false in some case, and adds a question for one quote type only", () => {
    const changes = cases.map(change);
    for (const flag of QUOTE_TYPE_FLAGS) {
      const set = changes.some((item) => (item.op === "add-question" ? item.question[flag] === false : item.op === "update-question" && item.field === flag && item.value === false));
      expect(set, flag).toBe(true);
    }
    const oneType = changes.filter((item) => item.op === "add-question" && QUOTE_TYPE_FLAGS.filter((flag) => item.question[flag] !== false).length === 1);
    expect(oneType.length).toBeGreaterThanOrEqual(1);
  });

  it("has an add with a lookup, a type change to a lookup, and a change of the lookup alone", () => {
    const changes = cases.map(change);
    expect(changes.some((item) => item.op === "add-question" && item.question.fileLookup !== undefined)).toBe(true);
    expect(changes.some((item) => item.op === "update-question" && item.field === "controlType" && item.fileLookup !== undefined)).toBe(true);
    expect(changes.some((item) => item.op === "update-question" && item.field === "fileLookup")).toBe(true);
  });

  // The model sees only the shortlist, so the lookup of each case must be on the shortlist of its request.
  it("gives each lookup case its lookup on the shortlist of the request", () => {
    for (const c of cases) {
      const fileLookup = fileLookupOf(change(c));
      if (fileLookup === undefined) continue;
      const shortlist = shortlistLookups(lookups, c.request).lookups.map((lookup) => String(lookup.dataLookupId));
      expect(shortlist, c.id).toContain(fileLookup);
    }
  });

  it("has lookup cases with more than one lookup on the shortlist, and one that names its lookup by a near name", () => {
    const lookupCases = cases.filter((c) => fileLookupOf(change(c)) !== undefined);
    expect(lookupCases.every((c) => shortlistLookups(lookups, c.request).sent > 1)).toBe(true);
    const nearName = lookupCases.filter((c) => {
      const lookup = lookups.find((item) => String(item.dataLookupId) === fileLookupOf(change(c)));
      return lookup !== undefined && !says(c.request, lookup.displayName);
    });
    expect(nearName.length).toBeGreaterThanOrEqual(1);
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
    expect(checkOneChange(parsed.change, set, buildNameIndex(set), ids)).toEqual([]);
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
        else if (field === "page.questionPageId") expect(expected.op, c.id).toBe("add-page");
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
      if (expected.op === "add-page" && free.has("page.questionPageId")) expect(says(c.request, expected.page.questionPageId), c.id).toBe(false);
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
      if (expected.op === "add-page") {
        if (!free.has("page.questionPageId")) expect(says(c.request, expected.page.questionPageId), c.id).toBe(true);
        expect(says(c.request, expected.page.pageTitle), c.id).toBe(true);
        expect(says(c.request, expected.page.stubTitle), c.id).toBe(true);
        expect(statesPagePlace(c.request, set, expected), c.id).toBe(true);
      }
      if (expected.op === "update-question" && expected.field === "required" && expected.value) expect(says(c.request, "required"), c.id).toBe(true);
      const options = expected.op === "add-question" ? (expected.question.options ?? []) : expected.op === "add-option" ? [expected.option] : [];
      for (const option of options) {
        expect(says(c.request, option.value), c.id).toBe(true);
        if (!free.has("options.key") && !free.has("option.key")) expect(says(c.request, option.key), c.id).toBe(true);
      }
      // A lookup id is not text that a person types. The shortlist test covers the lookup of a request.
      if (expected.op === "update-question" && typeof expected.value === "string" && expected.field !== "fileLookup") {
        expect(says(c.request, expected.value), c.id).toBe(true);
      }
      if (expected.op === "remove-question") expect(statesQuestion(c.request, set, expected.formName), c.id).toBe(true);
      if (expected.op === "update-option") {
        expect(statesQuestion(c.request, set, expected.formName), c.id).toBe(true);
        expect(says(c.request, expected.value), c.id).toBe(true);
        const current = set.questionPages.flatMap((page) => page.questions).find((q) => q.formName === expected.formName)?.options?.find((o) => o.key === expected.key);
        expect(says(c.request, expected.key) || (current?.value != null && says(c.request, current.value)), c.id).toBe(true);
      }
      const flagChange =
        (expected.op === "add-question" && QUOTE_TYPE_FLAGS.some((flag) => expected.question[flag] === false)) ||
        (expected.op === "add-page" && QUOTE_TYPE_FLAGS.some((flag) => expected.page[flag] === false)) ||
        (expected.op === "update-question" && (QUOTE_TYPE_FLAGS as readonly string[]).includes(expected.field));
      if (flagChange) expect(QUOTE_TYPE_WORDS.some((words) => says(c.request, words)), c.id).toBe(true);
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
    // "A lookup question" allows each lookup type that a person chooses from. TextValidationFromLookup checks typed
    // text, so it is not a choice from a list.
    expect(byId.get("e1-lookup-01")?.accept).toEqual({ controlType: ["FileLookup", "DataLookupCascade"] });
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
        expect(checkOneChange({ ...expected, question }, set, index, ids), `${c.id} ${controlType}`).toEqual([]);
      }
    }
  });
});
