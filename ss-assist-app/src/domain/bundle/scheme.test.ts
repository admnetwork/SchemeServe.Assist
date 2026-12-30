import { describe, expect, it } from "vitest";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { DEFAULT_BATCH_LIMITS } from "./batch";
import { DEFAULT_HISTORIC_CUT, HISTORIC_TEXT } from "./historic";
import { checkBundle } from "./check";
import { buildMappings, bundleRecords, type MappingTarget } from "./mapping";
import { QUESTION_SET_BATCH } from "./question-set";
import { bundleSummary, SUMMARY_TEXT } from "./summary";
import {
  buildSchemeBundle,
  ENDORSEMENTS_BATCH,
  lookupIdsOfSet,
  lookupIdsToRead,
  LOOKUP_UNMOVED_TEXT,
  type UnreadLookup,
  LOOKUPS_BATCH,
  RATING_UNMOVED_TEXT,
  REASON_TEXT,
  reasonCodeOf,
  REFERENCE_REASON,
  RULE_UNMOVED_TEXT,
  RULES_BATCH,
  type LookupRead,
  type RuleRead,
  type SchemeBundleInput,
} from "./scheme";
import { base64ToBytes, TEMPLATE_UNMOVED_TEXT, TEMPLATES_BATCH, type TemplateRead, type UnreadTemplate } from "./templates";
import { REASON_CODES, REFERENCE_KINDS, type BatchFile, type BundleRecord, type Manifest, type ReferenceKind } from "./types";

// Rules, endorsements, and lookups in the export. Plan: docs/specs/doing/slice-7-scheme-export-import-plan.md, Task 4.
// Synthetic data only. No value comes from inputs/. Each kind of id has its own range, so a leak shows:
// scheme 101, insurers 5 and 6, rules 4001+, endorsements 2201+, lookups 3301+, templates 8401+, risk groups 11-12.

type Json = Record<string, unknown>;

function rawSet(): Json {
  const set = JSON.parse(validRaw) as Json;
  // A question that takes its options from lookup 3301, and a template field of template 8401.
  const question = ((set.questionPages as Json[])[0].questions as Json[])[0];
  question.fileLookup = "3301";
  set.privacyDocumentTemplateId = "8401";
  return set;
}

function rule(ruleId: number, insurerId: number, fields: Json = {}): Json {
  return {
    schemeId: 101,
    insurerId,
    enabled: true,
    priority: ruleId,
    caseRecordType: "All",
    caseRecordStatus: "Quotation",
    ruleId,
    masterAccountId: 7,
    conditions: [
      {
        conditionTypeId: 4,
        operator: "Equal_To",
        testValue: "Retail",
        conditionId: ruleId + 1000,
        conditionTypeName: "Get Answer",
        parameters: [{ name: "QuestionName", value: "ShopType", parameterValueId: ruleId + 2000 }],
      },
    ],
    actions: [],
    ...fields,
  };
}

function includeEndorsement(actionId: number, identifier: string): Json {
  return {
    actionTypeId: 3,
    actionId,
    actionTypeName: "Include Endorsement",
    parameters: [{ name: "EndorsementValue", value: identifier, parameterValueId: actionId + 1 }],
  };
}

function inFile(conditionId: number, lookupId: number, deleted = false): Json {
  return {
    conditionTypeId: 4,
    operator: "In_File",
    testValue: String(lookupId),
    conditionId,
    conditionTypeName: "Get Answer",
    parameters: [{ name: "QuestionName", value: "Postcode", parameterValueId: conditionId + 1 }],
    ...(deleted ? { deletedById: 9, deletedDate: "2026-02-01T00:00:00" } : {}),
  };
}

// Rule 4001: insurer 5, includes END5, tests lookup 3302. Rule 4002: any insurer, includes END6 (an endorsement of
// insurer 6), and has a deleted condition on lookup 3399. Rule 4003: insurer 6. Rule 4004: insurer 5, not found.
// Rule 4005: insurer 0, with a document action on "Schedule".
function rules(): RuleRead[] {
  return [
    {
      ruleId: 4001,
      insurerId: 5,
      raw: rule(4001, 5, { conditions: [inFile(5001, 3302)], actions: [includeEndorsement(6001, "END5"), includeEndorsement(6007, "OTHER6")] }),
    },
    { ruleId: 4002, insurerId: 0, raw: rule(4002, 0, { conditions: [inFile(5002, 3399, true)], actions: [includeEndorsement(6002, "END6")] }) },
    { ruleId: 4003, insurerId: 6, raw: rule(4003, 6) },
    { ruleId: 4004, insurerId: 5, raw: undefined },
    {
      ruleId: 4005,
      insurerId: 0,
      raw: rule(4005, 0, {
        actions: [
          {
            actionTypeId: 23,
            actionId: 6005,
            actionTypeName: "Generate Document",
            parameters: [{ name: "DocumentName", value: "Schedule", parameterValueId: 7005 }],
          },
          includeEndorsement(6006, "MISSING"),
        ],
      }),
    },
    // An In_File test value that is not a lookup id: the rule cannot move.
    { ruleId: 4006, insurerId: 0, raw: rule(4006, 0, { conditions: [{ ...inFile(5006, 3301), testValue: "3301 " }] }) },
  ];
}

function endorsement(endorsementLibId: number, insurerId: number, identifier: string): Json {
  return {
    schemeId: 101,
    insurerId,
    title: `Title ${identifier}`,
    body: `Body ${identifier}`,
    type: "Conditions",
    identifier,
    endorsementLibId,
    orderByField: 0,
    masterAccountId: 7,
    createdById: 1,
    createdDate: "2026-01-01T00:00:00",
  };
}

function lookup(dataLookupId: number, displayName: string): LookupRead {
  return {
    dataLookupId,
    displayName,
    organiseDirectory: null,
    columns: [{ position: 0, name: "Code", dataType: "NVarChar" }],
    rows: [{ rowNumber: 1, items: ["A1"] }],
  };
}

function input(fields: Partial<SchemeBundleInput> = {}): SchemeBundleInput {
  return {
    bundleId: "b-scheme-1",
    source: { environment: "live", schemeId: 101, schemeName: "Synth Shop", questionSetVersion: "published", readAt: "2026-11-27T10:00:00.000Z" },
    scheme: {
      primaryCategory: { sourceId: 4, name: "" },
      insurers: [
        { sourceId: 5, name: "Synth Insurer", prefix: "SYN", policyRefPrefix: "SYNP", fullname: "Synth Insurer Limited", regulator: null, tradeDeclaration: null },
        { sourceId: 6, name: "Other Insurer", prefix: "OTH", policyRefPrefix: "OTHP", fullname: "Other Insurer Limited", regulator: null, tradeDeclaration: null },
      ],
    },
    kinds: ["question-set", "rules", "endorsements", "lookups"],
    set: rawSet(),
    rules: rules(),
    endorsements: [endorsement(2201, 5, "END5"), endorsement(2202, 6, "END6"), endorsement(2203, 6, "OTHER6"), endorsement(2204, 5, "SPARE5")],
    lookups: new Map<number, LookupRead | null>([
      [3301, lookup(3301, "Trades")],
      [3302, lookup(3302, "Postcodes")],
    ]),
    lookupNames: new Map([
      [3301, "Trades"],
      [3302, "Postcodes"],
      [3399, "Old list"],
    ]),
    templates: [{ documentTemplateId: 8401, name: "Privacy", insurerId: 0 }, { documentTemplateId: 8402, name: "Schedule", insurerId: 5 }],
    ...fields,
  };
}

async function build(fields: Partial<SchemeBundleInput> = {}) {
  const result = await buildSchemeBundle(input(fields));
  if (!result.ok) throw new Error(`expected a bundle, got ${JSON.stringify(result)}`);
  return result;
}

function batch(files: { get(name: string): Uint8Array | undefined }, file: string): BundleRecord[] {
  const bytes = files.get(file);
  if (!bytes) return [];
  return (JSON.parse(new TextDecoder().decode(bytes)) as BatchFile).records;
}

// Each lookup that Assist read is held, a reference, or in unmoved.
function expectEveryLookupAccounted(manifest: Manifest, lookups: ReadonlyMap<number, unknown>) {
  const accounted = new Set<unknown>([
    ...unitIds(manifest, "lookup"),
    ...manifest.references.filter((item) => item.kind === "lookup").map((item) => item.sourceId),
    ...manifest.unmoved.filter((item) => item.kind === "lookup").map((item) => item.sourceId),
  ]);
  expect([...lookups.keys()].filter((id) => !accounted.has(id))).toEqual([]);
}

function unitIds(manifest: Manifest, kind: string): unknown[] {
  return manifest.units.filter((unit) => unit.kind === kind).map((unit) => unit.sourceId);
}

function reference(manifest: Manifest, kind: ReferenceKind, sourceId: number | string | null) {
  return manifest.references.find((item) => item.kind === kind && item.sourceId === sourceId);
}

