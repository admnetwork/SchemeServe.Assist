import { useCallback, useId, useMemo, useRef, useState } from "react";
import type { FetchLike } from "../../client/auth";
import { ratingReferrals, ratingsPart } from "../../domain/build/ratings/hand-over-ratings";
import type { RatingSpec } from "../../domain/build/ratings/items";
import { groupsWith, ratingSpecOf, readUnits } from "../../domain/build/ratings/read";
import type { SpecReferrals } from "../../domain/build/rules/no-price-rules";
import type { SpecSection } from "../../domain/build/spec-sections";
import type { QuestionSet } from "../../domain/question-set/types";
import { useRatingEdits } from "../../jobs/build/useRatingEdits";
import { readRatesAgainQuestion } from "../../jobs/leave";
import { useLeave } from "../../jobs/useLeave";
import type { ModelProgress } from "../../jobs/usage/model-progress";
import { LeaveBox } from "../parts/LeaveBox";
import { WorkingLine } from "../parts/WorkingLine";
import type { ReportUnsent } from "../useUnsent";
import { RATING_READ_TEXT, readFailureText } from "./rating-read-text";
import { RatingDecisions } from "./RatingDecisions";
import { Absent, RatingEditor, type RuleOfCell } from "./RatingEditor";
import { useRatingRead } from "../../jobs/build/useRatingRead";
import { useSameContent } from "./useRulesReview";

// The ratings of a specification build (slice 12 Part B Tasks 19 to 21): the calls that read the rates, the editor, and what the bundle gets.
// The state is above the view, as for the rules (SpecRules.tsx), so the hand over has each change in the same render.

// The calls go through the usage job of the build, so their cost counts there.
export type RatingCalls = { send: FetchLike; onCall?: (failed: boolean) => void; onSessionEnded: () => void };
// - sections: a new list is a new build, so the read, the changes, and the choice go.
// - rules: what the review of the rules gives for the covers with no price.
// - set: the set after the warnings and the rules. The rating starts from it. callSet: the set that the model gets, with no such question.
type Options = { sections: readonly SpecSection[]; set: QuestionSet; callSet: QuestionSet; calls: RatingCalls; rules?: SpecReferrals };

const NO_ITEMS: RatingSpec = { covers: [], items: [] };

export type SpecRatingsState = ReturnType<typeof useSpecRatings>;

export function useSpecRatings({ sections, set, callSet, calls: { send, onCall, onSessionEnded }, rules }: Options) {
  const reading = useRatingRead({ send, onCall, onSessionEnded, sections, set: callSet });
  const { read } = reading;
  const [held, setHeld] = useState({ sections, withoutRatings: false });
  let own = held;
  if (own.sections !== sections) {
    own = { sections, withoutRatings: false };
    setHeld(own);
  }
  const { withoutRatings } = own;
  const found = useMemo(() => (read === undefined ? NO_ITEMS : ratingSpecOf(read, set).spec), [read, set]);
  const units = useMemo(() => (read === undefined ? [] : readUnits(read, set)), [read, set]);
  const job = useRatingEdits({ read: found, set, owner: sections, rules });
  // The example prices of the review change when the person only moves to another row. The bundle must not change then.
  const { read: source, spec, places, open, agreed, notBuilt, noPrice, referCells, iptRate, notEqual, afterRenewal } = job.review;
  const review = useSameContent(useMemo(() => ({ read: source, spec, places, open, agreed, notBuilt, noPrice, referCells, iptRate, notEqual, afterRenewal }), [source, spec, places, open, agreed, notBuilt, noPrice, referCells, iptRate, notEqual, afterRenewal]));
  const { settings } = job;
  const refused = useSameContent(useMemo(() => job.refused.map(({ label }) => label), [job.refused]));
  // This is the one call of ratingsPart.
  const part = useMemo(() => ratingsPart(read === undefined ? undefined : { review, settings, units, refused }, { withoutRatings }), [read, review, settings, units, refused, withoutRatings]);
  // The rules for the covers with no price and for the cells that refer. A bundle with no rating has none.
  const hasRating = !withoutRatings && review.read.items.length > 0;
  const referrals = useMemo(() => (hasRating ? ratingReferrals(review) : []), [hasRating, review]);
  const chooseWithoutRatings = (chosen: boolean) => setHeld((old) => ({ ...old, withoutRatings: chosen }));
  return { reading, units, job, part, referrals, hasRating, withoutRatings, chooseWithoutRatings };
}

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
