import { describe, expect, it } from "vitest";
import { acturisBundle } from "../../../test/acturis-bundle";
import { FIXED_PAGE_IDS, REFERENCE_SOURCE, referencePage, referenceSet, rule, withFixedPage } from "../../../test/acturis-reference";
import { ACTURIS_FIXTURES, loadActurisFixture, makeUnits, type UnitFields } from "../../../test/acturis-units";
import { deepFreeze } from "../../../test/deep-freeze";
import { column, question } from "../../../test/question-set-builder";
import { ON_LOOKUPS } from "../../../test/lookup-choices";
import { checkBundle } from "../bundle/check";
import { questionSetRecords } from "../bundle/question-set";
import { ALL_CHECKS, runChecks } from "../checks/run-checks";
import { buildNameIndex } from "../question-set/names";
import type { QuestionSet } from "../question-set/types";
import { buildFromUnits } from "./acturis-build";
import { NO_CHOICES, type BuildChoices } from "./choices";
import { CONVENTIONS } from "./conventions";
import { coverageOf } from "./coverage";
import { FIXED_PAGE_TITLES, addFixedPages, buildWithFixedPages, selectFixedPages } from "./fixed-pages";

const TRADE: UnitFields = { question: "Trade" };

function build(rows: UnitFields[], set: QuestionSet = referenceSet(), choices: BuildChoices = ON_LOOKUPS) {
  const units = makeUnits(...rows);
  return { ...buildWithFixedPages({ units, reference: { source: REFERENCE_SOURCE, set }, choices }), units };
}

const kinds = (problems: readonly { kind: string }[]) => problems.map((problem) => problem.kind);

describe("fixed-page-list", () => {
  it("has the pages of the convention, in the same order", () => {
    const text = CONVENTIONS.find((item) => item.id === "fixed-page-list")?.rule ?? "";
    const places = FIXED_PAGE_TITLES.map((title) => text.indexOf(title));
    expect(places.every((place) => place >= 0)).toBe(true);
    expect([...places].sort((a, b) => a - b)).toEqual(places);
  });

  it("selects only the fixed pages, in the order of the list, with their triggers and all the risk groups", () => {
    const reference = referenceSet();
    const { base, problems } = selectFixedPages(reference);
    expect(problems).toEqual([]);
    expect(base.questionPages.map((page) => page.pageTitle)).toEqual([...FIXED_PAGE_TITLES]);
    expect(base.questionPages.map((page) => page.questionPageId)).toEqual(FIXED_PAGE_IDS);
    expect(base.pageTriggers).toEqual(reference.pageTriggers);
    expect(base.riskGroups).toEqual(reference.riskGroups);
  });

  it("leaves out the trigger of a page that it does not copy", () => {
    const reference = referenceSet();
    reference.pageTriggers.push({ action: "Show", pageName: "Page12", rules: [rule("SynthPartners")] });
    expect(selectFixedPages(reference).base.pageTriggers).toHaveLength(6);
  });

  it("reports a fixed page that the reference set does not have", () => {
    const reference = referenceSet();
    reference.questionPages = reference.questionPages.filter((page) => page.pageTitle !== "Excess");
    const { base, problems } = selectFixedPages(reference);
    expect(base.questionPages).toHaveLength(7);
    expect(problems).toMatchObject([{ kind: "page-missing", title: "Excess" }]);
  });

  it("copies no page when two pages have the title, and reports it", () => {
    const reference = referenceSet();
    reference.questionPages.push(referencePage("Excess", "Page40", [question("SynthOtherExcess")]));
    const { base, problems } = selectFixedPages(reference);
    expect(base.questionPages.map((page) => page.pageTitle)).not.toContain("Excess");
    expect(problems).toMatchObject([{ kind: "page-repeated", title: "Excess" }]);
  });
});

