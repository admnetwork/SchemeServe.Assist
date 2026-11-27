import { formatDuration, MethodBadge } from "../parts/MethodBadge";
import { plural } from "../text";
import type { MappingCall, MappingResult, UnitFailure, UnitFailureKind } from "./mapping-run";

// The model job of a review (slice 5 Task 11): the notes before the review, and the coverage and the model calls after
// it. Every text is fixed, with names and counts only. No model text and no submission value shows here.

export const RUN_TEXT = {
  heading: "How the model mapped the submission",
  coverage: "Coverage",
  calls: "Model calls",
  extract: "Facts",
  retry: "Try this unit again",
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

// The kinds that a second call with the same body may fix. A too-large unit, 403, and 401 fail again.
const RETRY_KINDS: ReadonlySet<UnitFailureKind> = new Set(["unavailable", "rate-limited", "bad-reply", "failed"]);

// "The model call failed after 2.500 s: rate limited. Its pages are not covered."
export function unitFailureText(failure: UnitFailure): string {
  const reason = FAILURE_REASON[failure.kind];
  return `The model call failed after ${formatDuration(failure.durationMs)}${reason === null ? "" : `: ${reason}`}. Its pages are not covered.`;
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

// The notes that show before the review: pages not covered, and facts that code dropped.
export function MappingRunNotes({ run }: { run: MappingResult }) {
  const notCovered = run.coverage.filter((entry) => entry.state === "not covered").length;
  const extract = run.calls.find((call) => call.kind === "extract");
  const dropped = extract?.kind === "extract" ? extract.dropped : 0;
  if (notCovered === 0 && dropped === 0) return null;
  return (
    <div className="mapping-run__notes">
      {notCovered > 0 && (
        <p className="error" role="alert">
          {notCoveredText(notCovered)}
        </p>
      )}
      {dropped > 0 && <p className="proposal-part__text">{droppedText(dropped)}</p>}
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
        {call.failure !== null && RETRY_KINDS.has(call.failure.kind) && onRetry !== undefined && (
          <button type="button" className="small-button" disabled={retrying?.has(call.unitId) === true} onClick={() => onRetry(call.unitId)}>
            {RUN_TEXT.retry}
          </button>
        )}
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

// The coverage of every page, and one badge for each model call: extract, each unit, and Clef.
export function MappingRunDetails({ run, onRetry, retrying }: { run: MappingResult } & RetryProps) {
  return (
    <section className="review-section mapping-run" aria-label={RUN_TEXT.heading}>
      <h3 className="manual-form__heading">{RUN_TEXT.heading}</h3>
      <h4 className="mapping-run__heading">{RUN_TEXT.coverage}</h4>
      <ul className="mapping-run__list" aria-label={RUN_TEXT.coverage}>
        {run.coverage.map((entry) => (
          <li key={entry.pageId} className={entry.state === "not covered" ? "mapping-run__page mapping-run__page--missing" : "mapping-run__page"}>
            {`${run.titles.get(entry.pageId) ?? entry.pageId}: ${entry.state}`}
          </li>
        ))}
      </ul>
      <h4 className="mapping-run__heading">{RUN_TEXT.calls}</h4>
      <ul className="mapping-run__list" aria-label={RUN_TEXT.calls}>
        {run.calls.map((call) => (
          <CallItem
            key={call.kind === "unit" ? call.unitId : call.kind === "clef" ? call.key : "extract"}
            call={call}
            titles={run.titles}
            onRetry={run.units === undefined ? undefined : onRetry}
            retrying={retrying}
          />
        ))}
      </ul>
    </section>
  );
}
