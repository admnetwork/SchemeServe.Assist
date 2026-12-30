import { describe, expect, it } from "vitest";
import { baseSet, makeUnits, type UnitFields } from "../../../test/acturis-units";
import { question } from "../../../test/question-set-builder";
import { PERMITTED_MULTI_PAGE_CHILDREN } from "../question-set/control-types";
import type { QuestionSet } from "../question-set/types";
import { BUILD_REASONS, buildFromUnits } from "./acturis-build";
import { CHOICE_GROUPS, NO_CHOICES, type BuildChoices } from "./choices";
import { ANSWER_TYPES } from "./units";

// The repeated parts of an Acturis build (slice 11 Task 11).

function build(rows: UnitFields[], choices: BuildChoices = NO_CHOICES, base = baseSet()) {
  return buildFromUnits({ units: makeUnits(...rows), base, choices });
}

const id = (row: number) => `risk-capture:${row}`;
const repeats = (counts: Record<string, number>): BuildChoices => ({ groups: {}, questions: {}, repeats: counts });
const pages = (set: QuestionSet) => set.questionPages.map((page) => [page.pageTitle, page.questions.map((item) => item.formName)]);
const tables = (set: QuestionSet) => set.questionPages.flatMap((page) => page.questions.filter((item) => item.controlType === "MultiPage"));
const columns = (set: QuestionSet) => tables(set).flatMap((table) => table.columns);
const columnNames = (set: QuestionSet) => columns(set).map((item) => item.formName);
const texts = (set: QuestionSet) => columns(set).map((item) => item.text);

const PREMISES: UnitFields = { part: ["Premises"], max: 280, question: "Name" };
const ITEMS: UnitFields[] = [
  PREMISES,
  { part: ["Premises", "Item"], max: 3, question: "Kind" },
  { part: ["Premises", "Item"], max: 3, question: "Sum insured", type: "Currency 0.dp" },
];

