import { entryOf, type ImportMap } from "./import-map";
import { mappingKey, SAME_ID_KINDS } from "./mapping";
import { slotFits, valueAt } from "./slots";
import type { BundleRecord, IdKind, SourceId, SourceIdSlot } from "./types";

// Remap a record body from source ids to target ids, slice 7 Task 11. Plan: docs/specs/doing/
// slice-7-scheme-export-import-plan.md, "Id switching, for every task", and Task 11.
//
// remapRecord changes the body at the slots of the record only. It never searches the body for a number, so a number
// that only looks like an id, such as "13,3" in a test value or an AuthLevel of 5, stays as it is.
// - A slot with no `match` names the whole value at `path`. The body must hold the source id there, with the same
//   type. The new value keeps the type: a number stays a number, and digits as text stay text. A slot whose path names
//   no value is an id that Core sets on create, or the id of the unit itself (slotFits in slots.ts). The body does not
//   hold it, so there is nothing to change.
// - A slot with `match` and `at` names an id inside text. The text at `at` must be `match`, and the last digits of
//   `match` must be the source id. Only those digits change, so "DATALOOKUP_ID_3" becomes "DATALOOKUP_ID_1003" and
//   "Commission_9501" becomes "Commission_10501". The slots of one string change from the last offset to the first, so
//   that a longer target id does not move an earlier offset.
// - An id with no target blocks the record (rule 2). remapRecord never falls back to the source value, and it gives no
//   body when any slot blocks.

// The target id of a source id, or undefined when the import has none.
export type Resolve = (idKind: IdKind, sourceId: SourceId) => number | undefined;

// A slot that remapRecord cannot change:
// - no-target: the import has no target id for the source id.
// - slot-mismatch: the body does not hold the source id at the slot. checkBundle refuses such a bundle, so this is a
//   second guard.
export type RemapBlock = { path: string; idKind: IdKind; sourceId: SourceId; name: string; why: "no-target" | "slot-mismatch" };

export type RemapResult = { ok: true; body: unknown } | { ok: false; blocked: RemapBlock[] };

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

// The resolver of an import map:
// - SAME_ID_KINDS keep the source id, by a recorded rule (mapping.ts).
// - Insurer 0 means any insurer and stays 0.
// - Every other id takes the target id of its map entry, by its mapping key. A number and the same digits as text
//   are different ids (types.ts), so each is found by its own key.
export function mapResolver(map: ImportMap): Resolve {
  return (idKind, sourceId) => {
    if (SAME_ID_KINDS.has(idKind)) return isPositiveInteger(sourceId) ? sourceId : undefined;
    if (idKind === "insurer" && sourceId === 0) return 0;
    return entryOf(map, mappingKey(idKind, sourceId))?.targetId;
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Set the value at a path that valueAt found. The path names an object key or an array index at each step.
function setAt(body: unknown, path: string, value: unknown): void {
  const parts = path.split(".");
  let parent: unknown = body;
  for (const part of parts.slice(0, -1)) parent = Array.isArray(parent) ? parent[Number(part)] : isObject(parent) ? parent[part] : undefined;
  const last = parts[parts.length - 1];
  if (Array.isArray(parent)) parent[Number(last)] = value;
  else if (isObject(parent)) parent[last] = value;
}

const TRAILING_DIGITS = /[0-9]+$/;

// True when the last digits of the match are the source id, as Core wrote it: "007" is the id 7.
function endsWithId(match: string, sourceId: SourceId): boolean {
  const found = TRAILING_DIGITS.exec(match);
  if (!found) return false;
  const digits = found[0];
  return typeof sourceId === "number" ? Number(digits) === sourceId : digits === sourceId;
}

// The token with the target id in place of its last digits: "DATALOOKUP_ID_3" and 1003 give "DATALOOKUP_ID_1003". The
// template files use it too (template-ids.ts), so that a file and a record get the same text.
export function tokenWithTarget(match: string, target: number | string): string {
  const digits = TRAILING_DIGITS.exec(match)?.[0] ?? "";
  return `${match.slice(0, match.length - digits.length)}${target}`;
}

type TextEdit = { at: number; length: number; text: string };

export function remapRecord(record: BundleRecord, resolve: Resolve): RemapResult {
  const body: unknown = structuredClone(record.body);
  const blocked: RemapBlock[] = [];
  const block = (slot: SourceIdSlot, why: RemapBlock["why"]) =>
    blocked.push({ path: slot.path, idKind: slot.idKind, sourceId: slot.sourceId, name: slot.name ?? "", why });
  const edits = new Map<string, TextEdit[]>();

  for (const slot of record.sourceIds) {
    const value = valueAt(record.body, slot.path);
    if (slot.match === undefined || slot.at === undefined) {
      // The body does not hold an id that Core sets, or the id of the unit itself. Any other absent value is a slot that
      // does not fit (review O3).
      if (value === undefined) {
        if (!slotFits(record.body, slot, record.unit)) block(slot, "slot-mismatch");
        continue;
      }
      if (value !== slot.sourceId) {
        block(slot, "slot-mismatch");
        continue;
      }
      const target = resolve(slot.idKind, slot.sourceId);
      if (target === undefined) {
        block(slot, "no-target");
        continue;
      }
      setAt(body, slot.path, typeof value === "string" ? String(target) : target);
      continue;
    }
    if (typeof value !== "string" || value.slice(slot.at, slot.at + slot.match.length) !== slot.match || !endsWithId(slot.match, slot.sourceId)) {
      block(slot, "slot-mismatch");
      continue;
    }
    const target = resolve(slot.idKind, slot.sourceId);
    if (target === undefined) {
      block(slot, "no-target");
      continue;
    }
    const list = edits.get(slot.path) ?? [];
    list.push({ at: slot.at, length: slot.match.length, text: tokenWithTarget(slot.match, target) });
    edits.set(slot.path, list);
  }
  // Two text slots on one path whose ranges overlap cannot both change (review O4). checkBundle refuses them too.
  for (const list of edits.values()) {
    const ranges = [...list].sort((a, b) => a.at - b.at);
    for (let at = 1; at < ranges.length; at += 1) {
      if (ranges[at].at < ranges[at - 1].at + ranges[at - 1].length) {
        const slot = record.sourceIds.find((item) => item.at === ranges[at].at && item.match !== undefined && edits.get(item.path) === list);
        if (slot) block(slot, "slot-mismatch");
      }
    }
  }
  if (blocked.length > 0) return { ok: false, blocked };

  for (const [path, list] of edits) {
    let text = valueAt(body, path) as string;
    for (const edit of [...list].sort((a, b) => b.at - a.at)) text = `${text.slice(0, edit.at)}${edit.text}${text.slice(edit.at + edit.length)}`;
    setAt(body, path, text);
  }
  return { ok: true, body };
}
