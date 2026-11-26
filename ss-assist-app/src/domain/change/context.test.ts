import { describe, expect, it } from "vitest";
import { question, setWithPages, validSet } from "../../../test/question-set-builder";
import type { QuestionSet } from "../question-set/types";
import { curatedContext, readCuratedContext, type CuratedContext } from "./context";
import type { DataLookup } from "./lookups";

// The curated context that the browser sends to the act route. Spec: docs/specs/doing/slice-2-scheme-edit.md,
// "Decisions for this slice" (context sent to the Worker) and "Lookup questions (decided)", point 2.
// All names and values are synthetic.

const QUESTION_KEYS = [
  "controlType",
  "fileLookup",
  "formName",
  "helpText",
  "infoText",
  "options",
  "required",
  "showOnFirstPremiumQuote",
  "showOnMtaQuote",
  "showOnRenewalQuote",
  "text",
];

const LOOKUPS: DataLookup[] = [
  { dataLookupId: 41, displayName: "Vehicle Makes" },
  { dataLookupId: 42, displayName: "Occupations" },
  { dataLookupId: 43, displayName: "Vehicle Models" },
];

// The valid fixture, with a marker text in each field of a risk group, a modifier, a trigger, a validator, and a rate.
// No marker may reach the context.
function setWithMarkers(): QuestionSet {
  const set = validSet();
  const [page] = set.questionPages;
  if (page === undefined) throw new Error("The fixture has no page.");
  const first = page.questions[0];
  if (first === undefined) throw new Error("The fixture page has no question.");
  page.questions[0] = {
    ...first,
    riskGroup: "MarkerRiskGroupName",
    defaultRate: "MarkerDefaultRate",
    defaultModifier: "MarkerDefaultModifier",
    defaultValue: "MarkerDefaultValue",
    tag: "MarkerTag",
    modifiers: [{ discountOrLoad: "Load", rateOrFixedAmount: "MarkerTableRate", defaultValue: 1, cancellationAction: null, riskGroup: "MarkerModifierRiskGroup", name: "MarkerModifierName", formName: "MarkerModifierFormName" }],
    charges: [{ rateOrFixedAmount: "MarkerChargeRate", defaultValue: 2, cancellationAction: null, riskGroup: null, name: "MarkerChargeName", formName: "MarkerChargeFormName" }],
  };
  page.validators = [{ rules: [{ ...page.validators[0]!.rules[0]!, warningText: "MarkerValidatorText", testValue: "MarkerValidatorValue" }] }];
  page.questionTriggers = [{ rules: [{ ...page.validators[0]!.rules[0]!, testValue: "MarkerTriggerValue" }], action: "Show", targetQuestion: "MarkerTriggerTarget" }];
  page.stubTitle = "MarkerStubTitle";
  set.pageTriggers = [{ rules: [{ ...page.validators[0]!.rules[0]!, testValue: "MarkerPageTriggerValue" }], action: "Hide", pageName: "MarkerPageTriggerPage" }];
  const group = set.riskGroups[0]!;
  set.riskGroups = [{ ...group, name: "MarkerRiskGroup", colour: "MarkerColour", reportName: "MarkerReportName", modifiers: [{ ...group.modifiers[0]!, text: "MarkerModifierText", formName: "MarkerModifier" }] }];
  return set;
}

