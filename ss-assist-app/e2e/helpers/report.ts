import { ChatStreamReader } from "../../src/worker/chat-stream";
import { canonicalJson } from "../recorder/key";
import { diffSignatures, type Signature } from "./signature";

// The report of the live tier (slice 5 Task 29, spec "Assertions"). It is a pure function of the baseline and the runs.
// - For each run, it says whether the signature matches the baseline. A run that differs gets the lines of
//   diffSignatures, which name each item by its question name, page, or drop reason.
// - An incomplete run fails, and the report says that it cannot be a baseline.
// - It compares each later run with the first run. When the entry has recordings, it then compares each run with them.
//   It names the first model call that differs, in the order of the steps, by its key "<kind>|<unit>|<request hash>".
//   It compares the answer of the model: the text and the tool calls (answerOf).
// - When the recordings hold no request of a run, they are stale, and the report says so.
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

// The order of the steps of an ingestion: the conversion of a Word file (src/jobs/submission/convert-file.ts) or the page reads
// of the vision pass first (src/jobs/submission/page-vision-run.ts), then the extract call, the map units, and Clef.
const KIND_ORDER = ["convert-file", "read-page", "extract-facts", "map-submission", "choose-option", "other"];

function rank(kind: string): number {
  const index = KIND_ORDER.indexOf(kind);
  return index < 0 ? KIND_ORDER.length : index;
}

type Fields = Record<string, unknown>;
type Answer = { text: string; calls: { name: unknown; arguments: unknown }[] };

function isObject(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isBlank(value: unknown): boolean {
  return value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0);
}

// The answer of a stream, or undefined when the reader of the adapter refuses it or finds no complete answer.
function streamAnswer(sse: string): Answer | undefined {
  const reader = new ChatStreamReader();
  if (!reader.push(new TextEncoder().encode(sse)).ok || !reader.done) return undefined;
  const end = reader.end();
  if (end?.end !== "complete") return undefined;
  return { text: reader.text, calls: end.calls.map(({ name, arguments: args }) => ({ name, arguments: args })) };
}

// The fields of a chat message that the comparison reads, or leaves out on purpose.
const MESSAGE_FIELDS = ["role", "content", "tool_calls", "reasoning", "reasoning_content"];

// The answer of a chat reply with no stream, or undefined when another field can hold a part of the answer.
function chatAnswer(reply: Fields): Answer | undefined {
  if (!Array.isArray(reply.choices) || reply.choices.length !== 1 || !isBlank(reply.tool_calls)) return undefined;
  const choice: unknown = reply.choices[0];
  if (!isObject(choice) || !isObject(choice.message)) return undefined;
  const { message, finish_reason: finish } = choice;
  if (!isBlank(finish) && finish !== "stop" && finish !== "tool_calls") return undefined;
  if (Object.entries(message).some(([name, value]) => !MESSAGE_FIELDS.includes(name) && !isBlank(value))) return undefined;
  const { content, tool_calls: given } = message;
  // The vision model gives its text again in response.
  if (!isBlank(reply.response) && reply.response !== content) return undefined;
  if (typeof content !== "string" && !isBlank(content)) return undefined;
  const calls = isBlank(given) ? [] : given;
  if (!Array.isArray(calls) || !calls.every((call) => isObject(call) && isObject(call.function))) return undefined;
  const text = typeof content === "string" ? content : "";
  if (text === "" && calls.length === 0) return undefined;
  return { text, calls: calls.map(({ function: { name, arguments: args } }) => ({ name, arguments: args })) };
}

// What the comparison reads of a reply: the text and the tool calls of the model. In two equal answers, the ids, the
// times, the usage, the padding, and the borders of the parts can differ. The reasoning is not a part of the answer. A reply of another form,
// such as Clef, and a reply with no complete answer are compared whole, so no difference is lost.
function answerOf(reply: unknown): unknown {
  if (!isObject(reply)) return { whole: reply };
  const answer = typeof reply.sse === "string" ? streamAnswer(reply.sse) : chatAnswer(reply);
  return answer === undefined ? { whole: reply } : { answer };
}

// reply is the text that the comparison uses (answerOf).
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
      reply: canonicalJson(answerOf(recording.reply)),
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

// The first difference between the calls of a run and other recordings, in words.
function comparison(run: ReportRun, name: string, recordings: readonly ReportRecording[]): string {
  return callText(run.name, name, firstDifferingCall(run.recordings, recordings));
}

// The comparison of a run with the recordings of the entry.
function referenceComparison(run: ReportRun, { name, recordings }: NonNullable<LiveReportInput["reference"]>): string {
  if (run.recordings.length === 0) return `${run.name} against ${name}: ${run.name} has no recorded model call.`;
  const known = new Set(recordings.map(({ key }) => key.id));
  if (!run.recordings.some(({ key }) => known.has(key.id))) return `${run.name} against ${name}: no request of ${run.name} is in the recordings, so they are stale.`;
  return comparison(run, name, recordings);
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

  // The model calls: each later run against the first run, then each run against the recordings of the entry.
  const [first, ...later] = runs;
  if (first !== undefined && later.length > 0) {
    if (later.every((run) => firstDifferingCall(run.recordings, first.recordings) === null)) lines.push("Each run gave the same reply for each model call.");
    else lines.push(...later.map((run) => comparison(run, first.name, first.recordings)));
  }
  if (reference !== undefined) lines.push(...runs.map((run) => referenceComparison(run, reference)));
  return { passed: baseline !== null && failedRuns.length === 0, failedRuns, text: lines.join("\n") };
}