describe("buildSchemeBundle", () => {
  it("holds every rule, the referenced lookups, and the endorsements of the scheme, with no cut", async () => {
    const { manifest } = await build();
    expect(unitIds(manifest, "rule")).toEqual([4001, 4002, 4003, 4005]);
    expect(unitIds(manifest, "endorsement")).toEqual([2201, 2202, 2203, 2204]);
    expect(unitIds(manifest, "lookup")).toEqual([3301, 3302]);
    expect(manifest.cut.kinds).toEqual(["question-set", "rules", "endorsements", "lookups"]);
  });

  it("puts the batches in import order, and each batch depends on the batches that hold its references", async () => {
    const { manifest } = await build();
    expect(manifest.batches.map((item) => [item.file, item.dependsOn])).toEqual([
      [LOOKUPS_BATCH, []],
      [ENDORSEMENTS_BATCH, []],
      [QUESTION_SET_BATCH, [LOOKUPS_BATCH]],
      [RULES_BATCH, [LOOKUPS_BATCH, ENDORSEMENTS_BATCH]],
    ]);
  });

  it("holds the rules of the chosen insurer, plus every rule under any insurer, in a cut by insurer", async () => {
    const { manifest } = await build({ insurers: [5] });
    expect(unitIds(manifest, "rule")).toEqual([4001, 4002, 4005]);
    expect(manifest.cut.insurers).toEqual([{ sourceId: 5, name: "Synth Insurer" }]);
  });

  it("holds every endorsement that a held rule refers to, with no cut by insurer", async () => {
    const { manifest } = await build();
    expect(reference(manifest, "endorsement", 2202)).toEqual({ kind: "endorsement", sourceId: 2202, name: "END6", held: true });
  });

  it("holds the endorsements of the chosen insurer, and lists an endorsement of an insurer outside the cut as not held", async () => {
    const { manifest } = await build({ insurers: [5] });
    // END6 is of insurer 6. Rule 4002, under any insurer, includes it. The cut holds insurer 5 only, so END6 does not go.
    expect(unitIds(manifest, "endorsement")).toEqual([2201, 2204]);
    expect(reference(manifest, "endorsement", 2202)).toEqual({
      kind: "endorsement",
      sourceId: 2202,
      name: "END6",
      held: false,
      reason: REFERENCE_REASON.outsideCut, code: reasonCodeOf(REFERENCE_REASON.outsideCut),
    });
  });

  it("lists an identifier that exists only under another insurer by name, with that reason", async () => {
    const { manifest } = await build();
    expect(manifest.references).toContainEqual({
      kind: "endorsement",
      sourceId: null,
      byName: true,
      name: "OTHER6",
      held: false,
      reason: REFERENCE_REASON.otherInsurer, code: reasonCodeOf(REFERENCE_REASON.otherInsurer),
    });
  });

  it("lists a rule whose In_File test value is not a lookup id as unmoved", async () => {
    const { manifest } = await build();
    expect(manifest.unmoved).toContainEqual({ kind: "rule", sourceId: 4006, reason: RULE_UNMOVED_TEXT.lookupTestValue, code: reasonCodeOf(RULE_UNMOVED_TEXT.lookupTestValue) });
  });

  it("lists the risk group of a commission name in a rule, and the rules batch depends on the question set", async () => {
    const commission: RuleRead = {
      ruleId: 4007,
      insurerId: 0,
      raw: rule(4007, 0, {
        conditions: [
          {
            conditionTypeId: 52,
            operator: "Greater_Than",
            testValue: "0",
            conditionId: 5007,
            conditionTypeName: "Formula",
            parameters: [{ name: "FormulaOne", value: "CommissionFromInsurer_12_Rate + Commission_99", parameterValueId: 7007 }],
          },
        ],
      }),
    };
    const { manifest } = await build({ rules: [...rules(), commission] });
    expect(reference(manifest, "risk-group", 12)).toEqual({ kind: "risk-group", sourceId: 12, name: "Contents", held: true });
    // 99 is not a risk group of the source set, so Commission_99 only looks like a commission name.
    expect(reference(manifest, "risk-group", 99)).toBeUndefined();
    expect(manifest.batches.find((item) => item.file === RULES_BATCH)?.dependsOn).toContain(QUESTION_SET_BATCH);
  });

  it("finds a template whose name has a space at the end, and prefers the exact name", async () => {
    const spaced = { documentTemplateId: 8402, name: "Schedule ", insurerId: 5 };
    const { manifest } = await build({ templates: [spaced] });
    expect(manifest.references.filter(({ kind, sourceId }) => kind === "template" && sourceId === null)).toEqual([]);
    expect(reference(manifest, "template", 8402)).toMatchObject({ sourceId: 8402, name: "Schedule" });
    const both = await build({ templates: [spaced, { documentTemplateId: 8403, name: "Schedule", insurerId: 5 }] });
    expect(reference(both.manifest, "template", 8403)).toBeDefined();
    expect(reference(both.manifest, "template", 8402)).toBeUndefined();
  });

  it("lists a document name with no template, and says when Assist could not read the template list", async () => {
    const none = await build({ templates: [] });
    expect(none.manifest.references).toContainEqual({ kind: "template", sourceId: null, byName: true, name: "Schedule", held: false, reason: REFERENCE_REASON.noTemplate, code: reasonCodeOf(REFERENCE_REASON.noTemplate) });
    const unread = await build({ templates: undefined });
    expect(unread.manifest.references).toContainEqual({
      kind: "template",
      sourceId: null,
      byName: true,
      name: "Schedule",
      held: false,
      reason: REFERENCE_REASON.templatesUnread, code: reasonCodeOf(REFERENCE_REASON.templatesUnread),
    });
  });

  it("gives summary.md a line for each reason, and marks a reference by name", async () => {
    const { manifest } = await build({ insurers: [5] });
    const summary = bundleSummary(manifest);
    expect(summary).toContain("| Endorsement | by name | MISSING | No |");
    expect(summary).toContain(REFERENCE_REASON.noEndorsement);
    expect(summary).toContain(REFERENCE_REASON.outsideCut);
  });

  it("lists a rule that SchemeServe did not find as unmoved", async () => {
    const { manifest } = await build();
    expect(manifest.unmoved).toContainEqual({ kind: "rule", sourceId: 4004, reason: RULE_UNMOVED_TEXT.notFound, code: reasonCodeOf(RULE_UNMOVED_TEXT.notFound) });
  });

  it("puts no deleted condition in a batch, and no reference of one", async () => {
    const { manifest, files } = await build();
    expect(JSON.stringify(batch(files, RULES_BATCH))).not.toContain("3399");
    expect(reference(manifest, "lookup", 3399)).toBeUndefined();
  });

  it("lists every reference of a held unit, as held or not held", async () => {
    const { manifest, files } = await build({ insurers: [5] });
    const kinds: ReadonlySet<string> = new Set(REFERENCE_KINDS);
    for (const file of manifest.batches.map((item) => item.file)) {
      for (const record of batch(files, file)) {
        for (const slot of record.sourceIds) {
          if (!kinds.has(slot.idKind)) continue;
          // The id slot of the unit itself names the unit, not a reference.
          if (slot.idKind === record.unit.kind && slot.sourceId === record.unit.sourceId) continue;
          if (slot.idKind === "insurer" && slot.sourceId === 0) continue;
          expect(reference(manifest, slot.idKind as ReferenceKind, slot.sourceId), `${file} ${slot.path}`).toBeDefined();
        }
      }
    }
  });

  it("names the lookups and templates that the question set and the rules refer to", async () => {
    const { manifest } = await build();
    expect(reference(manifest, "lookup", 3301)).toEqual({ kind: "lookup", sourceId: 3301, name: "Trades", held: true });
    expect(reference(manifest, "lookup", 3302)).toEqual({ kind: "lookup", sourceId: 3302, name: "Postcodes", held: true });
    expect(reference(manifest, "template", 8401)).toEqual({ kind: "template", sourceId: 8401, name: "Privacy", held: false });
    expect(reference(manifest, "template", 8402)).toEqual({ kind: "template", sourceId: 8402, name: "Schedule", held: false });
  });

  it("lists the condition and action types by id and name, as not held", async () => {
    const { manifest } = await build();
    expect(reference(manifest, "condition-type", 4)).toEqual({ kind: "condition-type", sourceId: 4, name: "Get Answer", held: false });
    expect(reference(manifest, "action-type", 3)).toEqual({ kind: "action-type", sourceId: 3, name: "Include Endorsement", held: false });
  });

  it("lists an endorsement identifier that matches no endorsement as not held, by its identifier", async () => {
    const { manifest } = await build();
    expect(manifest.references).toContainEqual({
      kind: "endorsement",
      sourceId: null,
      byName: true,
      name: "MISSING",
      held: false,
      reason: REFERENCE_REASON.noEndorsement, code: reasonCodeOf(REFERENCE_REASON.noEndorsement),
    });
  });

  it("lists an excluded lookup and an excluded endorsement as not held, and leaves out their units", async () => {
    const { manifest, choices } = await build({
      excluded: [
        { kind: "lookup", sourceId: 3302 },
        { kind: "endorsement", sourceId: 2201 },
      ],
    });
    expect(unitIds(manifest, "lookup")).toEqual([3301]);
    expect(unitIds(manifest, "endorsement")).toEqual([2202, 2203, 2204]);
    // An excluded lookup is a reference only: its name and columns, with its row count at export and no rows.
    expect(reference(manifest, "lookup", 3302)).toEqual({
      kind: "lookup",
      sourceId: 3302,
      name: "Postcodes",
      held: false,
      reason: LOOKUP_UNMOVED_TEXT.referenceOnly, code: reasonCodeOf(LOOKUP_UNMOVED_TEXT.referenceOnly),
      lookup: { columns: [{ position: 0, name: "Code", dataType: "NVarChar" }], rowCount: 1 },
    });
    expect(reference(manifest, "endorsement", 2201)).toEqual({ kind: "endorsement", sourceId: 2201, name: "END5", held: false });
    expect(choices).toContainEqual({ kind: "lookup", sourceId: 3302, name: "Postcodes", excluded: true, rows: 1, bytes: 32 });
    expect(choices).toContainEqual({ kind: "lookup", sourceId: 3301, name: "Trades", excluded: false, rows: 1, bytes: 32 });
    expect(LOOKUP_UNMOVED_TEXT.referenceOnly).toBe(
      "The person exported this lookup as a reference only: its name and columns, with no rows. Import must find a lookup with the same name and columns on the target.",
    );
  });

  it("lists the lookups of the cut largest first", async () => {
    const big: LookupRead = { ...lookup(3301, "Trades"), rows: Array.from({ length: 50 }, (_value, index) => ({ rowNumber: index + 1, items: [`T${index}`] })) };
    const { choices } = await build({
      lookups: new Map<number, LookupRead | null>([
        [3301, big],
        [3302, lookup(3302, "Postcodes")],
      ]),
    });
    expect(choices.filter((item) => item.kind === "lookup").map((item) => item.sourceId)).toEqual([3301, 3302]);
    const small = await build({
      lookups: new Map<number, LookupRead | null>([
        [3301, lookup(3301, "Trades")],
        [3302, { ...big, dataLookupId: 3302, displayName: "Postcodes" }],
      ]),
    });
    expect(small.choices.filter((item) => item.kind === "lookup").map((item) => item.sourceId)).toEqual([3302, 3301]);
  });

  it("holds no lookup and no endorsement when the person leaves out those kinds, and lists the references as not held", async () => {
    const { manifest } = await build({ kinds: ["question-set", "rules"] });
    expect(unitIds(manifest, "lookup")).toEqual([]);
    expect(unitIds(manifest, "endorsement")).toEqual([]);
    expect(reference(manifest, "lookup", 3301)).toEqual({ kind: "lookup", sourceId: 3301, name: "Trades", held: false });
    expect(reference(manifest, "endorsement", 2201)).toEqual({ kind: "endorsement", sourceId: 2201, name: "END5", held: false });
    expect(manifest.batches.map((item) => item.file)).toEqual([QUESTION_SET_BATCH, RULES_BATCH]);
  });

  it("exports rules only, with no question-set batch", async () => {
    const { manifest } = await build({ kinds: ["rules"] });
    expect(manifest.batches.map((item) => item.file)).toEqual([RULES_BATCH]);
    expect(unitIds(manifest, "page")).toEqual([]);
  });

  it("gives a bundle that passes the whole-bundle check", async () => {
    const { files } = await build({ insurers: [5] });
    expect((await checkBundle(files)).problems).toEqual([]);
  });

  it("keeps each endorsement as a create body, with its source ids in slots", async () => {
    const { files } = await build();
    const record = batch(files, ENDORSEMENTS_BATCH)[0];
    expect(record.unit).toEqual({ kind: "endorsement", sourceId: 2201 });
    expect(record.body).toEqual({ schemeId: 101, insurerId: 5, title: "Title END5", body: "Body END5", type: "Conditions", identifier: "END5" });
    expect(record.sourceIds).toEqual([
      { path: "endorsementLibId", idKind: "endorsement", sourceId: 2201 },
      { path: "schemeId", idKind: "scheme", sourceId: 101 },
      { path: "insurerId", idKind: "insurer", sourceId: 5 },
    ]);
  });

  it("keeps each lookup with its columns and rows", async () => {
    const { files } = await build();
    const record = batch(files, LOOKUPS_BATCH)[0];
    expect(record.unit).toEqual({ kind: "lookup", sourceId: 3301 });
    expect(record.body).toEqual({
      displayName: "Trades",
      organiseDirectory: null,
      columns: [{ position: 0, name: "Code", dataType: "NVarChar" }],
      rows: [{ rowNumber: 1, items: ["A1"] }],
    });
    expect(record.sourceIds).toEqual([{ path: "dataLookupId", idKind: "lookup", sourceId: 3301 }]);
  });
});

