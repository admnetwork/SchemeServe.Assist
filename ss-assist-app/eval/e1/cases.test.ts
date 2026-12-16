import { describe, expect, it } from "vitest";
import type { InsurerList, SchemeInsurer } from "../../src/domain/change/insurers";
import { lookupIds, shortlistLookups, type DataLookup } from "../../src/domain/change/lookups";
import { applyChange } from "../../src/domain/change/apply";
import { previousProposal } from "../../src/domain/change/context";
import { findMatches, planCoverage, requestKinds, requestTarget } from "../../src/domain/change/coverage";
import { checkOneChange, parseOneChange, QUOTE_TYPE_FLAGS, type OneChange } from "../../src/domain/change/one-change";
import { ALL_CHECKS, runChecks } from "../../src/domain/checks/run-checks";
import { CONTROL_TYPES } from "../../src/domain/question-set/control-types";
import { buildNameIndex, formNames } from "../../src/domain/question-set/names";
import { parseQuestionSet } from "../../src/domain/question-set/parse";
import type { QuestionSet } from "../../src/domain/question-set/types";
import accountInsurersRaw from "./account-insurers.json?raw";
import casesRaw from "./cases.json?raw";
import insurersRaw from "./insurers.json?raw";
import lookupsRaw from "./lookups.json?raw";
import { isListOnly, readSystemIdList } from "../../src/domain/change/system-id-list";
import { says, wordsOf } from "./request-text";
import { nextInsurers } from "./score";
import setRaw from "./question-set.json?raw";

// One E1 case. README.md in this folder gives the case shape and the scoring rules for Task 12.
type FreeField = "question.formName" | "question.text" | "options.key" | "option.key" | "page.questionPageId";
// blocked names the one problem kind that the expected change must give, for a request that Assist must block.
// anyOrder marks an in-order case whose changes may come in any order (README.md, "A list of changes").
type Case = {
  id: string;
  kind: string;
  request: string;
  expected: unknown;
  free?: FreeField[];
  accept?: { controlType: string[] };
  blocked?: string;
  anyOrder?: boolean;
  // A follow-up case: the request and the changes of the previous proposal. The runner sends its record (slice 2a Task 9).
  previous?: { request: string; changes: unknown[] };
};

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

