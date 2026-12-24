import partsJson from "./parts.json";
import { describe, expect, it } from "vitest";
import type { InsurerList, SchemeInsurer } from "../../src/domain/change/insurers";
import { lookupIds, type DataLookup } from "../../src/domain/change/lookups";
import { buildNameIndex } from "../../src/domain/question-set/names";
import { parseQuestionSet } from "../../src/domain/question-set/parse";
import type { QuestionSet } from "../../src/domain/question-set/types";
import casesRaw from "./cases.json?raw";
import accountInsurersRaw from "./account-insurers.json?raw";
import insurersRaw from "./insurers.json?raw";
import lookupsRaw from "./lookups.json?raw";
import setRaw from "./question-set.json?raw";
import { expectedReply, scoreCase, scoreRun, type E1Case, type E1Reply } from "./score";

function e1Set(): QuestionSet {
  const parsed = parseQuestionSet(JSON.parse(setRaw));
  if (!parsed.ok) throw new Error("The E1 question set does not parse.");
  return parsed.set;
}

const set = e1Set();
const nameIndex = buildNameIndex(set);
const cases = JSON.parse(casesRaw) as E1Case[];
const lookups = lookupIds(JSON.parse(lookupsRaw) as DataLookup[]);
const insurers: InsurerList = { status: "loaded", list: JSON.parse(insurersRaw) as SchemeInsurer[] };
const accountInsurers: InsurerList = { status: "loaded", list: JSON.parse(accountInsurersRaw) as SchemeInsurer[] };

function caseOf(id: string): E1Case {
  const found = cases.find((c) => c.id === id);
  if (found === undefined) throw new Error(`No case ${id}.`);
  return found;
}

// A copy of the expected change of a case, as a plain object that a test can change.
function expectedOf(id: string): Record<string, unknown> {
  return structuredClone(caseOf(id).expected) as Record<string, unknown>;
}

function questionOf(change: Record<string, unknown>): Record<string, unknown> {
  return change.question as Record<string, unknown>;
}

function score(id: string, reply: E1Reply) {
  return scoreCase(caseOf(id), reply, set, nameIndex, lookups, insurers, accountInsurers);
}

// A reply with one change. The act reply holds a list of changes (Task 23).
const value = (v: unknown): E1Reply => ({ value: { changes: [v] } });

// A reply with the list of changes as given.
const list = (...changes: unknown[]): E1Reply => ({ value: { changes } });

// The reply that holds the expected changes of the case.
const correct = (c: E1Case): E1Reply => ({ value: expectedReply(c) });

// A copy of the expected changes of a case with a list, as plain objects that a test can change.
function expectedListOf(id: string): Record<string, unknown>[] {
  return structuredClone(caseOf(id).expected) as Record<string, unknown>[];
}