describe("buildSchemeBundle batches", () => {
  it("records the default limits in the manifest", async () => {
    const { manifest } = await build();
    expect(manifest.limits).toEqual(DEFAULT_BATCH_LIMITS);
  });

  it("splits the rules by the rule limit, and each rule batch depends only on the batches that hold its references", async () => {
    const limits = { ...DEFAULT_BATCH_LIMITS, maxRules: 1 };
    const { manifest, files } = await build({ limits });
    expect(manifest.limits).toEqual(limits);
    // Rule 4001 tests lookup 3302 and includes END5 (2201). Rule 4002 includes END6 (2202). Rules 4003 and 4005 name
    // no held item.
    expect(manifest.batches.map((item) => [item.file, item.dependsOn])).toEqual([
      [LOOKUPS_BATCH, []],
      [ENDORSEMENTS_BATCH, []],
      [QUESTION_SET_BATCH, [LOOKUPS_BATCH]],
      ["rules-1.json", [LOOKUPS_BATCH, ENDORSEMENTS_BATCH]],
      ["rules-2.json", [ENDORSEMENTS_BATCH]],
      ["rules-3.json", []],
      ["rules-4.json", []],
    ]);
    expect(manifest.units.filter((unit) => unit.kind === "rule").map((unit) => [unit.sourceId, unit.batch])).toEqual([
      [4001, "rules-1.json"],
      [4002, "rules-2.json"],
      [4003, "rules-3.json"],
      [4005, "rules-4.json"],
    ]);
    expect((await checkBundle(files)).problems).toEqual([]);
  });

  it("refuses limits that are not whole positive numbers", async () => {
    expect(await buildSchemeBundle(input({ limits: { ...DEFAULT_BATCH_LIMITS, maxRules: 0 } }))).toEqual({ ok: false, reason: "bad-limits", problems: [] });
  });

  it("lists a lookup whose row order SchemeServe does not keep between pages as unmoved and not held", async () => {
    const { manifest, choices } = await build({
      lookups: new Map<number, LookupRead | null | "unstable-order">([
        [3301, lookup(3301, "Trades")],
        [3302, "unstable-order"],
      ]),
    });
    expect(unitIds(manifest, "lookup")).toEqual([3301]);
    expect(manifest.unmoved).toContainEqual({ kind: "lookup", sourceId: 3302, reason: LOOKUP_UNMOVED_TEXT.unstableOrder, code: reasonCodeOf(LOOKUP_UNMOVED_TEXT.unstableOrder) });
    expect(reference(manifest, "lookup", 3302)).toEqual({ kind: "lookup", sourceId: 3302, name: "Postcodes", held: false, reason: LOOKUP_UNMOVED_TEXT.unstableOrder, code: reasonCodeOf(LOOKUP_UNMOVED_TEXT.unstableOrder) });
    expect(choices.some((item) => item.kind === "lookup" && item.sourceId === 3302)).toBe(false);
    expect(LOOKUP_UNMOVED_TEXT.unstableOrder).toBe(
      "The lookup has more rows than one SchemeServe page holds. Two rows have the same first value, or a row has no first value. SchemeServe does not keep the order of the rows between pages, so Assist could not prove that it read each row once.",
    );
  });

  it("lists a lookup that SchemeServe refused to read as unmoved and not held, and keeps the other lookups", async () => {
    const { manifest, choices } = await build({
      lookups: new Map<number, LookupRead | null | UnreadLookup>([
        [3301, lookup(3301, "Trades")],
        [3302, "forbidden"],
      ]),
    });
    expect(unitIds(manifest, "lookup")).toEqual([3301]);
    expect(manifest.unmoved).toContainEqual({ kind: "lookup", sourceId: 3302, reason: LOOKUP_UNMOVED_TEXT.forbidden, code: reasonCodeOf(LOOKUP_UNMOVED_TEXT.forbidden) });
    expect(reference(manifest, "lookup", 3302)).toEqual({ kind: "lookup", sourceId: 3302, name: "Postcodes", held: false, reason: LOOKUP_UNMOVED_TEXT.forbidden, code: reasonCodeOf(LOOKUP_UNMOVED_TEXT.forbidden) });
    expect(choices.some((item) => item.kind === "lookup" && item.sourceId === 3302)).toBe(false);
    expect(LOOKUP_UNMOVED_TEXT.forbidden).toBe(
      "SchemeServe refused the read of this lookup (403). The lookup may belong to another account, and that account did not share it with this account.",
    );
  });

  it("lists a lookup that SchemeServe did not find as unmoved and not held, with the reason", async () => {
    const { manifest } = await build({
      lookups: new Map<number, LookupRead | null | UnreadLookup>([
        [3301, lookup(3301, "Trades")],
        [3302, null],
      ]),
    });
    expect(unitIds(manifest, "lookup")).toEqual([3301]);
    expect(manifest.unmoved).toContainEqual({ kind: "lookup", sourceId: 3302, reason: LOOKUP_UNMOVED_TEXT.notFound, code: reasonCodeOf(LOOKUP_UNMOVED_TEXT.notFound) });
    expect(reference(manifest, "lookup", 3302)).toEqual({ kind: "lookup", sourceId: 3302, name: "Postcodes", held: false, reason: LOOKUP_UNMOVED_TEXT.notFound, code: reasonCodeOf(LOOKUP_UNMOVED_TEXT.notFound) });
    expect(LOOKUP_UNMOVED_TEXT.notFound).toBe("SchemeServe did not find this lookup (404). It may have been deleted.");
  });
});

