import { describe, expect, it } from "vitest";
import { documentNames, endorsementIdentifiers, ruleListEntries, ruleRecord } from "./rules";
import { slotProblems } from "./slots";
import type { SourceIdSlot } from "./types";

// The record of one rule in a bundle. Plan: docs/specs/doing/slice-7-scheme-export-import-plan.md, Task 4.
// The rule is a synthetic single read, GET /rules/{id}, in the shape of RulesApi/Models/Rule.cs:78-101 with
// RuleCondition (RuleCondition.cs:81-109) and RuleAction (RuleAction.cs:57-85). No value comes from inputs/.
//
// The ids expose a leak: each kind has its own range, and the test values hold numbers that only look like ids.
// Scheme 101, insurer 5, rule 4001, conditions 5001+, actions 6001+, parameters 7001+, lookups 3301+, templates 8401+,
// risk groups 9501+, condition type 52, action types 3, 23, 9.

type Json = Record<string, unknown>;

function parameter(parameterValueId: number, name: string, value: string | null): Json {
  return { name, value, parameterValueId };
}

function condition(conditionId: number, fields: Json): Json {
  return {
    conditionTypeId: 52,
    operator: "Equal_To",
    testValue: "",
    conditionId,
    conditionTypeName: "Formula",
    parameters: [],
    createdByIP: "0.0.0.0",
    createdById: 1,
    createdDate: "2026-01-01T00:00:00",
    ...fields,
  };
}

function action(actionId: number, fields: Json): Json {
  return {
    actionTypeId: 3,
    actionId,
    actionTypeName: "Include Endorsement",
    parameters: [],
    createdByIP: "0.0.0.0",
    createdById: 1,
    createdDate: "2026-01-01T00:00:00",
    ...fields,
  };
}

function rawRule(fields: Json = {}): Json {
  return {
    schemeId: 101,
    insurerId: 5,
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
      condition(5001, { operator: "In_File", testValue: "3301", parameters: [parameter(7001, "QuestionName", "Postcode"), parameter(7002, "ColumnIndex", "1")] }),
      condition(5002, { operator: "Not_In_File", testValue: "DATALOOKUP_ID_3302" }),
      condition(5003, { operator: "Equal_To", testValue: "13,3", parameters: [parameter(7003, "FormulaOne", "RISKGROUP_ID_9501_MinCommission > 1")] }),
      // A deleted condition. Its test value holds a lookup token, so a leak shows in the slots.
      condition(5004, { operator: "In_File", testValue: "DATALOOKUP_ID_3399", deletedById: 9, deletedDate: "2026-02-01T00:00:00" }),
    ],
    actions: [
      action(6001, { parameters: [parameter(7101, "EndorsementValue", "END1,END2/END3"), parameter(7102, "AuthLevel", "5")] }),
      action(6002, {
        actionTypeId: 23,
        actionTypeName: "Generate Document",
        parameters: [parameter(7103, "DocumentName", "Schedule"), parameter(7104, "EmailTemplateSystemName", "x DOCUMENTTEMPLATE_ID_8401 y")],
      }),
      action(6003, { actionTypeId: 9, actionTypeName: "Set Risk Group Commission", parameters: [parameter(7105, "RiskGroup", "9502"), parameter(7106, "Commission", "15")] }),
      action(6004, { actionTypeId: 6, actionTypeName: "Refer", parameters: [parameter(7107, "RiskGroup", "9503"), parameter(7108, "Reason", "Check 3301")] }),
      // A deleted action, with only a deleted date.
      action(6005, { parameters: [parameter(7109, "EndorsementValue", "GONE")], deletedDate: "2026-02-01T00:00:00" }),
    ],
    ...fields,
  };
}

function built(raw: unknown = rawRule()) {
  const result = ruleRecord(raw);
  if (!result.ok) throw new Error("expected a record");
  return result;
}

function slotsAt(slots: readonly SourceIdSlot[], path: string): SourceIdSlot[] {
  return slots.filter((slot) => slot.path === path);
}