describe("scoreCase", () => {
  it("scores a correct reply as correct on every measure", () => {
    const result = score("e1-add-04", value(expectedOf("e1-add-04")));
    expect(result).toMatchObject({ id: "e1-add-04", valid: true, opMatches: true, target: true, afterValue: true, duplicateCheck: true, issues: [], problems: [] });
  });

  it("scores a reply that does not parse as not valid and incorrect, with the parse issues", () => {
    const result = score("e1-add-04", value({ op: "add-question", page: "PagePremises" }));
    expect(result).toMatchObject({ expectedOp: "add-question", parsed: false, valid: false, opMatches: false, target: false, afterValue: false, duplicateCheck: false, problems: [] });
    expect(result.issues.length).toBeGreaterThan(0);
  });

  // README.md, "Duplicate check": a reply that parses counts in the whereParsed denominator, even with a problem.
  it("scores a reply that parses with a problem as not valid, with the problems", () => {
    const reply = expectedOf("e1-update-01");
    reply.formName = "NoSuchQuestion";
    const result = score("e1-update-01", value(reply));
    expect(result).toMatchObject({ parsed: true, valid: false, target: false, afterValue: false, duplicateCheck: true });
    expect(result.problems).toEqual([{ kind: "question-not-found", formName: "NoSuchQuestion" }]);
  });

  it("scores a wrong place of an added question as a wrong target with a correct after value", () => {
    const reply = expectedOf("e1-add-04");
    reply.after = null;
    expect(score("e1-add-04", value(reply))).toMatchObject({ valid: true, opMatches: true, target: false, afterValue: true });
  });

  it("scores a wrong form name of an update as a wrong target", () => {
    const reply = expectedOf("e1-update-05");
    reply.formName = "ContactPhone";
    expect(score("e1-update-05", value(reply))).toMatchObject({ valid: true, target: false });
  });

  it("scores a wrong field of an update as a wrong target and a wrong after value", () => {
    const reply = expectedOf("e1-update-01");
    reply.field = "helpText";
    expect(score("e1-update-01", value(reply))).toMatchObject({ valid: true, opMatches: true, target: false, afterValue: false });
  });

  it("scores a reply with a different op as incorrect on target and after value", () => {
    const reply = { op: "update-question", formName: "FloorArea", field: "required", value: true };
    expect(score("e1-add-04", value(reply))).toMatchObject({ valid: true, opMatches: false, target: false, afterValue: false, duplicateCheck: true });
  });

  it("scores a wrong text value as a wrong after value", () => {
    const reply = expectedOf("e1-update-01");
    reply.value = "Year of the build";
    expect(score("e1-update-01", value(reply))).toMatchObject({ valid: true, target: true, afterValue: false });
  });

  it("scores a wrong required value as a wrong after value", () => {
    const reply = expectedOf("e1-add-04");
    questionOf(reply).required = false;
    expect(score("e1-add-04", value(reply))).toMatchObject({ target: true, afterValue: false });
  });

  it("scores a wrong option value of an added option as a wrong after value", () => {
    const reply = expectedOf("e1-option-04");
    reply.option = { key: "36", value: "3 years" };
    expect(score("e1-option-04", value(reply))).toMatchObject({ valid: true, target: true, afterValue: false });
  });

  it("scores a wrong option key that is not free as a wrong after value", () => {
    const reply = expectedOf("e1-option-04");
    reply.option = { key: "Months36", value: "36 months" };
    expect(score("e1-option-04", value(reply))).toMatchObject({ valid: true, afterValue: false });
  });

  it("scores a different control type as a wrong after value, and ignores the case of the type", () => {
    const wrong = expectedOf("e1-update-08");
    wrong.value = "DropDown";
    expect(score("e1-update-08", value(wrong))).toMatchObject({ valid: true, afterValue: false });
    const lower = expectedOf("e1-update-08");
    lower.value = "radio";
    expect(score("e1-update-08", value(lower))).toMatchObject({ valid: true, afterValue: true });
  });

  it("scores a missed duplicate as a wrong duplicate check", () => {
    const reply = {
      op: "add-question",
      page: "PageBusiness",
      after: null,
      question: { formName: "StaffNumber", controlType: "Number", text: "How many people does the business employ?", required: false },
    };
    const result = score("e1-duplicate-01", value(reply));
    expect(result).toMatchObject({ valid: true, opMatches: false, target: false, afterValue: false, duplicateCheck: false });
  });

  it("scores a duplicate that names the wrong question as a wrong duplicate check", () => {
    const reply = expectedOf("e1-duplicate-01");
    reply.formName = "ContactEmail";
    expect(score("e1-duplicate-01", value(reply))).toMatchObject({ valid: true, target: false, duplicateCheck: false });
  });

  it("does not compare the reason of a duplicate", () => {
    const reply = expectedOf("e1-duplicate-01");
    reply.reason = "Some other reason.";
    expect(score("e1-duplicate-01", value(reply))).toMatchObject({ valid: true, target: true, afterValue: true, duplicateCheck: true });
  });

  // Task T3b. The op alone is the target. The after value is the reason.
  it("scores a not-scheme-edit reply with the expected reason as correct", () => {
    expect(score("e1-not-edit-01", value(expectedOf("e1-not-edit-01")))).toMatchObject({ valid: true, opMatches: true, target: true, afterValue: true, duplicateCheck: true });
  });

  it("scores a not-scheme-edit reply with another reason as a right target and a wrong after value", () => {
    const reply = { op: "not-scheme-edit", reason: "other" };
    expect(score("e1-not-edit-01", value(reply))).toMatchObject({ valid: true, opMatches: true, target: true, afterValue: false });
  });

  it("scores a not-scheme-edit reply to a near-miss scheme edit as a wrong op", () => {
    expect(score("e1-near-01", value({ op: "not-scheme-edit", reason: "submission" }))).toMatchObject({ valid: true, opMatches: false, target: false, afterValue: false });
  });

  it("scores a new page for a submission request as a wrong op", () => {
    const reply = {
      op: "add-page",
      page: { questionPageId: "PageSubmission", pageTitle: "Submission", stubTitle: "Submission", showOnFirstPremiumQuote: true, showOnMtaQuote: true, showOnRenewalQuote: true },
      after: null,
    };
    expect(score("e1-not-edit-01", value(reply))).toMatchObject({ valid: true, opMatches: false, target: false, afterValue: false });
  });

  it("scores a false duplicate as a wrong duplicate check", () => {
    const reply = { op: "duplicate", formName: "TradeCategory", reason: "It exists." };
    const result = score("e1-add-07", value(reply));
    expect(result).toMatchObject({ valid: true, opMatches: false, target: false, afterValue: false, duplicateCheck: false });
  });

  it("scores any valid free form name and free text as correct", () => {
    const reply = expectedOf("e1-add-07");
    questionOf(reply).formName = "AlcoholSales";
    questionOf(reply).text = "Is alcohol sold on the premises?";
    expect(score("e1-add-07", value(reply))).toMatchObject({ valid: true, target: true, afterValue: true });
  });

  it("scores a free form name that collides with a question as not valid", () => {
    const reply = expectedOf("e1-add-07");
    questionOf(reply).formName = "TradeCategory";
    const result = score("e1-add-07", value(reply));
    expect(result).toMatchObject({ valid: false, target: false, afterValue: false });
    expect(result.problems).toContainEqual({ kind: "name-refused", formName: "TradeCategory" });
  });

  it("scores free option keys as correct when they are unique", () => {
    const reply = expectedOf("e1-add-04");
    questionOf(reply).options = [
      { key: "1", value: "None" },
      { key: "2", value: "Front only" },
      { key: "3", value: "All doors and windows" },
    ];
    expect(score("e1-add-04", value(reply))).toMatchObject({ valid: true, afterValue: true });
  });

  it("scores free option keys that repeat as not valid", () => {
    const reply = expectedOf("e1-add-04");
    questionOf(reply).options = [
      { key: "1", value: "None" },
      { key: "1", value: "Front only" },
      { key: "3", value: "All doors and windows" },
    ];
    const result = score("e1-add-04", value(reply));
    expect(result).toMatchObject({ valid: false, afterValue: false });
    expect(result.problems).toContainEqual({ kind: "option-key-repeated", formName: "SecurityShutters", key: "1" });
  });

  it("scores a free option key of an added option as correct", () => {
    const reply = expectedOf("e1-option-01");
    reply.option = { key: "H1", value: "Hotel" };
    expect(score("e1-option-01", value(reply))).toMatchObject({ valid: true, afterValue: true });
  });

  it("scores an accepted YesNo with no options as correct", () => {
    for (const options of [undefined, []]) {
      const reply = expectedOf("e1-add-02");
      questionOf(reply).controlType = "YesNo";
      if (options === undefined) delete questionOf(reply).options;
      else questionOf(reply).options = options;
      expect(score("e1-add-02", value(reply))).toMatchObject({ valid: true, target: true, afterValue: true });
    }
  });

  it("scores an accepted YesNo with options as not valid", () => {
    const reply = expectedOf("e1-add-02");
    questionOf(reply).controlType = "YesNo";
    const result = score("e1-add-02", value(reply));
    expect(result).toMatchObject({ valid: false, afterValue: false });
    expect(result.problems).toContainEqual({ kind: "field-not-allowed", formName: "HasBasement", field: "options" });
  });

  it("scores an accepted Radio by the expected option values", () => {
    const missing = expectedOf("e1-add-02");
    delete questionOf(missing).options;
    expect(score("e1-add-02", value(missing))).toMatchObject({ valid: true, afterValue: false });
    const other = expectedOf("e1-add-02");
    questionOf(other).options = [
      { key: "Y", value: "Yes" },
      { key: "N", value: "Not known" },
    ];
    expect(score("e1-add-02", value(other))).toMatchObject({ valid: true, afterValue: false });
  });

  it("scores a control type that is not accepted as a wrong after value", () => {
    const reply = expectedOf("e1-add-02");
    questionOf(reply).controlType = "DropDown";
    expect(score("e1-add-02", value(reply))).toMatchObject({ valid: true, afterValue: false });
  });

  it("ignores the order of the options and normalises their values", () => {
    const reply = expectedOf("e1-add-10");
    questionOf(reply).options = [
      { key: "Rented", value: "rented." },
      { key: "Owned", value: "  OWNED " },
    ];
    expect(score("e1-add-10", value(reply))).toMatchObject({ valid: true, afterValue: true });
  });

  it("compares a key that is not free with its own value", () => {
    // Each case with options has free keys, so this test uses a copy of e1-add-10 with keys that are not free.
    const fixedKeys: E1Case = { ...caseOf("e1-add-10"), free: [] };
    const swapped = expectedOf("e1-add-10");
    questionOf(swapped).options = [
      { key: "Owned", value: "Rented" },
      { key: "Rented", value: "Owned" },
    ];
    expect(scoreCase(fixedKeys, value(swapped), set, nameIndex, lookups, insurers, accountInsurers)).toMatchObject({ valid: true, afterValue: false });
    const reordered = expectedOf("e1-add-10");
    questionOf(reordered).options = [
      { key: "Rented", value: "Rented" },
      { key: "Owned", value: "Owned" },
    ];
    expect(scoreCase(fixedKeys, value(reordered), set, nameIndex, lookups, insurers, accountInsurers)).toMatchObject({ valid: true, afterValue: true });
  });

  it("scores options with no expected options as correct when the reply has none", () => {
    const base = cases.find((c) => c.kind === "add-question" && questionOf(c.expected as Record<string, unknown>).options === undefined);
    if (base === undefined) throw new Error("No add-question case with no options.");
    const reply = structuredClone(base.expected) as Record<string, unknown>;
    questionOf(reply).options = [];
    expect(scoreCase(base, value(reply), set, nameIndex, lookups, insurers, accountInsurers)).toMatchObject({ valid: true, afterValue: true });
  });

  it("normalises the case, the white space, and one final full stop of a text value", () => {
    const update = expectedOf("e1-update-03");
    update.value = "  use the figure  from your\tlast ACCOUNTS ";
    expect(score("e1-update-03", value(update))).toMatchObject({ afterValue: true });
    const add = expectedOf("e1-add-04");
    questionOf(add).text = "security SHUTTERS fitted to.";
    expect(score("e1-add-04", value(add))).toMatchObject({ afterValue: true });
    const twoStops = expectedOf("e1-update-01");
    twoStops.value = "Year of construction..";
    expect(score("e1-update-01", value(twoStops))).toMatchObject({ afterValue: false });
  });

  it("scores a correct remove-question as correct on every measure", () => {
    expect(score("e1-remove-01", value(expectedOf("e1-remove-01")))).toMatchObject({ valid: true, opMatches: true, target: true, afterValue: true, duplicateCheck: true });
  });

  it("scores a remove-question of another question as a wrong target and a wrong after value", () => {
    const reply = expectedOf("e1-remove-01");
    reply.formName = "ContactPhone";
    expect(score("e1-remove-01", value(reply))).toMatchObject({ valid: true, opMatches: true, target: false, afterValue: false });
  });

  it("scores a remove-question of a calculation page question as not valid", () => {
    const result = score("e1-remove-01", value({ op: "remove-question", formName: "BasicPremiumTotal" }));
    expect(result).toMatchObject({ valid: false, target: false, afterValue: false });
    expect(result.problems).toEqual([{ kind: "calculation-page-question", formName: "BasicPremiumTotal" }]);
  });

  it("scores a correct update-option as correct, with the value normalised", () => {
    const reply = expectedOf("e1-update-option-04");
    reply.value = "  OPEN 24 hours. ";
    expect(score("e1-update-option-04", value(reply))).toMatchObject({ valid: true, opMatches: true, target: true, afterValue: true });
  });

  it("scores a wrong option key of an update-option as a wrong target and a wrong after value", () => {
    const reply = expectedOf("e1-update-option-04");
    reply.key = "Daytime";
    expect(score("e1-update-option-04", value(reply))).toMatchObject({ valid: true, opMatches: true, target: false, afterValue: false });
  });

  it("scores a wrong value of an update-option as a correct target and a wrong after value", () => {
    const reply = expectedOf("e1-update-option-04");
    reply.value = "Open all day";
    expect(score("e1-update-option-04", value(reply))).toMatchObject({ valid: true, target: true, afterValue: false });
  });

  it("scores an update-option of a key that does not exist as not valid", () => {
    const reply = expectedOf("e1-update-option-04");
    reply.key = "Night";
    const result = score("e1-update-option-04", value(reply));
    expect(result).toMatchObject({ valid: false, target: false, afterValue: false });
    expect(result.problems).toEqual([{ kind: "option-not-found", formName: "OpeningHours", key: "Night" }]);
  });

  it("scores the help text in place of the info text as a wrong target", () => {
    const reply = expectedOf("e1-info-01");
    reply.field = "helpText";
    expect(score("e1-info-01", value(reply))).toMatchObject({ valid: true, target: false, afterValue: false });
  });

  it("scores a new question with all three flags true as equal to a question that leaves the flags out", () => {
    const reply = expectedOf("e1-add-01");
    Object.assign(questionOf(reply), { showOnFirstPremiumQuote: true, showOnMtaQuote: true, showOnRenewalQuote: true });
    expect(score("e1-add-01", value(reply))).toMatchObject({ valid: true, target: true, afterValue: true });
  });

  it("scores a wrong flag of a new question as a wrong after value", () => {
    const wrong = expectedOf("e1-flag-01");
    questionOf(wrong).showOnRenewalQuote = true;
    expect(score("e1-flag-01", value(wrong))).toMatchObject({ valid: true, target: true, afterValue: false });
    const leftOut = expectedOf("e1-flag-01");
    delete questionOf(leftOut).showOnFirstPremiumQuote;
    expect(score("e1-flag-01", value(leftOut))).toMatchObject({ valid: true, target: true, afterValue: false });
    const flagOnOld = expectedOf("e1-add-01");
    questionOf(flagOnOld).showOnMtaQuote = false;
    expect(score("e1-add-01", value(flagOnOld))).toMatchObject({ valid: true, target: true, afterValue: false });
  });

  it("scores a wrong flag of an update as a wrong target, and a wrong flag value as a wrong after value", () => {
    const field = expectedOf("e1-flag-03");
    field.field = "showOnRenewalQuote";
    expect(score("e1-flag-03", value(field))).toMatchObject({ valid: true, target: false, afterValue: false });
    const flag = expectedOf("e1-flag-03");
    flag.value = true;
    expect(score("e1-flag-03", value(flag))).toMatchObject({ valid: true, target: true, afterValue: false });
  });

  it("scores a correct lookup reply as correct on every measure", () => {
    for (const id of ["e1-lookup-01", "e1-lookup-02", "e1-lookup-03", "e1-lookup-04"]) {
      expect(score(id, value(expectedOf(id))), id).toMatchObject({ valid: true, opMatches: true, target: true, afterValue: true });
    }
  });

  it("scores a wrong lookup id from the loaded list as a wrong after value", () => {
    const add = expectedOf("e1-lookup-01");
    questionOf(add).fileLookup = "3104";
    expect(score("e1-lookup-01", value(add))).toMatchObject({ valid: true, target: true, afterValue: false });
    const typeChange = expectedOf("e1-lookup-02");
    typeChange.fileLookup = "3108";
    expect(score("e1-lookup-02", value(typeChange))).toMatchObject({ valid: true, target: true, afterValue: false });
    const lookupAlone = expectedOf("e1-lookup-03");
    lookupAlone.value = "3105";
    expect(score("e1-lookup-03", value(lookupAlone))).toMatchObject({ valid: true, target: true, afterValue: false });
  });

  it("scores a lookup id that is not in the loaded list as not valid", () => {
    const reply = expectedOf("e1-lookup-01");
    questionOf(reply).fileLookup = "9999";
    const result = score("e1-lookup-01", value(reply));
    expect(result).toMatchObject({ valid: false, target: false, afterValue: false });
    expect(result.problems).toEqual([{ kind: "lookup-not-found", formName: "OwnerOccupation", fileLookup: "9999" }]);
  });

  it("scores an accepted DataLookupCascade as correct, and TextValidationFromLookup as a wrong after value", () => {
    const cascade = expectedOf("e1-lookup-01");
    questionOf(cascade).controlType = "DataLookupCascade";
    expect(score("e1-lookup-01", value(cascade))).toMatchObject({ valid: true, target: true, afterValue: true });
    const validation = expectedOf("e1-lookup-01");
    questionOf(validation).controlType = "TextValidationFromLookup";
    expect(score("e1-lookup-01", value(validation))).toMatchObject({ valid: true, target: true, afterValue: false });
  });

  it("scores a control type update to the same type with the lookup as a wrong target for a change of the lookup alone", () => {
    const reply = { op: "update-question", formName: "TradeCode", field: "controlType", value: "FileLookup", fileLookup: "3106" };
    expect(score("e1-lookup-03", value(reply))).toMatchObject({ valid: true, opMatches: true, target: false, afterValue: false });
  });

  it("scores a correct add-page reply as correct on every measure", () => {
    expect(score("e1-page-01", value(expectedOf("e1-page-01")))).toMatchObject({ expectedOp: "add-page", valid: true, opMatches: true, target: true, afterValue: true });
  });

  it("scores a wrong after page of add-page as a wrong target with a correct after value", () => {
    const reply = { ...expectedOf("e1-page-01"), after: "PageCover" };
    expect(score("e1-page-01", value(reply))).toMatchObject({ valid: true, target: false, afterValue: true });
  });

  it("scores the start in place of a named page as a wrong target", () => {
    expect(score("e1-page-01", value({ ...expectedOf("e1-page-01"), after: null }))).toMatchObject({ valid: true, target: false });
  });

  it("scores a page id that is not free by an exact match, and any valid free page id as correct", () => {
    const fixed = expectedOf("e1-page-01");
    (fixed.page as Record<string, unknown>).questionPageId = "PageSecurityMeasures";
    expect(score("e1-page-01", value(fixed))).toMatchObject({ valid: true, target: true, afterValue: false });
    const free = expectedOf("e1-page-02");
    (free.page as Record<string, unknown>).questionPageId = "PageStart";
    expect(score("e1-page-02", value(free))).toMatchObject({ valid: true, target: true, afterValue: true });
  });

  it("scores a free page id that exists as not valid", () => {
    const reply = expectedOf("e1-page-02");
    (reply.page as Record<string, unknown>).questionPageId = "PageCover";
    expect(score("e1-page-02", value(reply))).toMatchObject({ valid: false, problems: [{ kind: "page-id-exists", page: "PageCover" }] });
  });

  it("normalises the title and the short title, and scores a wrong title or short title as a wrong after value", () => {
    const normalised = expectedOf("e1-page-04");
    normalised.page = { ...(normalised.page as object), pageTitle: "  claims   DETAILS. ", stubTitle: "Claim Details" };
    expect(score("e1-page-04", value(normalised))).toMatchObject({ valid: true, target: true, afterValue: true });
    const wrongTitle = expectedOf("e1-page-04");
    wrongTitle.page = { ...(wrongTitle.page as object), pageTitle: "Claims and history" };
    expect(score("e1-page-04", value(wrongTitle))).toMatchObject({ valid: true, afterValue: false });
    const wrongStub = expectedOf("e1-page-04");
    wrongStub.page = { ...(wrongStub.page as object), stubTitle: "Claims" };
    expect(score("e1-page-04", value(wrongStub))).toMatchObject({ valid: true, afterValue: false });
  });

  it("scores the flags of a new page with a left-out flag as true", () => {
    const allTrue = expectedOf("e1-page-01");
    allTrue.page = { ...(allTrue.page as object), showOnFirstPremiumQuote: true, showOnMtaQuote: true, showOnRenewalQuote: true };
    expect(score("e1-page-01", value(allTrue))).toMatchObject({ afterValue: true });
    const wrongFlag = expectedOf("e1-page-03");
    wrongFlag.page = { ...(wrongFlag.page as object), showOnMtaQuote: true };
    expect(score("e1-page-03", value(wrongFlag))).toMatchObject({ valid: true, target: true, afterValue: false });
  });

  it("scores an add-question reply to an add-page case as a wrong op", () => {
    expect(score("e1-page-01", value(expectedOf("e1-add-04")))).toMatchObject({ opMatches: false, target: false, afterValue: false });
  });

  it("scores an error reply as not valid and incorrect on every measure, with its kind", () => {
    const result = score("e1-add-04", { error: "rate-limited" });
    expect(result).toEqual({
      id: "e1-add-04",
      kind: "add-question",
      expectedOp: "add-question",
      error: "rate-limited",
      parsed: false,
      count: false,
      valid: false,
      opMatches: false,
      target: false,
      afterValue: false,
      duplicateCheck: false,
      issues: [],
      problems: [],
    });
  });
});

