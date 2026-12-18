import { describe, expect, it } from "vitest";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { checkBundle } from "./check";
import { isMainPage, ratingInCut, riskGroupChoices, type RatingCut } from "./cut";
import { buildQuestionSetBundle, QUESTION_SET_BATCH, UNMOVED_TEXT, type QuestionSetBundleInput } from "./question-set";
import type { BatchFile, BundleFiles, BundleRecord } from "./types";

// The cut of a question set by risk group. Plan: docs/specs/doing/slice-7-scheme-export-import-plan.md, Task 3.
// The sets are synthetic. They start from test/fixtures/question-sets/valid.json. No value comes from inputs/.
//
// A page has no risk-group field (QSA/Models/QuestionSets/QuestionPage.cs:8-43). A question names its risk group by
// name (Question.cs:178), and so do its charges and modifiers. Core adds the risk group "Main" to every save
// (RiskGroup.cs:28, QSA/BLL/QuestionSetSerializerService.cs:1319-1402). QSA is SchemeServe.QuestionSetsApi.
//
// The ids of the fixture expose a leak: the test value "12,13" looks like two risk-group ids and must get no slot.

type Json = Record<string, unknown>;

function question(formName: string, riskGroup?: string, extra: Json = {}): Json {
  return {
    cancellationCalculation: "ProRata",
    controlType: "Text",
    formName,
    group: "Standard",
    required: false,
    resetIfHidden: false,
    ...(riskGroup === undefined ? {} : { riskGroup }),
    showOnFirstPremiumQuote: true,
    showOnMtaQuote: true,
    showOnRenewalQuote: true,
    text: formName,
    uploadTypes: "",
    terms: [],
    charges: [],
    modifiers: [],
    columns: [],
    options: [],
    ...extra,
  };
}

function page(id: string, questions: Json[]): Json {
  return {
    questions,
    showOnFirstPremiumQuote: true,
    showOnMtaQuote: true,
    showOnRenewalQuote: true,
    pageTitle: id,
    questionPageId: id,
    stubTitle: id,
    validators: [],
    questionTriggers: [],
    isPostQuote: false,
    isCalculationPage: id === "PageCalculation",
    isUnwritingPage: id === "PageUnderwriting",
  };
}

// The pages, in order: Page1 (main questions and a Contents question), PageCalculation, PageUnderwriting (no
// questions), PageContents, PageBuildings, and PageShared (Contents and Buildings).
function cutSet(): Json {
  const set = JSON.parse(validRaw) as Json;
  const pages = set.questionPages as Json[];
  const calculation = pages[1].questions as Json[];
  calculation.push(question("BuildingsPremiumTotal", "Buildings", { controlType: "Total" }));
  // A main question that names a left-out risk group in text keeps its slot.
  (pages[0].questions as Json[]).push(question("RISKGROUP_ID_13_MinCommission", "Main", { text: "Minimum commission" }));
  // A test value that only looks like risk-group ids.
  (pages[0].questions as Json[]).push(question("Floors", undefined, { text: "Floors", defaultValue: "12,13" }));
  pages.push(
    page("PageContents", [question("ContentsSum", "Contents"), question("ContentsExcess", "Contents")]),
    page("PageBuildings", [
      question("BuildingsSum", "Buildings", {
        charges: [
          {
            coverSourceColumnName: "Value",
            rateOrFixedAmount: "Rate",
            defaultValue: 1,
            cancellationAction: "ProRata",
            riskGroup: "Buildings",
            name: "Buildings charge",
            formName: "BuildingsCharge",
          },
        ],
      }),
    ]),
    page("PageShared", [question("SharedSum", "Contents"), question("SharedExcess", "Buildings")]),
  );
  (set.riskGroups as Json[]).push({
    id: 13,
    name: "Buildings",
    position: 2,
    colour: null,
    defaultInsurer: 6,
    reportName: null,
    isAddOn: true,
    reportName_Active: false,
    reportName_AsTotal: false,
    modifiers: [],
  });
  return set;
}

