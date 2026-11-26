// The rules of a scheme as GET /rules?Schemes={id} sends them as JSON.
// Source: ../SchemeServe.Core. RA is SchemeServe.RulesApi.
//
// Serialization rules from Core:
// - Core uses Newtonsoft with camelCase keys and writes nulls. See the notes in question-set/types.ts.
// - Nullable reference types are off in Core, so each C# string can be null. Each string here allows null.
// - The list item is RuleListItem (RA/Models/Rule.cs:103-105). It has no audit field.
//   Its conditions and actions are absent when null (RA/Models/Rule.cs:71-72).
// - The operator enum has VerifiedStringEnumConverter (RA/Models/RuleCondition.cs:14).
//   Core writes the member name, or a string of digits for a value that is not a member.

// RA/Models/RuleCondition.cs:15-30. The JSON value is the member name.
export const RULE_OPERATORS = [
  "Equal_To",
  "Greater_Than",
  "Contains",
  "Less_Than",
  "Less_Than_Or_Equal_To",
  "Not_In_File",
  "Not_Contains",
  "Not_Equal_To",
  "Greater_Than_Or_EqualTo",
  "Regular_Expression",
  "Contained_In_List",
  "In_File",
  "In_Sanctions_Data",
] as const;
export type RuleOperator = (typeof RULE_OPERATORS)[number];

// The operator of a condition. Assist keeps an operator that is not one of the 13 as text.
// A later evaluator gives "not evaluated" for an unknown operator.
export type KnownOperator = { known: true; name: RuleOperator };
export type UnknownOperator = { known: false; text: string };
export type ConditionOperator = KnownOperator | UnknownOperator;

// RA/Models/ParameterValue.cs:16-20 (name, value) and :50-54 (parameterValueId).
// A type stores empty rows for the parameters that it does not use, so a value can be "".
export type RuleParameter = {
  parameterValueId: number;
  name: string | null;
  value: string | null;
};

// RA/Models/RuleCondition.cs:32-43 (conditionTypeId, operator, testValue) and :71-79 (conditionId,
// conditionTypeName, parameters). Core fills conditionTypeName with ?.Name (RA/DAL/RulesData.cs:235).
export type RuleCondition = {
  conditionId: number;
  conditionTypeId: number;
  conditionTypeName: string | null;
  operator: ConditionOperator;
  testValue: string | null;
  parameters: RuleParameter[];
};

// RA/Models/RuleAction.cs:13-22 (actionTypeId) and :47-55 (actionId, actionTypeName, parameters).
export type RuleAction = {
  actionId: number;
  actionTypeId: number;
  actionTypeName: string | null;
  parameters: RuleParameter[];
};

// RA/Models/Rule.cs:21-27 (schemeId, insurerId, enabled, priority), :37-38 (caseRecordType, caseRecordStatus),
// and :66-76 (ruleId, conditions, actions, masterAccountId). An insurerId of 0 is any insurer.
export type Rule = {
  ruleId: number;
  schemeId: number;
  insurerId: number;
  enabled: boolean;
  priority: number;
  caseRecordType: string | null;
  caseRecordStatus: string | null;
  masterAccountId: number;
  conditions: RuleCondition[];
  actions: RuleAction[];
};