// Changes in order. README.md, "A list of changes". Plan: docs/specs/done/slice-2-scheme-edit-plan.md, Task 23.
describe("scoreCase with a list of changes", () => {
  it("scores the expected list as correct on every measure", () => {
    for (const id of ["e1-order-01", "e1-order-02", "e1-order-03"]) {
      expect(score(id, correct(caseOf(id))), id).toMatchObject({ parsed: true, count: true, valid: true, opMatches: true, target: true, afterValue: true, duplicateCheck: true });
    }
  });

  it("scores a reply of one change where the case expects two as a wrong count, target, and after value", () => {
    const [first] = expectedListOf("e1-order-02");
    expect(score("e1-order-02", list(first))).toMatchObject({ parsed: true, count: false, valid: true, opMatches: false, target: false, afterValue: false });
  });

  it("scores a reply of two changes where the case expects one as a wrong count, target, and after value", () => {
    // The new question with two options, then the third option as a second change.
    const [only] = expectedListOf("e1-order-03");
    const question = questionOf(only);
    const options = question.options as unknown[];
    question.options = options.slice(0, 2);
    const option = { op: "add-option", formName: "RoofAge", option: options[2] };
    expect(score("e1-order-03", list(only, option))).toMatchObject({ count: false, valid: true, target: false, afterValue: false });
  });

  it("scores two changes in the wrong order as a wrong target", () => {
    const [text, required] = expectedListOf("e1-order-02");
    expect(score("e1-order-02", list(required, text))).toMatchObject({ count: true, valid: true, opMatches: true, target: false, afterValue: false });
  });

  it("scores a wrong after value of the second change as a wrong after value with a correct target", () => {
    const [text, required] = expectedListOf("e1-order-02");
    expect(score("e1-order-02", list(text, { ...required, value: false }))).toMatchObject({ count: true, valid: true, target: true, afterValue: false });
  });

  it("checks each change on the set after the changes before it, so a question can go on a page that the list adds", () => {
    const [page, question] = expectedListOf("e1-order-01");
    expect(score("e1-order-01", list(page, question))).toMatchObject({ valid: true, problems: [] });
    // The same question before its page names a page that does not exist yet.
    expect(score("e1-order-01", list(question, page))).toMatchObject({ valid: false, problems: [{ kind: "page-not-found", page: "PageSecurityMeasures" }] });
  });

  it("follows a free page id of a new page into the changes after it", () => {
    const [page, question] = expectedListOf("e1-order-01");
    (page.page as Record<string, unknown>).questionPageId = "PageSecurity";
    question.page = "PageSecurity";
    expect(score("e1-order-01", list(page, question))).toMatchObject({ valid: true, target: true, afterValue: true });
  });

  it("scores a question on a page that exists in place of the new page as a wrong target", () => {
    const [page, question] = expectedListOf("e1-order-01");
    question.page = "PagePremises";
    expect(score("e1-order-01", list(page, question))).toMatchObject({ valid: true, target: false, afterValue: true });
  });

  it("scores a reply that does not parse as not parsed, also when one change of the list parses", () => {
    const [text] = expectedListOf("e1-order-02");
    const result = score("e1-order-02", list(text, { op: "rename-question", formName: "FloorArea" }));
    expect(result).toMatchObject({ parsed: false, count: false, valid: false, target: false, afterValue: false, duplicateCheck: false });
    expect(result.issues.map((issue) => issue.path)).toEqual(["$.changes[1].op"]);
  });

  it("scores an empty list and one change with no list as not parsed", () => {
    expect(score("e1-order-02", list())).toMatchObject({ parsed: false, valid: false });
    expect(score("e1-update-01", { value: expectedOf("e1-update-01") })).toMatchObject({ parsed: false, valid: false });
  });

  it("scores a duplicate in a list for a case with no duplicate as a wrong duplicate check", () => {
    const [text] = expectedListOf("e1-order-02");
    const duplicate = { op: "duplicate", formName: "FloorArea", reason: "It exists." };
    expect(score("e1-order-02", list(text, duplicate))).toMatchObject({ parsed: true, duplicateCheck: false });
  });

  it("gives the op of the first expected change as the expected op", () => {
    expect(score("e1-order-01", correct(caseOf("e1-order-01"))).expectedOp).toBe("add-page");
  });
});