describe("the page of a repeated part", () => {
  it("makes one MultiPage as the only question of the page of a section that repeats", () => {
    const { set } = build([{ question: "Trade" }, PREMISES, { part: ["Money"], question: "Excess" }]);
    expect(pages(set)).toEqual([["Client Details", ["SynthProductTrade"]], ["Premises", ["Premises"]], ["Money", ["MoneyExcess"]]]);
    expect(tables(set)[0]).toMatchObject({ controlType: "MultiPage", text: "Premises", linkText: "Add another Premises", maxPageLimit: 280, required: false, showOnFirstPremiumQuote: true, showOnMtaQuote: true, showOnRenewalQuote: true });
  });

  it("gives a repeated part below a section a second page, after the page of its section", () => {
    const { set, parts } = build([
      { part: ["Liability"], question: "Excess" },
      { part: ["Liability", "Group"], max: 10, question: "Kind" },
      { part: ["Liability", "Region"], max: 4, question: "Kind" },
      { part: ["Liability", "Cover"], question: "Limit" },
      { part: ["Money"], question: "Excess" },
    ]);
    expect(pages(set)).toEqual([["Liability", ["LiabilityExcess", "CoverLimit"]], ["Group", ["Group"]], ["Region", ["Region"]], ["Money", ["MoneyExcess"]]]);
    expect(parts.map((part) => part.pageId)).toEqual(set.questionPages.slice(1, 3).map((page) => page.questionPageId));
    expect(new Set(set.questionPages.map((page) => page.questionPageId)).size).toBe(4);
  });

  it("numbers the page title and the form name of a part that occurs again", () => {
    const safe: UnitFields = { part: ["Money", "Safe"], max: 3, question: "Sum" };
    const { set } = build([{ part: ["Safe"], question: "Name" }, { part: ["Money"], question: "Excess" }, safe, { part: ["Money"], question: "Limit" }, safe]);
    expect(pages(set)).toEqual([["Safe", ["SafeName"]], ["Money", ["MoneyExcess", "MoneyLimit"]], ["Safe 2", ["Safe"]], ["Safe 3", ["Safe2"]]]);
    expect(columnNames(set)).toEqual(["SafeSum", "SafeSum2"]);
  });

  it('uses "Add another" and the name of the part with no number as the link text', () => {
    const safe: UnitFields = { part: ["Money", "Safe"], max: 3, question: "Sum" };
    const { set } = build([{ part: ["Money"], question: "Excess" }, safe, { part: ["Money"], question: "Limit" }, safe]);
    expect(tables(set).map((table) => [table.text, table.linkText])).toEqual([["Safe", "Add another Safe"], ["Safe 2", "Add another Safe"]]);
  });

  it("gives a title with no number when the other part of the same name can never have a page", () => {
    const { set } = build([
      { part: ["Region"], question: "", type: null },
      { part: ["Region", "Region"], max: 3, question: "Name" },
      { part: ["Money"], question: "", type: null },
      { part: ["Glass"], question: "Excess" },
      { part: ["Money"], question: "Excess" },
    ]);
    expect(set.questionPages.map((page) => page.pageTitle)).toEqual(["Region", "Glass", "Money"]);
  });

  it("does not change a title when a choice leaves out the questions of another page", () => {
    const rows: UnitFields[] = [{ part: ["Region"], question: "Kind" }, { part: ["Region", "Region"], max: 3, question: "Name" }];
    expect(build(rows).set.questionPages.map((page) => page.pageTitle)).toEqual(["Region", "Region 2"]);
    const { set } = build(rows, { groups: {}, questions: { [id(2)]: { kind: "leave-out", reason: "Not used." } } });
    expect(set.questionPages.map((page) => page.pageTitle)).toEqual(["Region 2"]);
  });

  it("numbers the title of a repeated section that occurs again, and keeps the order of the pages", () => {
    const { set } = build([{ ...PREMISES, max: 5 }, { part: ["Money"], question: "Excess" }, { ...PREMISES, max: 5 }]);
    expect(pages(set)).toEqual([["Premises", ["Premises"]], ["Money", ["MoneyExcess"]], ["Premises 2", ["Premises2"]]]);
  });

  it("keeps the title of a section when a choice leaves out its only question, a long list", () => {
    const { set, sections } = build([{ part: ["Trade"], question: "Kind", type: "Power List", answers: ["Baker"] }, { part: ["Trade", "Trade"], max: 3, question: "Name" }], {
      groups: {},
      questions: { [id(2)]: { kind: "leave-out", reason: "Not used." } },
    });
    expect(sections.map((section) => section.title)).toEqual(["Trade"]);
    expect(set.questionPages.map((page) => page.pageTitle)).toEqual(["Trade 2"]);
  });

  it("makes one MultiPage of the whole source when the top part repeats", () => {
    const { set, parts } = build([{ max: 4, question: "Trade" }, { part: ["Money"], question: "Excess" }]);
    expect(pages(set)).toEqual([["Synth Product", ["SynthProduct"]]]);
    expect(columnNames(set)).toEqual(["SynthProductTrade", "MoneyExcess"]);
    expect(parts[0]).toMatchObject({ limit: 4, columns: 2 });
  });

  it("makes no page for a part with no column", () => {
    const { set, parts, sections } = build([{ part: ["Premises"], max: 5, question: "", type: null }]);
    expect(set.questionPages).toEqual([]);
    expect(parts).toMatchObject([{ built: false, columns: 0 }]);
    expect(sections[0].built).toBe(false);
  });
});

