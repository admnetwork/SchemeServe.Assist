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
export const removedIdentifiers = (records: readonly BundleRecord[]) => identifiersOf(records, "Remove Endorsement");
export const includedIdentifiers = (records: readonly BundleRecord[]) => identifiersOf(records, "Include Endorsement");

function identifiersOf(records: readonly BundleRecord[], type: string): string[] {
  return [
    ...new Set(
      records.flatMap(({ unit, body, sourceIds }) => {
        const actions = unit.kind === "rule" ? (body as Json).actions : undefined;
        if (!Array.isArray(actions)) return [];
        return (actions as Action[]).flatMap(({ parameters = [] }, index) => {
          const isOfType = sourceIds.some(({ path, name }) => path === `actions.${index}.actionTypeId` && name === type);
          return isOfType ? parameters.flatMap(({ name, value }) => (name === "EndorsementValue" && typeof value === "string" ? [value] : [])) : [];
        });
      }),
    ),
  ];
}