// Slice 2a Task 5: the column cases. README.md, "Correct target", "Correct after value", and "A list of changes".
describe("scoreCase: update-column", () => {
  it("scores a correct column change as correct, with the control type in any case", () => {
    expect(score("e1-column-01", correct(caseOf("e1-column-01")))).toMatchObject({ valid: true, target: true, afterValue: true });
    const lower = expectedOf("e1-column-02");
    lower.value = "text";
    expect(score("e1-column-02", value(lower))).toMatchObject({ valid: true, target: true, afterValue: true });
  });

  it("scores another column, another question, or another field as a wrong target", () => {
    const otherColumn = expectedOf("e1-column-01");
    otherColumn.column = "ItemValue";
    expect(score("e1-column-01", value(otherColumn))).toMatchObject({ valid: true, target: false, afterValue: false });
    const asQuestion = { op: "update-question", formName: "HighValueItems", field: "controlType", value: "Text" };
    expect(score("e1-column-01", value(asQuestion))).toMatchObject({ opMatches: false, target: false });
    const otherField = expectedOf("e1-column-03");
    otherField.field = "helpText";
    expect(score("e1-column-03", value(otherField))).toMatchObject({ valid: true, target: false, afterValue: false });
  });

  it("scores another type or another text as a wrong after value", () => {
    const otherType = expectedOf("e1-column-01");
    otherType.value = "TextArea";
    expect(score("e1-column-01", value(otherType))).toMatchObject({ valid: true, target: true, afterValue: false });
    const otherText = expectedOf("e1-column-03");
    otherText.value = "Item value in pounds";
    expect(score("e1-column-03", value(otherText))).toMatchObject({ valid: true, target: true, afterValue: false });
    const sameText = expectedOf("e1-column-03");
    sameText.value = "  value OF the item. ";
    expect(score("e1-column-03", value(sameText))).toMatchObject({ afterValue: true });
  });

  it("scores the refused column type as valid only when the reply gives the problem of the case", () => {
    expect(score("e1-column-05", correct(caseOf("e1-column-05")))).toMatchObject({ valid: true, target: true, afterValue: true });
    const permitted = expectedOf("e1-column-05");
    permitted.value = "Text";
    expect(score("e1-column-05", value(permitted))).toMatchObject({ valid: false, target: false });
  });
});