describe("fixed-pages-copied", () => {
  it("puts the fixed pages after the built pages, and names the reference as the source of each one", () => {
    const { set, fixedPages } = build([TRADE, { part: ["Money"], question: "Limit" }]);
    expect(set.questionPages.map((page) => page.pageTitle)).toEqual(["Client Details", "Money", ...FIXED_PAGE_TITLES]);
    expect(fixedPages.pages.map((page) => [page.pageId, page.title, page.questions])).toEqual(FIXED_PAGE_IDS.map((id, index) => [id, FIXED_PAGE_TITLES[index], [1, 1, 1, 1, 1, 1, 9, 0][index]]));
    for (const page of fixedPages.pages) expect(page.source).toEqual(REFERENCE_SOURCE);
  });

  it("keeps the slots of each copied page and of the risk groups", () => {
    const reference = referenceSet();
    const { set } = build([TRADE], reference);
    const unit = (from: QuestionSet, id: string) => questionSetRecords(from as never).records.find((record) => record.unit.kind === "page" && record.unit.sourceId === id);
    for (const id of FIXED_PAGE_IDS) {
      expect(unit(reference, id)).toBeDefined();
      expect(unit(set, id)).toEqual(unit(reference, id));
    }
    expect(set.riskGroups).toEqual(reference.riskGroups);
    expect(set.riskGroups.map((group) => group.id)).toEqual([11, 12]);
  });

  it("gives no built page the id of a copied page, and counts the copied pages in the size", () => {
    const { set, size } = build([TRADE, { part: ["Money"], question: "Limit" }]);
    expect(set.questionPages.map((page) => page.questionPageId)).toEqual(["Page1", "Page3", ...FIXED_PAGE_IDS]);
    expect(size).toMatchObject({ pages: 10, questions: 17 });
    expect(size.bytes).toBe(Buffer.byteLength(JSON.stringify(set)));
  });

  it("does not change its input, and shares no object with it", () => {
    const reference = deepFreeze(referenceSet());
    const { set } = build([TRADE], reference);
    const copied = set.questionPages.find((page) => page.questionPageId === "Page17");
    expect(copied?.questions[0]).not.toBe(reference.questionPages.find((page) => page.questionPageId === "Page17")?.questions[0]);
  });
});

describe("the two steps of the build", () => {
  it("does not change the fixed pages that it adds, and shares no object with them", () => {
    const fixed = deepFreeze(selectFixedPages(deepFreeze(referenceSet())));
    const built = buildFromUnits({ units: makeUnits(TRADE), base: fixed.base, choices: NO_CHOICES });
    const { set } = addFixedPages(built, fixed, REFERENCE_SOURCE);
    expect(set.questionPages[1]).toEqual(fixed.base.questionPages[0]);
    expect(set.questionPages[1]).not.toBe(fixed.base.questionPages[0]);
    expect(fixed.base.pageTriggers).toEqual(referenceSet().pageTriggers);
  });
});

