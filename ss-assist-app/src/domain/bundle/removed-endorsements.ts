import type { BundleRecord } from "./types";

// The endorsements that the rules of a built bundle remove at each quote (slice 18 Task 11). The hand over and the import name them.

type Json = Record<string, unknown>;
type Action = { parameters?: { name?: unknown; value?: unknown }[] };

export const REMOVED_TEXT = (identifiers: readonly string[]) =>
  `At each quote, the rules remove ${identifiers.length === 1 ? "this endorsement, and add it" : "these endorsements, and add each one"} again when its trigger is true: ${identifiers.join(", ")}. We did not test what happens when an underwriter added ${identifiers.length === 1 ? "it" : "one of them"} by hand. A quote can remove it.`;

export const NO_INCLUDE_TEXT = (identifiers: readonly string[]) => `It removes ${identifiers.join(", ")}, and no rule of this import adds it.`;
export const STAYS_TEXT = (identifiers: readonly string[]) =>
  `You left out a rule that removes ${identifiers.length === 1 ? "this endorsement" : "these endorsements"}, and a rule still adds ${identifiers.length === 1 ? "it" : "each one"}: ${identifiers.join(", ")}. After a changed answer, the endorsement can stay on the case, also when its trigger is no longer true.`;

// Each identifier one time, in the order of the rules.
export const removedIdentifiers = (records: readonly BundleRecord[]) => [...new Set(records.flatMap((record) => identifiersOf(record, "Remove Endorsement")))];
export const includedIdentifiers = (records: readonly BundleRecord[]) => [...new Set(records.flatMap((record) => identifiersOf(record, "Include Endorsement")))];

function identifiersOf({ unit, body, sourceIds }: BundleRecord, type: string): string[] {
  const actions = unit.kind === "rule" ? (body as Json).actions : undefined;
  if (!Array.isArray(actions)) return [];
  return (actions as Action[]).flatMap(({ parameters = [] }, index) => {
    const isOfType = sourceIds.some(({ path, name }) => path === `actions.${index}.actionTypeId` && name === type);
    return isOfType ? parameters.flatMap(({ name, value }) => (name === "EndorsementValue" && typeof value === "string" ? [value] : [])) : [];
  });
}

// The multi-page questions whose rows the conditions of a rule read.
function rowsOf({ body, sourceIds }: BundleRecord): string[] {
  const { conditions } = body as Json;
  if (!Array.isArray(conditions)) return [];
  return (conditions as Action[]).flatMap(({ parameters = [] }, index) => {
    const isRows = sourceIds.some(({ path, name }) => path === `conditions.${index}.conditionTypeId` && name?.startsWith("Get Multipage"));
    return isRows ? parameters.flatMap(({ name, value }) => (name === "QuestionName" && typeof value === "string" ? [value] : [])) : [];
  });
}

// The endorsements that a kept rule still adds at a place where the rule that removes them is out. SchemeServe adds and removes an endorsement
// on the case, or on the rows of one multi-page question. A multi-page question with no rule that removes has no rows with an endorsement
// (removeParts in build/rules/record.ts), so a rule that reads it adds on the case.
export function stayingIdentifiers(kept: readonly BundleRecord[], out: readonly BundleRecord[]): string[] {
  const removals = [...kept, ...out].filter((record) => removedIdentifiers([record]).length > 0);
  const tables = new Set(removals.flatMap(rowsOf));
  const added = new Set(kept.flatMap((record) => {
    const rows = rowsOf(record).filter((name) => tables.has(name));
    return includedIdentifiers([record]).flatMap((identifier) => (rows.length === 0 ? [null] : rows).map((place) => JSON.stringify([identifier, place])));
  }));
  return removedIdentifiers(out.filter((record) => removedIdentifiers([record]).some((identifier) => added.has(JSON.stringify([identifier, rowsOf(record)[0] ?? null])))));
}
