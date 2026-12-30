// The content of a rule, for the read-back and for the resume of the rules step, slice 7 Task 11. Plan: docs/specs/
// doing/slice-7-scheme-export-import-plan.md, Task 11. Source: ../SchemeServe.Core at e4dafc793. RA is
// SchemeServe.RulesApi.
//
// A rule has no name, so the content is its identity on the target: the insurer, the flags, the case filters, and each
// live condition and action with its type id, operator, test value, and parameters by name and value
// (RA/Models/Rule.cs:21-42, RuleCondition.cs:32-43, RuleAction.cs:13-22, ParameterValue.cs:16-31). The ids that Core
// sets, the type names, and the audit fields are not content. A condition or an action with deletedById above 0 or a
// deletedDate is not live (RuleCondition.cs:81-109, RuleAction.cs:57-85). The conditions, the actions, and the
// parameters compare in a fixed order, so that the order of Core's read does not count as a difference.
// null, absent, and "" are the same text.

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): unknown {
  return value === undefined || value === null || value === "" ? null : value;
}

// The live children of a rule: each object that Core does not mark as deleted.
export function live(list: unknown): Json[] {
  if (!Array.isArray(list)) return [];
  return list.filter(isObject).filter((child) => !((typeof child.deletedById === "number" && child.deletedById > 0) || text(child.deletedDate) !== null));
}

function sorted<T>(items: T[]): T[] {
  return items.map((item) => [JSON.stringify(item), item] as const).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, item]) => item);
}

function parameters(list: unknown): [string, unknown][] {
  return sorted((Array.isArray(list) ? list : []).filter(isObject).map((item): [string, unknown] => [String(item.name ?? ""), text(item.value)]));
}

export type RuleShape = {
  insurerId: unknown;
  enabled: boolean;
  priority: unknown;
  caseRecordType: unknown;
  caseRecordStatus: unknown;
  conditions: { conditionTypeId: unknown; operator: unknown; testValue: unknown; parameters: [string, unknown][] }[];
  actions: { actionTypeId: unknown; parameters: [string, unknown][] }[];
};

// The content of a rule body or of a rule that Core gives.
export function ruleShape(rule: unknown): RuleShape {
  const value = isObject(rule) ? rule : {};
  return {
    insurerId: value.insurerId ?? 0,
    enabled: value.enabled === true,
    priority: value.priority ?? 0,
    caseRecordType: text(value.caseRecordType),
    caseRecordStatus: text(value.caseRecordStatus),
    conditions: sorted(
      live(value.conditions).map((item) => ({ conditionTypeId: item.conditionTypeId, operator: text(item.operator), testValue: text(item.testValue), parameters: parameters(item.parameters) })),
    ),
    actions: sorted(live(value.actions).map((item) => ({ actionTypeId: item.actionTypeId, parameters: parameters(item.parameters) }))),
  };
}

export function sameRule(a: unknown, b: unknown): boolean {
  return JSON.stringify(ruleShape(a)) === JSON.stringify(ruleShape(b));
}

// True when Core refused a rule under any insurer: the body has insurer 0, and the 400 names InsurerId. A build of the
// Rules API without R3 validates InsurerId from 1 (docs/core-issues/r3-rule-post-insurer-zero.md, RA/Models/Rule.cs:24
// before commit 73a86e308). Model validation runs before the create, so the rule is not on the target.
export function refusesAnyInsurer(body: unknown, issues: readonly { name?: string }[]): boolean {
  return isObject(body) && body.insurerId === 0 && issues.some(({ name }) => name !== undefined && name.toLowerCase() === "insurerid");
}