describe("fixed-pages-hidden", () => {
  it('points each copied page trigger at a built question of "Client Details"', () => {
    const { set, fixedPages } = build([{ question: "Address", type: "Address" }, TRADE, { part: ["Money"], question: "Limit" }]);
    expect(set.pageTriggers.map((trigger) => [trigger.pageName, trigger.action, trigger.rules.map((item) => [item.testQuestionName, item.testValue])])).toEqual(
      FIXED_PAGE_IDS.slice(0, 6).map((id) => [id, "Show", [["SynthProductTrade", "NEVERSHOW"]]]),
    );
    expect(fixedPages.pages[0].triggerTests).toEqual([{ from: "SynthPartners", to: "SynthProductTrade" }]);
    expect(fixedPages.problems).toEqual([]);
  });

  it("uses another question when the person leaves out the first one", () => {
    const { set } = build([TRADE, { question: "Status" }], referenceSet(), { groups: {}, questions: { "risk-capture:2": { kind: "leave-out", reason: "Not used." } } });
    expect(set.pageTriggers[0].rules[0].testQuestionName).toBe("SynthProductStatus");
  });

  it.each(["showOnFirstPremiumQuote", "showOnMtaQuote", "showOnRenewalQuote"] as const)("does not use a question with %s off", (flag) => {
    const fixed = selectFixedPages(referenceSet());
    const built = buildFromUnits({ units: makeUnits(TRADE, { question: "Status" }), base: fixed.base, choices: NO_CHOICES });
    built.set.questionPages[0].questions[0][flag] = false;
    expect(addFixedPages(built, fixed, REFERENCE_SOURCE).set.pageTriggers[0].rules[0].testQuestionName).toBe("SynthProductStatus");
  });

  it("uses a DropDown when the page has no Text", () => {
    const { set, fixedPages } = build([{ question: "Kind", type: "Drop Down", answers: ["Shop", "Office"] }], referenceSet(), { groups: { "short-drop-down": "drop-down" }, questions: {} });
    expect(set.pageTriggers[0].rules[0].testQuestionName).toBe("SynthProductKind");
    expect(fixedPages.problems).toEqual([]);
  });

  it('reports that no question of "Client Details" can take the triggers, and keeps the triggers', () => {
    const { set, fixedPages } = build([{ part: ["Money"], question: "Limit" }]);
    expect(kinds(fixedPages.problems)).toEqual(["no-trigger-question"]);
    expect(set.pageTriggers).toEqual(referenceSet().pageTriggers);
    expect(fixedPages.pages[0].triggerTests).toEqual([]);
  });

  it.each([
    ["has another test value", { rules: [rule("SynthPartners", { testValue: "Yes" })] }],
    ["hides the page", { action: "Hide" as const }],
    ["is not an equal test", { rules: [rule("SynthPartners", { testType: "NOT_EQUAL" })] }],
    ["compares with another question", { rules: [rule("SynthPartners", { testValueType: "Field" })] }],
  ])("reports a copied page that can show, when its trigger %s", (_, change) => {
    const reference = referenceSet();
    reference.pageTriggers[0] = { ...reference.pageTriggers[0], ...change };
    expect(build([TRADE], reference).fixedPages.problems).toMatchObject([{ kind: "page-can-show", title: "Underwriting" }]);
  });

  // Core keeps a page hidden after one trigger hides it, in each order of the triggers.
  it.each([["first", 0], ["last", 6]])("accepts a page with one trigger that never shows it, %s, and one other trigger", (_, at) => {
    const reference = referenceSet();
    reference.pageTriggers.splice(at, 0, { action: "Show", pageName: "Page17", rules: [rule("SynthPartners", { testValue: "Yes" })] });
    expect(build([TRADE], reference).fixedPages.problems).toEqual([]);
  });

  const YES = { testValue: "Yes" };
  const withTrigger = (name: string, fields: Partial<Parameters<typeof rule>[1]> = YES) => {
    const reference = referenceSet();
    reference.pageTriggers[0] = { ...reference.pageTriggers[0], rules: [rule(name, fields)] };
    return reference;
  };

  it.each([["a built question", "SynthProductTrade"], ["a copied question", "SynthPolicyExcess"]])("keeps the test question of a real condition on %s", (_, name) => {
    const { set, fixedPages } = build([TRADE], withTrigger(name));
    expect(set.pageTriggers[0].rules[0]).toEqual(rule(name, YES));
    expect(set.pageTriggers[1].rules[0].testQuestionName).toBe("SynthProductTrade");
    expect(fixedPages.dangling).toEqual([]);
    expect(fixedPages.pages[0].triggerTests).toEqual([]);
  });

  it("changes no real condition that loses its question, and lists the page and the question", () => {
    const { set, fixedPages } = build([TRADE], withTrigger("SynthPartners"));
    expect(set.pageTriggers[0].rules[0]).toEqual(rule("SynthPartners", YES));
    expect(fixedPages.dangling).toEqual([{ pageId: "Page17", pageTitle: "Underwriting", place: "page-trigger-test", name: "SynthPartners", question: null, inReference: true }]);
  });

  it("lists a real condition whose question the reference scheme does not have, as not there", () => {
    expect(build([TRADE], withTrigger("SynthNowhere")).fixedPages.dangling).toMatchObject([{ name: "SynthNowhere", inReference: false }]);
  });

  it("points each test of a trigger that never shows its page at the built question", () => {
    const reference = referenceSet();
    reference.pageTriggers[0] = { ...reference.pageTriggers[0], rules: [rule("SynthPartners"), rule("SynthCompanyName", YES)] };
    const { set, fixedPages } = build([TRADE], reference);
    expect(set.pageTriggers[0].rules.map((item) => item.testQuestionName)).toEqual(["SynthProductTrade", "SynthProductTrade"]);
    expect(fixedPages.dangling).toEqual([]);
  });

  it("reports a copied page that has no trigger and is on", () => {
    const reference = referenceSet();
    reference.pageTriggers = reference.pageTriggers.slice(1);
    expect(build([TRADE], reference).fixedPages.problems).toMatchObject([{ kind: "page-can-show", title: "Underwriting" }]);
  });
});