describe("buildSchemeBundle and the lookups that the cut does not need", () => {
  it("lists a lookup that only a rule outside the insurer cut names", async () => {
    const { manifest } = await build({ insurers: [6] });
    expect(unitIds(manifest, "lookup")).toEqual([3301]);
    expect(manifest.unmoved).toContainEqual({ kind: "lookup", sourceId: 3302, name: "Postcodes", reason: LOOKUP_UNMOVED_TEXT.notNamed, code: reasonCodeOf(LOOKUP_UNMOVED_TEXT.notNamed) });
    expectEveryLookupAccounted(manifest, input().lookups ?? new Map());
  });

  it("lists no lookup when the cut has no Lookups kind", async () => {
    const { manifest } = await build({ kinds: ["question-set", "rules"] });
    expect(manifest.unmoved.filter((item) => item.kind === "lookup")).toEqual([]);
  });
});

describe("buildSchemeBundle and historic items", () => {
  // The scheme has insurer 5 only. Rule 4003 and endorsements 2202 and 2203 are under insurer 6.
  const ONE_INSURER: Partial<SchemeBundleInput> = {
    scheme: { ...input().scheme, insurers: [input().scheme.insurers[0]] },
  };

  it("leaves nothing out with no historic cut, and still lists each item with a signal", async () => {
    const result = await build(ONE_INSURER);
    expect(unitIds(result.manifest, "rule")).toEqual([4001, 4002, 4003, 4005]);
    expect(result.historic).toContainEqual({ kind: "rule", sourceId: 4003, signal: "other-insurer", name: "", leftOut: false });
  });

  it("leaves out a rule under an insurer that is not on the scheme, and an endorsement that only such rules could use", async () => {
    const result = await build({ ...ONE_INSURER, historic: DEFAULT_HISTORIC_CUT });
    const { manifest } = result;
    expect(unitIds(manifest, "rule")).toEqual([4001, 4002, 4005]);
    expect(manifest.unmoved).toContainEqual({ kind: "rule", sourceId: 4003, reason: HISTORIC_TEXT["other-insurer"], code: reasonCodeOf(HISTORIC_TEXT["other-insurer"]) });
    // Rule 4002, under any insurer, names END6, so 2202 stays. No kept rule uses OTHER6.
    expect(unitIds(manifest, "endorsement")).toEqual([2201, 2202, 2204]);
    expect(manifest.unmoved).toContainEqual({ kind: "endorsement", sourceId: 2203, reason: HISTORIC_TEXT["other-insurer-endorsement"], code: reasonCodeOf(HISTORIC_TEXT["other-insurer-endorsement"]) });
    expect(result.historic).toContainEqual({ kind: "endorsement", sourceId: 2203, signal: "other-insurer-endorsement", name: "OTHER6", insurer: "insurer 6", leftOut: true });
    expect(result.choices.some((item) => item.kind === "endorsement" && item.sourceId === 2203)).toBe(false);
  });

  it("lists a lookup that only a left-out historic rule names, so that the bundle accounts for every lookup read", async () => {
    const historicRules = rules().map((read) => (read.ruleId === 4003 ? { ...read, raw: rule(4003, 6, { conditions: [inFile(5003, 3303)] }) } : read));
    const lookups = new Map<number, LookupRead | null>([...(input().lookups ?? new Map()), [3303, lookup(3303, "Old flood list")]] as [number, LookupRead | null][]);
    const { manifest } = await build({ ...ONE_INSURER, rules: historicRules, lookups, historic: DEFAULT_HISTORIC_CUT });
    expect(manifest.unmoved).toContainEqual({ kind: "lookup", sourceId: 3303, name: "Old flood list", reason: LOOKUP_UNMOVED_TEXT.notNamed, code: reasonCodeOf(LOOKUP_UNMOVED_TEXT.notNamed) });
    expectEveryLookupAccounted(manifest, lookups);
    // With the historic rule put back, the lookup is held.
    const kept = await build({ ...ONE_INSURER, rules: historicRules, lookups });
    expect(unitIds(kept.manifest, "lookup")).toContain(3303);
    expectEveryLookupAccounted(kept.manifest, lookups);
  });

  it("gives each endorsement choice its insurer, in order of code and then insurer", async () => {
    const result = await build({});
    const endorsements = result.choices.filter((item) => item.kind === "endorsement").map(({ name, insurer }) => `${name} ${insurer ?? ""}`);
    expect(endorsements).toEqual(["END5 Synth Insurer", "END6 Other Insurer", "OTHER6 Other Insurer", "SPARE5 Synth Insurer"]);
  });

  it("holds an item that the person put back", async () => {
    const { manifest } = await build({ ...ONE_INSURER, historic: { ...DEFAULT_HISTORIC_CUT, kept: [{ kind: "rule", sourceId: 4003 }] } });
    expect(unitIds(manifest, "rule")).toEqual([4001, 4002, 4003, 4005]);
    expect(manifest.unmoved.some((item) => item.kind === "rule" && item.sourceId === 4003)).toBe(false);
  });

  it("leaves out a disabled rule by default, and holds it when the person puts the group back", async () => {
    const disabled = rules().map((read) => (read.ruleId === 4005 ? { ...read, raw: { ...(read.raw as Json), enabled: false } } : read));
    const out = await build({ rules: disabled, historic: DEFAULT_HISTORIC_CUT });
    expect(unitIds(out.manifest, "rule")).toEqual([4001, 4002, 4003]);
    expect(out.manifest.unmoved).toContainEqual({ kind: "rule", sourceId: 4005, reason: HISTORIC_TEXT.disabled, code: reasonCodeOf(HISTORIC_TEXT.disabled) });
    // Template 8402 is named only by rule 4005, so it is no longer a reference.
    expect(reference(out.manifest, "template", 8402)).toBeUndefined();
    const back = await build({ rules: disabled, historic: { leftOut: ["other-insurer", "other-insurer-endorsement"], kept: [] } });
    expect(unitIds(back.manifest, "rule")).toEqual([4001, 4002, 4003, 4005]);
    expect(back.historic).toContainEqual({ kind: "rule", sourceId: 4005, signal: "disabled", name: "", leftOut: false });
  });

  it("counts a rule that names a question not in the set, and keeps it by default", async () => {
    const result = await build({ historic: DEFAULT_HISTORIC_CUT });
    // Rule 4001 tests "Postcode", which the set does not have. The Postcode condition of rule 4002 is deleted, so it
    // does not count.
    expect(result.historic.filter((item) => item.signal === "missing-question").map((item) => item.sourceId)).toEqual([4001]);
    expect(unitIds(result.manifest, "rule")).toEqual([4001, 4002, 4003, 4005]);
  });
});

describe("lookupIdsToRead", () => {
  it("gives each lookup that the whole set or a live part of a rule names, once each, in order", () => {
    expect(lookupIdsToRead(rawSet(), rules())).toEqual([3301, 3302]);
  });
});

