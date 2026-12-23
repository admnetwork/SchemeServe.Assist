import { describe, expect, it } from "vitest";
import { baseSet, makeUnits, type UnitFields } from "../../../test/acturis-units";
import { deepFreeze } from "../../../test/deep-freeze";
import { question } from "../../../test/question-set-builder";
import { BUILD_REASONS, buildFromUnits } from "./acturis-build";
import { NO_CHOICES, type BuildChoices } from "./choices";
import { coverageOf } from "./coverage";

function build(rows: UnitFields[], choices: BuildChoices = NO_CHOICES, base = baseSet()) {
  const units = makeUnits(...rows);
  return { ...buildFromUnits({ units, base, choices }), units };
}

const pages = (set: ReturnType<typeof build>["set"]) => set.questionPages.map((page) => [page.pageTitle, page.questions.map((item) => item.formName)]);
const questions = (set: ReturnType<typeof build>["set"]) => set.questionPages.flatMap((page) => page.questions);
const type = (fields: UnitFields, choices?: BuildChoices) => questions(build([{ question: "Item", ...fields }], choices).set).map((item) => item.controlType);

describe("page-per-section", () => {
  it('puts the questions of the top part on "Client Details" first, then one page for each section', () => {
    const { set, sections } = build([
      { part: ["Money"], question: "Excess" },
      { question: "Trade" },
      { part: ["Glass"], question: "Excess" },
      { part: ["Glass", "Signs"], question: "Excess" },
    ]);
    expect(pages(set)).toEqual([
      ["Client Details", ["SynthProductTrade"]],
      ["Money", ["MoneyExcess"]],
      ["Glass", ["GlassExcess", "SignsExcess"]],
    ]);
    expect(sections.map((section) => section.pageId)).toEqual(set.questionPages.map((page) => page.questionPageId));
  });

  it("does not use a page id of the base set", () => {
    const { set } = build([{ question: "Trade" }]);
    expect(baseSet().questionPages[0].questionPageId).toBe("Page1");
    expect(set.questionPages[0].questionPageId).toBe("Page2");
  });

  it("gives a page its title as the short title, and shows it on each quote type", () => {
    const { set } = build([{ part: ["Directors & Officers"], question: "Excess" }]);
    expect(set.questionPages[0]).toMatchObject({ pageTitle: "Directors & Officers", stubTitle: "Directors & Officers", showOnFirstPremiumQuote: true, showOnMtaQuote: true, showOnRenewalQuote: true });
  });

  it("makes no page for a section with no built question, and keeps the page ids of the others", () => {
    const { set, sections } = build([{ part: ["Trades"], question: "Trade", type: "Power List", answers: ["Baker"] }, { part: ["Money"], question: "Excess" }]);
    expect(set.questionPages.map((page) => page.questionPageId)).toEqual(["Page3"]);
    expect(sections.map(({ pageId, title, built }) => ({ pageId, title, built }))).toEqual([
      { pageId: "Page2", title: "Trades", built: false },
      { pageId: "Page3", title: "Money", built: true },
    ]);
  });
});

describe("repeated-block-numbered", () => {
  it("builds each copy of a block, with a number, and links each one to its own unit", () => {
    const block: UnitFields[] = [{ question: "First name 1" }, { question: "Surname 1" }];
    const { set, items, units } = build([...block, ...block]);
    expect(questions(set).map((item) => item.formName)).toEqual(["SynthProductFirstName1", "SynthProductSurname1", "SynthProductFirstName12", "SynthProductSurname12"]);
    expect(items.map((item) => item.unitIds)).toEqual(units.map((unit) => [unit.id]));
  });

  it("gives a section that occurs again a page of its own", () => {
    const { set } = build([{ part: ["Money"], question: "Excess" }, { part: ["Legal"], question: "Excess" }, { part: ["Money"], question: "Excess" }]);
    expect(pages(set)).toEqual([["Money", ["MoneyExcess"]], ["Legal", ["LegalExcess"]], ["Money 2", ["MoneyExcess2"]]]);
  });
});