describe("nested-part-columns", () => {
  it("adds the questions of a nested part, and always names the part", () => {
    const { set } = build([
      PREMISES,
      { part: ["Premises", "Buildings"], question: "Excess", type: "Currency 0.dp" },
      { part: ["Premises", "Buildings", "Glass"], question: "Declared value", type: "Currency 0.dp" },
      { part: ["Premises", "Contents"], question: "EXCESS", type: "Currency 0.dp" },
    ]);
    expect(columnNames(set)).toEqual(["PremisesName", "BuildingsExcess", "GlassDeclaredValue", "ContentsEXCESS"]);
    expect(texts(set)).toEqual(["Name", "Buildings: Excess", "Glass: Declared value", "Contents: EXCESS"]);
  });

  it("names only the last part when no other nested part has its name", () => {
    const { set } = build([
      { ...PREMISES, question: "Excess" },
      { part: ["Premises", "Buildings"], question: "Kind" },
      { part: ["Premises", "Buildings", "Glass"], question: "Excess" },
    ]);
    expect(texts(set)).toEqual(["Excess", "Buildings: Kind", "Glass: Excess"]);
  });

  it("names the parent too when two nested parts have the same name", () => {
    const { set } = build([
      { ...PREMISES, question: "Sum" },
      { part: ["Premises", "Buildings"], question: "Kind" },
      { part: ["Premises", "Buildings", "Extra"], question: "Sum" },
      { part: ["Premises", "Contents"], question: "Use" },
      { part: ["Premises", "Contents", "Extra"], question: "Sum" },
    ]);
    expect(texts(set)).toEqual(["Sum", "Buildings: Kind", "Buildings - Extra: Sum", "Contents: Use", "Contents - Extra: Sum"]);
    expect(columnNames(set)).toEqual(["PremisesSum", "BuildingsKind", "ExtraSum", "ContentsUse", "ExtraSum2"]);
  });

  it("names the part of each answer of a nested part", () => {
    const { set } = build([
      { ...PREMISES, question: "Facts", type: "Multiple Answers", answers: ["None"] },
      { part: ["Premises", "Glass"], question: "Covers", type: "Multiple Answers", answers: ["None", "Signs"] },
    ]);
    expect(texts(set)).toEqual(["None", "Glass: None", "Glass: Signs"]);
  });
});

describe("nested-repeat-numbered", () => {
  it("adds the columns of each instance in turn, with the number at the end of the form name", () => {
    const { set, items } = build([...ITEMS, { part: ["Premises", "Item", "Detail"], question: "Note" }, { part: ["Premises", "Glass"], question: "Excess" }]);
    const instance = (number: number) => [`ItemKind${number}`, `ItemSumInsured${number}`, `DetailNote${number}`];
    expect(columnNames(set)).toEqual(["PremisesName", ...instance(1), ...instance(2), ...instance(3), "GlassExcess"]);
    expect(texts(set).slice(1, 5)).toEqual(["Item 1: Kind", "Item 1: Sum insured", "Item 1 - Detail: Note", "Item 2: Kind"]);
    expect(items.filter((item) => item.unitIds[0] === id(3))).toEqual(
      [1, 2, 3].map((number) => ({ pageId: set.questionPages[0].questionPageId, formName: `ItemKind${number}`, unitIds: [id(3)], multiPage: "Premises", instance: number })),
    );
  });

  it("numbers each answer of a Multiple Answers question", () => {
    const { set, items } = build([PREMISES, { part: ["Premises", "Item"], max: 2, question: "Covers", type: "Multiple Answers", answers: ["Fire", "Theft"] }]);
    expect(columnNames(set)).toEqual(["PremisesName", "ItemCoversFire1", "ItemCoversTheft1", "ItemCoversFire2", "ItemCoversTheft2"]);
    expect(items[4]).toMatchObject({ formName: "ItemCoversTheft2", answer: "Theft", instance: 2 });
  });

  it("keeps the instance number at the end of the name of a copy, and in the limit", () => {
    const row: UnitFields = { part: ["Premises", "Item"], max: 20, question: `Sum ${"insured ".repeat(10)}` };
    const names = columnNames(build([PREMISES, row, row]).set);
    expect(new Set(names).size).toBe(41);
    for (const [index, name] of names.slice(1).entries()) {
      expect(name).toMatch(new RegExp(`${Math.floor(index / 2) + 1}$`));
      expect(name?.length).toBeLessThanOrEqual(60);
    }
  });

  it("keeps the names of all the instances free, with each number of instances", () => {
    const rows: UnitFields[] = [PREMISES, { part: ["Premises", "Item"], max: 12, question: "X" }, { part: ["Premises", "Item"], max: 12, question: "X 1" }];
    const all = columnNames(build(rows).set);
    expect(all).toHaveLength(25);
    expect(new Set(all).size).toBe(25);
    expect(all.slice(0, 5)).toEqual(["PremisesName", "ItemX1", "ItemX121", "ItemX2", "ItemX122"]);
    expect(columnNames(build(rows, repeats({ [id(3)]: 1 })).set)).toEqual(all.slice(0, 3));
  });

  it("fails a repeat inside a nested repeat", () => {
    const { records, set } = build([...ITEMS, { part: ["Premises", "Item", "Part"], max: 2, question: "Name" }]);
    expect(records[3]).toEqual({ unitId: id(5), state: "failed", reason: BUILD_REASONS.repeatTooDeep });
    expect(columnNames(set)).toHaveLength(7);
  });

  it("fails a question when no row gives the repeat limit of a nested part above it", () => {
    const { records, set } = build([PREMISES, { part: ["Premises", "Contents", "Item"], max: 5, question: "Kind" }]);
    expect(records[1]).toEqual({ unitId: id(3), state: "failed", reason: BUILD_REASONS.nestedRepeatUnknown });
    expect(columnNames(set)).toEqual(["PremisesName"]);
  });

  it("does not offer a nested repeat below a part with no repeat limit", () => {
    const { parts, problems } = build([PREMISES, { part: ["Premises", "Contents", "Item"], max: 5, question: "Kind" }], repeats({ [id(3)]: 2 }));
    expect(parts[0].nested).toEqual([]);
    expect(problems.map((problem) => problem.kind)).toEqual(["unknown-part"]);
  });
});