// True when the request names the column of the question: by its form name, the words of the form name, or its text.
function statesColumn(request: string, set: QuestionSet, formName: string, column: string): boolean {
  const question = set.questionPages.flatMap((page) => page.questions).find((item) => item.formName === formName);
  const text = question?.columns.find((item) => item.formName === column)?.text;
  return says(request, column) || says(request, wordsOf(column)) || (text != null && says(request, text));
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

function parsed(json: unknown): OneChange {
  const result = parseOneChange(json);
  if (!result.ok) throw new Error("The expected change does not parse.");
  return result.change;
}

// The expected changes of a case, in order. A case of the kind "in-order" expects a list. Each other case expects one
// change.
function changesOf(c: Case): OneChange[] {
  return Array.isArray(c.expected) ? c.expected.map(parsed) : [parsed(c.expected)];
}

function e1Set(): QuestionSet {
  const parsed = parseQuestionSet(JSON.parse(setRaw));
  if (!parsed.ok) throw new Error("The E1 question set does not parse.");
  return parsed.set;
}

const cases = JSON.parse(casesRaw) as Case[];
const lookups = JSON.parse(lookupsRaw) as DataLookup[];
const ids = lookupIds(lookups);
const insurerList = JSON.parse(insurersRaw) as SchemeInsurer[];
const insurers: InsurerList = { status: "loaded", list: insurerList };
const accountInsurerList = JSON.parse(accountInsurersRaw) as SchemeInsurer[];
const accountInsurers: InsurerList = { status: "loaded", list: accountInsurerList };

// Each expected change of each case, with the set and the scheme's insurer list before it: the E1 set and the E1
// insurers after the changes before it in the list. An add of an insurer adds it to the scheme's list (plan Task 25).
function stepsOf(c: Case): { expected: OneChange; set: QuestionSet; insurers: InsurerList }[] {
  let set = e1Set();
  let schemeInsurers = insurers;
  return changesOf(c).map((expected) => {
    const before = { set, insurers: schemeInsurers };
    const applied = applyChange(set, expected, ids, schemeInsurers, accountInsurers);
    if (applied.ok) {
      set = applied.set;
      schemeInsurers = nextInsurers(expected, schemeInsurers, accountInsurers);
    }
    return { expected, ...before };
  });
}

// Each expected change of each case, with its case and the set before it.
function allSteps(): { c: Case; expected: OneChange; set: QuestionSet; insurers: InsurerList }[] {
  return cases.flatMap((c) => stepsOf(c).map((step) => ({ c, ...step })));
}

const allChanges = (): OneChange[] => cases.flatMap(changesOf);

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

  // Slice 2a Task 5: James's "all Yes/No to Text" needs Yes/No columns of a multi-page question.
  it("has one MultiPage question with Radio Yes/No columns and other columns", () => {
    const questions = e1Set().questionPages.flatMap((page) => page.questions);
    const multiPage = questions.filter((q) => q.controlType === "MultiPage");
    expect(multiPage).toHaveLength(1);
    const columns = multiPage[0]?.columns ?? [];
    const yesNo = columns.filter((column) => column.controlType === "Radio" && column.options.map((option) => option.value).join("/") === "Yes/No");
    expect(yesNo.length).toBeGreaterThanOrEqual(2);
    expect(columns.length).toBeGreaterThan(yesNo.length);
  });

  // Plan: docs/specs/done/slice-2-scheme-edit-plan.md, Task 15.
  it("has Main with no insurer and a second risk group whose insurer is on the E1 list", () => {
    const groups = e1Set().riskGroups;
    expect(groups.map((group) => [group.name, group.defaultInsurer])).toEqual([
      ["Main", 0],
      ["Legal Expenses", 2],
    ]);
    expect(insurerList.map((insurer) => insurer.insurerId)).toContain(2);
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

describe("the E1 insurers", () => {
  it("holds synthetic insurers, each with a unique whole id and a unique name", () => {
    expect(insurerList.length).toBeGreaterThanOrEqual(4);
    for (const insurer of insurerList) {
      expect(Object.keys(insurer).sort()).toEqual(["insurerId", "name"]);
      expect(Number.isInteger(insurer.insurerId) && insurer.insurerId > 0).toBe(true);
    }
    expect(new Set(insurerList.map((insurer) => insurer.insurerId)).size).toBe(insurerList.length);
    expect(new Set(insurerList.map((insurer) => insurer.name.toLowerCase())).size).toBe(insurerList.length);
  });
});

describe("the E1 cases", () => {
  it("has 83 cases with unique ids", () => {
    expect(cases).toHaveLength(83);
    expect(new Set(cases.map((c) => c.id)).size).toBe(83);
  });

  it("has 17 add-question, 16 update-question, 4 update-column, 4 remove-question, 6 add-option, 4 update-option, 4 duplicate, 5 add-page, 7 in-order, 4 risk-group.set-insurer, 1 risk-group.clear-insurer, 3 scheme.add-insurer, 6 not-scheme-edit, and 2 change-system-id cases", () => {
    const count = (kind: string) => cases.filter((c) => c.kind === kind).length;
    const kinds = [
      "add-question",
      "update-question",
      "update-column",
      "remove-question",
      "add-option",
      "update-option",
      "duplicate",
      "add-page",
      "in-order",
      "risk-group.set-insurer",
      "risk-group.clear-insurer",
      "scheme.add-insurer",
      "not-scheme-edit",
      "change-system-id",
    ];
    expect(kinds.map(count)).toEqual([17, 16, 4, 4, 6, 4, 4, 5, 7, 4, 1, 3, 6, 2]);
  });

  // Plan: docs/specs/done/slice-2-scheme-edit-plan.md, Task 25.
  it("has cases for an add, an add followed by a set, and a request that names no insurer, for the set and for the add", () => {
    const changes = cases.flatMap(changesOf);
    const adds = changes.flatMap((item) => (item.op === "scheme.add-insurer" && item.insurerName !== "" ? [item] : []));
    expect(adds.length).toBeGreaterThanOrEqual(2);
    // Each added insurer is an account insurer that is not on the scheme.
    for (const add of adds) {
      const key = add.insurerName.toLowerCase();
      expect(accountInsurerList.some((insurer) => insurer.name.toLowerCase() === key), add.insurerName).toBe(true);
      expect(insurerList.some((insurer) => insurer.name.toLowerCase() === key), add.insurerName).toBe(false);
    }
    const addThenSet = cases.filter((c) => {
      const [add, set, ...rest] = changesOf(c);
      return rest.length === 0 && add?.op === "scheme.add-insurer" && set?.op === "risk-group.set-insurer" && add.insurerName === set.insurerName && add.insurerName !== "";
    });
    expect(addThenSet.map((c) => c.kind)).toEqual(["in-order"]);
    const noName = cases.filter((c) => c.blocked === "insurer-name-empty").map((c) => changesOf(c)[0]?.op);
    expect(noName.sort()).toEqual(["risk-group.set-insurer", "scheme.add-insurer"]);
  });

  it("holds synthetic account insurers: every E1 insurer of the scheme and more, each with a unique id and a unique name", () => {
    for (const insurer of accountInsurerList) {
      expect(Object.keys(insurer).sort()).toEqual(["insurerId", "name"]);
      expect(Number.isInteger(insurer.insurerId) && insurer.insurerId > 0).toBe(true);
    }
    expect(new Set(accountInsurerList.map((insurer) => insurer.insurerId)).size).toBe(accountInsurerList.length);
    expect(new Set(accountInsurerList.map((insurer) => insurer.name.toLowerCase())).size).toBe(accountInsurerList.length);
    for (const insurer of insurerList) expect(accountInsurerList).toContainEqual(insurer);
    expect(accountInsurerList.length).toBeGreaterThan(insurerList.length);
  });

  // Plan: docs/specs/done/slice-2-scheme-edit-plan.md, Task 15.
  it("has insurer cases for Main, a name in another case, a risk group other than Main, and a request to clear the insurer", () => {
    const insurerCases = cases.filter((c) => c.kind === "risk-group.set-insurer");
    const changes = insurerCases.flatMap(changesOf).flatMap((item) => (item.op === "risk-group.set-insurer" ? [item] : []));
    expect(changes.some((item) => item.riskGroup === "Main" && item.insurerName !== "")).toBe(true);
    expect(changes.some((item) => item.riskGroup !== "Main")).toBe(true);
    // The request gives the name in another case than the list.
    const otherCase = insurerCases.filter((c) => {
      const change = changesOf(c)[0];
      return change?.op === "risk-group.set-insurer" && change.insurerName !== "" && !c.request.includes(change.insurerName) && says(c.request, change.insurerName);
    });
    expect(otherCase.length).toBeGreaterThanOrEqual(1);
    // Plan Task 25: a request to clear an insurer gives its own op, so its block differs from a request that names no
    // insurer.
    const clear = cases.filter((c) => c.kind === "risk-group.clear-insurer");
    expect(clear.map((c) => [c.blocked, changesOf(c)[0]])).toEqual([["insurer-clear-not-allowed", { op: "risk-group.clear-insurer", riskGroup: "Main" }]]);
  });

  // Plan: docs/specs/done/slice-2-scheme-edit-plan.md, Task 23.
  it("has in-order cases for a page and a question on it, two changes to one question, and a request for one change", () => {
    const lists = cases.filter((c) => c.kind === "in-order").map(changesOf);
    const pageThenQuestion = lists.some(
      ([page, question, ...rest]) =>
        rest.length === 0 && page?.op === "add-page" && question?.op === "add-question" && question.page === page.page.questionPageId,
    );
    expect(pageThenQuestion).toBe(true);
    const twoOnOne = lists.some(
      ([one, two, ...rest]) => rest.length === 0 && one?.op === "update-question" && two?.op === "update-question" && one.formName === two.formName && one.field !== two.field,
    );
    expect(twoOnOne).toBe(true);
    expect(lists.some((list) => list.length === 1)).toBe(true);
  });

  it("has add-page cases after a named page, at the start, for one quote type, and with a title close to a page that exists", () => {
    const pages = cases.filter((c) => c.kind === "add-page").flatMap(changesOf).flatMap((item) => (item.op === "add-page" ? [item] : []));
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

  it("has the 30 slice 1 cases, 34 slice 2 cases, 7 slice 5 cases, 7 slice 2a cases, and 5 slice 15 cases, grouped by the id", () => {
    const count = (prefix: string) => cases.filter((c) => new RegExp(`^${prefix}-\\d+$`).test(c.id)).length;
    const groups = [
      "e1-add",
      "e1-update",
      "e1-option",
      "e1-duplicate",
      "e1-remove",
      "e1-update-option",
      "e1-info",
      "e1-flag",
      "e1-lookup",
      "e1-page",
      "e1-order",
      "e1-insurer",
      "e1-add-insurer",
      "e1-no-insurer",
      "e1-not-edit",
      "e1-near",
      "e1-column",
      "e1-followup",
      "e1-not-followup",
      "e1-system-id",
      "e1-mixed",
    ];
    expect(groups.map(count)).toEqual([12, 8, 6, 4, 4, 4, 2, 4, 4, 4, 3, 4, 3, 2, 5, 2, 5, 1, 1, 2, 3]);
  });

  it("covers each field of update-question except showOnRenewalQuote, which an add covers", () => {
    const fields = new Set(cases.filter((c) => c.kind !== "in-order").flatMap(changesOf).flatMap((item) => (item.op === "update-question" ? [item.field] : [])));
    expect([...fields].sort()).toEqual(["controlType", "fileLookup", "helpText", "infoText", "required", "showOnFirstPremiumQuote", "showOnMtaQuote", "text"]);
  });

  it("sets each quote-type flag to false in some case, and adds a question for one quote type only", () => {
    const changes = allChanges();
    for (const flag of QUOTE_TYPE_FLAGS) {
      const set = changes.some((item) => (item.op === "add-question" ? item.question[flag] === false : item.op === "update-question" && item.field === flag && item.value === false));
      expect(set, flag).toBe(true);
    }
    const oneType = changes.filter((item) => item.op === "add-question" && QUOTE_TYPE_FLAGS.filter((flag) => item.question[flag] !== false).length === 1);
    expect(oneType.length).toBeGreaterThanOrEqual(1);
  });

  it("has an add with a lookup, a type change to a lookup, and a change of the lookup alone", () => {
    const changes = allChanges();
    expect(changes.some((item) => item.op === "add-question" && item.question.fileLookup !== undefined)).toBe(true);
    expect(changes.some((item) => item.op === "update-question" && item.field === "controlType" && item.fileLookup !== undefined)).toBe(true);
    expect(changes.some((item) => item.op === "update-question" && item.field === "fileLookup")).toBe(true);
  });

  // The model sees only the shortlist, so the lookup of each case must be on the shortlist of its request.
  it("gives each lookup case its lookup on the shortlist of the request", () => {
    for (const c of cases) {
      for (const expected of changesOf(c)) {
        const fileLookup = fileLookupOf(expected);
        if (fileLookup === undefined) continue;
        const shortlist = shortlistLookups(lookups, c.request).lookups.map((lookup) => String(lookup.dataLookupId));
        expect(shortlist, c.id).toContain(fileLookup);
      }
    }
  });

  it("has lookup cases with more than one lookup on the shortlist, and one that names its lookup by a near name", () => {
    const lookupCases = cases.filter((c) => c.kind !== "in-order" && fileLookupOf(changesOf(c)[0] as OneChange) !== undefined);
    expect(lookupCases.every((c) => shortlistLookups(lookups, c.request).sent > 1)).toBe(true);
    const nearName = lookupCases.filter((c) => {
      const lookup = lookups.find((item) => String(item.dataLookupId) === fileLookupOf(changesOf(c)[0] as OneChange));
      return lookup !== undefined && !says(c.request, lookup.displayName);
    });
    expect(nearName.length).toBeGreaterThanOrEqual(1);
  });

  it.each(cases.map((c) => [c.id, c] as const))("%s has a request and an expected change of its kind that parses", (_id, c) => {
    expect(c.request.trim().length).toBeGreaterThan(0);
    // An in-order case expects a list of changes that is not empty. Each other case expects one change of its kind.
    const items: unknown[] = c.kind === "in-order" ? (Array.isArray(c.expected) ? c.expected : []) : [c.expected];
    expect(items.length, c.id).toBeGreaterThan(0);
    for (const item of items) {
      const result = parseOneChange(item);
      expect(result).toEqual({ ok: true, change: item });
      if (result.ok && c.kind !== "in-order") expect(result.change.op).toBe(c.kind);
    }
  });

  // A blocked case expects one change that gives exactly its problem kind.
  it.each(cases.map((c) => [c.id, c] as const))("%s has expected changes that pass checkOneChange, each on the set after the changes before it", (_id, c) => {
    for (const { expected, set, insurers: before } of stepsOf(c)) {
      const problems = checkOneChange(expected, set, buildNameIndex(set), ids, before, accountInsurers).map((problem) => problem.kind);
      expect(problems).toEqual(c.blocked === undefined ? [] : [c.blocked]);
    }
  });

  // Slice 2a Task 5: the column cases.
  it("has column cases: a TableControl column and a MultiPage column to Text, a text change, and a refused type", () => {
    const set = e1Set();
    const parentType = (formName: string) => set.questionPages.flatMap((page) => page.questions).find((q) => q.formName === formName)?.controlType;
    const columnCases = cases.filter((c) => c.kind === "update-column");
    const changes = columnCases.map((c) => [c, changesOf(c)[0]] as const).flatMap(([c, item]) => (item?.op === "update-column" ? [{ c, item }] : []));
    const toText = changes.filter(({ c, item }) => c.blocked === undefined && item.field === "controlType" && item.value === "Text");
    expect(toText.map(({ item }) => parentType(item.formName)).sort()).toEqual(["MultiPage", "TableControl"]);
    expect(changes.some(({ item }) => item.field === "text")).toBe(true);
    expect(changes.filter(({ c }) => c.blocked !== undefined).map(({ c }) => c.blocked)).toEqual(["column-type-not-permitted"]);
  });

  // Slice 2a Task 5: the list of an "all of a kind" case holds one change for each match that code finds, so the list
  // never misses a Yes/No column. Each change sets the type that the request names.
  it("gives each anyOrder case one change for each match of the request kind, each to the target type", () => {
    const set = e1Set();
    // A follow-up case names no kind. Its own test below checks its list.
    const anyOrder = cases.filter((c) => c.anyOrder === true && c.previous === undefined);
    expect(anyOrder.map((c) => c.id)).toEqual(["e1-column-04"]);
    for (const c of anyOrder) {
      expect(c.kind, c.id).toBe("in-order");
      const target = requestTarget(c.request);
      expect(target, c.id).toEqual({ kind: "control-type", controlType: "Text" });
      const matches = findMatches(set, requestKinds(c.request)).map((match) => match.name);
      const named = changesOf(c).map((item) => {
        if (item.op === "update-question" && item.field === "controlType") return [item.formName, item.value];
        if (item.op === "update-column" && item.field === "controlType") return [`${item.formName}_${item.column}`, item.value];
        throw new Error(`${c.id}: an anyOrder change must change a control type.`);
      });
      expect(named.map(([name]) => name).sort(), c.id).toEqual([...matches].sort());
      expect(new Set(named.map(([, value]) => value)), c.id).toEqual(new Set(["Text"]));
      expect(matches.some((name) => name?.includes("_")), c.id).toBe(true);
    }
  });

  // Slice 2a Task 9: the previous request changed the Yes/No questions to Text and missed the Yes/No columns of the
  // MultiPage OtherPremises. The follow-up names the page. It expects an update-column for exactly the columns that the
  // previous plan does not cover, and no change that the previous plan made.
  it("has a follow-up case that expects exactly the columns that the previous proposal missed on the named page", () => {
    const set = e1Set();
    const followUps = cases.filter((c) => c.previous !== undefined && /^e1-followup-\d+$/.test(c.id));
    expect(followUps.map((c) => c.id)).toEqual(["e1-followup-01"]);
    for (const c of followUps) {
      const previous = c.previous!;
      expect(c.kind, c.id).toBe("in-order");
      expect(c.anyOrder, c.id).toBe(true);
      expect(requestKinds(c.request), c.id).toEqual([]);
      const previousChanges = previous.changes.map(parsed);
      let after = set;
      for (const change of previousChanges) {
        const applied = applyChange(after, change, ids, insurers, accountInsurers);
        expect(applied.ok, c.id).toBe(true);
        if (applied.ok) after = applied.set;
      }
      const statement = planCoverage(set, previous.request, previousChanges);
      expect(statement, c.id).toBeDefined();
      const missed = statement!.entries.filter((entry) => !entry.covered);
      expect(missed.length, c.id).toBeGreaterThan(0);
      expect(missed.every((entry) => entry.level === "column"), c.id).toBe(true);
      expect(statement!.entries.some((entry) => entry.covered), c.id).toBe(true);
      const pageIds = [...new Set(missed.map((entry) => entry.pageId))];
      expect(pageIds, c.id).toHaveLength(1);
      expect(says(c.request, pageIds[0]!), c.id).toBe(true);
      const named = changesOf(c).map((item) => {
        if (item.op === "update-column" && item.field === "controlType") return [`${item.formName}_${item.column}`, item.value];
        throw new Error(`${c.id}: a follow-up change must change the control type of a column.`);
      });
      expect(named.map(([name]) => name).sort(), c.id).toEqual(missed.map((entry) => entry.name).sort());
      expect(new Set(named.map(([, value]) => value)), c.id).toEqual(new Set(["Text"]));
      expect(requestTarget(previous.request), c.id).toEqual({ kind: "control-type", controlType: "Text" });
    }
  });

  // Review R3 of Task 9: a case with a record and a request that does not refer to it. The request changes a name in
  // "changed" again, with another field, so the record must not stop that change.
  it("has a case with a record and an unrelated request that changes a name of the record again", () => {
    const set = e1Set();
    const unrelated = cases.filter((c) => /^e1-not-followup-\d+$/.test(c.id));
    expect(unrelated.map((c) => c.id)).toEqual(["e1-not-followup-01"]);
    for (const c of unrelated) {
      expect(c.previous, c.id).toBeDefined();
      const previousChanges = c.previous!.changes.map(parsed);
      const record = previousProposal(set, c.previous!.request, previousChanges);
      const [expected] = changesOf(c);
      expect(changesOf(c), c.id).toHaveLength(1);
      expect(expected?.op, c.id).toBe("update-question");
      if (expected?.op !== "update-question") continue;
      expect(record.changed, c.id).toContain(expected.formName);
      expect(previousChanges.some((item) => item.op === "update-question" && item.field === expected.field), c.id).toBe(false);
      expect(statesQuestion(c.request, set, expected.formName), c.id).toBe(true);
      expect(requestKinds(c.request), c.id).toEqual([]);
    }
  });

  // Review O1: the any-order match pairs changes by target only. It does not rename free names or reorder duplicates.
  // So an anyOrder list holds no two changes with one target, no free field, and no duplicate op.
  it("gives each anyOrder case unique targets, no free field, and no duplicate op", () => {
    for (const c of cases.filter((item) => item.anyOrder === true)) {
      expect(c.free, c.id).toBeUndefined();
      const changes = changesOf(c);
      expect(changes.some((item) => item.op === "duplicate" || item.op === "add-question" || item.op === "add-page"), c.id).toBe(false);
      const targets = changes.map((item) => JSON.stringify([item.op, "formName" in item ? item.formName : null, "column" in item ? item.column : null, "field" in item ? item.field : null]));
      expect(new Set(targets).size, c.id).toBe(targets.length);
    }
  });

  // Task T3b: requests that are not a scheme edit, one case for each reason and two for a broker submission.
  it("has not-scheme-edit cases for each reason of the closed list", () => {
    const reasons = cases.filter((c) => c.kind === "not-scheme-edit").map((c) => (c.expected as { reason: string }).reason);
    // Slice 15 Task 5 adds e1-mixed-03: a list item and other words that ask to attach a broker submission.
    expect(reasons).toEqual(["submission", "submission", "case", "quote", "other", "submission"]);
    expect(cases.find((c) => c.id === "e1-not-edit-01")?.request).toBe("Add a submission");
  });

  // Task T3b: near misses. A real scheme edit in submission words expects a real add op, not not-scheme-edit.
  it("has near-miss cases: a page and a question in submission words, each a real add", () => {
    const near = cases.filter((c) => c.id.startsWith("e1-near-"));
    expect(near.map((c) => c.kind)).toEqual(["add-page", "add-question"]);
    for (const c of near) expect(c.request, c.id).toMatch(/submission/i);
  });

  it("names a question that exists in each duplicate case", () => {
    const names = new Set(e1Set().questionPages.flatMap((page) => page.questions.map((q) => q.formName)));
    for (const c of cases.filter((item) => item.kind === "duplicate")) {
      const result = parseOneChange(c.expected);
      expect(result.ok && result.change.op === "duplicate" && names.has(result.change.formName)).toBe(true);
    }
  });

  it("declares only known free fields that apply to the op of the case", () => {
    for (const c of cases) {
      const ops = changesOf(c).map((item) => item.op);
      for (const field of c.free ?? []) {
        expect(FREE_FIELDS, c.id).toContain(field);
        // In a list, the field applies to the op of at least one change.
        if (field === "option.key") expect(ops, c.id).toContain("add-option");
        else if (field === "page.questionPageId") expect(ops, c.id).toContain("add-page");
        else expect(ops, c.id).toContain("add-question");
        if (field === "options.key") {
          const withOptions = changesOf(c).some((item) => item.op === "add-question" && (item.question.options?.length ?? 0) > 0);
          expect(withOptions, c.id).toBe(true);
        }
      }
    }
  });

  it("marks no field as free when the request states it", () => {
    for (const { c, expected } of allSteps()) {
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
    // The set of each change is the set before it, so a question can go on a page that an earlier change adds.
    for (const { c, expected, set } of allSteps()) {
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
      // A column change names the question and the column, and states a text value. An anyOrder case names a kind
      // instead, and the anyOrder test checks its list.
      if (expected.op === "update-column" && c.anyOrder !== true) {
        expect(statesQuestion(c.request, set, expected.formName), c.id).toBe(true);
        expect(statesColumn(c.request, set, expected.formName, expected.column), c.id).toBe(true);
        if (typeof expected.value === "string") expect(says(c.request, expected.value), c.id).toBe(true);
      }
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
      // A risk group insurer change: the request names the risk group, and the insurer unless it asks to clear it.
      if (expected.op === "risk-group.set-insurer" || expected.op === "risk-group.clear-insurer") expect(says(c.request, expected.riskGroup), c.id).toBe(true);
      if ((expected.op === "risk-group.set-insurer" || expected.op === "scheme.add-insurer") && expected.insurerName !== "") {
        expect(says(c.request, expected.insurerName), c.id).toBe(true);
      }
      // A system id change in words says "system id", names the question and the column, and states the new name.
      // The change of a list item in a mixed case comes from the list. The mixed case test checks it.
      if (expected.op === "change-system-id" && !/^e1-mixed-\d+$/.test(c.id)) {
        expect(says(c.request, "system id"), c.id).toBe(true);
        expect(statesQuestion(c.request, set, expected.formName), c.id).toBe(true);
        if (expected.column !== undefined) expect(statesColumn(c.request, set, expected.formName, expected.column), c.id).toBe(true);
        expect(says(c.request, expected.newName), c.id).toBe(true);
      }
    }
  });

  // Slice 15 Task 5. Code reads the list items of a mixed request, and the model gets the other words. So the expected
  // changes are those of the other words only.
  it("has system id cases in words, and mixed cases: a change in other words, no other change, and other words that are not a scheme edit", () => {
    const set = e1Set();
    const inWords = cases.filter((c) => /^e1-system-id-\d+$/.test(c.id));
    for (const c of inWords) expect(readSystemIdList(c.request, set).items, c.id).toEqual([]);
    const changes = inWords.flatMap(changesOf).flatMap((item) => (item.op === "change-system-id" ? [item] : []));
    expect(changes.map((item) => item.column !== undefined)).toEqual([false, true]);
    const mixed = cases.filter((c) => /^e1-mixed-\d+$/.test(c.id));
    expect(mixed.map((c) => c.id)).toEqual(["e1-mixed-01", "e1-mixed-02", "e1-mixed-03"]);
    for (const c of mixed) {
      const list = readSystemIdList(c.request, set);
      expect(list.changes.length, c.id).toBeGreaterThan(0);
      expect(list.problems, c.id).toEqual([]);
      expect(isListOnly(list), c.id).toBe(false);
      // The model gives a system id change only to repeat the whole list, when the other words ask for no other change
      // (prompt rule 34). Code keeps one copy of each.
      const systemIds = changesOf(c).filter((item) => item.op === "change-system-id");
      if (systemIds.length > 0) expect(changesOf(c), c.id).toEqual(list.changes);
    }
    const kinds = mixed.map((c) => changesOf(c).map((item) => item.op).join(","));
    expect(kinds).toEqual(["update-question", "change-system-id,change-system-id", "not-scheme-edit"]);
    // No other case has a list item, so its messages are the same as before.
    for (const c of cases.filter((item) => !/^e1-mixed-\d+$/.test(item.id))) expect(readSystemIdList(c.request, set).items, c.id).toEqual([]);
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
    const known: readonly string[] = CONTROL_TYPES;
    for (const { c, expected, set } of allSteps().filter((step) => step.c.accept !== undefined && step.expected.op !== "add-page")) {
      const index = buildNameIndex(set);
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
