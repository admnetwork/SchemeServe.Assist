import { describe, expect, it } from "vitest";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { DEFAULT_BATCH_LIMITS } from "./batch";
import { DEFAULT_HISTORIC_CUT, HISTORIC_TEXT } from "./historic";
import { checkBundle } from "./check";
import { QUESTION_SET_BATCH } from "./question-set";
import { bundleSummary } from "./summary";
import {
  buildSchemeBundle,
  ENDORSEMENTS_BATCH,
  lookupIdsToRead,
  LOOKUP_UNMOVED_TEXT,
  type UnreadLookup,
  LOOKUPS_BATCH,
  REFERENCE_REASON,
  RULE_UNMOVED_TEXT,
  RULES_BATCH,
  type LookupRead,
  type RuleRead,
  type SchemeBundleInput,
} from "./scheme";
import { REFERENCE_KINDS, type BatchFile, type BundleRecord, type Manifest, type ReferenceKind } from "./types";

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
      reason: REFERENCE_REASON.outsideCut,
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
      reason: REFERENCE_REASON.otherInsurer,
    });
  });

  it("lists a rule whose In_File test value is not a lookup id as unmoved", async () => {
    const { manifest } = await build();
    expect(manifest.unmoved).toContainEqual({ kind: "rule", sourceId: 4006, reason: RULE_UNMOVED_TEXT.lookupTestValue });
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

  it("lists a document name with no template, and says when Assist could not read the template list", async () => {
    const none = await build({ templates: [] });
    expect(none.manifest.references).toContainEqual({ kind: "template", sourceId: null, byName: true, name: "Schedule", held: false, reason: REFERENCE_REASON.noTemplate });
    const unread = await build({ templates: undefined });
    expect(unread.manifest.references).toContainEqual({
      kind: "template",
      sourceId: null,
      byName: true,
      name: "Schedule",
      held: false,
      reason: REFERENCE_REASON.templatesUnread,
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
    expect(manifest.unmoved).toContainEqual({ kind: "rule", sourceId: 4004, reason: RULE_UNMOVED_TEXT.notFound });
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
      reason: REFERENCE_REASON.noEndorsement,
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
      reason: LOOKUP_UNMOVED_TEXT.referenceOnly,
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
    expect(manifest.unmoved).toContainEqual({ kind: "lookup", sourceId: 3302, reason: LOOKUP_UNMOVED_TEXT.unstableOrder });
    expect(reference(manifest, "lookup", 3302)).toEqual({ kind: "lookup", sourceId: 3302, name: "Postcodes", held: false, reason: LOOKUP_UNMOVED_TEXT.unstableOrder });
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
    expect(manifest.unmoved).toContainEqual({ kind: "lookup", sourceId: 3302, reason: LOOKUP_UNMOVED_TEXT.forbidden });
    expect(reference(manifest, "lookup", 3302)).toEqual({ kind: "lookup", sourceId: 3302, name: "Postcodes", held: false, reason: LOOKUP_UNMOVED_TEXT.forbidden });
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
    expect(manifest.unmoved).toContainEqual({ kind: "lookup", sourceId: 3302, reason: LOOKUP_UNMOVED_TEXT.notFound });
    expect(reference(manifest, "lookup", 3302)).toEqual({ kind: "lookup", sourceId: 3302, name: "Postcodes", held: false, reason: LOOKUP_UNMOVED_TEXT.notFound });
    expect(LOOKUP_UNMOVED_TEXT.notFound).toBe("SchemeServe did not find this lookup (404). It may have been deleted.");
  });
});

describe("buildSchemeBundle and the lookups that the cut does not need", () => {
  it("lists a lookup that only a rule outside the insurer cut names", async () => {
    const { manifest } = await build({ insurers: [6] });
    expect(unitIds(manifest, "lookup")).toEqual([3301]);
    expect(manifest.unmoved).toContainEqual({ kind: "lookup", sourceId: 3302, name: "Postcodes", reason: LOOKUP_UNMOVED_TEXT.notNamed });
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
    expect(manifest.unmoved).toContainEqual({ kind: "rule", sourceId: 4003, reason: HISTORIC_TEXT["other-insurer"] });
    // Rule 4002, under any insurer, names END6, so 2202 stays. No kept rule uses OTHER6.
    expect(unitIds(manifest, "endorsement")).toEqual([2201, 2202, 2204]);
    expect(manifest.unmoved).toContainEqual({ kind: "endorsement", sourceId: 2203, reason: HISTORIC_TEXT["other-insurer-endorsement"] });
    expect(result.historic).toContainEqual({ kind: "endorsement", sourceId: 2203, signal: "other-insurer-endorsement", name: "OTHER6", insurer: "insurer 6", leftOut: true });
    expect(result.choices.some((item) => item.kind === "endorsement" && item.sourceId === 2203)).toBe(false);
  });

  it("lists a lookup that only a left-out historic rule names, so that the bundle accounts for every lookup read", async () => {
    const historicRules = rules().map((read) => (read.ruleId === 4003 ? { ...read, raw: rule(4003, 6, { conditions: [inFile(5003, 3303)] }) } : read));
    const lookups = new Map<number, LookupRead | null>([...(input().lookups ?? new Map()), [3303, lookup(3303, "Old flood list")]] as [number, LookupRead | null][]);
    const { manifest } = await build({ ...ONE_INSURER, rules: historicRules, lookups, historic: DEFAULT_HISTORIC_CUT });
    expect(manifest.unmoved).toContainEqual({ kind: "lookup", sourceId: 3303, name: "Old flood list", reason: LOOKUP_UNMOVED_TEXT.notNamed });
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
    expect(out.manifest.unmoved).toContainEqual({ kind: "rule", sourceId: 4005, reason: HISTORIC_TEXT.disabled });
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