describe("the choice of instances and rows", () => {
  it("uses the workbook limits by default, and records them", () => {
    const { parts, set } = build(ITEMS);
    const key = { unitId: id(2), formName: "PremisesName", text: "Name" };
    expect(parts).toEqual([
      {
        firstUnitId: id(2),
        path: ["Synth Product", "Premises"],
        pageId: set.questionPages[0].questionPageId,
        title: "Premises",
        systemId: { value: "Premises", from: "suggestion", suggestion: "Premises" },
        linkText: { value: "Add another Premises", from: "suggestion", suggestion: "Add another Premises" },
        keyQuestion: { value: key, from: "suggestion", suggestion: key },
        keyOptions: [key],
        built: true,
        ambiguous: false,
        limit: 280,
        rowLimit: 280,
        columns: 7,
        unitIds: [id(2), id(3), id(4)],
        nested: [{ firstUnitId: id(3), path: ["Synth Product", "Premises", "Item"], ambiguous: false, limit: 3, instances: 3 }],
      },
    ]);
  });

  it("builds fewer instances and a lower row limit, and renames nothing", () => {
    const all = build(ITEMS);
    const { set, parts, problems } = build(ITEMS, repeats({ [id(2)]: 50, [id(3)]: 2 }));
    expect(problems).toEqual([]);
    expect(tables(set)[0].maxPageLimit).toBe(50);
    expect(parts[0]).toMatchObject({ limit: 280, rowLimit: 50, columns: 5, nested: [{ limit: 3, instances: 2 }] });
    expect(columnNames(set)).toEqual(columnNames(all.set).slice(0, 5));
  });

  it("keys two parts of the same path by their first units", () => {
    const item: UnitFields = { part: ["Premises", "Item"], max: 3, question: "Kind" };
    const { parts } = build([PREMISES, item, { ...PREMISES, question: "Use" }, item], repeats({ [id(5)]: 1 }));
    expect(parts[0].nested.map((part) => part.instances)).toEqual([3, 1]);
  });

  it.each([0, -1, 1.5, 4, Number.NaN, Number.POSITIVE_INFINITY, "2" as unknown as number])("reports the number %s, and uses the default", (count) => {
    const { problems, parts } = build(ITEMS, repeats({ [id(3)]: count }));
    expect(problems).toMatchObject([{ kind: "number-not-allowed", partId: id(3) }]);
    expect(problems[0].message).toContain("from 1 to 3");
    expect(parts[0].nested[0].instances).toBe(3);
  });

  it("reports a part that is not in the source or does not repeat", () => {
    const rows = [...ITEMS, { part: ["Money"], question: "Excess" }];
    const { problems } = build(rows, repeats({ [id(99)]: 1, ["constructor"]: 1, [id(5)]: 1, [id(4)]: 1 }));
    expect(problems.map(({ kind, partId }) => [kind, partId])).toEqual([id(99), "constructor", id(5), id(4)].map((part) => ["unknown-part", part]));
  });

  it("reports a choice that names two parts with the same first unit", () => {
    const { problems, parts } = build([ITEMS[1], PREMISES], repeats({ [id(2)]: 2 }));
    expect(problems.map((problem) => problem.kind)).toEqual(["ambiguous-part"]);
    expect(parts[0]).toMatchObject({ ambiguous: true, rowLimit: 280, nested: [{ ambiguous: true, instances: 3 }] });
  });

  it("gives the problems of the questions and of the parts together", () => {
    const { problems } = build(ITEMS, { ...repeats({ [id(3)]: 0 }), questions: { [id(99)]: { kind: "leave-out", reason: "x" } } });
    expect(problems.map((problem) => problem.kind)).toEqual(["unknown-unit", "number-not-allowed"]);
  });
});