describe("names", () => {
  it("does not use a name of the base set", () => {
    const base = baseSet();
    base.questionPages[0].questions.push(question("MoneyExcess"), question("GlassAddress_Postcode"));
    const { set } = build([{ part: ["Money"], question: "Excess" }, { part: ["Glass"], question: "Address", type: "Address" }], NO_CHOICES, base);
    expect(questions(set).map((item) => item.formName)).toEqual(["MoneyExcess2", "GlassAddress2"]);
  });

  it("numbers a question and an answer whose names differ from another name only in case", () => {
    const { set } = build([
      { part: ["Cover"], question: "IT risks" },
      { part: ["Cover"], question: "It risks" },
      { part: ["Client"], question: "ID" },
      { part: ["Price"], question: "Basis", type: "Multiple Answers", answers: ["Ex VAT", "Ex Vat"] },
    ]);
    expect(questions(set).map((item) => item.formName)).toEqual(["CoverITRisks", "CoverItRisks2", "ClientID2", "PriceBasisExVAT", "PriceBasisExVat2"]);
  });

  it("keeps the question in the name of each of two questions with one very long word", () => {
    const { set } = build([{ question: "a".repeat(70) }, { question: "a".repeat(71) }]);
    expect(questions(set).map((item) => item.formName)).toEqual([`SynthProductA${"a".repeat(47)}`, `SynthProductA${"a".repeat(46)}2`]);
  });

  it("does not rename another question when a choice changes", () => {
    const rows: UnitFields[] = [
      { question: "Cover", type: "Multiple Answers", answers: ["Fire", "Theft"] },
      { question: "Cover fire" },
      { question: "Cover" },
      { question: "Cover" },
    ];
    const named = (choices: BuildChoices) => build(rows, choices).items.filter((item) => item.unitIds[0] !== "risk-capture:2").map((item) => item.formName);
    const names = named(NO_CHOICES);
    expect(names).toEqual(["SynthProductCoverFire", "SynthProductCover2", "SynthProductCover3"]);
    expect(named({ groups: { "multiple-answers": "text" }, questions: {} })).toEqual(names);
    expect(named({ groups: {}, questions: { "risk-capture:2": { kind: "leave-out", reason: "Not used." } } })).toEqual(names);
  });
});

describe("answer types", () => {
  it.each([
    ["type-text", { type: "Text" }, ["Text"]],
    ["yes-no-text", { type: "Drop Down", answers: ["Yes", "No"] }, ["Text"]],
    ["type-drop-down", { type: "Drop Down", answers: ["A", "B"] }, ["Text"]],
    ["type-dynamic", { type: "Dynamic - Drop Down" }, ["Text"]],
    ["type-dynamic", { type: "Dynamic - Multi Ans" }, ["Text"]],
    ["type-currency-question", { type: "Currency 0.dp" }, ["Text"]],
    ["type-number-question", { type: "Number 0.dp" }, ["Text"]],
    ["type-percentage-question", { type: "Percentage 2.dp" }, ["Text"]],
    ["type-address", { type: "Address" }, ["Address"]],
    ["type-year", { type: "Year" }, ["Text"]],
    ["type-date", { type: "Date" }, ["DatePicker"]],
    ["type-multiple-answers", { type: "Multiple Answers", answers: ["A", "B"] }, ["CheckBox", "CheckBox"]],
    ["a question with no type", { type: null }, ["Text"]],
  ] as [string, UnitFields, string[]][])("follows %s by default", (_, fields, expected) => {
    expect(type(fields)).toEqual(expected);
  });

  it.each([
    ["currency-question", "money", { type: "Currency 0.dp" }, "Money"],
    ["number-question", "number", { type: "Number 0.dp" }, "Number"],
    ["percentage-question", "percentage", { type: "Percentage 2.dp" }, "Percentage"],
    ["multiple-answers", "text", { type: "Multiple Answers", answers: ["A", "B"] }, "Text"],
  ] as const)("builds the choice %s: %s", (group, option, fields, expected) => {
    expect(type(fields as UnitFields, { groups: { [group]: option }, questions: {} })).toEqual([expected]);
  });

  it("gives a chosen DropDown its options, and a Text none", () => {
    const row: UnitFields = { question: "Kind", type: "Drop Down", answers: ["Shop", "Office"] };
    const { set } = build([row, row], { groups: { "short-drop-down": "drop-down" }, questions: { "risk-capture:3": { kind: "option", option: "text" } } });
    expect(questions(set).map((item) => [item.controlType, item.options])).toEqual([
      ["DropDown", [{ key: "Shop", value: "Shop" }, { key: "Office", value: "Office" }]],
      ["Text", []],
    ]);
  });

  it("makes one CheckBox for each answer, off by default and on by choice", () => {
    const rows: UnitFields[] = [{ part: ["Cyber"], question: "Cover", type: "Multiple Answers", answers: ["Fire", "Theft & loss"] }];
    const flags = (choices: BuildChoices) =>
      questions(build(rows, choices).set).map((item) => [item.formName, item.text, item.showOnFirstPremiumQuote, item.showOnMtaQuote, item.showOnRenewalQuote]);
    expect(flags(NO_CHOICES)).toEqual([["CyberCoverFire", "Fire", false, false, false], ["CyberCoverTheftLoss", "Theft & loss", false, false, false]]);
    expect(flags({ groups: { "multiple-answers": "check-boxes-on" }, questions: {} })).toEqual([["CyberCoverFire", "Fire", true, true, true], ["CyberCoverTheftLoss", "Theft & loss", true, true, true]]);
    expect(build(rows).items).toEqual([
      { pageId: "Page2", formName: "CyberCoverFire", unitIds: ["risk-capture:2"], answer: "Fire" },
      { pageId: "Page2", formName: "CyberCoverTheftLoss", unitIds: ["risk-capture:2"], answer: "Theft & loss" },
    ]);
  });

  it("follows question-text and not-required, and shows the question on each quote type", () => {
    const [item] = questions(build([{ part: ["Glass"], question: "Sum insured (£)" }]).set);
    expect(item).toMatchObject({ text: "Sum insured (£)", required: false, showOnFirstPremiumQuote: true, showOnMtaQuote: true, showOnRenewalQuote: true });
  });
});

