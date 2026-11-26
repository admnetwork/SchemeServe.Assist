import { modifierInsurerValues } from "../checks/fail/modifier-insurer-values";
import { buildNameIndex } from "../question-set/names";
import type { QuestionSet, RiskGroupModifier } from "../question-set/types";
import type { OneChange } from "./one-change";

// The code-made change that removes the insurer values of the risk group modifiers. Plan:
// docs/specs/doing/slice-2-scheme-edit-plan.md, Task 20. Source: ../SchemeServe.Core at 247c7db46.
// The model never gives this change. Code builds it when the modifier-insurer-values check fails on the open set.
//
// The removed form is null:
// - The save writes no InsurerValues element when the list is null or empty (QSA/BLL/QuestionSetSerializerService.cs:1379).
// - The read gives null, because QuestionFromXml.InsurerValues has no default (QSA/Models/SchemeServeObjects/QuestionFromXml.cs:9-19, :61)
//   and the read maps it with ?.Select (SER:238-239).
// So null reads back as null, and the read-back needs no allowance. An empty list would read back as null.
// Publish does not read the insurer values: it builds each modifier record and rate from other fields
// (QSA/DAL/QuestionSetsData.cs:680-720).

export type RemoveInsurerValues = { op: "remove-insurer-values" };

export const REMOVE_INSURER_VALUES: RemoveInsurerValues = { op: "remove-insurer-values" };

// A change of a scheme-edit proposal: a change of the model, or the code-made change.
export type EditChange = OneChange | RemoveInsurerValues;

export function isCodeChange(change: EditChange): change is RemoveInsurerValues {
  return change.op === "remove-insurer-values";
}

// A modifier with insurer values, with its risk group and its place. The values come from the record.
export type ModifierWithValues = { riskGroup: string | null; groupIndex: number; modifierIndex: number; modifier: RiskGroupModifier };

function hasValues(modifier: RiskGroupModifier): boolean {
  return (modifier.insurerValues ?? []).length > 0;
}

// Each modifier that has a non-empty list of insurer values, as the check finds them.
export function modifiersWithInsurerValues(set: QuestionSet): ModifierWithValues[] {
  return (set.riskGroups ?? []).flatMap((group, groupIndex) =>
    (group.modifiers ?? []).flatMap((modifier, modifierIndex) => (hasValues(modifier) ? [{ riskGroup: group.name, groupIndex, modifierIndex, modifier }] : [])),
  );
}

// A copy of the set where each modifier with insurer values has null. Every other field and modifier stays the same.
export function removeInsurerValues(set: QuestionSet): QuestionSet {
  return {
    ...set,
    riskGroups: set.riskGroups.map((group) =>
      group.modifiers.some(hasValues) ? { ...group, modifiers: group.modifiers.map((modifier) => (hasValues(modifier) ? { ...modifier, insurerValues: null } : modifier)) } : group,
    ),
  };
}

// True when the modifier-insurer-values check fails on the set. Then no save of the set can pass.
export function needsInsurerValueRemoval(set: QuestionSet, riskGroupsRead: boolean): boolean {
  return modifierInsurerValues.run({ set, nameIndex: buildNameIndex(set), version: "saved", savedNames: null, riskGroupsRead }).state === "failed";
}