// Slice 7 Task 20: the Lookups card of the open scheme lists each lookup that the set names, also on a page that the
// export cannot name.
describe("lookupIdsOfSet", () => {
  function pages(set: Json): Json[] {
    return set.questionPages as Json[];
  }

  it("gives each lookup that the set names, once each, in order, as lookupIdsToRead does with no rules", () => {
    const set = rawSet();
    expect(lookupIdsOfSet(set)).toEqual([3301]);
    expect(lookupIdsOfSet(set)).toEqual(lookupIdsToRead(set, []));
  });

  it("also gives the lookups of a page with no page id, an empty page id, or the page id of an earlier page", () => {
    const set = rawSet();
    const first = pages(set)[0]!;
    first.questionPageId = null;
    const empty = structuredClone(first);
    empty.questionPageId = "";
    ((empty.questions as Json[])[0]!).fileLookup = "3302";
    const repeated = structuredClone(first);
    repeated.questionPageId = "SyntheticPage";
    ((repeated.questions as Json[])[0]!).fileLookup = "3303";
    const again = structuredClone(repeated);
    ((again.questions as Json[])[0]!).fileLookup = "DATALOOKUP_ID_3304";
    ((again.questions as Json[])[0]!).helpText = "See DATALOOKUP_ID_3304.";
    set.questionPages = [first, empty, repeated, again];
    expect(lookupIdsOfSet(set)).toEqual([3301, 3302, 3303, 3304]);
  });

  it("gives no lookup for a value that is not a set", () => {
    expect(lookupIdsOfSet(undefined)).toEqual([]);
    expect(lookupIdsOfSet([])).toEqual([]);
  });
});