describe("the state of each unit", () => {
  it("gives each unit one record, in the order of the units", () => {
    const { records, units, triggers } = build(
      [
        { part: ["Trades"], question: "", type: null },
        { part: ["Trades"], question: "Trade", type: "Power List", answers: ["Baker"] },
        { part: ["Trades"], question: "Type", type: "Drop Down", answers: Array.from({ length: 101 }, (_, n) => `A${n}`) },
        { part: ["Premises"], max: 5, question: "Name" },
        { part: ["Premises", "Contents"], question: "Excess" },
        { question: "Detail", triggers: ["Trade = Baker"] },
        { question: "Old" },
      ],
      { groups: {}, questions: { "risk-capture:8": { kind: "leave-out", reason: "Not used." } } },
    );
    const nextTask = { state: "not-built", reason: BUILD_REASONS.nextTask };
    expect(records).toEqual([
      { unitId: "risk-capture:2", state: "not-built", reason: "the row has no question" },
      { unitId: "risk-capture:3", ...nextTask },
      { unitId: "risk-capture:4", ...nextTask },
      { unitId: "risk-capture:5", state: "built" },
      { unitId: "risk-capture:6", state: "built" },
      { unitId: "risk-capture:7", state: "built" },
      { unitId: "risk-capture:8", state: "not-built", reason: "Not used." },
    ]);
    expect(triggers).toEqual([{ id: "risk-capture:7/trigger:1", unitId: "risk-capture:7", trigger: "Trade = Baker", state: "not-built", reason: "trigger left to Acturis" }]);
    expect(coverageOf(units.map((unit) => unit.id), records)).toMatchObject({ total: 7, blocked: false, errors: [] });
  });

  it("fails a question when no row gives the repeat limit of a part above it", () => {
    const { records, set } = build([{ part: ["Premises", "Contents"], question: "Excess" }]);
    expect(records).toEqual([{ unitId: "risk-capture:2", state: "failed", reason: BUILD_REASONS.repeatUnknown }]);
    expect(set.questionPages).toEqual([]);
  });

  it("reads the repeat limit of a part from a later row of the same part", () => {
    const { records } = build([{ part: ["Premises", "Contents"], question: "Excess" }, { part: ["Premises"], max: 1, question: "Name" }]);
    expect(records.map((record) => record.state)).toEqual(["built", "built"]);
  });

  it("takes the largest repeat limit that the rows of a part give", () => {
    for (const [first, second] of [[5, 1], [1, 5]]) {
      const { parts } = build([{ part: ["Premises"], max: first, question: "Name" }, { part: ["Premises"], max: second, question: "Use" }]);
      expect(parts).toMatchObject([{ limit: 5, columns: 2 }]);
    }
  });

  it("gives the problems of the choices", () => {
    const { problems } = build([{ question: "Name" }], { groups: {}, questions: { "risk-capture:99": { kind: "leave-out", reason: "x" } } });
    expect(problems.map((problem) => problem.kind)).toEqual(["unknown-unit"]);
  });
});

describe("the built set", () => {
  it("keeps the risk groups and the ids of the base set, and none of its pages or page triggers", () => {
    const base = baseSet();
    expect(base.pageTriggers).toHaveLength(1);
    const { set } = build([{ question: "Trade" }], NO_CHOICES, base);
    expect(set).toMatchObject({ schemeId: base.schemeId, masterAccountId: base.masterAccountId, riskGroups: base.riskGroups, pageTriggers: [] });
    expect(set.questionPages.map((page) => page.pageTitle)).toEqual(["Client Details"]);
  });

  it("does not change its input, and shares no object with it", () => {
    const base = deepFreeze(baseSet());
    const units = deepFreeze(makeUnits({ question: "Kind", type: "Drop Down", answers: ["A"], triggers: ["B = C"] }));
    const choices = deepFreeze<BuildChoices>({ groups: { "short-drop-down": "drop-down" }, questions: {} });
    const { set } = buildFromUnits({ units, base, choices });
    expect(set.riskGroups[0]).not.toBe(base.riskGroups[0]);
  });
});
