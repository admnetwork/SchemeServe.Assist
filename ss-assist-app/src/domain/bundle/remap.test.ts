import { describe, expect, it } from "vitest";
import { addEntry, emptyImportMap, type ImportMap } from "./import-map";
import { mappingKey } from "./mapping";
import { questionSetRecords } from "./question-set";
import { mapResolver, remapRecord, type Resolve } from "./remap";
import { ruleRecord } from "./rules";
import type { BundleRecord, IdKind, SourceId } from "./types";

// Slice 7 Task 11: remap rewrites a record body from source ids to target ids, at its slots only. Every value here is
// synthetic. Each target id is its source id plus OFFSET, so that a leaked source id fails a test. The exceptions are
// SAME_ID_KINDS (condition and action types) and insurer 0.
// Source ids: scheme 101, insurer 5, rule 4001, conditions 5001+, actions 6001+, parameters 7001+, lookups 3301+,
// templates 8401+, risk groups 9501+, condition type 52, action types 3, 23, 9, 6.

const OFFSET = 1000;
type Json = Record<string, unknown>;

function mapOf(items: [IdKind, SourceId][]): ImportMap {
  let map = emptyImportMap("b-remap", "dev");
  for (const [idKind, sourceId] of items) {
    map = addEntry(map, { key: mappingKey(idKind, sourceId), idKind, sourceId, name: "", targetId: Number(sourceId) + OFFSET, how: "created" });
  }
  return map;
}

const FULL_MAP = mapOf([
  ["scheme", 101],
  ["insurer", 5],
  ["lookup", 3301],
  ["lookup", 3302],
  ["template", 8401],
  ["risk-group", 9501],
  ["risk-group", 9502],
  ["risk-group", 9503],
]);

function parameter(parameterValueId: number, name: string, value: string | null): Json {
  return { name, value, parameterValueId };
}

function rawRule(insurerId = 5): Json {
  return {
    schemeId: 101,
    insurerId,
    enabled: true,
    priority: 10,
    caseRecordType: "All",
    caseRecordStatus: "Quotation",
    ruleId: 4001,
    masterAccountId: 7,
    createdByIP: "0.0.0.0",
    createdById: 1,
    createdDate: "2026-01-01T00:00:00",
    conditions: [
      { conditionId: 5001, conditionTypeId: 52, conditionTypeName: "Formula", operator: "In_File", testValue: "3301", parameters: [parameter(7001, "ColumnIndex", "1")] },
      { conditionId: 5002, conditionTypeId: 52, conditionTypeName: "Formula", operator: "Not_In_File", testValue: "DATALOOKUP_ID_3302", parameters: [] },
      {
        conditionId: 5003,
        conditionTypeId: 52,
        conditionTypeName: "Formula",
        operator: "Equal_To",
        // A number that only looks like an id: no slot, so it must not change.
        testValue: "13,3",
        parameters: [parameter(7002, "FormulaOne", "RISKGROUP_ID_9501_MinCommission > 1 + CommissionFromInsurer_9502_Rate")],
      },
    ],
    actions: [
      // AuthLevel 5 is the number of the source insurer, with no slot. It must not change.
      { actionId: 6001, actionTypeId: 3, actionTypeName: "Include Endorsement", parameters: [parameter(7101, "EndorsementValue", "END1/END2"), parameter(7102, "AuthLevel", "5")] },
      {
        actionId: 6002,
        actionTypeId: 23,
        actionTypeName: "Generate Document",
        parameters: [parameter(7103, "DocumentName", "Schedule 8401"), parameter(7104, "EmailTemplateSystemName", "x DOCUMENTTEMPLATE_ID_8401 y")],
      },
      { actionId: 6003, actionTypeId: 9, actionTypeName: "Set Risk Group Commission", parameters: [parameter(7105, "RiskGroup", "9502"), parameter(7106, "Commission", "15")] },
      // RiskGroup of an action that is not a commission action holds no id.
      { actionId: 6004, actionTypeId: 6, actionTypeName: "Refer", parameters: [parameter(7107, "RiskGroup", "9503"), parameter(7108, "Reason", "Check 3301 and TotalCommission_9501")] },
    ],
  };
}

