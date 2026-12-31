import { canonicalJson } from "../recorder/key";
import { diffSignatures, type Signature } from "./signature";

// The report of the live tier (slice 5 Task 29, spec "Assertions"). It is a pure function of the baseline and the runs.
// - For each run, it says whether the signature matches the baseline. A run that differs gets the lines of
//   diffSignatures, which name each item by its question name, page, or drop reason.
// - An incomplete run fails, and the report says that it cannot be a baseline.
// - For each run, it names the first model call, in the order of the steps, whose reply differs from the reply of the first run, or from the
//   recordings of the entry when the entry has them. The key names the call: "<kind>|<unit>|<request hash>".
// - The count of the repaired texts shows as information only. It never fails a run (spec decision 11).
// The report holds the diff lines of the signature, which hold values of the submission. For a real entry, the report
// stays in the Playwright output and the run folder, both outside git.

// The fields of a recording file (e2e/recorder/server.ts) that the report reads.
export type ReportRecording = { key: { id: string; kind: string; unit?: string }; sequence: number; reply: unknown };

export type ReportRun = { name: string; complete: boolean; reason: string | null; signature: Signature | null; recordings: readonly ReportRecording[] };

export type LiveReportInput = {
  entryId: string;
  baseline: Signature | null;
  runs: readonly ReportRun[];
  // The recordings that the replay tier of the entry uses, when the entry has them (Task 30).
  reference?: { name: string; recordings: readonly ReportRecording[] };
};

export type LiveReport = { passed: boolean; failedRuns: string[]; text: string };

export type DifferingCall = { id: string; sequence: number; how: "reply" | "only-first" | "only-second" };

// The order of the steps of an ingestion: the page reads of the vision pass first (src/jobs/submission/page-vision-run.ts),
// then the extract call, the map units, and Clef.
const KIND_ORDER = ["read-page", "extract-facts", "map-submission", "choose-option", "other"];

function rank(kind: string): number {
  const index = KIND_ORDER.indexOf(kind);
  return index < 0 ? KIND_ORDER.length : index;
}

type Slot = { id: string; kind: string; unit: string; sequence: number; reply: string };

function slotKey(id: string, sequence: number): string {
  return `${id}#${sequence}`;
}

function slots(recordings: readonly ReportRecording[]): Map<string, Slot> {
  const map = new Map<string, Slot>();
  for (const recording of recordings) {
    map.set(slotKey(recording.key.id, recording.sequence), {
      id: recording.key.id,
      kind: recording.key.kind,
      unit: recording.key.unit ?? "",
      sequence: recording.sequence,
      reply: canonicalJson(recording.reply),
    });
  }
  return map;
}

function bySteps(a: Slot, b: Slot): number {
  return rank(a.kind) - rank(b.kind) || a.unit.localeCompare(b.unit) || a.id.localeCompare(b.id) || a.sequence - b.sequence;
}

// The first model call whose reply differs between two sets of recordings, in the order of the steps. A call of both
// sets with another reply comes first, because a changed reply changes the requests of the later steps. Else the first
// call that only one set holds. Null when both sets hold the same calls with the same replies.
export function firstDifferingCall(first: readonly ReportRecording[], second: readonly ReportRecording[]): DifferingCall | null {
  const a = slots(first);
  const b = slots(second);
  const changed = [...a.entries()]
    .filter(([key, slot]) => b.has(key) && b.get(key)?.reply !== slot.reply)
    .map(([, slot]) => slot)
    .sort(bySteps);
  if (changed[0] !== undefined) return { id: changed[0].id, sequence: changed[0].sequence, how: "reply" };
  const only = [
    ...[...a.entries()].filter(([key]) => !b.has(key)).map(([, slot]) => ({ slot, how: "only-first" as const })),
    ...[...b.entries()].filter(([key]) => !a.has(key)).map(([, slot]) => ({ slot, how: "only-second" as const })),
  ].sort((x, y) => bySteps(x.slot, y.slot));
  return only[0] === undefined ? null : { id: only[0].slot.id, sequence: only[0].slot.sequence, how: only[0].how };
}

function callText(run: string, other: string, call: DifferingCall | null): string {
  if (call === null) return `${run} against ${other}: each model call gave the same reply.`;
  if (call.how === "reply") return `${run} against ${other}: the first model call whose reply differs is ${call.id} (reply ${call.sequence}).`;
  const who = call.how === "only-first" ? run : other;
  return `${run} against ${other}: the first model call that differs is ${call.id} (reply ${call.sequence}), which only ${who} made.`;
}

export function liveReport(input: LiveReportInput): LiveReport {
  const { entryId, baseline, runs, reference } = input;
  const lines: string[] = [`Live tier report of ${entryId}: ${runs.length} ${runs.length === 1 ? "run" : "runs"}.`];
  const failedRuns: string[] = [];
  if (baseline === null) {
    lines.push(`No baseline.json for ${entryId}. Review a complete run folder, then run pnpm e2e:baseline ${entryId} --from <run-folder>.`);
  }
  for (const run of runs) {
    if (!run.complete || run.signature === null) {
      failedRuns.push(run.name);
      lines.push(`${run.name}: incomplete: ${run.reason ?? "no signature"}. It cannot be a baseline.`);
      continue;
    }
    if (baseline === null) {
      failedRuns.push(run.name);
      lines.push(`${run.name}: complete, with no baseline to compare.`);
      continue;
    }
    const diff = diffSignatures(baseline, run.signature);
    if (diff.length === 0) {
      lines.push(`${run.name}: matches the baseline.`);
    } else {
      failedRuns.push(run.name);
      lines.push(`${run.name}: differs from the baseline:`, ...diff.map((line) => `  - ${line}`));
    }
  }
  // A signature with no info shows no count.
  const repaired = runs.flatMap((run) => {
    const count = run.signature?.info?.repairedTexts;
    return typeof count === "number" ? [`${run.name} ${count}`] : [];
  });
  if (repaired.length > 0) lines.push(`Repaired texts (information only): ${repaired.join(", ")}.`);

  // The model calls: each run against the recordings of the entry, else each later run against the first run.
  const base = reference ?? (runs[0] === undefined ? undefined : { name: runs[0].name, recordings: runs[0].recordings });
  const compared = reference === undefined ? runs.slice(1) : runs;
  if (base !== undefined && compared.length > 0) {
    const calls = compared.map((run) => ({ run, call: firstDifferingCall(run.recordings, base.recordings) }));
    if (calls.every((item) => item.call === null)) lines.push("Each run gave the same reply for each model call.");
    else for (const { run, call } of calls) lines.push(callText(run.name, base.name, call));
  }
  return { passed: baseline !== null && failedRuns.length === 0, failedRuns, text: lines.join("\n") };
}