describe("the names of the copied pages", () => {
  it("numbers a built name only when a fixed page has the name", () => {
    const reference = withFixedPage("Excess", (page) => ({ ...page, questions: [question("MoneyExcess")] }));
    reference.questionPages[0].questions.push(question("GlassExcess"));
    const { items, records } = build([TRADE, { part: ["Money"], question: "Excess" }, { part: ["Glass"], question: "Excess" }], reference);
    expect(items.map((item) => item.formName)).toEqual(["SynthProductTrade", "MoneyExcess2", "GlassExcess"]);
    expect(records.map((record) => record.state)).toEqual(["built", "built", "built"]);
  });

  // The build blocks each name of the base set. This test gives the build another base, so that the check itself runs.
  it("fails each unit whose name clashes with a copied name, without case", () => {
    const units = makeUnits(TRADE, { part: ["Money"], question: "Excess" }, { part: ["Premises"], question: "Use", max: 3 }, { part: ["Premises"], question: "Name", max: 3 }, { part: ["Glass"], question: "Address", type: "Address" });
    const built = buildFromUnits({ units, base: { ...referenceSet(), questionPages: [] }, choices: NO_CHOICES });
    // The column "PremisesUse" of the MultiPage "Premises" has the whole name "Premises_PremisesUse".
    const reference = withFixedPage("Excess", (page) => ({ ...page, questions: [question("MONEYExcess"), question("Premises_PremisesUse"), question("GlassAddress_Postcode")] }));
    const { records } = addFixedPages(built, selectFixedPages(reference), REFERENCE_SOURCE);
    expect(records.map((record) => record.state)).toEqual(["built", "failed", "failed", "built", "failed"]);
    expect(records[1].reason).toContain("MoneyExcess");
    expect(coverageOf(units.map((unit) => unit.id), records).blocked).toBe(true);
  });

  it.each(["RowCount", "DeletedRowCount"])("fails each unit of a MultiPage when a copied question has the name of its %s", (suffix) => {
    const reference = withFixedPage("Excess", (page) => ({ ...page, questions: [question(`Premises_${suffix}`, "Number")] }));
    const rows = [TRADE, { part: ["Premises"], question: "Use", max: 3 }, { part: ["Premises"], question: "Name", max: 3 }];
    // The build takes another name, so nothing clashes. A build with another base does not know the name.
    const own = build(rows, reference);
    expect([own.parts[0].systemId.value, own.records.map((record) => record.state)]).toEqual(["Premises2", ["built", "built", "built"]]);
    const other = buildFromUnits({ units: makeUnits(...rows), base: { ...referenceSet(), questionPages: [] }, choices: NO_CHOICES });
    const { records } = addFixedPages(other, selectFixedPages(reference), REFERENCE_SOURCE);
    expect(records.map((record) => record.state)).toEqual(["built", "failed", "failed"]);
  });
});