function ruleOf(raw: Json = rawRule()): BundleRecord {
  const result = ruleRecord(raw, new Set([9501, 9502, 9503]));
  if (!result.ok) throw new Error(`no rule: ${result.reason}`);
  return result.record;
}

function remapped(record: BundleRecord, resolve: Resolve = mapResolver(FULL_MAP)): Json {
  const result = remapRecord(record, resolve);
  if (!result.ok) throw new Error(`blocked: ${JSON.stringify(result.blocked)}`);
  return result.body as Json;
}

const conditions = (body: Json) => body.conditions as Json[];
const actions = (body: Json) => body.actions as Json[];
const params = (item: Json) => item.parameters as Json[];

describe("remapRecord on a rule", () => {
  it("gives the target scheme and insurer, and keeps the condition and action type ids (SAME_ID_KINDS)", () => {
    const body = remapped(ruleOf());
    expect(body.schemeId).toBe(101 + OFFSET);
    expect(body.insurerId).toBe(5 + OFFSET);
    expect(conditions(body).map((item) => item.conditionTypeId)).toEqual([52, 52, 52]);
    expect(actions(body).map((item) => item.actionTypeId)).toEqual([3, 23, 9, 6]);
  });

  it("keeps insurer 0, any insurer, as 0 with no map entry", () => {
    const body = remapped(ruleOf(rawRule(0)), mapResolver(mapOf([["scheme", 101], ["lookup", 3301], ["lookup", 3302], ["template", 8401], ["risk-group", 9501], ["risk-group", 9502]])));
    expect(body.insurerId).toBe(0);
  });

  it("gives the target lookup in an In_File test value and in a DATALOOKUP_ID_ token", () => {
    const body = remapped(ruleOf());
    expect(conditions(body)[0].testValue).toBe("4301");
    expect(conditions(body)[1].testValue).toBe("DATALOOKUP_ID_4302");
  });

  it("gives the target risk group in a RISKGROUP_ID_ token, a commission name, and the RiskGroup of a commission action", () => {
    const body = remapped(ruleOf());
    expect(params(conditions(body)[2])[0].value).toBe("RISKGROUP_ID_10501_MinCommission > 1 + CommissionFromInsurer_10502_Rate");
    expect(params(actions(body)[2])[0].value).toBe("10502");
  });

  it("gives the target template in a DOCUMENTTEMPLATE_ID_ token, and keeps the DocumentName", () => {
    const body = remapped(ruleOf());
    expect(params(actions(body)[1])).toEqual([
      { name: "DocumentName", value: "Schedule 8401" },
      { name: "EmailTemplateSystemName", value: "x DOCUMENTTEMPLATE_ID_9401 y" },
    ]);
  });

  it("does not change a number that only looks like an id", () => {
    const body = remapped(ruleOf());
    expect(conditions(body)[2].testValue).toBe("13,3");
    expect(params(conditions(body)[0])).toEqual([{ name: "ColumnIndex", value: "1" }]);
    expect(params(actions(body)[0])).toEqual([
      { name: "EndorsementValue", value: "END1/END2" },
      { name: "AuthLevel", value: "5" },
    ]);
    expect(params(actions(body)[2])[1]).toEqual({ name: "Commission", value: "15" });
    expect(params(actions(body)[3])).toEqual([
      { name: "RiskGroup", value: "9503" },
      { name: "Reason", value: "Check 3301 and TotalCommission_9501" },
    ]);
    expect(body.priority).toBe(10);
  });

  it("sends none of the ids that Core sets, and does not change the record", () => {
    const record = ruleOf();
    const before = JSON.stringify(record);
    const text = JSON.stringify(remapped(record));
    for (const id of ["4001", "5001", "6001", "7101", "parameterValueId", "conditionId", "actionId", "ruleId"]) expect(text).not.toContain(id);
    expect(JSON.stringify(record)).toBe(before);
  });

  it("blocks each id with no target, and never falls back to the source value", () => {
    const result = remapRecord(ruleOf(), mapResolver(mapOf([["scheme", 101], ["insurer", 5], ["lookup", 3301], ["template", 8401], ["risk-group", 9501]])));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.blocked.map(({ path, idKind, sourceId, why }) => [path, idKind, sourceId, why])).toEqual([
      ["conditions.1.testValue", "lookup", 3302, "no-target"],
      ["conditions.2.parameters.0.value", "risk-group", 9502, "no-target"],
      ["actions.2.parameters.0.value", "risk-group", 9502, "no-target"],
    ]);
    expect("body" in result).toBe(false);
  });

  it("blocks a scheme with no target: the scheme is never a fallback either", () => {
    const result = remapRecord(ruleOf(), mapResolver(mapOf([["insurer", 5], ["lookup", 3301], ["lookup", 3302], ["template", 8401], ["risk-group", 9501], ["risk-group", 9502]])));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.blocked).toEqual([{ path: "schemeId", idKind: "scheme", sourceId: 101, name: "", why: "no-target" }]);
  });
});