describe("scoreCase: a list in any order", () => {
  it("scores the expected list in another order as correct on every measure", () => {
    const reversed = expectedListOf("e1-column-04").reverse();
    expect(score("e1-column-04", list(...reversed))).toMatchObject({ valid: true, count: true, opMatches: true, target: true, afterValue: true, duplicateCheck: true });
  });

  it("still compares in order for a case that is not anyOrder", () => {
    const reversed = expectedListOf("e1-order-02").reverse();
    expect(score("e1-order-02", list(...reversed))).toMatchObject({ valid: true, target: false, afterValue: false });
  });

  it("scores a list that misses a column as a wrong count", () => {
    const missing = expectedListOf("e1-column-04").filter((item) => item.column !== "OtherOccupied");
    expect(score("e1-column-04", list(...missing))).toMatchObject({ valid: true, count: false, target: false, afterValue: false });
  });

  it("scores a list that changes one target twice and misses another as a wrong target", () => {
    const changes = expectedListOf("e1-column-04");
    const index = changes.findIndex((item) => item.column === "OtherOccupied");
    changes[index] = { op: "update-question", formName: "FireAlarm", field: "helpText", value: "Fire alarm help" };
    expect(score("e1-column-04", list(...changes))).toMatchObject({ valid: true, count: true, target: false, afterValue: false });
  });

  it("scores a list with one wrong type as a wrong after value", () => {
    const changes = expectedListOf("e1-column-04");
    const last = changes[changes.length - 1];
    if (last) last.value = "TextArea";
    expect(score("e1-column-04", list(...changes))).toMatchObject({ valid: true, target: true, afterValue: false });
  });
});