describe("the columns", () => {
  const type = (fields: UnitFields, choices?: BuildChoices) => columns(build([{ ...PREMISES, ...fields }], choices).set).map((item) => item.controlType);

  it.each([
    ["currency-column", "Currency 0.dp", "Money"],
    ["number-column", "Number 0.dp", "Number"],
    ["percentage-column", "Percentage 2.dp", "Percentage"],
  ] as const)("gives the group %s its type by default, and Text by choice", (group, answerType, controlType) => {
    expect(type({ type: answerType })).toEqual([controlType]);
    expect(type({ type: answerType }, { groups: { [group]: "text" }, questions: {} })).toEqual(["Text"]);
  });

  it("applies the short drop-down and Multiple Answers choices", () => {
    const { set } = build([{ ...PREMISES, type: "Drop Down", answers: ["Shop"] }], { groups: { "short-drop-down": "drop-down" }, questions: {} });
    expect(columns(set)[0]).toMatchObject({ controlType: "DropDown", options: [{ key: "Shop", value: "Shop" }] });
    const answers: UnitFields = { type: "Multiple Answers", answers: ["A", "B"] };
    expect(columns(build([{ ...PREMISES, ...answers }]).set)).toMatchObject(["A", "B"].map((text) => ({ controlType: "CheckBox", text, showOnFirstPremiumQuote: false, showOnMtaQuote: false, showOnRenewalQuote: false })));
    expect(type(answers, { groups: { "multiple-answers": "text" }, questions: {} })).toEqual(["Text"]);
  });

  // Core's list does not have FileLookup, and no Core code reads the list at save. The save writes a column with a lookup
  // id as that lookup for any type, and the read gives it the type FileLookup (SER:1192-1200, TP:425-428). The MultiPage
  // of scheme 71616 has two such columns (docs/core-contract-questions.md, question 53).
  it("has only types that SchemeServe permits in a MultiPage, for each answer type and each option", () => {
    const rows = ANSWER_TYPES.map((answerType): UnitFields => ({ ...PREMISES, question: answerType, type: answerType, answers: ["A", "B"] }));
    for (const group of CHOICE_GROUPS) {
      for (const option of group.options) {
        const { set } = build(rows, { groups: { [group.id]: option.id }, questions: {} });
        for (const item of columns(set)) expect([...PERMITTED_MULTI_PAGE_CHILDREN, "FileLookup"]).toContain(item.controlType);
      }
    }
  });

  it("has the fields that SchemeServe gives back after a save", () => {
    expect(columns(build([PREMISES]).set)).toEqual([
      {
        key: true,
        formName: "PremisesName",
        required: false,
        resetIfHidden: false,
        sum: false,
        excludeValueFromMatrixPageRow: true,
        controlType: "Text",
        defaultTime: "00:00:00",
        options: [],
        text: "Name",
        showOnFirstPremiumQuote: true,
        showOnMtaQuote: true,
        showOnRenewalQuote: true,
        cancellationCalculation: "ProRata",
        uploadTypes: "",
        reOrdered: false,
      },
    ]);
  });

  it("leaves only the values of the shown columns out of the row summary, as the reference scheme does", () => {
    const rows: UnitFields[] = [PREMISES, { ...PREMISES, question: "Facts", type: "Multiple Answers", answers: ["A"] }];
    const flags = (choices: BuildChoices) => columns(build(rows, choices).set).map((item) => item.excludeValueFromMatrixPageRow);
    expect(flags(NO_CHOICES)).toEqual([true, undefined]);
    expect(flags({ groups: { "multiple-answers": "check-boxes-on" }, questions: {} })).toEqual([true, true]);
  });

  it("builds a long list as a column, and leaves out a question with its reason", () => {
    const { records, set } = build(
      [PREMISES, { ...PREMISES, question: "Trade", type: "Power List", answers: ["Baker"] }, { ...PREMISES, question: "Use" }],
      { groups: {}, questions: { [id(4)]: { kind: "leave-out", reason: "Not used." } } },
    );
    expect(records.map((record) => [record.state, record.reason])).toEqual([["built", undefined], ["built", undefined], ["not-built", "Not used."]]);
    expect(columnNames(set)).toEqual(["PremisesName", "PremisesTrade"]);
  });
});

