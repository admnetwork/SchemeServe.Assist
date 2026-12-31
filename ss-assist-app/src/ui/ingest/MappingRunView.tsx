import { useState, type ReactNode } from "react";
import { MethodBadge } from "../parts/MethodBadge";
import type { ModelProgress } from "../../jobs/usage/model-progress";
import { WorkingLine } from "../parts/WorkingLine";
import { plural } from "../text";
import { StageIcon } from "../icons";
import type { DroppedFact, MappingCall, MappingProgress, MappingResult, RepairedFact, UnitState } from "../../jobs/submission/mapping-run";
import { callsSummary, canRetryUnit, coverageGroups, coveredText, droppedText, failedUnits, firstFailureText, notCoveredText, RUN_TEXT, progressBar, progressText, runNotes, titlesOf, UNIT_STATE_TEXT, unitFailureText, unitLine } from "../../jobs/submission/run-words";

// The model job of a review (slice 5 Task 11): the notes before the review, and the coverage and the model calls after
// it. Every text is fixed, with names and counts only. The one exception is the list of dropped facts in the notes
// (Task 9j, Nic, 2026-11-28): it shows the quote, the value, and the label of each dropped fact, so that the person
// sees what code dropped. The list is information only. The person cannot accept a dropped fact.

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
  const notes = runNotes(run);
  if (notes === null) return null;
  const { notCovered, dropped, droppedFacts, droppedCount, repaired, repairedList } = notes;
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
        {canRetryUnit(call) && onRetry !== undefined && (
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

const UNIT_ICONS: Record<UnitState, ReactNode> = {
  waiting: <StageIcon state="waiting" />,
  running: <StageIcon state="busy" />,
  retrying: <StageIcon state="busy" />,
  done: <StageIcon state="done" />,
  failed: <StageIcon state="stopped" />,
};

// The wait for the model (N2 of slice 19, artboard S02): the working line with the percentage, a bar, and one row for each unit. A
// unit is a part of the question set, so a row names its pages.
export function MappingProgressView({ state, progress }: { state: MappingProgress | null; progress?: ModelProgress }) {
  const bar = state === null ? null : progressBar(state);
  return (
    <div className="export-progress">
      <div className="export-progress__line">
        <WorkingLine text={(atWork) => (state === null ? RUN_TEXT.reading : progressText(state, atWork))} progress={progress} />
        {bar !== null && bar.percent !== null && <span>{`${bar.percent}%`}</span>}
      </div>
      {bar !== null && (
        <>
          {bar.percent !== null && (
            <div className="export-progress__bar" role="progressbar" aria-label={RUN_TEXT.unitsBar} aria-valuemin={0} aria-valuemax={100} aria-valuenow={bar.percent}>
              <div className="export-progress__fill" style={{ width: `${bar.percent}%` }} />
            </div>
          )}
          <ul className="mapping-run__units" aria-label={RUN_TEXT.unitList}>
            {bar.units.map((unit) => (
              <li key={unit.number} className={`mapping-run__unit mapping-run__unit--${unit.state}`}>
                {UNIT_ICONS[unit.state]}
                <span className="mapping-run__unit-pages">{unitLine(unit)}</span>
                <span className="mapping-run__unit-state">{UNIT_STATE_TEXT[unit.state]}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

// The coverage of every page, and one badge for each model call: extract, each unit, and Clef.
export function MappingRunDetails({ run, onRetry, retrying, progress }: { run: MappingResult } & RetryProps) {
  const [callsOpen] = useState(() => failedUnits(run.calls) > 0);
  const { covered, others } = coverageGroups(run.coverage);
  const pageItem = ({ pageId, state }: MappingResult["coverage"][number]) => (
    <li key={pageId} className={state === "not covered" ? "mapping-run__page mapping-run__page--missing" : "mapping-run__page"}>
      {`${run.titles.get(pageId) ?? pageId}: ${state}`}
    </li>
  );
  return (
    <section className="review-section mapping-run" aria-label={RUN_TEXT.heading} data-clarity-mask="true">
      <h3 className="manual-form__heading">{RUN_TEXT.heading}</h3>
      <h4 className="mapping-run__heading">{RUN_TEXT.coverage}</h4>
      <ul className="mapping-run__list" aria-label={RUN_TEXT.coverage}>
        {others.map(pageItem)}
        {covered.length > 0 && (
          <li>
            <details>
              <summary className="mapping-run__covered">{coveredText(covered.length)}</summary>
              <ul className="mapping-run__list">{covered.map(pageItem)}</ul>
            </details>
          </li>
        )}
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
