import { describe, expect, it } from "vitest";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { checkBundle } from "./check";
import { isMainPage, riskGroupChoices } from "./cut";
import { buildQuestionSetBundle, QUESTION_SET_BATCH, type QuestionSetBundleInput } from "./question-set";
import type { BatchFile, BundleRecord } from "./types";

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

function records(files: ReadonlyMap<string, Uint8Array>): BundleRecord[] {
  const bytes = files.get(QUESTION_SET_BATCH);
  if (!bytes) throw new Error("expected the batch");
  return (JSON.parse(new TextDecoder().decode(bytes)) as BatchFile).records;
}

function pageIds(files: ReadonlyMap<string, Uint8Array>): unknown[] {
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
});