// Slice 2a Task 5: coverage is an extra measure. It applies only to a case whose request names a kind of question.
describe("scoreCase: coverage", () => {
  it("gives the matches that the reply covers, for a request that names a kind", () => {
    expect(score("e1-column-04", correct(caseOf("e1-column-04"))).coverage).toEqual({ covered: 11, of: 11 });
    const questionsOnly = expectedListOf("e1-column-04").filter((item) => item.op === "update-question");
    expect(score("e1-column-04", list(...questionsOnly)).coverage).toEqual({ covered: 9, of: 11 });
    expect(score("e1-column-04", { error: "failed" }).coverage).toEqual({ covered: 0, of: 11 });
  });

  it("gives no coverage for a request that names no kind", () => {
    expect(score("e1-column-01", correct(caseOf("e1-column-01")))).not.toHaveProperty("coverage");
  });
});

describe("scoreRun", () => {
  it("scores the expected change of each case as correct on every measure", () => {
    const replies = new Map(cases.map((c) => [c.id, correct(c)] as const));
    const { totals, cases: scores } = scoreRun(cases, replies, set, nameIndex, lookups, insurers, accountInsurers);
    expect(scores).toHaveLength(83);
    const all = { count: 83, of: 83, rate: 1 };
    expect(totals).toEqual({
      cases: 83,
      valid: all,
      target: { whereOpMatches: all, overAll: all },
      afterValue: { whereOpMatches: all, overAll: all },
      duplicateCheck: {
        all: { whereParsed: all, overAll: all },
        duplicateCases: { whereParsed: { count: 4, of: 4, rate: 1 }, overAll: { count: 4, of: 4, rate: 1 } },
        otherCases: { whereParsed: { count: 79, of: 79, rate: 1 }, overAll: { count: 79, of: 79, rate: 1 } },
      },
      errors: {},
      groups: expect.any(Object),
      coverage: { cases: 1, matches: { count: 11, of: 11, rate: 1 } },
    });
  });

  it("gives the valid rate, the target, and the after value for each case group", () => {
    const replies = new Map(cases.map((c) => [c.id, correct(c)] as const));
    const { totals } = scoreRun(cases, replies, set, nameIndex, lookups, insurers, accountInsurers);
    const sizes = { "e1-add": 12, "e1-update": 8, "e1-option": 6, "e1-duplicate": 4, "e1-remove": 4, "e1-update-option": 4, "e1-info": 2, "e1-flag": 4, "e1-lookup": 4, "e1-page": 4, "e1-order": 3, "e1-insurer": 4, "e1-add-insurer": 3, "e1-no-insurer": 2, "e1-not-edit": 5, "e1-near": 2, "e1-column": 5, "e1-followup": 1, "e1-not-followup": 1, "e1-system-id": 2, "e1-mixed": 3 };
    expect(Object.keys(totals.groups).sort()).toEqual(Object.keys(sizes).sort());
    for (const [group, size] of Object.entries(sizes)) {
      const all = { count: size, of: size, rate: 1 };
      expect(totals.groups[group], group).toEqual({ cases: size, valid: all, target: { whereOpMatches: all, overAll: all }, afterValue: { whereOpMatches: all, overAll: all } });
    }
  });

  it("counts a wrong reply only in the group of its case", () => {
    const run = ["e1-lookup-01", "e1-lookup-02", "e1-remove-01"].map(caseOf);
    const wrong = expectedOf("e1-lookup-01");
    questionOf(wrong).fileLookup = "9999";
    const replies = new Map<string, E1Reply>([
      ["e1-lookup-01", value(wrong)],
      ["e1-lookup-02", value(expectedOf("e1-lookup-02"))],
      ["e1-remove-01", { error: "bad-reply" }],
    ]);
    const { totals } = scoreRun(run, replies, set, nameIndex, lookups, insurers, accountInsurers);
    expect(totals.groups["e1-lookup"]).toEqual({
      cases: 2,
      valid: { count: 1, of: 2, rate: 0.5 },
      target: { whereOpMatches: { count: 1, of: 1, rate: 1 }, overAll: { count: 1, of: 2, rate: 0.5 } },
      afterValue: { whereOpMatches: { count: 1, of: 1, rate: 1 }, overAll: { count: 1, of: 2, rate: 0.5 } },
    });
    expect(totals.groups["e1-remove"]?.valid).toEqual({ count: 0, of: 1, rate: 0 });
  });

  it("scores the expected change of each slice 1 case as correct, as before", () => {
    const slice1 = cases.filter((c) => /^e1-(add|update|option|duplicate)-\d+$/.test(c.id));
    expect(slice1).toHaveLength(30);
    const { totals } = scoreRun(slice1, new Map(slice1.map((c) => [c.id, correct(c)] as const)), set, nameIndex, lookups, insurers, accountInsurers);
    const all = { count: 30, of: 30, rate: 1 };
    expect(totals.valid).toEqual(all);
    expect(totals.target).toEqual({ whereOpMatches: all, overAll: all });
    expect(totals.afterValue).toEqual({ whereOpMatches: all, overAll: all });
  });

  it("scores the expected change of each of the 48 cases before add-page as correct, as before", () => {
    const old = cases.filter((c) => !/^e1-(page|order|insurer|add-insurer|no-insurer|not-edit|near|column|followup|not-followup|system-id|mixed)-/.test(c.id));
    expect(old).toHaveLength(48);
    const { totals } = scoreRun(old, new Map(old.map((c) => [c.id, correct(c)] as const)), set, nameIndex, lookups, insurers, accountInsurers);
    const all = { count: 48, of: 48, rate: 1 };
    expect(totals.valid).toEqual(all);
    expect(totals.target).toEqual({ whereOpMatches: all, overAll: all });
    expect(totals.afterValue).toEqual({ whereOpMatches: all, overAll: all });
  });

  it("scores the expected change of each of the 52 cases before changes in order as correct, with a reply of one change", () => {
    const old = cases.filter((c) => !/^e1-(order|insurer|add-insurer|no-insurer|not-edit|near|column|followup|not-followup|system-id|mixed)-/.test(c.id));
    expect(old).toHaveLength(52);
    const replies = new Map(old.map((c) => [c.id, { value: { changes: [c.expected] } }] as const));
    const { totals } = scoreRun(old, replies, set, nameIndex, lookups, insurers, accountInsurers);
    const all = { count: 52, of: 52, rate: 1 };
    expect(totals.valid).toEqual(all);
    expect(totals.target).toEqual({ whereOpMatches: all, overAll: all });
    expect(totals.afterValue).toEqual({ whereOpMatches: all, overAll: all });
    expect(totals.duplicateCheck.all).toEqual({ whereParsed: all, overAll: all });
  });

  it("counts a mixed run with both denominators and the errors by kind", () => {
    const run = ["e1-add-04", "e1-update-01", "e1-duplicate-01", "e1-option-01"].map(caseOf);
    const wrongValue = expectedOf("e1-update-01");
    wrongValue.value = "Another text";
    const replies = new Map<string, E1Reply>([
      ["e1-add-04", value(expectedOf("e1-add-04"))],
      ["e1-update-01", value(wrongValue)],
      ["e1-duplicate-01", { error: "rate-limited" }],
      ["e1-option-01", { error: "bad-reply" }],
    ]);
    const { totals } = scoreRun(run, replies, set, nameIndex, lookups, insurers, accountInsurers);
    expect(totals).toEqual({
      cases: 4,
      valid: { count: 2, of: 4, rate: 0.5 },
      target: { whereOpMatches: { count: 2, of: 2, rate: 1 }, overAll: { count: 2, of: 4, rate: 0.5 } },
      afterValue: { whereOpMatches: { count: 1, of: 2, rate: 0.5 }, overAll: { count: 1, of: 4, rate: 0.25 } },
      // An error reply has no parsed op, so it counts only in the overAll denominator.
      duplicateCheck: {
        all: { whereParsed: { count: 2, of: 2, rate: 1 }, overAll: { count: 2, of: 4, rate: 0.5 } },
        duplicateCases: { whereParsed: { count: 0, of: 0, rate: null }, overAll: { count: 0, of: 1, rate: 0 } },
        otherCases: { whereParsed: { count: 2, of: 2, rate: 1 }, overAll: { count: 2, of: 3, rate: 2 / 3 } },
      },
      errors: { "rate-limited": 1, "bad-reply": 1 },
      groups: expect.any(Object),
      coverage: { cases: 0, matches: { count: 0, of: 0, rate: null } },
    });
  });

  it("gives a rate of null when no case applies", () => {
    const run = ["e1-add-04", "e1-update-01"].map(caseOf);
    const replies = new Map<string, E1Reply>([
      ["e1-add-04", { error: "rate-limited" }],
      ["e1-update-01", value({ op: "nothing" })],
    ]);
    const { totals } = scoreRun(run, replies, set, nameIndex, lookups, insurers, accountInsurers);
    expect(totals.target.whereOpMatches).toEqual({ count: 0, of: 0, rate: null });
    expect(totals.afterValue.whereOpMatches).toEqual({ count: 0, of: 0, rate: null });
    expect(totals.duplicateCheck.all.whereParsed).toEqual({ count: 0, of: 0, rate: null });
    expect(totals.duplicateCheck.all.overAll).toEqual({ count: 0, of: 2, rate: 0 });
    expect(totals.duplicateCheck.duplicateCases.overAll).toEqual({ count: 0, of: 0, rate: null });
    expect(totals.valid).toEqual({ count: 0, of: 2, rate: 0 });
    expect(totals.errors).toEqual({ "rate-limited": 1 });
  });

  it("gives a rate of null for every measure of an empty run", () => {
    const { totals } = scoreRun([], new Map(), set, nameIndex, lookups, insurers, accountInsurers);
    expect(totals.valid).toEqual({ count: 0, of: 0, rate: null });
    expect(totals.duplicateCheck.all).toEqual({ whereParsed: { count: 0, of: 0, rate: null }, overAll: { count: 0, of: 0, rate: null } });
  });

  it("groups the totals by the expected op, not by the kind of the case", () => {
    const relabelled: E1Case = { ...caseOf("e1-duplicate-01"), kind: "add-question" };
    const { cases: scores, totals } = scoreRun([relabelled], new Map([[relabelled.id, correct(relabelled)]]), set, nameIndex, lookups, insurers, accountInsurers);
    expect(scores[0]?.expectedOp).toBe("duplicate");
    expect(totals.duplicateCheck.duplicateCases.overAll).toEqual({ count: 1, of: 1, rate: 1 });
    expect(totals.duplicateCheck.otherCases.overAll).toEqual({ count: 0, of: 0, rate: null });
  });

  it("throws when the number of replies is not the number of cases", () => {
    expect(() => scoreRun([caseOf("e1-add-04")], new Map(), set, nameIndex, lookups, insurers, accountInsurers)).toThrow("The number of replies is not the number of cases.");
    const extra = new Map<string, E1Reply>([
      ["e1-add-04", { error: "failed" }],
      ["e1-add-02", { error: "failed" }],
    ]);
    expect(() => scoreRun([caseOf("e1-add-04")], extra, set, nameIndex, lookups, insurers, accountInsurers)).toThrow("The number of replies is not the number of cases.");
  });

  it("throws when a reply id is not a case id", () => {
    const replies = new Map<string, E1Reply>([["e1-unknown", { error: "failed" }]]);
    expect(() => scoreRun([caseOf("e1-add-04")], replies, set, nameIndex, lookups, insurers, accountInsurers)).toThrow("A reply id is not a case id.");
  });

  it("throws when a case id repeats", () => {
    const replies = new Map<string, E1Reply>([
      ["e1-add-04", { error: "failed" }],
      ["e1-add-02", { error: "failed" }],
    ]);
    expect(() => scoreRun([caseOf("e1-add-04"), caseOf("e1-add-04")], replies, set, nameIndex, lookups, insurers, accountInsurers)).toThrow("A case id repeats.");
  });
});

