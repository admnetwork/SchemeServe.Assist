import { formatDuration, plural } from "../text";
import { repairedFacts, repairedText, UNIT_RETRY_KINDS, type MappingCall, type MappingProgress, type MappingResult, type UnitFailure, type UnitFailureKind, type UnitProgress, type UnitState } from "./mapping-run";

// The words of a model job: its progress, its failures, and its counts. Each text is fixed, with names and counts only.

export const RUN_TEXT = {
  reading: "Reading the scheme defaults and the question set.",
  extracting: "Reading the facts of the submission with the model.",
  retrying: (count: number, atWork: string) => `Assist maps ${plural(count, "unit", "units")} again${atWork}.`,
  heading: "How the model mapped the submission",
  coverage: "Coverage",
  calls: "Model calls",
  extract: "Facts",
  unitsBar: "Units mapped",
  unitList: "Units",
  retry: "Try this unit again",
  droppedList: "Dropped facts",
  droppedCount: (count: number) => `${plural(count, "fact", "facts")} dropped`,
  droppedValue: "Value",
  droppedQuote: "Quote",
  repairedList: "Repaired facts",
  repairedBefore: "Quote from the model",
  repairedAfter: "Repaired quote",
} as const;

// The fixed reason of each failure kind. "failed" has no reason beyond the failure.
const FAILURE_REASON: Readonly<Record<UnitFailureKind, string | null>> = {
  unavailable: "timed out or platform unavailable",
  "rate-limited": "rate limited",
  "bad-reply": "reply not readable",
  "too-large": "unit too large",
  "session-ended": "session ended",
  forbidden: "not allowed",
  failed: null,
};

// "after 2.500 s: rate limited", with ", platform error 3040" when the route gave a Workers AI code (Task 9o).
function failureDetail(failure: UnitFailure): string {
  const parts = [FAILURE_REASON[failure.kind], failure.code === undefined ? null : `platform error ${failure.code}`].filter((part) => part !== null);
  return `after ${formatDuration(failure.durationMs)}${parts.length === 0 ? "" : `: ${parts.join(", ")}`}`;
}

// "The model call failed after 2.500 s: rate limited. Its pages are not covered."
export function unitFailureText(failure: UnitFailure): string {
  return `The model call failed ${failureDetail(failure)}. Its pages are not covered.`;
}

// The first call of a unit that the job called a second time (Task 9o).
export function firstFailureText(failure: UnitFailure): string {
  return `The first call failed ${failureDetail(failure)}. Assist tried once more.`;
}

// The units that wait for a retry, for the progress of the job. Empty text for no unit.
export function retryingText(numbers: readonly number[]): string {
  if (numbers.length === 0) return "";
  if (numbers.length === 1) return `Unit ${numbers[0]} failed. Assist tries it once more.`;
  const list = numbers.length === 2 ? `${numbers[0]} and ${numbers[1]}` : `${numbers.slice(0, -1).join(", ")}, and ${numbers.at(-1)}`;
  return `Units ${list} failed. Assist tries them once more.`;
}

export function notCoveredText(count: number): string {
  return count === 1
    ? "1 page is not covered, because a model call failed. Answer its required questions in the decisions, or remove the submission and drop it again."
    : `${count} pages are not covered, because a model call failed. Answer their required questions in the decisions, or remove the submission and drop it again.`;
}

export function droppedText(count: number): string {
  return count === 1
    ? "The model gave 1 fact whose quote is not in the submission. Assist dropped it."
    : `The model gave ${count} facts whose quotes are not in the submission. Assist dropped them.`;
}

// The counts and the facts of the notes before the review: the pages not covered, the facts that code dropped, and the
// quotes that code repaired. Null when there is nothing to say.
export function runNotes(run: MappingResult) {
  const notCovered = run.coverage.filter((entry) => entry.state === "not covered").length;
  const extract = run.calls.find((call) => call.kind === "extract");
  const dropped = extract?.kind === "extract" ? extract.dropped : 0;
  const droppedFacts = extract?.kind === "extract" ? extract.droppedFacts : [];
  const droppedCount = Math.max(dropped, droppedFacts.length);
  const repaired = repairedText(run.calls);
  const repairedList = repairedFacts(run.calls);
  if (notCovered === 0 && droppedCount === 0 && repaired === null) return null;
  return { notCovered, dropped, droppedFacts, droppedCount, repaired, repairedList };
}