function input(set: Json, riskGroups?: string[]): QuestionSetBundleInput {
  return {
    bundleId: "b-cut-1",
    source: { environment: "live", schemeId: 101, schemeName: "Synth Shop", questionSetVersion: "saved", readAt: "2026-11-27T10:00:00.000Z" },
    scheme: {
      primaryCategory: { sourceId: 4, name: "" },
      insurers: [
        { sourceId: 5, name: "Synth Insurer", prefix: "SYN", policyRefPrefix: "SYNP", fullname: "Synth Insurer Limited", regulator: null, tradeDeclaration: null },
        { sourceId: 6, name: "Other Insurer", prefix: "OTH", policyRefPrefix: "OTHP", fullname: "Other Insurer Limited", regulator: null, tradeDeclaration: null },
      ],
    },
    set,
    ...(riskGroups === undefined ? {} : { riskGroups }),
  };
}

async function cut(riskGroups?: string[], set: Json = cutSet()) {
  const result = await buildQuestionSetBundle(input(set, riskGroups));
  if (!result.ok) throw new Error(`expected a bundle, got ${JSON.stringify(result)}`);
  return result;
}

function records(files: BundleFiles): BundleRecord[] {
  const bytes = files.get(QUESTION_SET_BATCH);
  if (!bytes) throw new Error("expected the batch");
  return (JSON.parse(new TextDecoder().decode(bytes)) as BatchFile).records;
}

function pageIds(files: BundleFiles): unknown[] {
  return records(files)
    .filter((record) => record.unit.kind === "page")
    .map((record) => record.unit.sourceId);
}

describe("riskGroupChoices", () => {
  it("gives each risk group of the set apart from Main, in order", () => {
    expect(riskGroupChoices(cutSet())).toEqual([
      { sourceId: 12, name: "Contents" },
      { sourceId: 13, name: "Buildings" },
    ]);
  });
});

describe("isMainPage", () => {
  const choices = new Set(["Contents", "Buildings"]);

  it("is true for a page with a question of no risk group or of Main", () => {
    expect(isMainPage(page("P", [question("A"), question("B", "Contents")]), choices)).toBe(true);
    expect(isMainPage(page("P", [question("A", "Main"), question("B", "Contents")]), choices)).toBe(true);
  });

  it("is false for a page whose every question names a risk group other than Main", () => {
    expect(isMainPage(page("P", [question("A", "Contents"), question("B", "Buildings")]), choices)).toBe(false);
  });

  // Core names these two pages by their page id (QuestionPage.cs:42-43).
  it("is true for the calculation page and the underwriting page, whatever their questions", () => {
    expect(isMainPage(page("PageCalculation", [question("A", "Contents")]), choices)).toBe(true);
    expect(isMainPage(page("PageUnderwriting", [question("A", "Contents")]), choices)).toBe(true);
  });

  it("is true for a page with a charge or a modifier of Main", () => {
    const charge = { riskGroup: "Main", name: "Main charge", formName: "MainCharge" };
    expect(isMainPage(page("P", [question("A", "Contents", { charges: [charge] })]), choices)).toBe(true);
    expect(isMainPage(page("P", [question("A", "Contents", { modifiers: [charge] })]), choices)).toBe(true);
  });

  it("is true for a page with no questions, and for a question of a risk group that the set does not have", () => {
    expect(isMainPage(page("P", []), choices)).toBe(true);
    expect(isMainPage(page("P", [question("A", "Unknown")]), choices)).toBe(true);
  });
});