describe("a long list with the fixed pages", () => {
  const KIND: UnitFields = { question: "Kind", type: "Power List", answers: ["Baker", "Butcher"] };
  // A copied page with a drop-down on a lookup of the reference scheme. Its name is the name that the build gives KIND.
  const reference = () => withFixedPage("Excess", (page) => ({ ...page, questions: [{ ...question("SYNTHProductKind", "FileLookup"), fileLookup: "12758" }] }));
  const onLookup = (set: QuestionSet) => set.questionPages.flatMap((page) => page.questions).filter((item) => item.controlType === "FileLookup").map((item) => [item.formName, item.fileLookup]);

  it("keeps the lookup and its answer rows, and numbers the built name that a copied page has", () => {
    const { set, lookups, answers, records } = build([TRADE, KIND], reference());
    expect(lookups.map((lookup) => [lookup.name, lookup.unitIds])).toEqual([["Synth Product - Kind", ["risk-capture:3"]]]);
    expect(answers.map((answer) => answer.state)).toEqual(["built", "built"]);
    expect(records.map((record) => record.state)).toEqual(["built", "built"]);
    // The copied question keeps the lookup of the reference scheme.
    expect(onLookup(set)).toEqual([["SynthProductKind2", String(lookups[0].sourceId)], ["SYNTHProductKind", "12758"]]);
  });

  it("does not point a page trigger at the drop-down on the lookup", () => {
    const { set } = build([KIND, TRADE], reference());
    expect(set.pageTriggers.flatMap((trigger) => trigger.rules.map((item) => item.testQuestionName))).toEqual(Array(6).fill("SynthProductTrade"));
  });
});

describe("a built page with the title of a fixed page", () => {
  it("keeps both titles, and reports the pair", () => {
    const { set, fixedPages } = build([TRADE, { part: ["excess"], question: "Limit" }]);
    expect(set.questionPages.filter((page) => page.pageTitle?.toLowerCase() === "excess").map((page) => page.pageTitle)).toEqual(["excess", "Excess"]);
    expect(fixedPages.sameTitles).toEqual([{ title: "excess", builtPageId: "Page3", fixedPageId: "Page18" }]);
  });

  it("reports no pair for a section with no page", () => {
    const { fixedPages } = build([TRADE, { part: ["Excess"], question: "", type: null }]);
    expect(fixedPages.sameTitles).toEqual([]);
  });
});

