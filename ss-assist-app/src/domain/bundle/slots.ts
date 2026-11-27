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
// A slot with no `match` names the whole value at `path`. The body must hold the source id there, with the same type,
// or hold no value there. A slot of an id that Core sets on create names a field that the body no longer holds.
export function slotFits(body: unknown, slot: SourceIdSlot): boolean {
  if (slot.match === undefined || slot.at === undefined) {
    const value = valueAt(body, slot.path);
    return value === undefined || value === slot.sourceId;
  }
  const text = valueAt(body, slot.path);
  return typeof text === "string" && text.slice(slot.at, slot.at + slot.match.length) === slot.match;
}

// The paths that hold two text slots whose ranges overlap, once each, in the order of the slots.
// Import replaces the text at each offset, so two overlapping ranges cannot both be replaced.
function overlapPaths(sourceIds: readonly SourceIdSlot[]): string[] {
  const rangesOf = new Map<string, [number, number][]>();
  const paths = new Set<string>();
  for (const { path, match, at } of sourceIds) {
    if (match === undefined || at === undefined) continue;
    const range: [number, number] = [at, at + match.length];
    const ranges = rangesOf.get(path) ?? [];
    if (ranges.some(([start, end]) => range[0] < end && start < range[1])) paths.add(path);
    ranges.push(range);
    rangesOf.set(path, ranges);
  }
  return [...paths];
}

// A slot-mismatch problem for each slot of the records that does not fit its body, and a slot-overlap problem for each
// path with two text slots whose ranges overlap. Export runs it before it makes a file, and the whole-bundle check runs
// it on import.
export function slotProblems(file: string, records: readonly BundleRecord[]): BundleProblem[] {
  return records.flatMap(({ unit, sourceIds, body }) => [
    ...sourceIds
      .filter((slot) => !slotFits(body, slot))
      .map((slot): BundleProblem => ({ kind: "slot-mismatch", file, unit: unitKeyOf(unit), path: slot.path })),
    ...overlapPaths(sourceIds).map((path): BundleProblem => ({ kind: "slot-overlap", file, unit: unitKeyOf(unit), path })),
  ]);
}
