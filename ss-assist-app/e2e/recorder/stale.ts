import { partLabel, type CallKey, type PartHashes, type PartName } from "./key";

// The stale report of a replay miss (slice 5 Task 28, spec "Recording and replay", step 4). The recorder gives it when no
// recording has the key of a request. It names each part that differs from the nearest recording of the same call kind:
// the system prompt, the transcript, the curated context, or the settings. The report holds kinds, units, part names,
// file names, and hashes only, never the text of a request.

export const STALE_PREFIX = "stale recording: ";

export type CalledKey = { key: CallKey; parts: PartHashes };
export type RecordedCall = CalledKey & { file: string };

// The parts whose hashes differ, in a fixed order. A part that only one side has differs too.
export function changedParts(a: PartHashes, b: PartHashes): PartName[] {
  const order: PartName[] = ["system", "transcript", "context", "settings", "messages"];
  return order.filter((part) => (part in a || part in b) && a[part] !== b[part]);
}

function callName(key: CallKey): string {
  return key.unit === undefined ? `this ${key.kind} call` : `this ${key.kind} call for unit ${key.unit}`;
}

export function staleReport(miss: CalledKey, recordings: readonly RecordedCall[]): string {
  const sameKind = recordings.filter((recording) => recording.key.kind === miss.key.kind);
  if (sameKind.length === 0) {
    const kinds = [...new Set(recordings.map((recording) => recording.key.kind))].sort();
    return `${STALE_PREFIX}no recording of the call kind ${miss.key.kind}. The recordings hold: ${kinds.length === 0 ? "no call" : kinds.join(", ")}.`;
  }
  const sameUnit = sameKind.filter((recording) => recording.key.unit === miss.key.unit);
  const candidates = [...(sameUnit.length > 0 ? sameUnit : sameKind)].sort((a, b) => a.file.localeCompare(b.file));
  let nearest = candidates[0] as RecordedCall;
  let nearestChanges = changedParts(miss.parts, nearest.parts);
  for (const candidate of candidates.slice(1)) {
    const changes = changedParts(miss.parts, candidate.parts);
    if (changes.length < nearestChanges.length) {
      nearest = candidate;
      nearestChanges = changes;
    }
  }
  const unitNote = sameUnit.length > 0 || miss.key.unit === undefined ? "" : ` No recording has unit ${miss.key.unit}. The nearest recording is for unit ${nearest.key.unit ?? "none"}.`;
  const changes = nearestChanges.length === 0 ? "no part that the key splits" : nearestChanges.map((part) => partLabel(miss.key.kind, part)).join(", ");
  return `${STALE_PREFIX}no recording has the key of ${callName(miss.key)} (hash ${miss.key.hash.slice(0, 12)}).${unitNote} Against the nearest recording, ${nearest.file}, the changed parts are: ${changes}.`;
}