describe("references to questions that the build does not copy", () => {
  it("gives none for a reference set with none", () => {
    expect(selectFixedPages(referenceSet()).dangling).toEqual([]);
  });

  it("finds each one, and changes no value", () => {
    const reference = withFixedPage("Calculations", (page) => ({
      ...page,
      questions: [
        ...page.questions,
        { ...question("SynthShare", "Percentage"), percentageOf: "SynthPartners" },
        { ...question("SynthDefault"), defaultValue: "[SynthCompanyName]" },
        { ...question("SynthInside"), percentageOf: "SynthPremium", infoText: "[SynthPremium] and [NotAName]" },
        { ...question("SynthTable", "TableControl", [{ ...column("Cost"), infoText: "See [SynthPremises_RowExcess]." }]), charges: referenceSet().questionPages[1].questions[0].charges },
      ],
      questionTriggers: [{ action: "Show", targetQuestion: "SynthPartners", rules: [rule("SynthPremises_PremisesUse", { testValueType: "Field", testValue: "SynthCompanyName" })] }],
      validators: [{ rules: [rule("SynthGone", { actionType: "Validation" })] }],
    }));
    const { base, dangling } = selectFixedPages(reference);
    const on = { pageId: "Page2", pageTitle: "Calculations" };
    expect(dangling).toEqual([
      { ...on, place: "trigger-target", name: "SynthPartners", question: null, inReference: true },
      { ...on, place: "trigger-test", name: "SynthPremises_PremisesUse", question: null, inReference: true },
      { ...on, place: "field-value", name: "SynthCompanyName", question: null, inReference: true },
      { ...on, place: "validator-test", name: "SynthGone", question: null, inReference: false },
      { ...on, place: "percentage-of", name: "SynthPartners", question: "SynthShare", inReference: true },
      { ...on, place: "text", name: "[SynthCompanyName]", question: "SynthDefault", field: "defaultValue", inReference: true },
      { ...on, place: "text", name: "[SynthPremises_RowExcess]", question: "SynthTable", field: "columns.0.infoText", inReference: true },
    ]);
    expect(base.questionPages[5]).toEqual(reference.questionPages.find((page) => page.questionPageId === "Page2"));
  });

  describe("a column with the own form name of a question that the build does not copy", () => {
    const table = question("SynthTable", "TableControl", [column("SynthPartners")]);
    const refer = {
      questionTriggers: [{ action: "Show" as const, targetQuestion: "SynthPartners", rules: [rule("SynthPartners")] }],
      validators: [{ rules: [rule("SynthPartners", { actionType: "Validation" as const })] }],
    };
    const share = { ...question("SynthShare", "Percentage"), percentageOf: "SynthPartners", infoText: "[SynthPartners]" };
    const placesOf = (reference: QuestionSet) => selectFixedPages(reference).dangling.map((item) => item.place);

    it("hides no reference on another page", () => {
      const reference = withFixedPage("Calculations", (page) => ({ ...page, ...refer, questions: [share] }));
      reference.questionPages.find((page) => page.pageTitle === "Excess")?.questions.push(table);
      expect(placesOf(reference)).toEqual(["trigger-target", "trigger-test", "validator-test", "percentage-of", "text"]);
    });

    it("is the target of a trigger and of a validator on its own page only", () => {
      expect(placesOf(withFixedPage("Calculations", (page) => ({ ...page, ...refer, questions: [table, share] })))).toEqual(["trigger-test", "percentage-of", "text"]);
    });
  });

  it("accepts a trigger that tests a copied column by its own form name, when no question has that name", () => {
    const reference = withFixedPage("Calculations", (page) => ({ ...page, questionTriggers: [{ action: "Show", targetQuestion: "SynthPremium", rules: [rule("SynthCost")] }] }));
    reference.questionPages.find((page) => page.pageTitle === "Excess")?.questions.push(question("SynthTable", "TableControl", [column("SynthCost")]));
    expect(selectFixedPages(reference).dangling).toEqual([]);
  });

  it("finds a token that entities write in a text that Core decodes, and in no other text", () => {
    const written = "&#91;SynthPartners&#93;";
    const reference = withFixedPage("Calculations", (page) => ({
      ...page,
      questions: [{ ...question("SynthInside"), text: written, helpText: written }, question("SynthTable", "TableControl", [{ ...column("Cost"), infoText: written }])],
    }));
    expect(selectFixedPages(reference).dangling.map((item) => [item.question, item.field, item.name])).toEqual([
      ["SynthInside", "text", "[SynthPartners]"],
      ["SynthTable", "columns.0.infoText", "[SynthPartners]"],
    ]);
  });

  it("does not read a token that HTML splits", () => {
    const reference = withFixedPage("Calculations", (page) => ({ ...page, questions: [{ ...question("SynthInside"), text: "[<b>SynthPartners</b>]" }] }));
    expect(selectFixedPages(reference).dangling).toEqual([]);
  });

  it("finds the compared question of a page trigger, and not its test question", () => {
    const reference = referenceSet();
    reference.pageTriggers[2].rules.push(rule("SynthPartners", { testValueType: "Field", testValue: "SynthCompanyName" }));
    expect(selectFixedPages(reference).dangling).toEqual([{ pageId: "Page18", pageTitle: "Excess", place: "field-value", name: "SynthCompanyName", question: null, inReference: true }]);
  });
});