// Template export. Plan: Task 13. Templates 8401 (Privacy, any insurer, named by the set), 8402 (Schedule, insurer 5,
// named by rule 4005 by DocumentName), 8403 (Old schedule, insurer 6, named only by rule 4003 with a
// DOCUMENTTEMPLATE_ID_ token), and 8404 (Spare letter, insurer 5, named by nothing). File bytes are small and made up.
describe("buildSchemeBundle and templates", () => {
  const ALL_KINDS: SchemeBundleInput["kinds"] = ["question-set", "rules", "endorsements", "lookups", "templates"];
  const ONE_INSURER: Partial<SchemeBundleInput> = {
    scheme: { ...input().scheme, insurers: [input().scheme.insurers[0]] },
  };
  const LIST = [
    { documentTemplateId: 8401, name: "Privacy", insurerId: 0 },
    { documentTemplateId: 8402, name: "Schedule", insurerId: 5 },
    { documentTemplateId: 8403, name: "Old schedule", insurerId: 6 },
    { documentTemplateId: 8404, name: "Spare letter", insurerId: 5 },
  ];

  function templateRead(id: number, insurerId: number, name: string, bytes = new Uint8Array([id % 256, 1, 2, 3])): TemplateRead {
    return {
      documentTemplateId: id,
      record: { schemeId: 101, insurerId, name, type: "DOCX", enabled: true, documentTemplateId: id, fileExtension: "docx", masterAccountId: 7 },
      file: { fileExtension: "docx", bytes },
    };
  }

  function reads(changed: Record<number, TemplateRead | UnreadTemplate> = {}): Map<number, TemplateRead | UnreadTemplate> {
    const map = new Map<number, TemplateRead | UnreadTemplate>(LIST.map(({ documentTemplateId, name, insurerId }) => [documentTemplateId, templateRead(documentTemplateId, insurerId, name)]));
    for (const [id, read] of Object.entries(changed)) map.set(Number(id), read);
    return map;
  }

  // Rule 4003, under insurer 6, names template 8403 by its id in a parameter value.
  function templateRules(): RuleRead[] {
    return rules().map((read) =>
      read.ruleId === 4003
        ? {
            ...read,
            raw: rule(4003, 6, {
              actions: [
                {
                  actionTypeId: 24,
                  actionId: 6003,
                  actionTypeName: "Attach Document",
                  parameters: [{ name: "Template", value: "DOCUMENTTEMPLATE_ID_8403", parameterValueId: 7003 }],
                },
              ],
            }),
          }
        : read,
    );
  }

  function withTemplates(fields: Partial<SchemeBundleInput> = {}): Partial<SchemeBundleInput> {
    return { kinds: ALL_KINDS, rules: templateRules(), templates: LIST, templateReads: reads(), ...fields };
  }

  // Each template that Assist read is held, a reference, or in unmoved.
  function expectEveryTemplateAccounted(manifest: Manifest, templateReads: ReadonlyMap<number, unknown>) {
    const accounted = new Set<unknown>([
      ...unitIds(manifest, "template"),
      ...manifest.references.filter((item) => item.kind === "template").map((item) => item.sourceId),
      ...manifest.unmoved.filter((item) => item.kind === "template").map((item) => item.sourceId),
    ]);
    expect([...templateReads.keys()].filter((id) => !accounted.has(id))).toEqual([]);
  }

  it("holds each template of the scheme in its own batch, after the endorsements and before the question set", async () => {
    const { manifest } = await build(withTemplates());
    expect(unitIds(manifest, "template")).toEqual([8401, 8402, 8403, 8404]);
    expect(manifest.cut.kinds).toEqual(ALL_KINDS);
    expect(manifest.batches.map((item) => [item.file, item.dependsOn])).toEqual([
      [LOOKUPS_BATCH, []],
      [ENDORSEMENTS_BATCH, []],
      [TEMPLATES_BATCH, []],
      [QUESTION_SET_BATCH, [LOOKUPS_BATCH, TEMPLATES_BATCH]],
      [RULES_BATCH, [LOOKUPS_BATCH, ENDORSEMENTS_BATCH, TEMPLATES_BATCH]],
    ]);
  });

  it("keeps the source id of each template, and lists each DOCUMENTTEMPLATE_ID_ and DocumentName reference as held", async () => {
    const { manifest, files } = await build(withTemplates());
    const records = batch(files, TEMPLATES_BATCH);
    expect(records.map((record) => record.unit)).toEqual([8401, 8402, 8403, 8404].map((sourceId) => ({ kind: "template", sourceId })));
    expect(records[1].sourceIds).toContainEqual({ path: "documentTemplateId", idKind: "template", sourceId: 8402 });
    expect(reference(manifest, "template", 8401)).toEqual({ kind: "template", sourceId: 8401, name: "Privacy", held: true });
    expect(reference(manifest, "template", 8402)).toEqual({ kind: "template", sourceId: 8402, name: "Schedule", held: true });
    expect(reference(manifest, "template", 8403)).toEqual({ kind: "template", sourceId: 8403, name: "Old schedule", held: true });
    // The rule keeps its DOCUMENTTEMPLATE_ID_ token in a slot.
    const rule4003 = batch(files, RULES_BATCH).find((record) => record.unit.sourceId === 4003);
    expect(rule4003?.sourceIds).toContainEqual({ path: "actions.0.parameters.0.value", idKind: "template", sourceId: 8403, match: "DOCUMENTTEMPLATE_ID_8403", at: 0 });
    expect((await checkBundle(files)).problems).toEqual([]);
  });

  it("holds the settings and the bytes in the template batch, and its hash covers both", async () => {
    const first = await build(withTemplates());
    const record = batch(first.files, TEMPLATES_BATCH)[0];
    const file = (record.body as Json).file as Json;
    expect(base64ToBytes(file.base64 as string)).toEqual(new Uint8Array([8401 % 256, 1, 2, 3]));
    expect((record.body as Json).name).toBe("Privacy");
    const hashOf = (manifest: Manifest) => manifest.batches.find((item) => item.file === TEMPLATES_BATCH)?.sha256;
    // One byte of the file differs.
    const otherBytes = await build(withTemplates({ templateReads: reads({ 8401: templateRead(8401, 0, "Privacy", new Uint8Array([8401 % 256, 1, 2, 4])) }) }));
    expect(hashOf(otherBytes.manifest)).not.toBe(hashOf(first.manifest));
    // One setting differs.
    const otherName = await build(withTemplates({ templateReads: reads({ 8401: templateRead(8401, 0, "Privacy notice") }) }));
    expect(hashOf(otherName.manifest)).not.toBe(hashOf(first.manifest));
  });

  it("lists a template whose file Assist could not read as unmoved, with the reason, and its references as not held", async () => {
    const { manifest } = await build(withTemplates({ templateReads: reads({ 8402: "file-unreadable", 8404: "no-file" }) }));
    expect(unitIds(manifest, "template")).toEqual([8401, 8403]);
    expect(manifest.unmoved).toContainEqual({ kind: "template", sourceId: 8402, name: "Schedule", reason: TEMPLATE_UNMOVED_TEXT.fileUnreadable, code: reasonCodeOf(TEMPLATE_UNMOVED_TEXT.fileUnreadable) });
    expect(manifest.unmoved).toContainEqual({ kind: "template", sourceId: 8404, name: "Spare letter", reason: TEMPLATE_UNMOVED_TEXT.noFile, code: reasonCodeOf(TEMPLATE_UNMOVED_TEXT.noFile) });
    expect(reference(manifest, "template", 8402)).toEqual({ kind: "template", sourceId: 8402, name: "Schedule", held: false, reason: TEMPLATE_UNMOVED_TEXT.fileUnreadable, code: reasonCodeOf(TEMPLATE_UNMOVED_TEXT.fileUnreadable) });
  });

  it("lists a template that SchemeServe did not find or refused as unmoved, with the reason", async () => {
    const { manifest } = await build(withTemplates({ templateReads: reads({ 8401: "not-found", 8402: "forbidden" }) }));
    expect(manifest.unmoved).toContainEqual({ kind: "template", sourceId: 8401, name: "Privacy", reason: TEMPLATE_UNMOVED_TEXT.notFound, code: reasonCodeOf(TEMPLATE_UNMOVED_TEXT.notFound) });
    expect(manifest.unmoved).toContainEqual({ kind: "template", sourceId: 8402, name: "Schedule", reason: TEMPLATE_UNMOVED_TEXT.forbidden, code: reasonCodeOf(TEMPLATE_UNMOVED_TEXT.forbidden) });
    expect(manifest.batches.find((item) => item.file === QUESTION_SET_BATCH)?.dependsOn).toEqual([LOOKUPS_BATCH]);
  });

  it("lets the person clear a template: it is not held, and it goes in unmoved", async () => {
    const { manifest, choices } = await build(withTemplates({ excluded: [{ kind: "template", sourceId: 8404 }] }));
    expect(unitIds(manifest, "template")).toEqual([8401, 8402, 8403]);
    expect(manifest.unmoved).toContainEqual({ kind: "template", sourceId: 8404, name: "Spare letter", reason: TEMPLATE_UNMOVED_TEXT.excluded, code: reasonCodeOf(TEMPLATE_UNMOVED_TEXT.excluded) });
    expect(choices).toContainEqual({ kind: "template", sourceId: 8404, name: "Spare letter", insurer: "Synth Insurer", excluded: true, bytes: 4 });
    expect(choices).toContainEqual({ kind: "template", sourceId: 8401, name: "Privacy", insurer: "every insurer", excluded: false, bytes: 4 });
  });

  // The export panel says beside a cleared lookup or template that the manifest lists it as not held (words.ts).
  it("lists each cleared lookup and template as not held in every cut, and an endorsement only when a held rule names it", async () => {
    const listed = (manifest: Manifest, kind: string, id: unknown) =>
      manifest.references.some((item) => item.kind === kind && item.sourceId === id && !item.held) || manifest.unmoved.some((item) => item.kind === kind && item.sourceId === id);
    const extra = { ratings: "read" as const, lookups: new Map([[3310, ["picked" as const]]]), unresolved: [] };
    const lookups = new Map([3301, 3302, 3310].map((id) => [id, lookup(id, `Synth ${id}`)] as const));
    let unlisted = 0;
    for (const cut of [{}, { insurers: [5] }, { kinds: ["lookups", "endorsements", "templates"] as SchemeBundleInput["kinds"] }]) {
      const input = withTemplates({ lookups, lookupSources: extra, ...cut });
      const { choices } = await build(input);
      expect(new Set(choices.map(({ kind }) => kind))).toEqual(new Set(["lookup", "endorsement", "template"]));
      const { manifest } = await build({ ...input, excluded: choices.map(({ kind, sourceId }) => ({ kind, sourceId })) });
      for (const { kind, sourceId } of choices) {
        if (kind !== "endorsement") expect([kind, sourceId, listed(manifest, kind, sourceId)]).toEqual([kind, sourceId, true]);
        else if (!listed(manifest, kind, sourceId)) unlisted += 1;
      }
    }
    expect(unlisted).toBeGreaterThan(0);
  });

  it("does not offer a template whose read failed as a choice", async () => {
    const { choices } = await build(withTemplates({ templateReads: reads({ 8402: "file-unreadable" }) }));
    expect(choices.some((item) => item.kind === "template" && item.sourceId === 8402)).toBe(false);
  });

  it("holds the templates of the chosen insurers and of any insurer, plus each template that a held unit names, in a cut by insurer", async () => {
    const { manifest } = await build(withTemplates({ insurers: [5] }));
    // Rule 4003 is under insurer 6, outside the cut, so nothing held names template 8403.
    expect(unitIds(manifest, "template")).toEqual([8401, 8402, 8404]);
    expect(manifest.unmoved).toContainEqual({ kind: "template", sourceId: 8403, name: "Old schedule", reason: TEMPLATE_UNMOVED_TEXT.outsideCut, code: reasonCodeOf(TEMPLATE_UNMOVED_TEXT.outsideCut) });
  });

  it("leaves out a template under an insurer that is not on the scheme that only a left-out rule names, and holds it when put back", async () => {
    const out = await build(withTemplates({ ...ONE_INSURER, historic: DEFAULT_HISTORIC_CUT }));
    expect(unitIds(out.manifest, "template")).toEqual([8401, 8402, 8404]);
    expect(out.manifest.unmoved).toContainEqual({ kind: "template", sourceId: 8403, name: "Old schedule", reason: HISTORIC_TEXT["other-insurer-template"], code: reasonCodeOf(HISTORIC_TEXT["other-insurer-template"]) });
    expect(out.historic).toContainEqual({ kind: "template", sourceId: 8403, signal: "other-insurer-template", name: "Old schedule", insurer: "insurer 6", leftOut: true });
    expect(out.choices.some((item) => item.kind === "template" && item.sourceId === 8403)).toBe(false);
    // With the historic rule put back, the rule names the template, so it is held.
    const ruleBack = await build(withTemplates({ ...ONE_INSURER, historic: { ...DEFAULT_HISTORIC_CUT, kept: [{ kind: "rule", sourceId: 4003 }] } }));
    expect(unitIds(ruleBack.manifest, "template")).toContain(8403);
    // With the template put back alone, it is held.
    const templateBack = await build(withTemplates({ ...ONE_INSURER, historic: { ...DEFAULT_HISTORIC_CUT, kept: [{ kind: "template", sourceId: 8403 }] } }));
    expect(unitIds(templateBack.manifest, "template")).toContain(8403);
  });

  it("accounts for every template read in each cut: held, a reference, or unmoved", async () => {
    const cuts: Partial<SchemeBundleInput>[] = [
      {},
      { insurers: [5] },
      { insurers: [6] },
      { excluded: [{ kind: "template", sourceId: 8401 }, { kind: "template", sourceId: 8404 }] },
      { ...ONE_INSURER, historic: DEFAULT_HISTORIC_CUT },
      { templateReads: reads({ 8401: "not-found", 8402: "forbidden", 8403: "bad-link", 8404: "unreadable" }) },
      { kinds: ["question-set", "templates"] },
    ];
    for (const cut of cuts) {
      const fields = withTemplates(cut);
      const { manifest, files } = await build(fields);
      expectEveryTemplateAccounted(manifest, fields.templateReads ?? new Map());
      expect((await checkBundle(files)).problems).toEqual([]);
    }
  });

  it("lists a template id that is not a template of the scheme as not held, with the reason", async () => {
    const set = rawSet();
    set.downloadDocumentTemplateId = "8499";
    const { manifest } = await build(withTemplates({ set }));
    expect(reference(manifest, "template", 8499)).toEqual({ kind: "template", sourceId: 8499, name: "", held: false, reason: REFERENCE_REASON.noTemplateId, code: reasonCodeOf(REFERENCE_REASON.noTemplateId) });
  });

  it("holds no template without the Templates kind, as before", async () => {
    const { manifest } = await build({ templates: LIST, templateReads: reads() });
    expect(unitIds(manifest, "template")).toEqual([]);
    expect(reference(manifest, "template", 8401)).toEqual({ kind: "template", sourceId: 8401, name: "Privacy", held: false });
    expect(manifest.unmoved.some((item) => item.kind === "template")).toBe(false);
  });

  it("counts the base64 text of a file against the size limit, and gives a template larger than the limit its own batch", async () => {
    const large = new Uint8Array(3000).fill(7);
    // 3000 bytes give 4000 characters of base64, over a limit of 3500 bytes.
    const limits = { ...DEFAULT_BATCH_LIMITS, maxBytes: 3500 };
    const { manifest } = await build(withTemplates({ limits, templateReads: reads({ 8402: templateRead(8402, 5, "Schedule", large) }) }));
    const templateBatches = manifest.batches.filter((item) => item.kinds.includes("templates"));
    expect(templateBatches.map((item) => item.file)).toEqual(["templates-1.json", "templates-2.json", "templates-3.json"]);
    const own = manifest.units.filter((unit) => unit.batch === "templates-2.json");
    expect(own).toEqual([{ kind: "template", sourceId: 8402, batch: "templates-2.json" }]);
    expect(manifest.batches.find((item) => item.file === "templates-2.json")?.bytes).toBeGreaterThan(4000);
    for (const item of templateBatches.filter((entry) => entry.file !== "templates-2.json")) expect(item.bytes).toBeLessThanOrEqual(3500);
  });

  // Slice 10 Task 12 (follow-up 1 of the slice 7 plan): the record of each insurer of a held template that is not on
  // the source scheme, so that the mapping review can create it.
  describe("the insurers of held templates (slice 10 Task 12)", () => {
    const OTHER = input().scheme.insurers[1];
    const SPARE = { sourceId: 9, name: "Spare Insurer", prefix: "SPA", policyRefPrefix: "SPAP", fullname: "Spare Insurer Limited", regulator: "Synth regulator", tradeDeclaration: null };

    it("holds the record of each insurer of a held template that is not on the scheme, and lists that insurer as held", async () => {
      const { manifest, files } = await build(withTemplates({ ...ONE_INSURER, templateInsurers: [SPARE, OTHER] }));
      expect(unitIds(manifest, "template")).toContain(8403);
      // Insurer 9 has no held template, so the bundle does not hold it.
      expect(manifest.scheme.templateInsurers).toEqual([OTHER]);
      expect(manifest.scheme.insurers.map(({ sourceId }) => sourceId)).toEqual([5]);
      expect(reference(manifest, "insurer", 6)).toEqual({ kind: "insurer", sourceId: 6, name: "Other Insurer", held: true });
      expect((await checkBundle(files)).problems).toEqual([]);
    });

    it("holds no such insurer when the template is left out", async () => {
      const { manifest } = await build(withTemplates({ ...ONE_INSURER, historic: DEFAULT_HISTORIC_CUT, templateInsurers: [OTHER] }));
      expect(unitIds(manifest, "template")).not.toContain(8403);
      expect(manifest.scheme).not.toHaveProperty("templateInsurers");
    });

    it("holds no copy of an insurer of the scheme", async () => {
      const { manifest } = await build(withTemplates({ templateInsurers: [OTHER] }));
      expect(manifest.scheme).not.toHaveProperty("templateInsurers");
    });

    it("lists the insurer as not held, with no name, when the export has no record of it, as before", async () => {
      const { manifest } = await build(withTemplates(ONE_INSURER));
      expect(manifest.scheme).not.toHaveProperty("templateInsurers");
      expect(reference(manifest, "insurer", 6)).toEqual({ kind: "insurer", sourceId: 6, name: "", held: false });
    });
  });

  it("gives summary.md a line for an unmoved template", async () => {
    const { manifest } = await build(withTemplates({ templateReads: reads({ 8402: "file-unreadable" }) }));
    expect(bundleSummary(manifest)).toContain(TEMPLATE_UNMOVED_TEXT.fileUnreadable);
  });
});

