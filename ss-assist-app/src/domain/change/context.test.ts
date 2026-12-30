import { describe, expect, it } from "vitest";
import { column, question, setWithPages, validSet } from "../../../test/question-set-builder";
import type { QuestionSet } from "../question-set/types";
import { curatedContext, PREVIOUS_LIMITS, previousProposal, readCuratedContext, readPreviousProposal, type CuratedContext, type PreviousProposal } from "./context";
import type { DataLookup } from "./lookups";
import type { OneChange } from "./one-change";

// The curated context that the browser sends to the act route. Spec: docs/specs/done/slice-2-scheme-edit.md,
// "Decisions for this slice" (context sent to the Worker) and "Lookup questions (decided)", point 2.
// All names and values are synthetic.

const COLUMN_KEYS = [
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
        // Only a question of a multi-row type has the columns key.
        const multiRow = item.controlType === "TableControl" || item.controlType === "MultiPage";
        expect(Object.keys(item).sort()).toEqual(multiRow ? [...QUESTION_KEYS, "columns"].sort() : QUESTION_KEYS);
        for (const option of item.options) expect(Object.keys(option).sort()).toEqual(["key", "value"]);
        for (const entry of item.columns ?? []) expect(Object.keys(entry).sort()).toEqual(COLUMN_KEYS);
      }
    }
  });

  // A risk group goes only as its name and the name of its insurer (plan Task 15, Nic's decision of 2026-11-26).
  it("holds no risk group field other than the name, and no modifier, trigger, validator, rate, or other field of the set", () => {
    const context = curatedContext(setWithMarkers(), LOOKUPS, "Add a vehicle make question.");
    expect(context.riskGroups).toEqual([{ name: "MarkerRiskGroup", insurer: null }]);
    const text = JSON.stringify({ ...context, riskGroups: [] });
    expect(text).not.toContain("Marker");
    for (const key of ["riskGroup", "modifiers", "defaultInsurer", "reportName", "colour", "charges", "validators", "questionTriggers", "pageTriggers", "defaultRate", "group", "schemeId", "masterAccountId", "stubTitle"]) {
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

// Slice 2a Task 2: the model gets the columns of each multi-row question (TableControl, MultiPage), so that it can
// propose a column change. Spec: docs/specs/doing/slice-2a-feedback-from-user.md, Phase A, point 3.
function multiPageSet(): QuestionSet {
  const yesNo = {
    ...column("HasCover", "Radio"),
    text: "Has cover?",
    helpText: "Help for the column.",
    infoText: "Info for the column.",
    required: false,
    showOnRenewalQuote: false,
    fileLookup: null,
    options: [
      { key: "Yes", value: "Yes" },
      { key: "No", value: "No" },
    ],
  };
  const noText = { ...column(null, null) };
  delete noText.text;
  delete noText.helpText;
  return setWithPages([question("Name"), question("Buildings", "MultiPage", [yesNo, noText])]);
}

describe("curatedContext columns", () => {
  it("gives the columns of a MultiPage question, in column order, with the same fields as a question", () => {
    const context = curatedContext(multiPageSet(), [], "Change all Yes/No questions to Text.");
    expect(context.pages[0]!.questions[1]!.columns).toEqual([
      {
        formName: "HasCover",
        controlType: "Radio",
        text: "Has cover?",
        helpText: "Help for the column.",
        infoText: "Info for the column.",
        required: false,
        showOnFirstPremiumQuote: true,
        showOnMtaQuote: true,
        showOnRenewalQuote: false,
        fileLookup: null,
        options: [
          { key: "Yes", value: "Yes" },
          { key: "No", value: "No" },
        ],
      },
      {
        formName: null,
        controlType: null,
        text: null,
        helpText: null,
        infoText: null,
        required: true,
        showOnFirstPremiumQuote: true,
        showOnMtaQuote: true,
        showOnRenewalQuote: true,
        fileLookup: null,
        options: [],
      },
    ]);
  });

  it("gives the columns of a TableControl question", () => {
    const context = curatedContext(validSet(), [], "Any request.");
    const table = context.pages[0]!.questions.find((item) => item.formName === "StockItems")!;
    expect(table.columns!.map((entry) => [entry.formName, entry.controlType, entry.text])).toEqual([
      ["Description", "Text", "Description"],
      ["Value", "Money", "Value"],
    ]);
  });

  it("leaves out the columns key for a question that is not of a multi-row type, even when the record holds columns", () => {
    const set = setWithPages([question("Plain"), question("Stale", "Text", [column("Leftover")])]);
    const context = curatedContext(set, [], "Any request.");
    for (const item of context.pages[0]!.questions) expect(Object.hasOwn(item, "columns")).toBe(false);
    expect(JSON.stringify(context)).not.toContain("Leftover");
  });

  it("holds no column field other than the curated fields", () => {
    const set = multiPageSet();
    const multi = set.questionPages[0]!.questions[1]!;
    multi.columns[0] = { ...multi.columns[0]!, width: "MarkerWidth", defaultValue: "MarkerDefault", defaultRate: "MarkerRate", key: true, sum: true };
    const text = JSON.stringify(curatedContext(set, [], "Any request."));
    expect(text).not.toContain("Marker");
    for (const key of ["width", "sum", "defaultValue", "defaultRate", "group", "reOrdered", "defaultTime"]) expect(text).not.toContain(`"${key}"`);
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
// The first column of the TableControl question StockItems of the valid fixture.
const Q2 = ["pages", 0, "questions", 2];
const C0 = [...Q2, "columns", 0];

describe("readCuratedContext", () => {
  it("accepts the context that curatedContext gives, after a JSON round trip", () => {
    const value = wire();
    expect(readCuratedContext(value)).toEqual({ ok: true, context: value as CuratedContext });
  });

  it("accepts a context with the columns of a MultiPage question, after a JSON round trip", () => {
    const value = JSON.parse(JSON.stringify(curatedContext(multiPageSet(), [], "Any request."))) as Record<string, unknown>;
    const result = readCuratedContext(value);
    expect(result).toEqual({ ok: true, context: value as CuratedContext });
    if (result.ok) expect(result.context.pages[0]!.questions[1]!.columns).toHaveLength(2);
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
    ["a TableControl question with no columns", [...Q2, "columns"], DELETE],
    ["a question of another type with a columns key", [...Q0, "columns"], []],
    ["columns that are not a list", [...Q2, "columns"], {}],
    ["a TableControl question changed to Text with its columns kept", [...Q2, "controlType"], "Text"],
    ["a column with an extra key", [...C0, "width"], "200"],
    ["a column with nested columns", [...C0, "columns"], []],
    ["a column with no helpText", [...C0, "helpText"], DELETE],
    ["a column control type that is a number", [...C0, "controlType"], 3],
    ["a column required flag that is text", [...C0, "required"], "true"],
    ["a column option with an extra key", [...C0, "options"], [{ key: "A", value: "A", rate: 1 }]],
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

// The record of the previous proposal. Spec: docs/specs/doing/slice-2a-feedback-from-user.md, Phase B item 4. Plan:
// docs/specs/doing/slice-2a-feedback-from-user-plan.md, Task 9. It holds names only: the request text, the changed
// names, and the coverage list. All names and values are synthetic.
describe("the record of the previous proposal", () => {
  const YES_NO = [
    { key: "Yes", value: "Yes" },
    { key: "No", value: "No" },
  ];
  const REQUEST = "Change all Yes/No to Text";

  // Page1: a Yes/No question HasAlarm, a Text question ShopName, and a MultiPage Premises with a Yes/No column
  // Sprinklers and a Text column Address. Page2: a Yes/No question HasSafe.
  function yesNoSet(): QuestionSet {
    return setWithPages(
      [
        { ...question("HasAlarm", "Radio"), text: "Has alarm", options: YES_NO },
        question("ShopName"),
        question("Premises", "MultiPage", [column("Sprinklers", "YesNo"), column("Address")]),
      ],
      [{ ...question("HasSafe", "Radio"), options: YES_NO }],
    );
  }

  function toText(formName: string): OneChange {
    return { op: "update-question", formName, field: "controlType", value: "Text" };
  }

  it("holds the request, the changed names, and the coverage list of the plan", () => {
    const record = previousProposal(yesNoSet(), REQUEST, [toText("HasAlarm"), toText("HasSafe")]);
    expect(record).toEqual({
      request: REQUEST,
      changed: ["HasAlarm", "HasSafe"],
      coverage: [
        { level: "question", question: "HasAlarm", column: null, pageId: "Page1", covered: true },
        { level: "column", question: "Premises", column: "Sprinklers", pageId: "Page1", covered: false },
        { level: "question", question: "HasSafe", column: null, pageId: "Page2", covered: true },
      ],
    });
  });

  it("names a column as <question>_<column>, and a new question and a new page by their names, each name once", () => {
    const changes: OneChange[] = [
      { op: "update-column", formName: "Premises", column: "Sprinklers", field: "controlType", value: "Text" },
      { op: "update-column", formName: "Premises", column: "Sprinklers", field: "required", value: true },
      { op: "add-option", formName: "HasAlarm", option: { key: "Maybe", value: "Maybe" } },
      { op: "update-option", formName: "HasAlarm", key: "Yes", value: "Yes, fitted" },
      { op: "remove-question", formName: "ShopName" },
      {
        op: "add-question",
        page: "Page1",
        after: null,
        question: { formName: "HasCctv", controlType: "Text", text: "Has CCTV", required: false, options: [], showOnFirstPremiumQuote: true, showOnMtaQuote: true, showOnRenewalQuote: true },
      },
      { op: "add-page", page: { questionPageId: "PageSecurity", pageTitle: "Security", stubTitle: "Security" }, after: null },
      // A duplicate changes nothing. A risk group or an insurer is not a question, a column, or a page.
      { op: "duplicate", formName: "HasSafe", reason: "It exists." },
      { op: "risk-group.set-insurer", riskGroup: "Main", insurerName: "Harbour Mutual" },
      { op: "scheme.add-insurer", insurerName: "Harbour Mutual" },
    ];
    expect(previousProposal(yesNoSet(), "Make some changes.", changes).changed).toEqual(["Premises_Sprinklers", "HasAlarm", "ShopName", "HasCctv", "PageSecurity"]);
  });

  it("gives an empty coverage list for a request that names no kind", () => {
    expect(previousProposal(yesNoSet(), "Make the shop name optional.", [toText("ShopName")]).coverage).toEqual([]);
  });

  // The acceptance criterion of Task 9: no answer, case, or client field can enter the record. The builder takes typed
  // names, and never copies an object of the set or of a change.
  it("holds names only: no answer, case, or client field of a change or of the set can enter it", () => {
    const set = yesNoSet();
    const smuggled = { answer: "SECRET-ANSWER", caseId: 991, client: { name: "SECRET-CLIENT" }, answers: ["SECRET-ANSWERS"] };
    const page = set.questionPages[0]!;
    const withExtras: QuestionSet = {
      ...set,
      questionPages: [
        { ...page, ...smuggled, questions: page.questions.map((item) => ({ ...item, ...smuggled, columns: item.columns.map((col) => ({ ...col, ...smuggled })) })) },
        ...set.questionPages.slice(1),
      ],
    } as QuestionSet;
    const changes = [
      { ...toText("HasAlarm"), ...smuggled },
      { op: "update-column", formName: "Premises", column: "Sprinklers", field: "controlType", value: "Text", ...smuggled },
    ] as OneChange[];
    const record = previousProposal(withExtras, REQUEST, changes);
    const text = JSON.stringify(record);
    for (const value of ["SECRET", "991", "answer", "caseId", "client"]) expect(text).not.toContain(value);
    // The text of a question is not a name, so it stays out too.
    expect(text).not.toContain("Has alarm");
    expect(Object.keys(record).sort()).toEqual(["changed", "coverage", "request"]);
    for (const entry of record.coverage) expect(Object.keys(entry).sort()).toEqual(["column", "covered", "level", "pageId", "question"]);
    expect(record.changed.every((name) => typeof name === "string")).toBe(true);
  });

  it("reads a record back as a new object with the same values", () => {
    const record = previousProposal(yesNoSet(), REQUEST, [toText("HasAlarm")]);
    const result = readPreviousProposal(JSON.parse(JSON.stringify(record)));
    expect(result).toEqual({ ok: true, previous: record });
  });

  it("keeps a request and names at the limits whole: nothing is cut", () => {
    const name = "N".repeat(PREVIOUS_LIMITS.nameChars);
    const value: PreviousProposal = {
      request: "r".repeat(PREVIOUS_LIMITS.requestChars),
      changed: Array.from({ length: PREVIOUS_LIMITS.names }, () => name),
      coverage: Array.from({ length: PREVIOUS_LIMITS.coverage }, () => ({ level: "column" as const, question: name, column: name, pageId: name, covered: false })),
    };
    expect(readPreviousProposal(value)).toEqual({ ok: true, previous: value });
  });

  it("has the limits of the act route request for the request text, and fixed counts for the names and the coverage", () => {
    expect(PREVIOUS_LIMITS).toEqual({ requestChars: 20_000, names: 2_000, nameChars: 256, coverage: 2_000 });
  });

  const entry = { level: "question", question: "HasAlarm", column: null, pageId: "Page1", covered: true };
  const valid = { request: REQUEST, changed: ["HasAlarm"], coverage: [entry] };

  it.each<[string, unknown]>([
    ["a value that is not an object", "HasAlarm"],
    ["null", null],
    ["an answer beside the names", { ...valid, answers: { HasAlarm: "Yes" } }],
    ["a case id beside the names", { ...valid, caseId: 991 }],
    ["no coverage key", { request: REQUEST, changed: [] }],
    ["an empty request", { ...valid, request: "  " }],
    ["a request that is not text", { ...valid, request: 3 }],
    ["a request longer than the limit", { ...valid, request: "r".repeat(PREVIOUS_LIMITS.requestChars + 1) }],
    ["changed names that are not a list", { ...valid, changed: "HasAlarm" }],
    ["a changed name that is an object", { ...valid, changed: [{ formName: "HasAlarm", answer: "Yes" }] }],
    ["an empty changed name", { ...valid, changed: [""] }],
    ["a changed name longer than the limit", { ...valid, changed: ["N".repeat(PREVIOUS_LIMITS.nameChars + 1)] }],
    ["more changed names than the limit", { ...valid, changed: Array.from({ length: PREVIOUS_LIMITS.names + 1 }, () => "HasAlarm") }],
    ["more coverage entries than the limit", { ...valid, coverage: Array.from({ length: PREVIOUS_LIMITS.coverage + 1 }, () => entry) }],
    ["a coverage entry with an answer", { ...valid, coverage: [{ ...entry, answer: "Yes" }] }],
    ["a coverage entry with a reason", { ...valid, coverage: [{ ...entry, reason: "free text" }] }],
    ["a coverage level that is not question or column", { ...valid, coverage: [{ ...entry, level: "page" }] }],
    ["a coverage name longer than the limit", { ...valid, coverage: [{ ...entry, question: "N".repeat(PREVIOUS_LIMITS.nameChars + 1) }] }],
    ["a covered mark that is not true or false", { ...valid, coverage: [{ ...entry, covered: "yes" }] }],
  ])("refuses %s with fixed text that holds no value", (_name, value) => {
    const result = readPreviousProposal(value);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toMatch(/^previous/);
      for (const text of ["SECRET", "991", "free text", "rrrr", "NNNN"]) expect(result.message).not.toContain(text);
    }
  });

  it("refuses a __proto__ key and changes no prototype", () => {
    const raw = JSON.stringify(valid).replace('{"request":', '{"__proto__":{"polluted":true},"request":');
    expect(readPreviousProposal(JSON.parse(raw)).ok).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});