describe("a cut by risk group", () => {
  it("holds only the pages of the chosen risk groups, plus every main page", async () => {
    expect(pageIds((await cut(["Contents"])).files)).toEqual(["Page1", "PageCalculation", "PageUnderwriting", "PageContents", "PageShared"]);
    expect(pageIds((await cut(["Buildings"])).files)).toEqual(["Page1", "PageCalculation", "PageUnderwriting", "PageBuildings", "PageShared"]);
  });

  it("holds every page with no cut, or with every risk group chosen", async () => {
    const all = ["Page1", "PageCalculation", "PageUnderwriting", "PageContents", "PageBuildings", "PageShared"];
    expect(pageIds((await cut()).files)).toEqual(all);
    expect(pageIds((await cut(["Contents", "Buildings"])).files)).toEqual(all);
  });

  it("records the risk-group choice in the manifest cut", async () => {
    const { manifest } = await cut(["Contents"]);
    expect(manifest.cut).toEqual({ kinds: ["question-set"], riskGroups: [{ sourceId: 12, name: "Contents" }], insurers: [] });
    expect(manifest.units.map((unit) => unit.sourceId)).toEqual([101, "Page1", "PageCalculation", "PageUnderwriting", "PageContents", "PageShared"]);
  });

  it("holds Main and the chosen risk groups in the set, with their slots", async () => {
    const [settings] = records((await cut(["Contents"])).files);
    expect(((settings.body as Json).riskGroups as Json[]).map((group) => group.name)).toEqual(["Main", "Contents"]);
    expect(settings.sourceIds.filter((slot) => slot.idKind === "risk-group")).toEqual([
      { path: "riskGroups.0.id", idKind: "risk-group", sourceId: 11, name: "Main" },
      { path: "riskGroups.1.id", idKind: "risk-group", sourceId: 12, name: "Contents" },
    ]);
  });

  it("lists a left-out risk group that a held page refers to as not held, by its id and name", async () => {
    const { manifest } = await cut(["Contents"]);
    const riskGroups = manifest.references.filter((reference) => reference.kind === "risk-group");
    expect(riskGroups).toEqual([
      { kind: "risk-group", sourceId: 11, name: "Main", held: true },
      { kind: "risk-group", sourceId: 12, name: "Contents", held: true },
      { kind: "risk-group", sourceId: 13, name: "Buildings", held: false },
    ]);
  });

  it("keeps the slot of a main question that names a left-out risk group in text, and claims no number that only looks like an id", async () => {
    const page1 = records((await cut(["Contents"])).files).find((record) => record.unit.sourceId === "Page1");
    expect(page1?.sourceIds).toEqual([{ path: "questions.4.formName", idKind: "risk-group", sourceId: 13, match: "RISKGROUP_ID_13", at: 0 }]);
  });

  it("leaves out the insurer of a left-out risk group, and keeps no reference to it", async () => {
    const { manifest } = await cut(["Contents"]);
    expect(manifest.references.filter((reference) => reference.kind === "insurer")).toEqual([
      { kind: "insurer", sourceId: 5, name: "Synth Insurer", held: true },
    ]);
  });

  it("gives a bundle that passes the whole-bundle check", async () => {
    expect((await checkBundle((await cut(["Buildings"])).files)).problems).toEqual([]);
  });

  it("refuses a risk group that the set does not have", async () => {
    expect(await buildQuestionSetBundle(input(cutSet(), ["Garden"]))).toEqual({ ok: false, reason: "unknown-risk-group", problems: [] });
  });

  it("refuses Main as a choice, because Main always goes", async () => {
    expect(await buildQuestionSetBundle(input(cutSet(), ["Main"]))).toEqual({ ok: false, reason: "unknown-risk-group", problems: [] });
  });

  it("lists a left-out risk group that a held page names only by name, with no id slot, as not held", async () => {
    const set = cutSet();
    const page1 = (set.questionPages as Json[])[0];
    page1.questions = (page1.questions as Json[]).filter((item) => item.formName !== "RISKGROUP_ID_13_MinCommission");
    const { manifest, files } = await cut(["Contents"], set);
    expect(records(files).flatMap((record) => record.sourceIds).filter((slot) => slot.sourceId === 13)).toEqual([]);
    expect(manifest.references).toContainEqual({ kind: "risk-group", sourceId: 13, name: "Buildings", held: false });
  });
});