// The review of slice 7 Task 8: each reason has a machine code beside its text, so that import does not match text.
describe("reason codes", () => {
  it("writes the code of each reason on the references and on the unmoved items", async () => {
    const { manifest } = await build({
      lookups: new Map<number, LookupRead | null | UnreadLookup>([
        [3301, lookup(3301, "Trades")],
        [3302, "forbidden"],
      ]),
    });
    expect(manifest.unmoved).toContainEqual({ kind: "lookup", sourceId: 3302, reason: LOOKUP_UNMOVED_TEXT.forbidden, code: "lookup:forbidden" });
    expect(reference(manifest, "lookup", 3302)).toMatchObject({ reason: LOOKUP_UNMOVED_TEXT.forbidden, code: "lookup:forbidden" });
    for (const item of [...manifest.references, ...manifest.unmoved]) {
      if (item.reason === undefined) continue;
      expect(item.code, item.reason).toBeDefined();
      expect(item.code, item.reason).toBe(reasonCodeOf(item.reason));
    }
  });

  it("has one code for each fixed reason text, and one text for each code", () => {
    expect(new Set(Object.values(REASON_TEXT)).size).toBe(REASON_CODES.length);
    for (const code of REASON_CODES) expect(reasonCodeOf(REASON_TEXT[code])).toBe(code);
    expect(reasonCodeOf(REFERENCE_REASON.otherInsurer)).toBe("endorsement:other-insurer");
    expect(reasonCodeOf("Some other text.")).toBeUndefined();
  });

  // The import blocks a reference by the first five codes (BROKEN_CODES in mapping.ts). A swap with a code that does not block
  // would let a broken reference pass.
  it.each([
    [REFERENCE_REASON.otherInsurer, "endorsement:other-insurer"],
    [REFERENCE_REASON.noEndorsement, "endorsement:no-endorsement"],
    [REFERENCE_REASON.noTemplate, "template:no-template"],
    [LOOKUP_UNMOVED_TEXT.forbidden, "lookup:forbidden"],
    [LOOKUP_UNMOVED_TEXT.notFound, "lookup:not-found"],
    [REFERENCE_REASON.outsideCut, "endorsement:outside-cut"],
    [REFERENCE_REASON.templatesUnread, "template:templates-unread"],
    [REFERENCE_REASON.noTemplateId, "template:no-template-id"],
    [RULE_UNMOVED_TEXT.notFound, "rule:not-found"],
    [RULE_UNMOVED_TEXT.unreadable, "rule:unreadable"],
  ])("gives the code of the reason %j", (text, code) => {
    expect(reasonCodeOf(text)).toBe(code);
  });
});

// Slice 10 Task 17: the lookups that a rating names, or that the person picked. No unit of the bundle names them.
describe("lookups from ratings and picks", () => {
  const ratingInput = (fields: Partial<SchemeBundleInput> = {}) =>
    input({
      kinds: ["lookups"],
      rules: [],
      lookups: new Map<number, LookupRead | null | UnreadLookup>([
        [3310, lookup(3310, "Synth Commission Rates")],
        [3311, lookup(3311, "Synth Picked")],
      ]),
      lookupNames: new Map([
        [3310, "Synth Commission Rates"],
        [3311, "Synth Picked"],
      ]),
      lookupSources: {
        ratings: "read",
        lookups: new Map([
          [3310, ["rating", "rating-file"]],
          [3311, ["picked"]],
        ]),
        unresolved: [
          { name: "Synth Absent", why: "missing" },
          { name: "Synth Twin", why: "ambiguous" },
        ],
      },
      ...fields,
    });

  it("holds each such lookup as a lookup unit, lists it as a held reference, and records where it came from", async () => {
    const { manifest, files } = await build(ratingInput());
    expect(unitIds(manifest, "lookup")).toEqual([3310, 3311]);
    expect(reference(manifest, "lookup", 3310)).toEqual({ kind: "lookup", sourceId: 3310, name: "Synth Commission Rates", held: true });
    expect(manifest.lookupSources).toEqual({
      ratings: "read",
      lookups: [
        { sourceId: 3310, from: ["rating", "rating-file"] },
        { sourceId: 3311, from: ["picked"] },
      ],
    });
    expect(manifest.unmoved.filter((item) => item.reason === LOOKUP_UNMOVED_TEXT.notNamed)).toEqual([]);
    expect((await checkBundle(files)).problems).toEqual([]);
  });

  it("holds a lookup that the set and a rating both name once", async () => {
    const { manifest } = await build({
      lookupSources: { ratings: "read", lookups: new Map([[3301, ["rating"]]]), unresolved: [] },
    });
    expect(unitIds(manifest, "lookup")).toEqual([3301, 3302]);
    expect(manifest.lookupSources?.lookups).toEqual([{ sourceId: 3301, from: ["rating"] }]);
  });

  it("lists a name that the account does not have, or has more than once, in unmoved with the reason", async () => {
    const { manifest } = await build(ratingInput());
    expect(manifest.unmoved).toContainEqual({ kind: "lookup", sourceId: "Synth Absent", reason: LOOKUP_UNMOVED_TEXT.ratingMissing, code: "lookup:rating-missing" });
    expect(manifest.unmoved).toContainEqual({ kind: "lookup", sourceId: "Synth Twin", reason: LOOKUP_UNMOVED_TEXT.ratingAmbiguous, code: "lookup:rating-ambiguous" });
  });

  it("makes a cleared rating lookup a reference only, with its columns", async () => {
    const { manifest } = await build(ratingInput({ excluded: [{ kind: "lookup", sourceId: 3310 }] }));
    expect(unitIds(manifest, "lookup")).toEqual([3311]);
    expect(reference(manifest, "lookup", 3310)).toMatchObject({ held: false, code: "lookup:reference-only", lookup: { rowCount: 1 } });
  });

  it("lists a rating lookup that SchemeServe did not find in unmoved", async () => {
    const { manifest } = await build(ratingInput({ lookups: new Map<number, LookupRead | null | UnreadLookup>([[3310, null], [3311, lookup(3311, "Synth Picked")]]) }));
    expect(unitIds(manifest, "lookup")).toEqual([3311]);
    expect(manifest.unmoved).toContainEqual({ kind: "lookup", sourceId: 3310, reason: LOOKUP_UNMOVED_TEXT.notFound, code: "lookup:not-found" });
  });

  it("records a failed read of the ratings, and summary.md warns that the bundle can miss rating lookups", async () => {
    const { manifest } = await build(ratingInput({ lookupSources: { ratings: "unread", lookups: new Map(), unresolved: [] } }));
    expect(manifest.lookupSources).toEqual({ ratings: "unread", lookups: [] });
    expect(bundleSummary(manifest)).toContain(SUMMARY_TEXT.ratingsUnread);
  });

  it("says in summary.md which lookups came from a rating, a rating file, or a pick", async () => {
    const summary = bundleSummary((await build(ratingInput())).manifest);
    expect(summary).toContain("- Lookup 3310 (Synth Commission Rates): a rating of the scheme names it, and a rating file names it.");
    expect(summary).toContain("- Lookup 3311 (Synth Picked): the person picked it.");
    expect(summary).toContain(`- Lookup Synth Absent: ${LOOKUP_UNMOVED_TEXT.ratingMissing}`);
  });

  it("gives no lookup sources without the Lookups kind", async () => {
    const { manifest } = await build(ratingInput({ kinds: ["question-set"] }));
    expect(manifest.lookupSources).toBeUndefined();
    expect(unitIds(manifest, "lookup")).toEqual([]);
  });
});

