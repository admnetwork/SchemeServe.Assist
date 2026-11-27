import { describe, expect, it } from "vitest";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { checkBundle } from "./check";
import { buildQuestionSetBundle, questionSetRecords, type QuestionSetBundleInput } from "./question-set";
import { MANIFEST_FILE, type BatchFile, type BundleRecord, type SourceIdSlot } from "./types";

// Export of a whole question set. Plan: docs/specs/doing/slice-7-scheme-export-import-plan.md, Task 2.
// The sets are synthetic. They start from test/fixtures/question-sets/valid.json. No value comes from inputs/.

type Json = Record<string, unknown>;

function rawSet(): Json {
  return JSON.parse(validRaw) as Json;
}

function pages(set: Json): Json[] {
  return set.questionPages as Json[];
}

function questions(page: Json): Json[] {
  return page.questions as Json[];
}

function riskGroups(set: Json): Json[] {
  return set.riskGroups as Json[];
}

function input(set: Json = rawSet(), fields: Partial<QuestionSetBundleInput> = {}): QuestionSetBundleInput {
  return {
    bundleId: "b-qs-1",
    source: {
      environment: "live",
      schemeId: 101,
      schemeName: "Synth Shop",
      questionSetVersion: "published",
      readAt: "2026-11-27T10:00:00.000Z",
    },
    scheme: {
      primaryCategory: { sourceId: 4, name: "" },
      insurers: [
        {
          sourceId: 5,
          name: "Synth Insurer",
          prefix: "SYN",
          policyRefPrefix: "SYNP",
          fullname: "Synth Insurer Limited",
          regulator: null,
          tradeDeclaration: null,
        },
      ],
    },
    set,
    ...fields,
  };
}

function recordsOf(set: Json): BundleRecord[] {
  const result = questionSetRecords(set);
  return result.records;
}

function slotsOf(set: Json, unit: string | number): SourceIdSlot[] {
  const record = recordsOf(set).find((item) => item.unit.sourceId === unit);
  if (!record) throw new Error(`no record for ${String(unit)}`);
  return record.sourceIds;
}

function bodyOf(set: Json, unit: string | number): Json {
  const record = recordsOf(set).find((item) => item.unit.sourceId === unit);
  if (!record) throw new Error(`no record for ${String(unit)}`);
  return record.body as Json;
}

const decoder = new TextDecoder();

async function built(set: Json = rawSet()) {
  const result = await buildQuestionSetBundle(input(set));
  if (!result.ok) throw new Error(`expected a bundle, got ${JSON.stringify(result)}`);
  return result;
}

// The keys of every object in the value, at any depth.
function keysOf(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(keysOf);
  if (value !== null && typeof value === "object") return Object.entries(value).flatMap(([key, inner]) => [key, ...keysOf(inner)]);
  return [];
}