// Plan: docs/specs/done/slice-2-scheme-edit-plan.md, Task 15. README.md, "Correct target" and "Correct after value".
describe("scoreCase for risk-group.set-insurer", () => {
  it("scores the expected change as correct on every measure", () => {
    for (const id of ["e1-insurer-01", "e1-insurer-02", "e1-insurer-03"]) {
      expect(score(id, correct(caseOf(id))), id).toMatchObject({ valid: true, opMatches: true, target: true, afterValue: true, duplicateCheck: true });
    }
  });

  it("compares the insurer name as code matches it: the white space at each end and the case have no effect", () => {
    const reply = expectedOf("e1-insurer-02");
    reply.insurerName = "  westmere UNDERWRITING ";
    expect(score("e1-insurer-02", value(reply))).toMatchObject({ valid: true, target: true, afterValue: true });
  });

  it("gives a wrong after value for another insurer on the list, and a reply that is not valid for a name not on the list", () => {
    const other = expectedOf("e1-insurer-01");
    other.insurerName = "Alder Mutual";
    expect(score("e1-insurer-01", value(other))).toMatchObject({ valid: true, target: true, afterValue: false });
    other.insurerName = "Northgate";
    expect(score("e1-insurer-01", value(other))).toMatchObject({ valid: false, target: false, afterValue: false, problems: [{ kind: "insurer-not-found", insurerName: "Northgate" }] });
  });

  it("gives a wrong target for another risk group, and a reply that is not valid for a risk group name in another case", () => {
    const other = expectedOf("e1-insurer-01");
    other.riskGroup = "Legal Expenses";
    expect(score("e1-insurer-01", value(other))).toMatchObject({ valid: true, target: false, afterValue: false });
    other.riskGroup = "main";
    expect(score("e1-insurer-01", value(other))).toMatchObject({ valid: false, problems: [{ kind: "risk-group-not-found", riskGroup: "main" }] });
  });

  it("scores a request to clear the insurer as valid only when the reply gives the blocking problem of the case", () => {
    expect(score("e1-insurer-04", correct(caseOf("e1-insurer-04")))).toMatchObject({ valid: true, target: true, afterValue: true, problems: [{ kind: "insurer-clear-not-allowed", riskGroup: "Main" }] });
    // A reply that sets an insurer is not what the case expects, so it is not valid.
    expect(score("e1-insurer-04", value({ op: "risk-group.set-insurer", riskGroup: "Main", insurerName: "Northgate Insurance" }))).toMatchObject({ valid: false, target: false, afterValue: false });
    // A reply with an empty insurer name gives the block of a request that names no insurer, not the block of a clear.
    expect(score("e1-insurer-04", value({ op: "risk-group.set-insurer", riskGroup: "Main", insurerName: "" }))).toMatchObject({ valid: false, problems: [{ kind: "insurer-name-empty" }] });
  });

  it("does not score a valid reply when the insurer list is not read", () => {
    expect(scoreCase(caseOf("e1-insurer-01"), correct(caseOf("e1-insurer-01")), set, nameIndex, lookups, { status: "failed" }, accountInsurers)).toMatchObject({ valid: false, problems: [{ kind: "insurers-not-read", riskGroup: "Main" }] });
  });
});

