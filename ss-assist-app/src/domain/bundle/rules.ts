import { DOCUMENT_ACTION_TYPES, DOCUMENT_NAME } from "../rules/document-actions";
import { parseRules } from "../rules/parse";
import type { Rule, RuleParameter } from "../rules/types";
import { DIGITS, idOf, tokenSlots } from "./question-set";
import type { BundleRecord, SourceId, SourceIdSlot } from "./types";

// The record of one rule in a bundle. Plan: docs/specs/doing/slice-7-scheme-export-import-plan.md, Task 4.
// Source: ../SchemeServe.Core at e4dafc793. RA is SchemeServe.RulesApi.
//
// The input is one rule as GET /rules/{id} gives it (RA/Models/Rule.cs:78-101). Its conditions and actions carry
// deletedById and deletedDate when they are set (RA/Models/RuleCondition.cs:81-109, RA/Models/RuleAction.cs:57-85).
// A condition or an action with deletedById above 0, or with a deletedDate, is deleted (R9). The record leaves it out.
// A parameter has no deleted field in any response (RA/Models/ParameterValue.cs:50-54, RA/DAL/RulesDb.cs:280-288), so
// a deleted parameter cannot be found. The summary says so.
//
// The body is the create body, RuleInput (RA/Models/Rule.cs:21-42, RuleCondition.cs:32-43, RuleAction.cs:13-22,
// ParameterValue.cs:16-31): schemeId, insurerId, enabled, priority, caseRecordType, caseRecordStatus, and the
// conditions and actions with their parameters. The fields that Core sets stay out: ruleId, masterAccountId, the audit
// fields, and each conditionId, actionId, and parameterValueId. Each of these ids except masterAccountId keeps a slot
// whose path names the field that the body no longer holds. The type names stay out of the body, because RuleInput has
// none. Each type id keeps a slot with the type name, because the ids point at [dbo].[MethodWrappers] and can differ
// for each environment (RA/DAL/RulesData.cs:226-245, docs/core-contract-questions.md, question 22).
//
// The ids that stay in the body, each with a slot:
// - schemeId, and insurerId when above 0. 0 means any insurer and stays 0 (RA/Models/Rule.cs:23-24).
// - conditionTypeId and actionTypeId, with the type name.
// - The test value of a condition with the operator In_File or Not_In_File (RA/Models/RuleCondition.cs:22, :28): a
//   lookup id, as the whole text in digits. The plan's "Id switching" table names this place. Core names each lookup
//   table DATALOOKUP_ID_<id> (DataLookupsApi/DAL/DataLookupDb.cs:118, :156).
// - In any test value or parameter value: the tokens DOCUMENTTEMPLATE_ID_<n>, DATALOOKUP_ID_<n>, and RISKGROUP_ID_<n>,
//   as in the question set (tokenSlots in question-set.ts). Core builds RISKGROUP_ID_<n> commission question names
//   (QuestionSetsApi/DAL/QuestionSetsData.cs:498-500).
// - In any test value or parameter value: Commission_<n> and CommissionFromInsurer_<n>, the commission question names
//   that Core builds from a risk-group id (QuestionSetsApi/DAL/QuestionSetsData.cs:777, :813), when the name stands
//   alone and n is a risk-group id of the source set (tokenSlots in question-set.ts).
// - The RiskGroup parameter of a commission action, as the whole text in digits: a risk-group id. This is a reading,
//   not a Core contract. Core keys the commission questions by risk-group id (QuestionSetsData.cs:777, :813), and the
//   slice 3 rule test reads RiskGroup as that id (src/domain/rule-test/actions.ts). No Core code reads the parameter.
//   The plan lists it as an open question.
//
// A rule that import could not map does not go in the bundle. The caller lists it as unmoved with the reason:
// - "lookup-test-value": an In_File or Not_In_File test value that is neither digits only nor holds DATALOOKUP_ID_<n>.
// - "type-without-name": a condition or an action with no type name. Import maps a type by name, and the commission
//   reading of RiskGroup needs the action type name.
// No other number is an id. A number that only looks like an id, such as "13,3" in a test value or an AuthLevel, gets
// no slot.
//
// Names that a rule uses, which import maps by name with no slot:
// - EndorsementValue of Include Endorsement and Remove Endorsement: endorsement identifiers, split on "," and "/", as
//   the rules engine splits them (src/domain/checks/rules/missing-reference.ts, and the experiment's docs/api-shape.md).
// - DocumentName of the four document actions: a template name. Rules keep DocumentName.

