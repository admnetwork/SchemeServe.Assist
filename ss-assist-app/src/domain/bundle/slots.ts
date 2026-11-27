import type { BundleProblem, BundleRecord, SourceIdSlot } from "./types";
import { unitKeyOf } from "./types";

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// The value at a slot path, or undefined when the path names no value.
export function valueAt(body: unknown, path: string): unknown {
  let value = body;
  for (const part of path.split(".")) {
    if (Array.isArray(value) && /^(0|[1-9][0-9]*)$/.test(part)) value = value[Number(part)];
    else if (isObject(value) && Object.hasOwn(value, part)) value = value[part];
    else return undefined;
  }
  return value;
}

// A slot inside text must name a string in the body that holds `match` at offset `at`.
export function slotFits(body: unknown, slot: SourceIdSlot): boolean {
  if (slot.match === undefined || slot.at === undefined) return true;
  const text = valueAt(body, slot.path);
  return typeof text === "string" && text.slice(slot.at, slot.at + slot.match.length) === slot.match;
}

// A slot-mismatch problem for each slot of the records that does not fit its body.
// Export runs it before it makes a file, and the whole-bundle check runs it on import.
export function slotProblems(file: string, records: readonly BundleRecord[]): BundleProblem[] {
  return records.flatMap(({ unit, sourceIds, body }) =>
    sourceIds
      .filter((slot) => !slotFits(body, slot))
      .map((slot): BundleProblem => ({ kind: "slot-mismatch", file, unit: unitKeyOf(unit), path: slot.path })),
  );
}
