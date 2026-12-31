import { useState } from "react";
import { formatDuration, MethodBadge } from "../parts/MethodBadge";
import type { ModelProgress } from "../../jobs/usage/model-progress";
import { WorkingLine } from "../parts/WorkingLine";
import { plural } from "../text";
import { repairedFacts, repairedText, UNIT_RETRY_KINDS, type DroppedFact, type RepairedFact, type MappingCall, type MappingResult, type UnitFailure, type UnitFailureKind } from "../../jobs/submission/mapping-run";

// The model job of a review (slice 5 Task 11): the notes before the review, and the coverage and the model calls after
// it. Every text is fixed, with names and counts only. The one exception is the list of dropped facts in the notes
// (Task 9j, Nic, 2026-11-28): it shows the quote, the value, and the label of each dropped fact, so that the person
// sees what code dropped. The list is information only. The person cannot accept a dropped fact.

export const RUN_TEXT = {
  retrying: (count: number, atWork: string) => `Assist maps ${plural(count, "unit", "units")} again${atWork}.`,
  heading: "How the model mapped the submission",
  coverage: "Coverage",
  calls: "Model calls",
  extract: "Facts",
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

function notCoveredText(count: number): string {
  return count === 1
    ? "1 page is not covered, because a model call failed. Answer its required questions in the decisions, or remove the submission and drop it again."
    : `${count} pages are not covered, because a model call failed. Answer their required questions in the decisions, or remove the submission and drop it again.`;
}

function droppedText(count: number): string {
  return count === 1
    ? "The model gave 1 fact whose quote is not in the submission. Assist dropped it."
    : `The model gave ${count} facts whose quotes are not in the submission. Assist dropped them.`;
}

// One dropped fact: its label when the model gave one, its value, and its quote. The quote of a fact with pieces is
// the pieces joined. It has no control.
function DroppedItem({ fact }: { fact: DroppedFact }) {
  return (
    <li className="mapping-run__dropped">
      {fact.label !== undefined && fact.label.trim() !== "" && <span className="decision-row__locator">{fact.label}</span>}{" "}
      {`${RUN_TEXT.droppedValue}: `}
      <span>{fact.value}</span>
      {`. ${RUN_TEXT.droppedQuote}: `}
      <q>{fact.quote}</q>
    </li>
  );
}

// One repaired fact: its label when the model gave one, the quote of the model, and the repaired quote. It has no
// control.
function RepairedItem({ fact }: { fact: RepairedFact }) {
  return (
    <li className="mapping-run__dropped">
      {fact.label !== undefined && fact.label.trim() !== "" && <span className="decision-row__locator">{fact.label}</span>}{" "}
      {`${RUN_TEXT.repairedBefore}: `}
      <q>{fact.before}</q>
      {`. ${RUN_TEXT.repairedAfter}: `}
      <q>{fact.after}</q>
    </li>
  );
}

// The notes that show before the review: pages not covered, facts that code dropped, each with its quote and value, and
// the count of texts of the model replies whose broken encoding code repaired.
export function MappingRunNotes({ run }: { run: MappingResult }) {
  const notCovered = run.coverage.filter((entry) => entry.state === "not covered").length;
  const extract = run.calls.find((call) => call.kind === "extract");
  const dropped = extract?.kind === "extract" ? extract.dropped : 0;
  const droppedFacts = extract?.kind === "extract" ? extract.droppedFacts : [];
  const droppedCount = Math.max(dropped, droppedFacts.length);
  const repaired = repairedText(run.calls);
  const repairedList = repairedFacts(run.calls);
  if (notCovered === 0 && droppedCount === 0 && repaired === null) return null;
  return (
    <div className="mapping-run__notes" data-clarity-mask="true">
      {notCovered > 0 && (
        <p className="error" role="alert">
          {notCoveredText(notCovered)}
        </p>
      )}
      {/* Task 9ac: the note folds to "N facts dropped", collapsed, with the text and the list inside. */}
      {droppedCount > 0 && (
        <details className="review-group mapping-run__dropped-group">
          <summary className="review-group__summary">{RUN_TEXT.droppedCount(droppedCount)}</summary>
          <div className="review-group__body">
            {dropped > 0 && <p className="proposal-part__text">{droppedText(dropped)}</p>}
            {droppedFacts.length > 0 && (
              <ul className="mapping-run__dropped-list" aria-label={RUN_TEXT.droppedList}>
                {droppedFacts.map((fact, index) => (
                  <DroppedItem key={index} fact={fact} />
                ))}
              </ul>
            )}
          </div>
        </details>
      )}
      {repaired !== null && <p className="proposal-part__text">{repaired}</p>}
      {repairedList.length > 0 && (
        <ul className="mapping-run__dropped-list" aria-label={RUN_TEXT.repairedList}>
          {repairedList.map((fact, index) => (
            <RepairedItem key={index} fact={fact} />
          ))}
        </ul>
      )}
    </div>
  );
}

function titlesOf(pageIds: readonly string[], titles: ReadonlyMap<string, string>): string {
  return pageIds.map((pageId) => titles.get(pageId) ?? pageId).join(", ");
}

type RetryProps = {
  // Absent when the run cannot retry a unit, such as a fixed review.
  onRetry?: (unitId: string) => void;
  retrying?: ReadonlySet<string>;
  progress?: ModelProgress;
};

function CallItem({ call, titles, onRetry, retrying }: { call: MappingCall; titles: ReadonlyMap<string, string> } & RetryProps) {
  if (call.kind === "extract") {
    return (
      <li className="mapping-run__call">
        <span className="mapping-run__label">{`${RUN_TEXT.extract}: ${plural(call.facts, "fact", "facts")}`}</span>
        <MethodBadge method={{ kind: "model", model: call.model, task: call.task, durationMs: call.durationMs }} />
      </li>
    );
  }
  if (call.kind === "unit") {
    return (
      <li className="mapping-run__call">
        <span className="mapping-run__label">{`Unit ${call.number}: ${titlesOf(call.pageIds, titles)}`}</span>
        {call.model !== null && call.durationMs !== null && (
          <MethodBadge method={{ kind: "model", model: call.model, task: call.task, durationMs: call.durationMs }} phrase={`mapped unit ${call.number}`} />
        )}
        {call.failure !== null && <p className="decision-row__note">{unitFailureText(call.failure)}</p>}
        {call.firstFailure !== undefined && <p className="decision-row__note">{firstFailureText(call.firstFailure)}</p>}
        {call.failure !== null && UNIT_RETRY_KINDS.has(call.failure.kind) && onRetry !== undefined && (
          <button type="button" className="small-button" disabled={retrying?.has(call.unitId) === true} onClick={() => onRetry(call.unitId)}>
            {RUN_TEXT.retry}
          </button>
        )}
      </li>
    );
  }
  if (call.kind === "list") {
    return (
      <li className="mapping-run__call">
        <span className="mapping-run__label">{`List of ${plural(call.options, "option", "options")}: ${plural(call.values, "value", "values")}`}</span>
        <MethodBadge method={{ kind: "model", model: call.model, task: call.task, durationMs: call.durationMs }} />
      </li>
    );
  }
  return (
    <li className="mapping-run__call">
      <span className="mapping-run__label">{`Clef: ${call.name}`}</span>
      <MethodBadge method={{ kind: "model", model: call.model, task: call.task, durationMs: call.durationMs }} />
    </li>
  );
}

function failedUnits(calls: readonly MappingCall[]): number {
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

// The coverage of every page, and one badge for each model call: extract, each unit, and Clef.
export function MappingRunDetails({ run, onRetry, retrying, progress }: { run: MappingResult } & RetryProps) {
  const [callsOpen] = useState(() => failedUnits(run.calls) > 0);
  return (
    <section className="review-section mapping-run" aria-label={RUN_TEXT.heading} data-clarity-mask="true">
      <h3 className="manual-form__heading">{RUN_TEXT.heading}</h3>
      <h4 className="mapping-run__heading">{RUN_TEXT.coverage}</h4>
      <ul className="mapping-run__list" aria-label={RUN_TEXT.coverage}>
        {run.coverage.map((entry) => (
          <li key={entry.pageId} className={entry.state === "not covered" ? "mapping-run__page mapping-run__page--missing" : "mapping-run__page"}>
            {`${run.titles.get(entry.pageId) ?? entry.pageId}: ${entry.state}`}
          </li>
        ))}
      </ul>
      {/* Task 9ae: the model calls fold to one summary line. They start open only when a unit call failed for good. The
          section keeps the open state of its first render, so a retry does not close it under the cursor. */}
      <details open={callsOpen} className="review-group mapping-run__calls">
        <summary className="review-group__summary">
          <h4 className="mapping-run__heading review-group__heading">{RUN_TEXT.calls}</h4>
          {": "}
          <span className="review-group__counts">{callsSummary(run)}</span>
        </summary>
        <div className="review-group__body">
          {retrying !== undefined && retrying.size > 0 && <WorkingLine text={(atWork) => RUN_TEXT.retrying(retrying.size, atWork)} progress={progress} size="small" />}
          <ul className="mapping-run__list" aria-label={RUN_TEXT.calls}>
            {run.calls.map((call) => (
              <CallItem
                key={call.kind === "unit" ? call.unitId : call.kind === "clef" ? call.key : call.kind === "list" ? `list-${call.number}` : "extract"}
                call={call}
                titles={run.titles}
                onRetry={run.units === undefined ? undefined : onRetry}
                retrying={retrying}
              />
            ))}
          </ul>
        </div>
      </details>
    </section>
  );
}