export const LOOKUP_OPERATORS: ReadonlySet<string> = new Set(["In_File", "Not_In_File"]);
export const COMMISSION_ACTIONS: ReadonlySet<string> = new Set(["Set Risk Group Commission", "Set Risk Group Insurer Commission"]);
export const ENDORSEMENT_ACTIONS: ReadonlySet<string> = new Set(["Include Endorsement", "Remove Endorsement"]);
const ENDORSEMENT_VALUE = "EndorsementValue";
const RISK_GROUP = "RiskGroup";
// The premium of a risk group in a formula of a parameter. Publish makes these names from the id, as for a rating (ratings.ts).
const GROUP_AMOUNT = /(?<=\[)(?:Basic|Net)_([0-9]+)(?=_Result\])/g;

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isDeleted(child: unknown): boolean {
  if (!isObject(child)) return false;
  const by = child.deletedById;
  return (typeof by === "number" && by > 0) || (child.deletedDate !== undefined && child.deletedDate !== null);
}

// The children of a list that are not deleted.
function live(list: unknown): unknown {
  return Array.isArray(list) ? list.filter((child) => !isDeleted(child)) : list;
}

export type RuleRecordFailure = "unreadable" | "lookup-test-value" | "type-without-name";

export type RuleRecordResult = { ok: true; record: BundleRecord; rule: Rule } | { ok: false; reason: RuleRecordFailure };

function parameterBodies(parameters: readonly RuleParameter[]): Json[] {
  return parameters.map(({ name, value }) => ({ name, value }));
}

// The slots of the parameters at `path`: each parameter id, each id token in a value, and the RiskGroup id of a
// commission action.
function parameterSlots(path: string, parameters: readonly RuleParameter[], commission: boolean, riskGroupIds: ReadonlySet<SourceId>): SourceIdSlot[] {
  return parameters.flatMap(({ parameterValueId, name, value }, index) => {
    const at = `${path}.parameters.${index}`;
    const slots: SourceIdSlot[] = [{ path: `${at}.parameterValueId`, idKind: "parameter", sourceId: parameterValueId }];
    if (value === null) return slots;
    if (commission && name === RISK_GROUP && DIGITS.test(value)) {
      slots.push({ path: `${at}.value`, idKind: "risk-group", sourceId: idOf(value), match: value, at: 0 });
    } else slots.push(...tokenSlots(`${at}.value`, value, riskGroupIds));
    for (const { 0: match, 1: id, index: place } of value.matchAll(GROUP_AMOUNT)) if (riskGroupIds.has(idOf(id!))) slots.push({ path: `${at}.value`, idKind: "risk-group", sourceId: idOf(id!), match, at: place });
    return slots;
  });
}

