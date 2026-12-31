import { withPageRename } from "../../domain/bundle/add-pages";
import { questionNamesFit } from "../../domain/bundle/import-choices";
import type { ImportEdits, ImportPlan, ImportStep } from "../../domain/bundle/import-plan";
import type { TargetItem } from "../../domain/bundle/mapping";
import { withQuestionName } from "../../domain/bundle/question-map";
import { postOverKey, type PlannedRating } from "../../domain/bundle/rating-plan";
import { indexStripKey } from "../../domain/bundle/rating-strip";
import type { RuleChoice } from "../../domain/bundle/rule-match";

// Each edit of an import proposal (slice 19 Task 7). A function takes the edits and gives the next edits. The hook
// useImportChoices keeps them, and the plan builds again. Nothing here writes.

// The number of the person's edits: one for each item of a list or a record, and one for each other choice.
export function countEdits({ questionNamesScheme: _scheme, ...edits }: ImportEdits): number {
  return Object.values(edits).reduce<number>((sum, value) => sum + (typeof value === "object" ? Object.keys(value).length : value === undefined || value === false ? 0 : 1), 0);
}

function toggle(list: readonly string[], key: string, on: boolean): string[] {
  return on ? [...list.filter((item) => item !== key), key] : list.filter((item) => item !== key);
}

// The keys are plan unit keys.
export function withUnitsLeftOut(edits: ImportEdits, keys: readonly string[]): ImportEdits {
  return { ...edits, leftOutUnits: [...new Set([...edits.leftOutUnits, ...keys])] };
}

export function withUnitsBack(edits: ImportEdits, keys: readonly string[]): ImportEdits {
  return { ...edits, leftOutUnits: edits.leftOutUnits.filter((key) => !keys.includes(key)) };
}

// The person's choice for a step. Publish is off until the person turns it on, and each other step is on until the person
// leaves it out. Publish is required when the bundle names a risk group by id (Task 11, Nic, 2026-11-30).
export function stepChosen(edits: ImportEdits, step: Pick<ImportStep, "kind" | "key" | "required">): boolean {
  return step.kind === "publish" ? edits.publish || step.required !== undefined : !edits.leftOutSteps.includes(step.key);
}

export function withStep(edits: ImportEdits, step: Pick<ImportStep, "kind" | "key">, on: boolean): ImportEdits {
  return step.kind === "publish" ? { ...edits, publish: on } : { ...edits, leftOutSteps: toggle(edits.leftOutSteps, step.key, !on) };
}

// Remove an insurer from the new scheme. An insurer that the person added goes from the added insurers.
export function withoutInsurer(edits: ImportEdits, insurer: ImportPlan["insurers"][number]): ImportEdits {
  return insurer.added
    ? { ...edits, addedInsurers: edits.addedInsurers.filter(({ id }) => id !== insurer.target?.id) }
    : { ...edits, removedInsurers: [...edits.removedInsurers, insurer.key] };
}

export function withInsurerBack(edits: ImportEdits, key: string): ImportEdits {
  return { ...edits, removedInsurers: edits.removedInsurers.filter((item) => item !== key) };
}

export function withInsurerAdded(edits: ImportEdits, item: TargetItem): ImportEdits {
  return { ...edits, addedInsurers: [...edits.addedInsurers, item] };
}

// Slice 10 Task 13: set the type of a template to that of its file, or keep the type of the bundle.
export function withTemplateType(edits: ImportEdits, key: string, on: boolean): ImportEdits {
  return { ...edits, templateTypes: toggle(edits.templateTypes ?? [], key, on) };
}

// Slice 10 Task 9: update an endorsement of the target scheme with the bundle, or use it as it is.
export function withEndorsementUpdate(edits: ImportEdits, key: string, on: boolean): ImportEdits {
  return { ...edits, endorsementUpdates: toggle(edits.endorsementUpdates ?? [], key, on) };
}

// Slice 10 Task 7: add or skip a rule of the bundle, and its priority. A text that is not a number gives no valid
// priority, so the plan blocks.
export function withRuleChoice(edits: ImportEdits, key: string, choice: RuleChoice): ImportEdits {
  return { ...edits, ruleChoices: { ...edits.ruleChoices, [key]: choice } };
}

export function withRulePriority(edits: ImportEdits, key: string, text: string): ImportEdits {
  return { ...edits, rulePriorities: { ...edits.rulePriorities, [key]: text.trim() === "" ? Number.NaN : Number(text) } };
}

// Slice 12 Task 10d: keep the historic tables of a rating, or strip them.
export function withRatingKept(edits: ImportEdits, key: string, keep: boolean): ImportEdits {
  return { ...edits, keptRatings: toggle(edits.keptRatings ?? [], key, keep) };
}

// Slice 12 Part B Task 21: take a rating as a file in place of the post, or let Assist post it. A live rating with other content is a
// file by default, so its choice is the post over that rating.
export function withRatingAsFile(edits: ImportEdits, { key, otherContent, target }: Pick<PlannedRating, "key" | "otherContent" | "target">, asFile: boolean): ImportEdits {
  const replaced = otherContent && target.state === "read" ? target.replaces : undefined;
  if (replaced === undefined) return { ...edits, fileRatings: toggle(edits.fileRatings ?? [], key, asFile) };
  return { ...edits, fileRatings: toggle(edits.fileRatings ?? [], key, false), postRatings: toggle(edits.postRatings ?? [], postOverKey(key, replaced.id), !asFile) };
}

// Slice 12 Task 10d: strip one IndexLevel table or one table with an unknown name, or put it back.
export function withTableStripped(edits: ImportEdits, key: string, table: number, strip: boolean): ImportEdits {
  return { ...edits, indexStrips: toggle(edits.indexStrips ?? [], indexStripKey(key, table), strip) };
}

// Slice 10 Task 5: map a question name to a question of the target scheme. Undefined clears the choice.
export function withQuestionMapped(edits: ImportEdits, schemeId: number, name: string, to: string | undefined): ImportEdits {
  return { ...withQuestionName(questionNamesFit(edits, schemeId), name, to), questionNamesScheme: schemeId };
}

// Slice 10 Task 18: give a question of a new page a new name.
export function withQuestionRenamed(edits: ImportEdits, schemeId: number, name: string, newName: string): ImportEdits {
  return withPageRename(questionNamesFit(edits, schemeId), name, newName, schemeId);
}