// Slice 10 Task 17: import matches or creates a lookup that only a rating names, by its exact name.
describe("import of a lookup that only a rating names", () => {
  async function ratingBundle() {
    const result = await buildSchemeBundle(
      input({
        kinds: ["lookups"],
        rules: [],
        lookups: new Map<number, LookupRead | null | UnreadLookup>([[3310, lookup(3310, "Synth Commission Rates")]]),
        lookupNames: new Map([[3310, "Synth Commission Rates"]]),
        lookupSources: { ratings: "read", lookups: new Map([[3310, ["rating"]]]), unresolved: [] },
      }),
    );
    if (!result.ok) throw new Error("expected a bundle");
    return { manifest: result.manifest, records: bundleRecords(result.files, result.manifest) };
  }

  const target = (lookups: { id: number; name: string }[]): MappingTarget => ({
    environment: "dev",
    insurers: [],
    lookups,
    lookupColumns: new Map(lookups.map(({ id }) => [id, [{ position: 0, name: "Code", dataType: "NVarChar" }]])),
    types: undefined,
  });

  it("creates the lookup when the target has no lookup with its name", async () => {
    const { manifest, records } = await ratingBundle();
    const mapping = buildMappings(manifest, records, target([])).find((item) => item.idKind === "lookup" && item.sourceId === 3310);
    expect(mapping).toMatchObject({ state: "create", held: true, name: "Synth Commission Rates" });
  });

  it("uses the target lookup with the exact name and the same columns", async () => {
    const { manifest, records } = await ratingBundle();
    const mapping = buildMappings(manifest, records, target([{ id: 9310, name: "Synth Commission Rates" }])).find((item) => item.idKind === "lookup" && item.sourceId === 3310);
    expect(mapping).toMatchObject({ state: "matched", target: { id: 9310, name: "Synth Commission Rates" } });
  });
});

// Slice 12 Task 2: the ratings that the export read. Plan: docs/specs/doing/slice-12-ratings-plan.md, Task 2.
// Synthetic ratings 6101+, in the shape of GET /ratings/{id}.
describe("buildSchemeBundle and the ratings", () => {
  function ratingRaw(ratingId: number, riskGroupId: number, fields: Json = {}): Json {
    return {
      ratingId,
      isMainRiskGroup: riskGroupId === 0,
      schemeId: 101,
      insurerId: 5,
      riskGroupId,
      recordType: "First Premium",
      effectiveFromDate: "2026-01-01T00:00:00",
      tables: [{ runIndex: 0, rows: [{ conditions: [], actions: [{ name: "SetRate", parameter: `Basic_${riskGroupId}`, value: "1.5", columnIndex: 0 }] }] }],
      ...fields,
    };
  }

  const ratings = [
    { ratingId: 6101, raw: ratingRaw(6101, 0) },
    { ratingId: 6102, raw: ratingRaw(6102, 12) },
    { ratingId: 6103, unread: "read-failed" as const },
    { ratingId: 6104, raw: { ratingId: 6104, tables: "synthetic" } },
  ];

  it("holds each rating record in a ratings batch after the question set, with its manifest entry", async () => {
    const { manifest, files } = await build({ kinds: ["question-set", "ratings"], ratings });
    expect(unitIds(manifest, "rating")).toEqual([6101, 6102]);
    expect(manifest.ratings?.map(({ sourceId }) => sourceId)).toEqual([6101, 6102]);
    expect(batch(files, "ratings-1.json").map(({ unit }) => unit.sourceId)).toEqual([6101, 6102]);
    expect(manifest.batches.find((item) => item.file === "ratings-1.json")?.dependsOn).toEqual([QUESTION_SET_BATCH]);
    expect(reference(manifest, "risk-group", 12)).toMatchObject({ name: "Contents", held: true });
  });

  it("puts a failed read and a rating in another form in unmoved with the reason", async () => {
    const { manifest } = await build({ kinds: ["question-set", "ratings"], ratings });
    expect(manifest.unmoved.filter((item) => item.kind === "rating")).toEqual([
      { kind: "rating", sourceId: 6103, reason: RATING_UNMOVED_TEXT.readFailed, code: "rating:read-failed" },
      { kind: "rating", sourceId: 6104, reason: RATING_UNMOVED_TEXT.unreadable, code: "rating:unreadable" },
    ]);
  });

  // The rating record and the lookups of the ratings come from one read, but each has its own check. A read that
  // ratingItemsOf cannot read sets lookupSources to "unread". The rating still goes when ratingRecord can read it.
  it("holds a rating while lookupSources says that a rating was not read for its lookups", async () => {
    const { manifest } = await build({
      kinds: ["question-set", "lookups", "ratings"],
      ratings: [{ ratingId: 6101, raw: ratingRaw(6101, 0) }],
      lookupSources: { ratings: "unread", lookups: new Map(), unresolved: [] },
    });
    expect(unitIds(manifest, "rating")).toEqual([6101]);
    expect(manifest.lookupSources?.ratings).toBe("unread");
    expect(manifest.unmoved.filter((item) => item.kind === "rating")).toEqual([]);
  });

  // Slice 12 Task 3: the cut of the ratings. A set with a second risk group, Buildings (13), and ratings of each
  // risk group and of each insurer.
  function setWithBuildings(): Json {
    const set = rawSet();
    (set.riskGroups as Json[]).push({ ...(set.riskGroups as Json[])[1], id: 13, name: "Buildings", position: 2, defaultInsurer: 0 });
    return set;
  }
  const cutRatings = [
    { ratingId: 6101, raw: ratingRaw(6101, 0) },
    { ratingId: 6102, raw: ratingRaw(6102, 12) },
    { ratingId: 6105, raw: ratingRaw(6105, 13) },
    { ratingId: 6106, raw: ratingRaw(6106, 0, { insurerId: 6 }) },
    { ratingId: 6107, raw: ratingRaw(6107, 13, { insurerId: 6 }) },
    { ratingId: 6103, unread: "read-failed" as const },
  ];

  it("keeps the main ratings and the ratings of a chosen risk group in a cut by risk group", async () => {
    const { manifest, files } = await build({ kinds: ["question-set", "ratings"], set: setWithBuildings(), ratings: cutRatings, riskGroups: ["Contents"] });
    expect(unitIds(manifest, "rating")).toEqual([6101, 6102, 6106]);
    expect(manifest.ratings?.map(({ sourceId }) => sourceId)).toEqual([6101, 6102, 6106]);
    expect(batch(files, "ratings-1.json").map(({ unit }) => unit.sourceId)).toEqual([6101, 6102, 6106]);
  });

  it("keeps the ratings of the chosen insurers in a cut by insurer", async () => {
    const { manifest } = await build({ kinds: ["question-set", "ratings"], set: setWithBuildings(), ratings: cutRatings, insurers: [6] });
    expect(unitIds(manifest, "rating")).toEqual([6106, 6107]);
  });

  it("applies the cut by risk group and the cut by insurer together", async () => {
    const { manifest } = await build({ kinds: ["question-set", "ratings"], set: setWithBuildings(), ratings: cutRatings, riskGroups: ["Buildings"], insurers: [5] });
    expect(unitIds(manifest, "rating")).toEqual([6101, 6105]);
  });

  // As for a rule of an insurer that the cut leaves out, a rating that the cut leaves out gets no unmoved entry. A
  // failed read gives no insurer or risk group, so the cut cannot place it, and it stays in unmoved.
  it("gives no unmoved entry for a rating that the cut leaves out, and keeps a failed read in unmoved", async () => {
    const { manifest } = await build({ kinds: ["question-set", "ratings"], set: setWithBuildings(), ratings: cutRatings, riskGroups: ["Contents"], insurers: [5] });
    expect(unitIds(manifest, "rating")).toEqual([6101, 6102]);
    expect(manifest.unmoved.filter((item) => item.kind === "rating")).toEqual([
      { kind: "rating", sourceId: 6103, reason: RATING_UNMOVED_TEXT.readFailed, code: "rating:read-failed" },
    ]);
  });

  it("holds every rating with no cut", async () => {
    const { manifest } = await build({ kinds: ["question-set", "ratings"], set: setWithBuildings(), ratings: cutRatings });
    expect(unitIds(manifest, "rating")).toEqual([6101, 6102, 6105, 6106, 6107]);
  });

  it("holds no rating without the Ratings kind", async () => {
    const { manifest } = await build({ kinds: ["question-set"], ratings });
    expect(unitIds(manifest, "rating")).toEqual([]);
    expect(manifest.ratings).toBeUndefined();
    expect(manifest.unmoved.filter((item) => item.kind === "rating")).toEqual([]);
  });
});
