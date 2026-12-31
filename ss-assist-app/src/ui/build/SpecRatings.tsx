import { useCallback, useId, useRef, useState } from "react";
import { groupsWith } from "../../domain/build/ratings/read";
import { readRatesAgainQuestion } from "../../jobs/leave";
import { useLeave } from "../../jobs/useLeave";
import type { ModelProgress } from "../../jobs/usage/model-progress";
import { LeaveBox } from "../parts/LeaveBox";
import { WorkingLine } from "../parts/WorkingLine";
import type { ReportUnsent } from "../../jobs/useUnsent";
import { RATING_READ_TEXT, readFailureText } from "./rating-read-text";
import { RatingDecisions } from "./RatingDecisions";
import { Absent, RatingEditor, type RuleOfCell } from "./RatingEditor";
import type { SpecRatingsState } from "../../jobs/build/useSpecRatings";

// The ratings of a specification build (slice 12 Part B Tasks 19 to 21): the read of the rates and the editor. useSpecRatings.ts has the calls and the state.
// The state is above the view, as for the rules (SpecRules.tsx), so the hand over has each change in the same render.

// SpecRules.tsx takes the hook from here until its own split.
export { useSpecRatings, type RatingCalls, type SpecRatingsState } from "../../jobs/build/useSpecRatings";

// gone: the questions that the person took out of the build, because two sections built them.
type Props = { ratings: SpecRatingsState; isReady: boolean; progress?: ModelProgress; gone?: ReadonlyMap<string, string>; ruleOf?: RuleOfCell; onUnsent?: ReportUnsent };

export function SpecRatings({ ratings: { reading, units, job, withoutRatings }, isReady, progress, gone, ruleOf, onUnsent }: Props) {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const leaving = useLeave();
  // The changes and the typed texts of the editor. A new read can drop them.
  const [unsent, setUnsent] = useState(0);
  const report = useCallback<ReportUnsent>((has, count = 1) => {
    setUnsent(has ? count : 0);
    onUnsent?.(has, count);
  }, [onUnsent]);
  const { read, work, stopped, tryingAgain, canGoOn } = reading;
  // The button of each of these actions goes away, so the focus goes to the title.
  const then = (action: () => void) => () => {
    action();
    heading.current?.focus();
  };
  const sent = units.filter(({ state }) => state !== "not-sent");
  const failed = (read?.groups ?? []).flatMap(({ id: groupId, failure }) => {
    const own = units.filter((one) => one.groupId === groupId && one.state === "failed");
    return failure === null || own.length === 0 ? [] : [{ groupId, failure, count: own.length }];
  });
  const goneGroups = read === undefined || gone === undefined || work !== undefined ? [] : groupsWith(read, gone);
  const hasItems = job.review.read.items.length > 0;
  const isDone = read !== undefined && work === undefined && !canGoOn && failed.length === 0;
  return (
    <section className="export-card" aria-labelledby={id} data-ratings="">
      <h2 ref={heading} id={id} data-rating-problem={isDone ? undefined : ""} className="export-card__title" tabIndex={-1}>
        {RATING_READ_TEXT.title}
      </h2>
      <p className="compare__note">{RATING_READ_TEXT.lead}</p>
      {withoutRatings && <p className="compare__note">{RATING_READ_TEXT.withoutRatings}</p>}
      {read === undefined && work === undefined && (
        <>
          <p className="compare__note">{RATING_READ_TEXT.startNote}</p>
          <div className="export-row">
            <button type="button" className="primary-button primary-button--small" disabled={!isReady} onClick={then(reading.start)}>
              {RATING_READ_TEXT.start}
            </button>
            {!isReady && <span className="mapping-row__source">{RATING_READ_TEXT.notReady}</span>}
          </div>
        </>
      )}
      {work !== undefined && (
        <>
          <WorkingLine
            key={work.startedAt}
            live={false}
            startedAt={work.startedAt}
            progress={progress}
            phaseBelow
            stop="keeps"
            text={(atWork) => `${RATING_READ_TEXT.working(sent.filter(({ state }) => state !== "waiting").length, sent.length, atWork)}${tryingAgain > 0 ? RATING_READ_TEXT.tryingAgain(tryingAgain) : ""}`}
          />
          <p className="compare__note">{RATING_READ_TEXT.keepOpen}</p>
          <div className="export-row">
            <button type="button" className="small-button" onClick={then(reading.stop)}>
              {RATING_READ_TEXT.stop}
            </button>
          </div>
        </>
      )}
      {goneGroups.length > 0 && (
        <div className="export-row">
          <button type="button" className="small-button" disabled={!isReady} onClick={() => leaving.ask(readRatesAgainQuestion(Math.max(unsent, job.changes)), then(() => reading.readAgain(goneGroups)))}>
            {RATING_READ_TEXT.readGone}
          </button>
          <span className="mapping-row__source">{RATING_READ_TEXT.gone}</span>
        </div>
      )}
      {canGoOn && (
        <div className="export-row">
          <button type="button" className="small-button" disabled={!isReady} onClick={then(reading.goOn)}>
            {RATING_READ_TEXT.goOn}
          </button>
          <span className="mapping-row__source">{stopped === undefined ? RATING_READ_TEXT.notComplete : RATING_READ_TEXT.stopped[stopped]}</span>
        </div>
      )}
      {work === undefined && failed.map(({ groupId, failure, count }) => (
        <div key={groupId}>
          <p className="error">{readFailureText(failure, count)}</p>
          {/* "Go on" also calls each other failed part. */}
          {failure.kind === "too-large" && (
            <div className="export-row">
              <button type="button" className="small-button" disabled={!isReady} onClick={then(() => reading.runAgain(groupId))}>
                {RATING_READ_TEXT.again}
              </button>
            </div>
          )}
        </div>
      ))}
      <p role="status" aria-label={RATING_READ_TEXT.title} className="compare__note">
        {!isDone ? "" : sent.length === 0 ? RATING_READ_TEXT.nothing : hasItems ? RATING_READ_TEXT.done(sent.length) : RATING_READ_TEXT.noItem}
      </p>
      {hasItems && <RatingEditor job={job} ruleOf={ruleOf} onUnsent={report} />}
      {isDone && !hasItems && (
        <>
          <RatingDecisions job={job} goTo={() => {}} />
          <Absent job={job} />
        </>
      )}
      <LeaveBox leaving={leaving} onNoOpener={() => heading.current?.focus()} />
    </section>
  );
}