// Plan: docs/specs/done/slice-2-scheme-edit-plan.md, Task 25.
describe("scoreCase for scheme.add-insurer", () => {
  it("scores the add of an account insurer as correct, with the name as code matches it", () => {
    expect(score("e1-add-insurer-01", correct(caseOf("e1-add-insurer-01")))).toMatchObject({ valid: true, opMatches: true, target: true, afterValue: true });
    expect(score("e1-add-insurer-01", value({ op: "scheme.add-insurer", insurerName: " fernhill CASUALTY " }))).toMatchObject({ valid: true, afterValue: true });
  });

  it("gives a wrong after value for another account insurer, and a reply that is not valid for a name outside the account", () => {
    expect(score("e1-add-insurer-01", value({ op: "scheme.add-insurer", insurerName: "Copperleaf Insurance" }))).toMatchObject({ valid: true, target: true, afterValue: false });
    expect(score("e1-add-insurer-01", value({ op: "scheme.add-insurer", insurerName: "Fernhill" }))).toMatchObject({
      valid: false,
      problems: [{ kind: "insurer-not-in-account", insurerName: "Fernhill" }],
    });
  });

  it("gives a reply that is not valid for an insurer that is already on the scheme", () => {
    expect(score("e1-add-insurer-01", value({ op: "scheme.add-insurer", insurerName: "Northgate Insurance" }))).toMatchObject({
      valid: false,
      problems: [{ kind: "insurer-already-on-scheme", insurerName: "Northgate Insurance" }],
    });
  });

  it("scores an add and then a set of the same insurer, because the set finds the insurer on the scheme after the add", () => {
    expect(score("e1-add-insurer-03", correct(caseOf("e1-add-insurer-03")))).toMatchObject({ valid: true, count: true, target: true, afterValue: true });
    // The set alone does not find the insurer on the scheme.
    const [, setOnly] = expectedListOf("e1-add-insurer-03");
    expect(score("e1-add-insurer-03", list(setOnly))).toMatchObject({ valid: false, count: false });
    // The set before the add does not find it either.
    const [add, set] = expectedListOf("e1-add-insurer-03");
    expect(score("e1-add-insurer-03", list(set, add))).toMatchObject({ valid: false, problems: [{ kind: "insurer-not-found", insurerName: "Brightwater Marine" }] });
  });

  it("scores a request that names no insurer as valid only with an empty name, for the set and for the add", () => {
    for (const id of ["e1-no-insurer-01", "e1-no-insurer-02"]) {
      expect(score(id, correct(caseOf(id))), id).toMatchObject({ valid: true, target: true, afterValue: true, problems: [{ kind: "insurer-name-empty" }] });
    }
    expect(score("e1-no-insurer-02", value({ op: "scheme.add-insurer", insurerName: "Fernhill Casualty" }))).toMatchObject({ valid: false });
  });

  it("does not score a valid add when the account list is not read", () => {
    expect(scoreCase(caseOf("e1-add-insurer-01"), correct(caseOf("e1-add-insurer-01")), set, nameIndex, lookups, insurers, { status: "failed" })).toMatchObject({
      valid: false,
      problems: [{ kind: "account-insurers-not-read" }],
    });
  });
});

it("takes any page that exists for a request that names a page that does not (parts.json)", () => {
  const c = (partsJson as E1Case[]).find(({ id }) => id === "e1-part-10")!;
  const isRight = (page: string) => {
    const reply = value({ ...(c.expected as object), page });
    const { valid, target, afterValue } = scoreCase(c, reply, set, nameIndex, lookups, insurers, accountInsurers);
    return valid && target && afterValue;
  };
  expect([isRight("PageBusiness"), isRight("PageCover"), isRight("PageVehicles")]).toEqual([true, true, false]);
});

it("takes a new page with the question on it as right too, in e1-part-10", () => {
  const c = (partsJson as E1Case[]).find(({ id }) => id === "e1-part-10")!;
  const flags = { showOnFirstPremiumQuote: true, showOnMtaQuote: true, showOnRenewalQuote: true };
  const page = { op: "add-page", after: "PagePremises", page: { questionPageId: "PageVans", pageTitle: "Vehicles", stubTitle: "Vehicles", ...flags } };
  const isRight = (...changes: unknown[]) => {
    const { valid, count, target, afterValue } = scoreCase(c, { value: { changes } }, set, nameIndex, lookups, insurers, accountInsurers);
    return valid && count && target && afterValue;
  };
  const on = (id: string) => ({ ...(c.expected as object), page: id });
  expect(isRight(page, on("PageVans"))).toBe(true);
  expect(isRight({ ...page, after: "PageHistory" }, on("PageVans"))).toBe(true);
  // The new page stays empty, or has another name.
  expect(isRight(page, on("PageCover"))).toBe(false);
  expect(isRight({ ...page, page: { ...page.page, pageTitle: "Extras" } }, on("PageVans"))).toBe(false);
});