// Core's read removes a question trigger or a page trigger whose target is not in the set, and a validator whose rule
// tests a question that its page does not have (QSA/BLL/QuestionSetSerializerService.cs:140, :279, :289-368).
// The export removes each one that the cut makes lose its target, and lists it in `unmoved`. It never drops one silently.
describe("a trigger or a validator that the cut makes lose its target", () => {
  function setWithLinks(): Json {
    const set = cutSet();
    (set.pageTriggers as Json[]).push({
      rules: [{ testQuestionName: "ShopType", warningText: null, testValue: "Retail", testParameter: null, testParameterColumnIndex: 1, testType: "EQUAL", testValueType: "String", actionType: "DisplayTrigger" }],
      action: "Show",
      pageName: "PageBuildings",
    });
    const page1 = (set.questionPages as Json[])[0];
    (page1.questionTriggers as Json[]).push({
      rules: [{ testQuestionName: "ShopType", warningText: null, testValue: "Retail", testParameter: null, testParameterColumnIndex: 1, testType: "EQUAL", testValueType: "String", actionType: "DisplayTrigger" }],
      action: "Show",
      targetQuestion: "BuildingsSum",
    });
    (page1.validators as Json[]).push({
      rules: [{ testQuestionName: "BuildingsSum", warningText: "Enter the sum.", testValue: "", testParameter: null, testParameterColumnIndex: 1, testType: "NOT_EQUAL", testValueType: "String", actionType: "Validation" }],
    });
    return set;
  }

  it("removes a lost page trigger from the set, and lists it as unmoved", async () => {
    const { manifest, files } = await cut(["Contents"], setWithLinks());
    const settings = records(files)[0].body as Json;
    expect((settings.pageTriggers as Json[]).map((trigger) => trigger.pageName)).toEqual(["PageUnderwriting"]);
    expect(manifest.unmoved).toContainEqual({ kind: "question-set", sourceId: 101, item: "page-trigger", name: "PageBuildings", reason: UNMOVED_TEXT.lostPageTrigger });
  });

  it("removes a lost question trigger from its page, and lists it as unmoved", async () => {
    const { manifest, files } = await cut(["Contents"], setWithLinks());
    const page1 = records(files).find((record) => record.unit.sourceId === "Page1")?.body as Json;
    expect((page1.questionTriggers as Json[]).map((trigger) => trigger.targetQuestion)).toEqual(["StockItems"]);
    expect(manifest.unmoved).toContainEqual({ kind: "page", sourceId: "Page1", item: "question-trigger", name: "BuildingsSum", reason: UNMOVED_TEXT.lostQuestionTrigger });
  });

  // Core checks a validator against the questions of its own page, and a page goes whole. So a cut alone never makes a
  // validator lose its target. This validator tests a question of another page, as a set from another client can.
  it("removes a validator that tests a question its page does not hold, and lists it as unmoved", async () => {
    const { manifest, files } = await cut(["Contents"], setWithLinks());
    const page1 = records(files).find((record) => record.unit.sourceId === "Page1")?.body as Json;
    expect(page1.validators as Json[]).toHaveLength(1);
    expect(manifest.unmoved).toContainEqual({ kind: "page", sourceId: "Page1", item: "validator", name: "BuildingsSum", reason: UNMOVED_TEXT.lostValidator });
  });

  it("keeps each trigger whose target the cut holds", async () => {
    const { manifest } = await cut(["Contents", "Buildings"], setWithLinks());
    expect(manifest.unmoved.map((item) => item.item)).toEqual(["validator"]);
  });

  it("gives a bundle with a lost item that passes the whole-bundle check", async () => {
    expect((await checkBundle((await cut(["Contents"], setWithLinks())).files)).problems).toEqual([]);
  });
});