describe("curatedContext", () => {
  it("gives the page ids and titles in page order, and the questions in question order", () => {
    const set = setWithPages([question("Alpha"), question("Beta")], [question("Gamma")]);
    set.questionPages[0]!.pageTitle = "First page";
    set.questionPages[1]!.pageTitle = "Second page";
    const context = curatedContext(set, [], "Change the text of Alpha.");
    expect(context.pages.map((page) => [page.id, page.title])).toEqual([
      ["Page1", "First page"],
      ["Page2", "Second page"],
    ]);
    expect(context.pages.map((page) => page.questions.map((item) => item.formName))).toEqual([["Alpha", "Beta"], ["Gamma"]]);
  });

  // The model needs it to place a new page before the post-quote pages (QSA/BLL/QuestionSetSerializerService.cs:135-138).
  it("marks each post-quote page, so that the model can place a new page", () => {
    const context = curatedContext(validSet(), [], "Add a page.");
    expect(context.pages.map((page) => [page.id, page.postQuote])).toEqual([
      ["Page1", false],
      ["PageCalculation", false],
      ["PageUnderwriting", true],
    ]);
  });

  it("gives each question only the curated fields, with null for a text that the set does not hold", () => {
    const set = validSet();
    const shopName = set.questionPages[0]!.questions[0]!;
    delete shopName.helpText;
    const shopType = set.questionPages[0]!.questions[1]!;
    set.questionPages[0]!.questions[1] = {
      ...shopType,
      helpText: "Pick the main trade.",
      infoText: "Info for the shop type.",
      showOnMtaQuote: false,
      fileLookup: null,
    };
    const context = curatedContext(set, [], "Any request.");
    expect(context.pages[0]!.questions[1]).toEqual({
      formName: "ShopType",
      controlType: "DropDown",
      text: "Shop type",
      helpText: "Pick the main trade.",
      infoText: "Info for the shop type.",
      required: true,
      showOnFirstPremiumQuote: true,
      showOnMtaQuote: false,
      showOnRenewalQuote: true,
      fileLookup: null,
      options: [
        { key: "Retail", value: "Retail" },
        { key: "Wholesale", value: "Wholesale" },
      ],
    });
    expect(context.pages[0]!.questions[0]).toMatchObject({ formName: "ShopName", helpText: null, infoText: null, fileLookup: null, options: [] });
  });

  it("gives the lookup id of a lookup question", () => {
    const set = setWithPages([{ ...question("VehicleMake", "FileLookup"), fileLookup: "41" }]);
    expect(curatedContext(set, LOOKUPS, "Any request.").pages[0]!.questions[0]!.fileLookup).toBe("41");
  });

  it("holds only the listed keys at each level", () => {
    const context = curatedContext(setWithMarkers(), LOOKUPS, "Add a vehicle make question.");
    expect(Object.keys(context).sort()).toEqual(["accountInsurers", "insurers", "lookups", "pages", "riskGroups"]);
    expect(Object.keys(context.insurers).sort()).toEqual(["names", "read"]);
    expect(Object.keys(context.accountInsurers).sort()).toEqual(["names", "read"]);
    for (const group of context.riskGroups) expect(Object.keys(group).sort()).toEqual(["insurer", "name"]);
    expect(Object.keys(context.lookups).sort()).toEqual(["sent", "shortlist", "total"]);
    for (const lookup of context.lookups.shortlist) expect(Object.keys(lookup).sort()).toEqual(["id", "name"]);
    for (const page of context.pages) {
      expect(Object.keys(page).sort()).toEqual(["id", "postQuote", "questions", "title"]);
      for (const item of page.questions) {
        expect(Object.keys(item).sort()).toEqual(QUESTION_KEYS);
        for (const option of item.options) expect(Object.keys(option).sort()).toEqual(["key", "value"]);
      }
    }
  });

  // A risk group goes only as its name and the name of its insurer (plan Task 15, Nic's decision of 2026-11-26).
  it("holds no risk group field other than the name, and no modifier, trigger, validator, rate, or other field of the set", () => {
    const context = curatedContext(setWithMarkers(), LOOKUPS, "Add a vehicle make question.");
    expect(context.riskGroups).toEqual([{ name: "MarkerRiskGroup", insurer: null }]);
    const text = JSON.stringify({ ...context, riskGroups: [] });
    expect(text).not.toContain("Marker");
    for (const key of ["riskGroup", "modifiers", "defaultInsurer", "reportName", "colour", "charges", "columns", "validators", "questionTriggers", "pageTriggers", "defaultRate", "group", "schemeId", "masterAccountId", "stubTitle"]) {
      expect(text).not.toContain(`"${key}"`);
    }
  });

  it("sends the lookup shortlist of the request, with each id as text and each name, and the counts", () => {
    const context = curatedContext(validSet(), LOOKUPS, "Add a question for the vehicle make.");
    expect(context.lookups).toEqual({
      shortlist: [
        { id: "41", name: "Vehicle Makes" },
        { id: "43", name: "Vehicle Models" },
      ],
      sent: 2,
      total: 3,
    });
  });

  it("sends an empty shortlist when no lookup shares a word with the request", () => {
    expect(curatedContext(validSet(), LOOKUPS, "Change the text of ShopName.").lookups).toEqual({ shortlist: [], sent: 0, total: 3 });
  });
});

// A valid context as JSON gives it, for the boundary tests.
function wire(): Record<string, unknown> {
  return JSON.parse(JSON.stringify(curatedContext(validSet(), LOOKUPS, "Add a vehicle make question."))) as Record<string, unknown>;
}

const DELETE = Symbol("delete");

// Set the value at the path, or delete the key for DELETE. Each step of the path must exist.
function edit(value: Record<string, unknown>, path: (string | number)[], next: unknown): Record<string, unknown> {
  let at: unknown = value;
  for (const step of path.slice(0, -1)) at = (at as Record<string | number, unknown>)[step];
  const target = at as Record<string | number, unknown>;
  const last = path[path.length - 1]!;
  if (next === DELETE) delete target[last];
  else target[last] = next;
  return value;
}