describe("product-columns-not-copied", () => {
  it("lists the product columns and the charges of the premises MultiPage", () => {
    const { notCopied, problems } = selectFixedPages(referenceSet());
    expect(problems).toEqual([]);
    expect(notCopied.premises.map(({ multiPage, pageId, columns, charges, otherColumns }) => ({ multiPage, pageId, columns: columns.map((item) => item.formName), charges: charges.map((item) => [item.formName, item.riskGroup]), otherColumns }))).toEqual([
      {
        multiPage: "SynthPremises",
        pageId: "Page12",
        columns: ["ExcessTitle", "RowExcess", "SumsTitle", "RowRequestedSum", "WorkTitle", "RowReferral", "RowNote"],
        charges: [["RowCharge", "Contents"]],
        otherColumns: 3,
      },
    ]);
  });

  it("lists each page that the build does not copy", () => {
    expect(selectFixedPages(referenceSet()).notCopied.pages).toEqual([
      { pageId: "Page1", title: "Client Details", questions: 2 },
      { pageId: "Page12", title: "Buildings", questions: 1 },
      { pageId: "Page13", title: "People", questions: 1 },
    ]);
  });

  it("reports a reference set with no premises MultiPage", () => {
    const reference = referenceSet();
    reference.questionPages = reference.questionPages.filter((page) => page.questionPageId !== "Page12");
    expect(selectFixedPages(reference).problems).toMatchObject([{ kind: "no-premises" }]);
  });
});

describe.each(Object.values(ACTURIS_FIXTURES))("the build of %s with a synthetic reference set", (file) => {
  const { units } = loadActurisFixture(file);
  const result = buildWithFixedPages({ units, reference: { source: REFERENCE_SOURCE, set: referenceSet() }, choices: ON_LOOKUPS });

  it("passes each fail check, with no problem", () => {
    const { set, fixedPages, problems } = result;
    const findings = runChecks(
      { set, nameIndex: buildNameIndex(set), version: "saved", savedNames: new Set(), riskGroupsRead: true },
      ALL_CHECKS.filter((check) => check.level === "fail"),
    ).filter((check) => check.state !== "passed");
    expect(findings).toEqual([]);
    expect(problems).toEqual([]);
    expect(fixedPages.problems).toEqual([]);
    expect(fixedPages.dangling).toEqual([]);
    expect(result.records.filter((record) => record.state === "failed")).toEqual([]);
  });

  it("ends with the fixed pages, with unique page ids and names", () => {
    const { set } = result;
    expect(set.questionPages.slice(-8).map((page) => page.pageTitle)).toEqual([...FIXED_PAGE_TITLES]);
    const ids = set.questionPages.map((page) => page.questionPageId);
    expect(new Set(ids).size).toBe(ids.length);
    const names = buildNameIndex(set).entries.map((entry) => entry.name.toLowerCase());
    expect(new Set(names).size).toBe(names.length);
  });

  it("makes a bundle with the lookups and the copied pages that passes the whole check", async () => {
    const { files, records } = await acturisBundle(result);
    expect((await checkBundle(files)).problems).toEqual([]);
    const slots = records.filter(({ unit }) => unit.kind === "page").flatMap(({ sourceIds }) => sourceIds.filter((slot) => slot.idKind === "lookup"));
    expect(new Set(slots.map((slot) => slot.sourceId))).toEqual(new Set(result.lookups.map((lookup) => lookup.sourceId)));
    expect(result.lookups).toHaveLength(3);
  });

  it("holds no trigger from FOLLOWS", () => {
    const { set, triggers } = result;
    expect(triggers.length).toBeGreaterThan(0);
    expect(set.questionPages.flatMap((page) => page.questionTriggers)).toEqual([]);
    expect(set.pageTriggers.map((trigger) => trigger.pageName)).toEqual(FIXED_PAGE_IDS.slice(0, 6));
    const first = set.questionPages[0];
    expect(first.pageTitle).toBe("Client Details");
    const names = first.questions.filter((item) => item.controlType === "Text").map((item) => item.formName);
    for (const trigger of set.pageTriggers) expect(trigger.rules.map((item) => item.testQuestionName)).toEqual([names[0]]);
  });
});