describe("a trigger whose target is on a page that the bundle leaves out", () => {
  // A page with no page id, or a later page with the id of an earlier page, does not go in the bundle
  // (questionSetRecords). So a trigger that targets a question on it loses its target, and goes in unmoved.
  function setWithLeftOutPages(): Json {
    const set = cutSet();
    const pages = set.questionPages as Json[];
    pages.push(page("", [question("NoIdSum")]), page("PageContents", [question("RepeatSum")]));
    const page1 = pages[0];
    for (const target of ["NoIdSum", "RepeatSum"]) {
      (page1.questionTriggers as Json[]).push({
        rules: [{ testQuestionName: "ShopType", warningText: null, testValue: "Retail", testParameter: null, testParameterColumnIndex: 1, testType: "EQUAL", testValueType: "String", actionType: "DisplayTrigger" }],
        action: "Show",
        targetQuestion: target,
      });
    }
    return set;
  }

  it("removes a question trigger whose target is only on a page with no page id or a repeated page id, and lists it", async () => {
    const { manifest, files } = await cut(undefined, setWithLeftOutPages());
    const page1 = records(files).find((record) => record.unit.sourceId === "Page1")?.body as Json;
    expect((page1.questionTriggers as Json[]).map((trigger) => trigger.targetQuestion)).toEqual(["StockItems"]);
    expect(manifest.unmoved).toContainEqual({ kind: "page", sourceId: "Page1", item: "question-trigger", name: "NoIdSum", reason: UNMOVED_TEXT.lostQuestionTrigger });
    expect(manifest.unmoved).toContainEqual({ kind: "page", sourceId: "Page1", item: "question-trigger", name: "RepeatSum", reason: UNMOVED_TEXT.lostQuestionTrigger });
    expect((await checkBundle(files)).problems).toEqual([]);
  });
});

// Slice 12 Task 3: the cut of the ratings. Plan: docs/specs/doing/slice-12-ratings-plan.md, Task 3. Spec:
// docs/specs/doing/slice-12-ratings.md, "Part A, Export", step 6. Risk group 0 is the main rating.
describe("ratingInCut", () => {
  const noCut: RatingCut = { leftOutRiskGroups: new Set(), mainKept: true, insurers: new Set() };

  it("keeps every rating with no cut", () => {
    for (const riskGroupId of [0, 12, 13]) expect(ratingInCut({ insurerId: 5, riskGroupId }, noCut)).toBe(true);
  });

  it("keeps the main ratings and each rating of a chosen risk group in a cut by risk group", () => {
    const cut: RatingCut = { ...noCut, leftOutRiskGroups: new Set([13]) };
    expect(ratingInCut({ insurerId: 5, riskGroupId: 0 }, cut)).toBe(true);
    expect(ratingInCut({ insurerId: 5, riskGroupId: 12 }, cut)).toBe(true);
    expect(ratingInCut({ insurerId: 5, riskGroupId: 13 }, cut)).toBe(false);
  });

  it("keeps the main ratings only when the cut keeps Main", () => {
    expect(ratingInCut({ insurerId: 5, riskGroupId: 0 }, { ...noCut, mainKept: false })).toBe(false);
    expect(ratingInCut({ insurerId: 5, riskGroupId: 12 }, { ...noCut, mainKept: false })).toBe(true);
  });

  it("keeps a rating of a risk group that the set does not have, as a cut keeps a page of such a risk group", () => {
    expect(ratingInCut({ insurerId: 5, riskGroupId: 99 }, { ...noCut, leftOutRiskGroups: new Set([13]) })).toBe(true);
  });

  it("keeps the ratings of the chosen insurers, and of any insurer, in a cut by insurer", () => {
    const cut: RatingCut = { ...noCut, insurers: new Set([6]) };
    expect(ratingInCut({ insurerId: 6, riskGroupId: 0 }, cut)).toBe(true);
    expect(ratingInCut({ insurerId: 0, riskGroupId: 0 }, cut)).toBe(true);
    expect(ratingInCut({ insurerId: 5, riskGroupId: 0 }, cut)).toBe(false);
  });

  it("applies the cut by risk group and the cut by insurer together", () => {
    const cut: RatingCut = { leftOutRiskGroups: new Set([13]), mainKept: true, insurers: new Set([6]) };
    expect(ratingInCut({ insurerId: 6, riskGroupId: 12 }, cut)).toBe(true);
    expect(ratingInCut({ insurerId: 6, riskGroupId: 13 }, cut)).toBe(false);
    expect(ratingInCut({ insurerId: 5, riskGroupId: 12 }, cut)).toBe(false);
  });
});