describe("remapRecord on text slots", () => {
  const record = (text: string, slots: BundleRecord["sourceIds"]): BundleRecord => ({ unit: { kind: "page", sourceId: "p-1" }, sourceIds: slots, body: { questions: [{ name: "Q", formula: text }] } });
  const formula = (body: Json) => ((body.questions as Json[])[0] as Json).formula;

  it("replaces each id at its own offset, also when the new id is longer", () => {
    const text = "DATALOOKUP_ID_3 + DATALOOKUP_ID_13 + 3";
    const body = remapped(
      record(text, [
        { path: "questions.0.formula", idKind: "lookup", sourceId: 3, match: "DATALOOKUP_ID_3", at: 0 },
        { path: "questions.0.formula", idKind: "lookup", sourceId: 13, match: "DATALOOKUP_ID_13", at: 18 },
      ]),
      mapResolver(mapOf([["lookup", 3], ["lookup", 13]])),
    );
    expect(formula(body)).toBe("DATALOOKUP_ID_1003 + DATALOOKUP_ID_1013 + 3");
  });

  it("replaces only the slot at its offset, not the same digits elsewhere", () => {
    const body = remapped(record("13,3", [{ path: "questions.0.formula", idKind: "lookup", sourceId: 3, match: "3", at: 3 }]), mapResolver(mapOf([["lookup", 3]])));
    expect(formula(body)).toBe("13,1003");
  });

  it("keeps a lower-case lookup token in its own case", () => {
    const body = remapped(record("datalookup_id_3", [{ path: "questions.0.formula", idKind: "lookup", sourceId: 3, match: "datalookup_id_3", at: 0 }]), mapResolver(mapOf([["lookup", 3]])));
    expect(formula(body)).toBe("datalookup_id_1003");
  });

  it("blocks a slot whose text at the offset is not its match", () => {
    const result = remapRecord(record("DATALOOKUP_ID_4", [{ path: "questions.0.formula", idKind: "lookup", sourceId: 3, match: "DATALOOKUP_ID_3", at: 0 }]), mapResolver(mapOf([["lookup", 3]])));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.blocked[0].why).toBe("slot-mismatch");
  });

  it("blocks a match whose last digits are not the source id", () => {
    const result = remapRecord(record("DATALOOKUP_ID_3", [{ path: "questions.0.formula", idKind: "lookup", sourceId: 4, match: "DATALOOKUP_ID_3", at: 0 }]), mapResolver(mapOf([["lookup", 4]])));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.blocked[0].why).toBe("slot-mismatch");
  });

  it("blocks a whole-value slot whose body value is not the source id", () => {
    const result = remapRecord(
      { unit: { kind: "rule", sourceId: 1 }, sourceIds: [{ path: "insurerId", idKind: "insurer", sourceId: 5 }], body: { insurerId: 6 } },
      mapResolver(mapOf([["insurer", 5]])),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.blocked[0].why).toBe("slot-mismatch");
  });
});