// True when the person can try the unit of a call again.
export function canRetryUnit(call: MappingCall): boolean {
  return call.kind === "unit" && call.failure !== null && UNIT_RETRY_KINDS.has(call.failure.kind);
}

export function titlesOf(pageIds: readonly string[], titles: ReadonlyMap<string, string>): string {
  return pageIds.map((pageId) => titles.get(pageId) ?? pageId).join(", ");
}

export function failedUnits(calls: readonly MappingCall[]): number {
  return calls.filter((call) => call.kind === "unit" && call.failure !== null).length;
}

// The sum of the durations of the model calls, with the first call of each retried unit (Task 9ae). Units run in
// parallel, so the sum is more than the wall time of the job. A failed call counts with the time until it failed.
export function totalTime(calls: readonly MappingCall[]): number {
  let total = 0;
  for (const call of calls) {
    if (call.kind === "unit") {
      total += call.durationMs ?? call.failure?.durationMs ?? 0;
      total += call.firstFailure?.durationMs ?? 0;
    } else total += call.durationMs;
  }
  return total;
}

// "2 min 17 s", "4 s". Whole seconds, rounded.
function minutesAndSeconds(ms: number): string {
  const seconds = Math.round(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  return minutes === 0 ? `${seconds} s` : `${minutes} min ${seconds % 60} s`;
}

// The summary line of the model calls (Task 9ae): "12 calls, 4 retried, 0 failed, 4 min 12 s of model time in all".
// The calls are the rows of the list. Retried is the count of units that got a second call. Failed is the count of units
// whose last call failed. A failed Clef call has no row, and its decision says so.
export function callsSummary(run: MappingResult): string {
  const retried = run.calls.filter((call) => call.kind === "unit" && call.firstFailure !== undefined).length;
  return `${plural(run.calls.length, "call", "calls")}, ${retried} retried, ${failedUnits(run.calls)} failed, ${minutesAndSeconds(totalTime(run.calls))} of model time in all`;
}

// The words of each state of a unit.
export const UNIT_STATE_TEXT: Readonly<Record<UnitState, string>> = { waiting: "Waiting", running: "Running", retrying: "Failed. Assist tries again.", done: "Done", failed: "Failed" };

// The bar and the rows of the progress (N2 of slice 19): the percentage of the units, and one row for each unit. Null while the
// model reads the facts, because that is one call with no parts. The run can go on after the last unit, because Clef chooses options
// for decisions that no count is known for before. So the percentage is null from then on: it never goes back, and it never shows
// 100% before the end.
export function progressBar(progress: MappingProgress): { percent: number | null; units: UnitProgress[] } | null {
  if (progress.step === "extract") return null;
  const { done, total, units } = progress;
  return { percent: progress.step === "clef" || done >= total ? null : Math.floor((100 * done) / total), units };
}

export function unitLine({ number, pages }: UnitProgress): string {
  return `Unit ${number}: ${pages.join(", ")}`;
}

// The pages of the coverage: how many the model saw, and each other page with its state (P28 of slice 19).
export function coverageGroups(coverage: MappingResult["coverage"]) {
  return { covered: coverage.filter(({ state }) => state === "covered"), others: coverage.filter(({ state }) => state !== "covered") };
}

export function coveredText(count: number): string {
  return `${plural(count, "page", "pages")} covered`;
}

// The progress of the model job, in fixed text with counts only.
export function progressText(progress: MappingProgress, atWork: string): string {
  if (progress.step === "extract") return RUN_TEXT.extracting;
  if (progress.step === "units") {
    const done = `Mapping the facts: ${progress.done} of ${plural(progress.total, "unit", "units")} done${atWork}.`;
    return progress.retrying === undefined ? done : `${done} ${retryingText(progress.retrying)}`;
  }
  return `Clef is choosing options: ${progress.done} of ${plural(progress.total, "decision", "decisions")} done${atWork}.`;
}