describe("questionSetRecords", () => {
  it("gives one question-set unit for the scheme and one page unit for each page, in order", () => {
    expect(recordsOf(rawSet()).map((record) => record.unit)).toEqual([
      { kind: "question-set", sourceId: 101 },
      { kind: "page", sourceId: "Page1" },
      { kind: "page", sourceId: "PageCalculation" },
      { kind: "page", sourceId: "PageUnderwriting" },
    ]);
  });

  // Core sets schemeId, questionSetId, and masterAccountId on the read (QSA/BLL/QuestionSetSerializerService.cs:128-130).
  // They are on QuestionSet only, not on the save body QuestionSetInput (QSA/Models/QuestionSets/QuestionSet.cs:12-18,
  // QSA/Models/QuestionSets/QuestionSetInput.cs:8-23). Core sets the risk-group id from the scheme's risk group record
  // with the same name (QuestionSetSerializerService.cs:146-178), and the save writes it into the file (:1331-1334).
  it("keeps the set less the fields that Core sets", () => {
    const set = rawSet();
    const body = bodyOf(set, 101);
    expect(Object.keys(body).sort()).toEqual(["pageTriggers", "riskGroups"]);
    expect(body.pageTriggers).toEqual(set.pageTriggers);
    expect(riskGroups(body).map((group) => group.id)).toEqual([undefined, undefined]);
    expect(riskGroups(body).map((group) => group.name)).toEqual(["Main", "Contents"]);
    expect(bodyOf(set, "Page1")).toEqual(pages(set)[0]);
  });

  it("keeps the ids that Core sets in slots, apart from the body", () => {
    expect(slotsOf(rawSet(), 101)).toEqual([
      { path: "schemeId", idKind: "scheme", sourceId: 101 },
      { path: "questionSetId", idKind: "question-set", sourceId: 2001 },
      { path: "riskGroups.0.id", idKind: "risk-group", sourceId: 11, name: "Main" },
      { path: "riskGroups.1.id", idKind: "risk-group", sourceId: 12, name: "Contents" },
      { path: "riskGroups.1.defaultInsurer", idKind: "insurer", sourceId: 5 },
    ]);
  });

  it("keeps no account id", () => {
    const records = recordsOf(rawSet());
    expect(keysOf(records)).not.toContain("masterAccountId");
  });

  it("gives a slot for each insurer value, and none for insurer 0", () => {
    const set = rawSet();
    const modifier = (riskGroups(set)[0].modifiers as Json[])[0];
    modifier.insurerValues = [
      { insurerId: 9, value: 1.5 },
      { insurerId: 0, value: 2 },
    ];
    expect(slotsOf(set, 101)).toContainEqual({ path: "riskGroups.0.modifiers.0.insurerValues.0.insurerId", idKind: "insurer", sourceId: 9 });
    expect(slotsOf(set, 101).filter((slot) => slot.path.includes("insurerValues"))).toHaveLength(1);
  });

  it("removes the risk-group id and the question id of a question, and keeps each in a slot", () => {
    const set = rawSet();
    const question = questions(pages(set)[0])[1];
    question.riskGroupId = 12;
    question.questionId = "Q13";
    const body = bodyOf(set, "Page1");
    expect(questions(body)[1].riskGroupId).toBeUndefined();
    expect(questions(body)[1].questionId).toBeUndefined();
    expect(questions(body)[1].riskGroup).toBe("Main");
    expect(slotsOf(set, "Page1")).toEqual([
      { path: "questions.1.riskGroupId", idKind: "risk-group", sourceId: 12 },
      { path: "questions.1.questionId", idKind: "question", sourceId: "Q13" },
    ]);
  });

  // The read removes the prefix DATALOOKUP_ID_, so fileLookup holds the plain lookup id
  // (QSA/BLL/QuestionSetSerializerService.cs:694-704 for a question, :807-817 for a column).
  it("gives a lookup slot for a fileLookup that holds a lookup id, on a question and on a column", () => {
    const set = rawSet();
    const page = pages(set)[0];
    const lookup = questions(page)[0];
    lookup.controlType = "FileLookup";
    lookup.fileLookup = "321";
    const column = (questions(page)[2].columns as Json[])[0];
    column.controlType = "FileLookup";
    column.fileLookup = "44";
    expect(slotsOf(set, "Page1")).toEqual([
      { path: "questions.0.fileLookup", idKind: "lookup", sourceId: 321, match: "321", at: 0 },
      { path: "questions.2.columns.0.fileLookup", idKind: "lookup", sourceId: 44, match: "44", at: 0 },
    ]);
    expect(questions(bodyOf(set, "Page1"))[0].fileLookup).toBe("321");
  });

  it("gives no slot for a fileLookup that is not a lookup id", () => {
    const set = rawSet();
    const lookup = questions(pages(set)[0])[0];
    lookup.controlType = "FileLookup";
    lookup.fileLookup = "postcodes.csv";
    expect(slotsOf(set, "Page1")).toEqual([]);
  });

  // The template fields can hold a reference such as DOCUMENTTEMPLATE_ID_31, as in the template fields of
  // SchemeServe.QuestionSetsApi.Tests/QuestionSetTranslationTests.cs:116. The read copies them without change
  // (QSA/BLL/QuestionSetSerializerService.cs:634-635, :668-671). The form is the spec's, from the experiment.
  it("gives a template slot for each template reference, with its offset in the text", () => {
    const set = rawSet();
    const question = questions(pages(set)[0])[0];
    question.termsConditionsTemplateId = "DOCUMENTTEMPLATE_ID_31";
    question.downloadDocumentTemplateId = "77";
    question.helpText = "See DOCUMENTTEMPLATE_ID_8 and DOCUMENTTEMPLATE_ID_9.";
    expect(slotsOf(set, "Page1")).toEqual([
      { path: "questions.0.helpText", idKind: "template", sourceId: 8, match: "DOCUMENTTEMPLATE_ID_8", at: 4 },
      { path: "questions.0.helpText", idKind: "template", sourceId: 9, match: "DOCUMENTTEMPLATE_ID_9", at: 30 },
      { path: "questions.0.termsConditionsTemplateId", idKind: "template", sourceId: 31, match: "DOCUMENTTEMPLATE_ID_31", at: 0 },
      { path: "questions.0.downloadDocumentTemplateId", idKind: "template", sourceId: 77, match: "77", at: 0 },
    ]);
  });

  // Core finds DATALOOKUP_ID_ in a rule's test value and test parameter without regard to case
  // (QSA/BLL/QuestionSetSerializerService.cs:421-442).
  it("gives a lookup slot for each DATALOOKUP_ID_ reference in a rule, in any case", () => {
    const set = rawSet();
    const trigger = (set.pageTriggers as Json[])[0];
    const rule = (trigger.rules as Json[])[0];
    rule.testValue = "x datalookup_id_5";
    rule.testParameter = "DATALOOKUP_ID_12";
    expect(slotsOf(set, 101)).toContainEqual({
      path: "pageTriggers.0.rules.0.testValue",
      idKind: "lookup",
      sourceId: 5,
      match: "datalookup_id_5",
      at: 2,
    });
    expect(slotsOf(set, 101)).toContainEqual({
      path: "pageTriggers.0.rules.0.testParameter",
      idKind: "lookup",
      sourceId: 12,
      match: "DATALOOKUP_ID_12",
      at: 0,
    });
  });

  // Publish names the commission questions of a risk group RISKGROUP_ID_<id>_MinCommission and so on
  // (QSA/DAL/QuestionSetsData.cs:498-500).
  it("gives a risk-group slot for a RISKGROUP_ID_ name", () => {
    const set = rawSet();
    questions(pages(set)[0])[0].formName = "RISKGROUP_ID_12_MinCommission";
    expect(slotsOf(set, "Page1")).toEqual([
      { path: "questions.0.formName", idKind: "risk-group", sourceId: 12, match: "RISKGROUP_ID_12", at: 0 },
    ]);
  });

  it("claims no number that only looks like an id", () => {
    const set = rawSet();
    const question = questions(pages(set)[0])[0];
    question.defaultValue = "123";
    question.text = "Policy 2001 of scheme 101";
    question.helpText = "DOCUMENTTEMPLATE_ID_ has no number here";
    const rule = ((set.pageTriggers as Json[])[0].rules as Json[])[0];
    rule.testValue = "13,3";
    expect(slotsOf(set, "Page1")).toEqual([]);
    expect(slotsOf(set, 101).map((slot) => slot.path)).toEqual([
      "schemeId",
      "questionSetId",
      "riskGroups.0.id",
      "riskGroups.1.id",
      "riskGroups.1.defaultInsurer",
    ]);
  });

  it("leaves out a page with no page id, or with the id of an earlier page, and lists it as unmoved", () => {
    const set = rawSet();
    pages(set)[1].questionPageId = null;
    pages(set)[2].questionPageId = "Page1";
    const result = questionSetRecords(set);
    expect(result.records.map((record) => record.unit.sourceId)).toEqual([101, "Page1"]);
    expect(result.unmoved).toEqual([
      { kind: "page", sourceId: 1, reason: "The page has no page id, so the bundle cannot name it." },
      { kind: "page", sourceId: 2, name: "Page1", reason: "An earlier page has the same page id, so the bundle cannot name it." },
    ]);
  });
});