describe("multipage-key-question", () => {
  const NAME: UnitFields = { ...PREMISES };
  const HOME: UnitFields = { ...PREMISES, question: "Home", type: "Address" };
  const SUM: UnitFields = { ...PREMISES, question: "Sum", type: "Currency 0.dp" };
  const FACTS: UnitFields = { ...PREMISES, question: "Facts", type: "Multiple Answers", answers: ["A", "B"] };
  // The form name of the key column of each MultiPage. It also checks that each one has exactly one key, and that
  // parts gives the same question.
  const keys = (rows: UnitFields[], choices?: BuildChoices) => {
    const { set, parts } = build(rows, choices);
    const found = tables(set).map((table) => table.columns.filter((item) => item.key !== undefined));
    for (const list of found) expect(list).toHaveLength(1);
    for (const list of found) expect(list[0].key).toBe(true);
    expect(parts.filter((part) => part.built).map((part) => part.keyQuestion?.value.formName)).toEqual(found.map((list) => list[0].formName));
    return found.map((list) => list[0].formName);
  };

  it.each([
    ["the first Address", [NAME, HOME, { ...HOME, question: "Office" }], "PremisesHome"],
    ["an Address of a nested part with a limit of 1", [NAME, { ...HOME, part: ["Premises", "Agent"], max: 1 }], "AgentHome"],
    ["the first question that is not an amount or a number", [SUM, { ...SUM, type: "Number 0.dp" }, { ...SUM, type: "Percentage 2.dp" }, NAME, { ...NAME, question: "Use" }], "PremisesName"],
    ["no Multiple Answers question", [FACTS, NAME], "PremisesName"],
    ["no question of a nested repeat", [SUM, { ...HOME, part: ["Premises", "Item"], max: 3 }, NAME], "PremisesName"],
    ["the first column when no question qualifies", [SUM, { ...FACTS }, { ...HOME, part: ["Premises", "Item"], max: 3 }], "PremisesSum"],
    ["the first instance when each question is in a nested repeat", [{ ...NAME, question: "", type: null }, { ...NAME, part: ["Premises", "Item"], max: 3 }], "ItemName1"],
  ] as [string, UnitFields[], string][])("uses %s", (_, rows, expected) => {
    expect(keys(rows)).toEqual([expected]);
  });

  it("does not move when the type of a question changes", () => {
    for (const group of CHOICE_GROUPS) {
      for (const option of group.options) expect(keys([SUM, FACTS, NAME], { groups: { [group.id]: option.id }, questions: {} })).toEqual(["PremisesName"]);
    }
  });

  it("moves to the next question when a choice leaves out the key question", () => {
    expect(keys([NAME, HOME], { groups: {}, questions: { [id(3)]: { kind: "leave-out", reason: "Not used." } } })).toEqual(["PremisesName"]);
  });

  it("uses a long list that comes first, as a lookup and as a Text", () => {
    const rows: UnitFields[] = [{ ...NAME, question: "Trade", type: "Power List", answers: ["Baker"] }, NAME];
    expect(keys(rows)).toEqual(["PremisesTrade"]);
    expect(keys(rows, { groups: { "long-list": "text" }, questions: {} })).toEqual(["PremisesTrade"]);
  });

  it("gives no key question for a part with no column", () => {
    expect(build([{ ...NAME, question: "", type: null }]).parts[0].keyQuestion).toBeNull();
  });

  it("gives each MultiPage its own key", () => {
    expect(keys([HOME, { part: ["Staff"], max: 4, question: "Role" }])).toEqual(["PremisesHome", "StaffRole"]);
  });
});

