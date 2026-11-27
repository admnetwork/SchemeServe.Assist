import type { BundleProblem, BundleRecord, IdKind, SourceIdSlot, UnitKey } from "./types";
import { unitKeyOf } from "./types";

// The ids that Core sets on create. A body leaves these fields out, and import finds the target id after the write.
export const CORE_SET_IDS: ReadonlySet<IdKind> = new Set<IdKind>(["question-set", "page", "question", "risk-group", "rule", "condition", "action", "parameter"]);

// True when the slot names the id of the unit itself, such as the dataLookupId of a lookup. The question-set unit
// takes the scheme id as its source id, so its schemeId slot is its own id too.
function isOwnId(unit: UnitKey, slot: SourceIdSlot): boolean {
  if (slot.sourceId !== unit.sourceId) return false;
  return slot.idKind === unit.kind || (unit.kind === "question-set" && slot.idKind === "scheme");
}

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
// A slot with no `match` names the whole value at `path`. The body must hold the source id there, with the same type.
// It may hold no value there only for an id that Core sets on create, or for the id of the unit itself: such a slot
// names a field that the body no longer holds. An insurer, a scheme, or a type id must be in the body.
export function slotFits(body: unknown, slot: SourceIdSlot, unit?: UnitKey): boolean {
  if (slot.match === undefined || slot.at === undefined) {
    const value = valueAt(body, slot.path);
    if (value === undefined) return CORE_SET_IDS.has(slot.idKind) || (unit !== undefined && isOwnId(unit, slot));
    return value === slot.sourceId;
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
      .filter((slot) => !slotFits(body, slot, unit))
      .map((slot): BundleProblem => ({ kind: "slot-mismatch", file, unit: unitKeyOf(unit), path: slot.path })),
    ...overlapPaths(sourceIds).map((path): BundleProblem => ({ kind: "slot-overlap", file, unit: unitKeyOf(unit), path })),
  ]);
}