describe("buildQuestionSetBundle", () => {
  it("gives the manifest and one question-set batch", async () => {
    const { manifest, files } = await built();
    expect([...files.keys()]).toEqual([MANIFEST_FILE, "question-set-1.json"]);
    expect(manifest.cut).toEqual({ kinds: ["question-set"], riskGroups: [], insurers: [] });
    expect(manifest.source).toEqual(input().source);
    expect(manifest.batches).toHaveLength(1);
    expect(manifest.batches[0]).toMatchObject({ file: "question-set-1.json", kinds: ["question-set"], unitCount: 4, dependsOn: [] });
    expect(manifest.units).toHaveLength(4);
  });

  it("lists each reference, with whether the bundle holds it", async () => {
    const set = rawSet();
    const question = questions(pages(set)[0])[0];
    question.controlType = "FileLookup";
    question.fileLookup = "321";
    const { manifest } = await built(set);
    expect(manifest.references).toEqual([
      { kind: "risk-group", sourceId: 11, name: "Main", held: true },
      { kind: "risk-group", sourceId: 12, name: "Contents", held: true },
      { kind: "insurer", sourceId: 5, name: "Synth Insurer", held: true },
      { kind: "lookup", sourceId: 321, name: "", held: false },
    ]);
  });

  it("gives a bundle that passes the whole-bundle check, with every text slot at its offset", async () => {
    const set = rawSet();
    const question = questions(pages(set)[0])[0];
    question.helpText = "See DOCUMENTTEMPLATE_ID_8.";
    questions(pages(set)[0])[1].formName = "RISKGROUP_ID_12_MaxCommission";
    const { files } = await built(set);
    expect((await checkBundle(files)).problems).toEqual([]);
    const bytes = files.get("question-set-1.json");
    if (!bytes) throw new Error("expected the batch");
    const batch = JSON.parse(decoder.decode(bytes)) as BatchFile;
    expect(batch.records.flatMap((record) => record.sourceIds).filter((slot) => slot.match !== undefined)).toHaveLength(2);
  });

  it("refuses a set that does not parse", async () => {
    const set = rawSet();
    delete set.questionPages;
    expect(await buildQuestionSetBundle(input(set))).toEqual({ ok: false, reason: "set-unreadable", problems: [] });
  });

  // Core gives the risk groups only to a master user of the owning account (QuestionSetSerializerService.cs:144-153).
  // A set with no risk groups cannot save (QSA/Models/QuestionSets/QuestionSetInput.cs:22-23).
  it("refuses a set with no risk groups", async () => {
    const set = rawSet();
    set.riskGroups = [];
    expect(await buildQuestionSetBundle(input(set))).toEqual({ ok: false, reason: "no-risk-groups", problems: [] });
  });
});

describe("commission names in the question set", () => {
  // Core names the commission questions Commission_<risk group id> and CommissionFromInsurer_<risk group id>
  // (SchemeServe.QuestionSetsApi/DAL/QuestionSetsData.cs:777, :813). The reserved name TotalCommission_1 is not one.
  it("gives a risk-group slot to a commission name in text, and none to TotalCommission_1", () => {
    const set = rawSet();
    const question = questions(pages(set)[0])[0];
    question.formName = "CommissionFromInsurer_12";
    question.text = "TotalCommission_1";
    const slots = slotsOf(set, "Page1");
    expect(slots).toContainEqual({ path: "questions.0.formName", idKind: "risk-group", sourceId: 12, match: "CommissionFromInsurer_12", at: 0 });
    expect(slots.filter((slot) => slot.path === "questions.0.text")).toEqual([]);
  });

  it("gives no slot to a commission name whose number is not a risk group of the set", () => {
    const set = rawSet();
    questions(pages(set)[0])[0].formName = "Commission_99";
    expect(slotsOf(set, "Page1").filter((slot) => slot.path === "questions.0.formName")).toEqual([]);
  });
});