const Q0 = ["pages", 0, "questions", 0];
const Q1 = ["pages", 0, "questions", 1];

describe("readCuratedContext", () => {
  it("accepts the context that curatedContext gives, after a JSON round trip", () => {
    const value = wire();
    expect(readCuratedContext(value)).toEqual({ ok: true, context: value as CuratedContext });
  });

  it.each(["text", null, [], 3])("refuses the context %j, which is not an object", (value) => {
    expect(readCuratedContext(value)).toEqual({ ok: false, message: expect.stringMatching(/^context/) });
  });

  it.each<[string, (string | number)[], unknown]>([
    ["an extra top-level key", ["rates"], []],
    ["no risk groups", ["riskGroups"], DELETE],
    ["a risk group with an extra key", ["riskGroups", 0, "modifiers"], []],
    ["an insurer name that is a number", ["riskGroups", 0, "insurer"], 7],
    ["insurers with an extra key", ["insurers", "ids"], []],
    ["an insurer read flag that is text", ["insurers", "read"], "true"],
    ["no account insurers", ["accountInsurers"], DELETE],
    ["account insurers with an extra key", ["accountInsurers", "ids"], []],
    ["no lookups", ["lookups"], DELETE],
    ["pages that are not a list", ["pages"], {}],
    ["a page with an extra key", ["pages", 0, "validators"], []],
    ["a page with no questions list", ["pages", 0, "questions"], DELETE],
    ["a page id that is a number", ["pages", 0, "id"], 1],
    ["a page with no postQuote", ["pages", 0, "postQuote"], DELETE],
    ["a postQuote that is text", ["pages", 0, "postQuote"], "false"],
    ["a question with an extra key", [...Q0, "riskGroup"], "Main"],
    ["a question with no helpText", [...Q0, "helpText"], DELETE],
    ["a control type that is null", [...Q0, "controlType"], null],
    ["a required flag that is text", [...Q0, "required"], "true"],
    ["a quote-type flag that is null", [...Q0, "showOnMtaQuote"], null],
    ["a fileLookup that is a number", [...Q0, "fileLookup"], 41],
    ["options that are not a list", [...Q1, "options"], "Retail"],
    ["an option with an extra key", [...Q1, "options", 0, "rate"], 1],
    ["an option key that is a number", [...Q1, "options", 0, "key"], 1],
    ["lookups with an extra key", ["lookups", "rows"], []],
    ["a lookup with an extra key", ["lookups", "shortlist", 0, "columns"], []],
    ["a lookup id that is a number", ["lookups", "shortlist", 0, "id"], 41],
    ["a sent count that is not the shortlist length", ["lookups", "sent"], 5],
    ["a total below the sent count", ["lookups", "total"], 1],
    ["a total that is not a whole number", ["lookups", "total"], 3.5],
  ])("refuses %s, with a fixed message", (_name, path, next) => {
    const result = readCuratedContext(edit(wire(), path, next));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toMatch(/^context/);
      expect(result.message).not.toMatch(/Retail|Vehicle|Main|Shop/);
    }
  });
});

describe("readCuratedContext with a __proto__ key", () => {
  // JSON.parse makes "__proto__" an own key. It must count as a key that is not allowed, and it must not change the
  // prototype of any object.
  const valid = (): string => JSON.stringify(wire());

  it.each<[string, (raw: string) => string]>([
    ["at the top level", (raw) => raw.replace('{"pages":', '{"__proto__":{"polluted":true},"pages":')],
    ["at a question", (raw) => raw.replace('"formName":"ShopName"', '"__proto__":{"polluted":true},"formName":"ShopName"')],
    ["at a question, in place of helpText", (raw) => raw.replace(/"helpText":("[^"]*"|null)/, '"__proto__":null')],
    ["at an option", (raw) => raw.replace('{"key":"Retail"', '{"__proto__":{"polluted":true},"key":"Retail"')],
  ])("refuses it %s", (_name, inject) => {
    const raw = inject(valid());
    expect(raw).not.toBe(valid());
    const result = readCuratedContext(JSON.parse(raw));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toMatch(/^context/);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe("readCuratedContext with many questions", () => {
  it("has no count limit: it accepts a context of 5,000 questions, because only the body limit of the act route applies", () => {
    const questions = Array.from({ length: 5000 }, (_item, index) => question(`Question${index + 1}`));
    const value = JSON.parse(JSON.stringify(curatedContext(setWithPages(questions), [], "Any request."))) as unknown;
    const result = readCuratedContext(value);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.context.pages[0]!.questions).toHaveLength(5000);
  });
});