// The record of one rule from GET /rules/{id}, with no deleted condition or action. A rule that does not have the
// shape of a rule, or that import could not map, gives { ok: false } with the reason.
// riskGroupIds holds the risk-group ids of the source set. A commission name is claimed only for one of them.
export function ruleRecord(raw: unknown, riskGroupIds: ReadonlySet<SourceId> = new Set()): RuleRecordResult {
  if (!isObject(raw)) return { ok: false, reason: "unreadable" };
  const filtered: Json = { ...raw };
  if (Object.hasOwn(raw, "conditions")) filtered.conditions = live(raw.conditions);
  if (Object.hasOwn(raw, "actions")) filtered.actions = live(raw.actions);
  const parsed = parseRules([filtered]);
  const rule = parsed.rules[0];
  if (rule === undefined || parsed.problems.length > 0) return { ok: false, reason: "unreadable" };
  if (rule.conditions.some((condition) => condition.conditionTypeName === null) || rule.actions.some((action) => action.actionTypeName === null)) {
    return { ok: false, reason: "type-without-name" };
  }
  const lookupTest = (testValue: string | null) => testValue !== null && (DIGITS.test(testValue) || tokenSlots("", testValue).some((slot) => slot.idKind === "lookup"));
  if (rule.conditions.some((condition) => condition.operator.known && LOOKUP_OPERATORS.has(condition.operator.name) && !lookupTest(condition.testValue))) {
    return { ok: false, reason: "lookup-test-value" };
  }

  const slots: SourceIdSlot[] = [
    { path: "ruleId", idKind: "rule", sourceId: rule.ruleId },
    { path: "schemeId", idKind: "scheme", sourceId: rule.schemeId },
  ];
  if (rule.insurerId > 0) slots.push({ path: "insurerId", idKind: "insurer", sourceId: rule.insurerId });

  const conditionBodies = rule.conditions.map((condition, index) => {
    const path = `conditions.${index}`;
    const operator = condition.operator.known ? condition.operator.name : condition.operator.text;
    slots.push(
      { path: `${path}.conditionId`, idKind: "condition", sourceId: condition.conditionId },
      { path: `${path}.conditionTypeId`, idKind: "condition-type", sourceId: condition.conditionTypeId, name: condition.conditionTypeName ?? "" },
    );
    const testValue = condition.testValue;
    if (testValue !== null) {
      if (LOOKUP_OPERATORS.has(operator) && DIGITS.test(testValue)) {
        slots.push({ path: `${path}.testValue`, idKind: "lookup", sourceId: idOf(testValue), match: testValue, at: 0 });
      } else slots.push(...tokenSlots(`${path}.testValue`, testValue, riskGroupIds));
    }
    slots.push(...parameterSlots(path, condition.parameters, false, riskGroupIds));
    return { conditionTypeId: condition.conditionTypeId, operator, testValue, parameters: parameterBodies(condition.parameters) };
  });

  const actionBodies = rule.actions.map((action, index) => {
    const path = `actions.${index}`;
    slots.push(
      { path: `${path}.actionId`, idKind: "action", sourceId: action.actionId },
      { path: `${path}.actionTypeId`, idKind: "action-type", sourceId: action.actionTypeId, name: action.actionTypeName ?? "" },
    );
    slots.push(...parameterSlots(path, action.parameters, COMMISSION_ACTIONS.has(action.actionTypeName ?? ""), riskGroupIds));
    return { actionTypeId: action.actionTypeId, parameters: parameterBodies(action.parameters) };
  });

  const body = {
    schemeId: rule.schemeId,
    insurerId: rule.insurerId,
    enabled: rule.enabled,
    priority: rule.priority,
    caseRecordType: rule.caseRecordType,
    caseRecordStatus: rule.caseRecordStatus,
    conditions: conditionBodies,
    actions: actionBodies,
  };
  return {
    ok: true,
    record: { unit: { kind: "rule", sourceId: rule.ruleId }, sourceIds: slots, body },
    rule,
  };
}

function valuesOf(rule: Rule, types: ReadonlySet<string>, name: string): string[] {
  return rule.actions
    .filter((action) => types.has(action.actionTypeName ?? ""))
    .flatMap((action) => action.parameters.filter((parameter) => parameter.name === name).map((parameter) => parameter.value))
    .filter((value): value is string => value !== null && value !== "");
}

// Each endorsement identifier that the endorsement actions of the rule name, once each, in order. The value splits on
// "," and "/". The parts keep their spaces, because an identifier is matched exactly.
export function endorsementIdentifiers(rule: Rule): string[] {
  const parts = valuesOf(rule, ENDORSEMENT_ACTIONS, ENDORSEMENT_VALUE).flatMap((value) => value.split(/[,/]/));
  return [...new Set(parts.filter((part) => part !== ""))];
}

const DOCUMENT_ACTIONS: ReadonlySet<string> = new Set(DOCUMENT_ACTION_TYPES.keys());

// Each document name that the document actions of the rule name, once each, in order.
export function documentNames(rule: Rule): string[] {
  return [...new Set(valuesOf(rule, DOCUMENT_ACTIONS, DOCUMENT_NAME))];
}

// The rule id and the insurer id of each rule of GET /rules?Schemes={id}, in order. A list that is not a list, or an
// item with no whole rule id and insurer id, gives undefined.
export function ruleListEntries(json: unknown): { ruleId: number; insurerId: number }[] | undefined {
  if (!Array.isArray(json)) return undefined;
  const entries: { ruleId: number; insurerId: number }[] = [];
  for (const item of json) {
    if (!isObject(item) || !Number.isSafeInteger(item.ruleId) || !Number.isSafeInteger(item.insurerId)) return undefined;
    entries.push({ ruleId: item.ruleId as number, insurerId: item.insurerId as number });
  }
  return entries;
}