describe("the names of the columns", () => {
  it("does not use the name of a question, without case, and keeps the name of the question", () => {
    const { set } = build([{ ...PREMISES, question: "NAME" }, { part: ["Premises extra"], question: "Use" }, { part: ["Glass"], question: "Premises" }, { part: ["Premises"], question: "Name" }]);
    expect(set.questionPages.map((page) => page.questions[0].formName)).toEqual(["Premises", "PremisesExtraUse", "GlassPremises", "PremisesName"]);
    expect(columnNames(set)).toEqual(["PremisesNAME2"]);
  });

  it("keeps the composite names of the base set free", () => {
    const base = baseSet();
    base.questionPages[0].questions.push(question("Premises_PremisesName"), question("Premises_PremisesHome_Postcode"));
    const { set } = build([PREMISES, { ...PREMISES, question: "Home", type: "Address" }], NO_CHOICES, base);
    expect(columnNames(set)).toEqual(["PremisesName2", "PremisesHome2"]);
  });

  it("does not depend on a choice", () => {
    const rows: UnitFields[] = [...ITEMS, { ...PREMISES, question: "Facts", type: "Multiple Answers", answers: ["None"] }, { ...PREMISES, question: "Facts none" }, { ...PREMISES, question: "Name" }];
    const named = (choices: BuildChoices) => new Map(build(rows, choices).items.map((item) => [`${item.unitIds[0]}/${item.answer ?? ""}/${item.instance ?? ""}`, item.formName]));
    const before = named(NO_CHOICES);
    for (const choices of [repeats({ [id(3)]: 1 }), { groups: {}, questions: { [id(2)]: { kind: "leave-out", reason: "x" } } }, { groups: { "multiple-answers": "text" }, questions: {} }] as BuildChoices[]) {
      for (const [key, name] of named(choices)) if (before.has(key)) expect(name).toBe(before.get(key));
    }
  });
});

describe("the size of the built set", () => {
  it("counts the pages, the questions, the columns, and the bytes of the JSON", () => {
    const { set, size } = build([{ question: "Café" }, ...ITEMS]);
    expect(size).toEqual({ pages: 2, questions: 2, columns: 7, bytes: Buffer.byteLength(JSON.stringify(set), "utf8") });
  });
});
