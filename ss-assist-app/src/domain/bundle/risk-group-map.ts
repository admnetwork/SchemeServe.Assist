import type { Mapping, TargetItem } from "./mapping";
import type { TargetScheme } from "./target-scheme";

// The risk-group mapping of an import into an existing scheme, slice 10 Task 6. Plan: docs/specs/doing/slice-10-copy-
// gaps-plan.md, Task 6. Spec: docs/specs/doing/slice-10-copy-gaps.md, Part A, "Risk groups".
// An import into an existing scheme does not change its question set, so it creates no risk group. A risk group that a
// unit names by id (RiskGroup, Commission_<id>, RISKGROUP_ID_<id>) maps by exact name to a risk group of the target
// scheme, as slice 7 maps a new risk group after Publish (mapRiskGroups in import-steps.ts). A name with no single
// exact match needs the person's pick, or the person leaves out each unit that needs it.
// Each target id comes from GET /riskgroups/scheme/{id} of the target scheme in this session (target-read.ts), never
// from the bundle. The import run puts each matched risk group in the import map (import-steps.ts), so that remap.ts,
// a later batch, and the template files use the same id.

// Fixed text from code. No text comes from a record or a model.
export const RISK_GROUP_TEXT = {
  matched: "Matched by exact name to a risk group of the target scheme.",
  noMatch: "The target scheme has no risk group with this exact name. Pick a risk group of the target scheme, or leave out each unit that needs it.",
  several: (count: number) => `The target scheme has ${count} risk groups with this exact name. Pick one, or leave out each unit that needs it.`,
  none: "The target scheme has no risk group. Leave out each unit that needs this risk group.",
} as const;

// The risk groups of the target scheme, as items of the mapping review.
export function riskGroupItems(scheme: Pick<TargetScheme, "riskGroups">): TargetItem[] {
  return scheme.riskGroups.map(({ id, name }) => ({ id, name }));
}

// The mapping of one risk group of the bundle against the risk groups of the target scheme, before the person's pick.
// Only an exact name matches. A case or space variant is not a match: Publish matches a risk group by its exact name
// too (QuestionSetsApi/DAL/QuestionSetsData.cs:478).
export function riskGroupByName(mapping: Mapping, groups: readonly TargetItem[]): Mapping {
  if (mapping.idKind !== "risk-group" || mapping.state === "broken") return mapping;
  const { target: _target, ...base } = mapping;
  const exact = mapping.name === "" ? [] : groups.filter((group) => group.name === mapping.name);
  if (exact.length === 1) return { ...base, state: "matched", target: exact[0], candidates: [], reason: RISK_GROUP_TEXT.matched };
  if (exact.length > 1) return { ...base, state: "choice", candidates: exact, reason: RISK_GROUP_TEXT.several(exact.length) };
  if (groups.length === 0) return { ...base, state: "unresolved", candidates: [], reason: RISK_GROUP_TEXT.none };
  return { ...base, state: "choice", candidates: [...groups], reason: RISK_GROUP_TEXT.noMatch };
}

// The target risk group of a pick, or undefined when the pick is not a risk group of the target scheme.
export function pickedRiskGroup(chosen: TargetItem, groups: readonly TargetItem[] | undefined): TargetItem | undefined {
  return groups?.find((group) => group.id === chosen.id);
}