describe("ruleRecord", () => {
  it("keeps the rule as a create body, less the fields that Core sets", () => {
    const { record } = built();
    expect(record.unit).toEqual({ kind: "rule", sourceId: 4001 });
    const body = record.body as Json;
    expect(Object.keys(body)).toEqual(["schemeId", "insurerId", "enabled", "priority", "caseRecordType", "caseRecordStatus", "conditions", "actions"]);
    expect((body.conditions as Json[])[0]).toEqual({
      conditionTypeId: 52,
      operator: "In_File",
      testValue: "3301",
      parameters: [
        { name: "QuestionName", value: "Postcode" },
        { name: "ColumnIndex", value: "1" },
      ],
    });
    expect((body.actions as Json[])[0]).toEqual({
      actionTypeId: 3,
      parameters: [
        { name: "EndorsementValue", value: "END1,END2/END3" },
        { name: "AuthLevel", value: "5" },
      ],
    });
  });

  it("leaves out a deleted condition and a deleted action (R9), and counts them", () => {
    const { record, deleted } = built();
    const text = JSON.stringify(record);
    expect(text).not.toContain("3399");
    expect(text).not.toContain("GONE");
    expect(text).not.toContain("5004");
    expect(text).not.toContain("6005");
    expect(text).not.toContain("7109");
    expect(deleted).toEqual({ conditions: 1, actions: 1 });
    expect((record.body as Json).conditions).toHaveLength(3);
    expect((record.body as Json).actions).toHaveLength(4);
  });

  it("keeps the name of each condition and action type beside its id", () => {
    const { sourceIds } = built().record;
    expect(slotsAt(sourceIds, "conditions.0.conditionTypeId")).toEqual([{ path: "conditions.0.conditionTypeId", idKind: "condition-type", sourceId: 52, name: "Formula" }]);
    expect(slotsAt(sourceIds, "actions.1.actionTypeId")).toEqual([{ path: "actions.1.actionTypeId", idKind: "action-type", sourceId: 23, name: "Generate Document" }]);
    expect(slotsAt(sourceIds, "actions.2.actionTypeId")).toEqual([{ path: "actions.2.actionTypeId", idKind: "action-type", sourceId: 9, name: "Set Risk Group Commission" }]);
  });

  it("keeps a slot for the scheme, a named insurer, and each id that Core sets", () => {
    const { sourceIds } = built().record;
    expect(slotsAt(sourceIds, "schemeId")).toEqual([{ path: "schemeId", idKind: "scheme", sourceId: 101 }]);
    expect(slotsAt(sourceIds, "insurerId")).toEqual([{ path: "insurerId", idKind: "insurer", sourceId: 5 }]);
    expect(slotsAt(sourceIds, "ruleId")).toEqual([{ path: "ruleId", idKind: "rule", sourceId: 4001 }]);
    expect(slotsAt(sourceIds, "conditions.1.conditionId")).toEqual([{ path: "conditions.1.conditionId", idKind: "condition", sourceId: 5002 }]);
    expect(slotsAt(sourceIds, "actions.3.actionId")).toEqual([{ path: "actions.3.actionId", idKind: "action", sourceId: 6004 }]);
    expect(slotsAt(sourceIds, "actions.0.parameters.1.parameterValueId")).toEqual([{ path: "actions.0.parameters.1.parameterValueId", idKind: "parameter", sourceId: 7102 }]);
  });

  it("gives no insurer slot to a rule under any insurer (0)", () => {
    expect(slotsAt(built(rawRule({ insurerId: 0 })).record.sourceIds, "insurerId")).toEqual([]);
  });

  it("finds the lookup id in the test value of In_File and Not_In_File", () => {
    const { sourceIds } = built().record;
    expect(slotsAt(sourceIds, "conditions.0.testValue")).toEqual([{ path: "conditions.0.testValue", idKind: "lookup", sourceId: 3301, match: "3301", at: 0 }]);
    expect(slotsAt(sourceIds, "conditions.1.testValue")).toEqual([
      { path: "conditions.1.testValue", idKind: "lookup", sourceId: 3302, match: "DATALOOKUP_ID_3302", at: 0 },
    ]);
  });

  it("finds the id tokens in any parameter value", () => {
    const { sourceIds } = built().record;
    expect(slotsAt(sourceIds, "conditions.2.parameters.0.value")).toEqual([
      { path: "conditions.2.parameters.0.value", idKind: "risk-group", sourceId: 9501, match: "RISKGROUP_ID_9501", at: 0 },
    ]);
    expect(slotsAt(sourceIds, "actions.1.parameters.1.value")).toEqual([
      { path: "actions.1.parameters.1.value", idKind: "template", sourceId: 8401, match: "DOCUMENTTEMPLATE_ID_8401", at: 2 },
    ]);
  });

  it("finds the risk-group id in RiskGroup of a commission action only", () => {
    const { sourceIds } = built().record;
    expect(slotsAt(sourceIds, "actions.2.parameters.0.value")).toEqual([
      { path: "actions.2.parameters.0.value", idKind: "risk-group", sourceId: 9502, match: "9502", at: 0 },
    ]);
    expect(slotsAt(sourceIds, "actions.3.parameters.0.value")).toEqual([]);
  });

  it("claims no number that only looks like an id", () => {
    const { sourceIds } = built().record;
    for (const path of [
      "conditions.2.testValue",
      "conditions.0.parameters.1.value",
      "actions.0.parameters.1.value",
      "actions.2.parameters.1.value",
      "actions.3.parameters.1.value",
    ]) {
      expect(slotsAt(sourceIds, path)).toEqual([]);
    }
  });

  it("gives slots that fit the body", () => {
    expect(slotProblems("rules-1.json", [built().record])).toEqual([]);
  });

  it("refuses a rule that does not have the shape of a rule", () => {
    expect(ruleRecord({ ruleId: "x" }).ok).toBe(false);
    expect(ruleRecord(null).ok).toBe(false);
  });
});

describe("the names that a rule uses", () => {
  it("gives each endorsement identifier of the endorsement actions, split on , and /", () => {
    expect(endorsementIdentifiers(built().rule)).toEqual(["END1", "END2", "END3"]);
  });

  it("gives each document name of the document actions", () => {
    expect(documentNames(built().rule)).toEqual(["Schedule"]);
  });
});

describe("ruleListEntries", () => {
  it("gives the rule id and the insurer id of each rule of the list, in order", () => {
    expect(ruleListEntries([rawRule(), rawRule({ ruleId: 4002, insurerId: 0 })])).toEqual([
      { ruleId: 4001, insurerId: 5 },
      { ruleId: 4002, insurerId: 0 },
    ]);
  });

  it("gives undefined for a list that it cannot read", () => {
    expect(ruleListEntries({})).toBeUndefined();
    expect(ruleListEntries([{ ruleId: 1 }])).toBeUndefined();
  });
});