describe("remapRecord: slots that do not fit (review O3, O4)", () => {
  it("blocks a whole-value slot whose path names no value, unless Core sets the id", () => {
    const record: BundleRecord = { unit: { kind: "rule", sourceId: 1 }, sourceIds: [{ path: "insurerId", idKind: "insurer", sourceId: 5 }], body: {} };
    const result = remapRecord(record, mapResolver(mapOf([["insurer", 5]])));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.blocked[0]).toMatchObject({ path: "insurerId", why: "slot-mismatch" });
    const coreSet: BundleRecord = { unit: { kind: "rule", sourceId: 1 }, sourceIds: [{ path: "ruleId", idKind: "rule", sourceId: 1 }], body: {} };
    expect(remapRecord(coreSet, mapResolver(mapOf([]))).ok).toBe(true);
  });

  it("blocks the record when two text slots on one path overlap", () => {
    const record: BundleRecord = {
      unit: { kind: "page", sourceId: "p-1" },
      sourceIds: [
        { path: "questions.0.formula", idKind: "lookup", sourceId: 3, match: "DATALOOKUP_ID_3", at: 0 },
        { path: "questions.0.formula", idKind: "lookup", sourceId: 3, match: "3", at: 14 },
      ],
      body: { questions: [{ formula: "DATALOOKUP_ID_3" }] },
    };
    const result = remapRecord(record, mapResolver(mapOf([["lookup", 3]])));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.blocked.some(({ why }) => why === "slot-mismatch")).toBe(true);
  });
});

describe("remapRecord on a question set", () => {
  const set: Json = {
    schemeId: 101,
    questionSetId: 77,
    riskGroups: [
      { id: 9501, name: "Buildings", defaultInsurer: 5, modifiers: [{ name: "Loading", insurerValues: [{ insurerId: 5, value: 1 }, { insurerId: 0, value: 2 }] }] },
      { id: 9502, name: "Contents", defaultInsurer: 0 },
    ],
    questionPages: [
      {
        questionPageId: "p-1",
        questions: [
          { name: "Postcode", fileLookup: "3301", privacyDocumentTemplateId: "8401" },
          { name: "Total", formula: "Commission_9501 + TotalCommission_9501 + 5" },
        ],
      },
    ],
  };

  it("gives the target insurer, lookup, template, and risk group, and keeps 0 and the numbers that only look like ids", () => {
    const { records } = questionSetRecords(set);
    const map = mapOf([["insurer", 5], ["lookup", 3301], ["template", 8401], ["risk-group", 9501]]);
    const settings = remapped(records[0], mapResolver(map));
    expect(settings.riskGroups).toEqual([
      { name: "Buildings", defaultInsurer: 1005, modifiers: [{ name: "Loading", insurerValues: [{ insurerId: 1005, value: 1 }, { insurerId: 0, value: 2 }] }] },
      { name: "Contents", defaultInsurer: 0 },
    ]);
    const page = remapped(records[1], mapResolver(map));
    expect(page.questions).toEqual([
      { name: "Postcode", fileLookup: "4301", privacyDocumentTemplateId: "9401" },
      { name: "Total", formula: "Commission_10501 + TotalCommission_9501 + 5" },
    ]);
  });

  it("skips the ids that Core sets and that the body no longer holds, such as the risk-group id", () => {
    const { records } = questionSetRecords(set);
    // No risk-group entry: the riskGroups[].id slots name fields that the body does not hold, so they do not block.
    const result = remapRecord(records[0], mapResolver(mapOf([["insurer", 5]])));
    expect(result.ok).toBe(true);
  });
});

describe("mapResolver", () => {
  it("gives the same id for SAME_ID_KINDS, 0 for insurer 0, and the map entry for the rest", () => {
    const resolve = mapResolver(mapOf([["lookup", 3]]));
    expect(resolve("condition-type", 52)).toBe(52);
    expect(resolve("action-type", 9)).toBe(9);
    expect(resolve("primary-category", 4)).toBe(4);
    expect(resolve("insurer", 0)).toBe(0);
    expect(resolve("lookup", 3)).toBe(1003);
    expect(resolve("lookup", 4)).toBeUndefined();
    expect(resolve("risk-group", 0)).toBeUndefined();
    // A number and the same digits as text are different ids.
    expect(resolve("lookup", "3")).toBeUndefined();
  });
});
