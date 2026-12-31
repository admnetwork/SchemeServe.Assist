import type { ModelProgress } from "../../jobs/usage/model-progress";
import { WorkingLine } from "../parts/WorkingLine";
import { failureText, RULES_TEXT } from "./rules-review-text";
import type { RulesReview } from "./useRulesReview";

// The calls that read the rules (slice 18 Task 8b): the start, the progress, the stop, and what failed.

type Props = { review: RulesReview; isReady: boolean; progress?: ModelProgress; onLeaveOut: (itemIds: readonly string[], count: number) => void; onStart: () => void; onStop: () => void; onGoOn: () => void };

export function RulesReviewCalls({ review, isReady, progress, onLeaveOut, onStart, onStop, onGoOn }: Props) {
  const { match, units, items } = review;
  const { work, stopped } = match;
  if (work === undefined && units.length === 0) {
    return (
      <>
        <p className="compare__note">{RULES_TEXT.startNote}</p>
        <div className="export-row">
          <button type="button" className="primary-button primary-button--small" disabled={!isReady} onClick={onStart}>
            {RULES_TEXT.start}
          </button>
          {!isReady && <span className="mapping-row__source">{RULES_TEXT.notReady}</span>}
        </div>
      </>
    );
  }
  const failed = match.groups.flatMap(({ id, failure }) => {
    const own = units.filter((one) => one.groupId === id && one.state === "failed");
    return failure === null || own.length === 0 ? [] : [{ id, failure, own }];
  });
  // The texts that wait for the person, by item.
  const openItems = (unitIds: readonly string[]) => items.filter(({ kind, reason, state, unitIds: [id] }) => kind === "unit" && reason === "failed" && state !== "left-out" && id !== undefined && unitIds.includes(id)).map(({ id }) => id);
  return (
    <>
      {work !== undefined && (
        <>
          <WorkingLine
            key={work.startedAt}
            live={false}
            startedAt={work.startedAt}
            progress={progress}
            phaseBelow
            stop="keeps"
            text={(atWork) => `${RULES_TEXT.working(units.filter(({ state }) => state !== "waiting").length, units.length, atWork)}${match.tryingAgain > 0 ? RULES_TEXT.tryingAgain(match.tryingAgain) : ""}`}
          />
          <p className="compare__note">{RULES_TEXT.keepOpen}</p>
          <div className="export-row">
            <button type="button" className="small-button" onClick={onStop}>
              {RULES_TEXT.stop}
            </button>
          </div>
        </>
      )}
      {work === undefined && match.canGoOn && (
        <div className="export-row">
          <button type="button" className="small-button" disabled={!isReady} onClick={onGoOn}>
            {RULES_TEXT.goOn}
          </button>
          <span className="mapping-row__source">{stopped === undefined ? RULES_TEXT.notComplete : RULES_TEXT.stopped[stopped]}</span>
        </div>
      )}
      {failed.map(({ id, failure, own }) => {
        const ids = openItems(own.map(({ unit }) => unit.id));
        return (
          <div key={id}>
            <p className="error">{failureText(failure, own.length)}</p>
            {failure.kind === "too-large" && ids.length > 0 && (
              <div className="export-row">
                <button type="button" className="small-button" onClick={() => onLeaveOut(ids, ids.length)}>
                  {RULES_TEXT.leaveOutPart(ids.length)}
                </button>
              </div>
            )}
          </div>
        );
      })}
      {match.unknown > 0 && <p className="compare__note">{RULES_TEXT.unknown(match.unknown)}</p>}
    </>
  );
}
