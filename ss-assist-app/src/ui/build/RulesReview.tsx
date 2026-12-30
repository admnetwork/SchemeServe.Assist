import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { FetchLike } from "../../client/auth";
import type { PicturePage } from "../../domain/build/rules/review-signs";
import { ruleTexts } from "../../domain/build/rules/review-signs";
import type { SpecSection } from "../../domain/build/spec-sections";
import type { QuestionSet } from "../../domain/question-set/types";
import type { ModelProgress } from "../../jobs/usage/model-progress";
import { plainText } from "../plain-text";
import { entriesOf, filtered, groupsOf, isBroken, isFiltered, KINDS, NO_FILTERS, NOT_SEEN, seenNow, STATE_FILTERS, type Filters, type Row, type RowKind, type StateFilter } from "./rules-review-list";
import { RULES_TEXT } from "./rules-review-text";
import { RulesReviewCalls } from "./RulesReviewCalls";
import { LevelOptions, type Insurer, type ItemContext, type SuggestedText } from "./RulesReviewItem";
import { NoRuleLists, RulesReviewGroup } from "./RulesReviewList";
import { useRulesReview, type SuggestedQuestions } from "./useRulesReview";

// The review of the rules, declines, warnings, and endorsements of a specification (slice 18 Task 8b). useRulesReview has the state, and
// this view draws it. The items that need a decision come first. Nothing here writes to SchemeServe, and the bundle of the build does not
// have the rules yet (Task 9).

// running: a call is in progress. decisions: the items that the person decided. It is absent before the first result.
export type RulesActivity = { running: boolean; decisions?: number };
export type RulesCalls = { send: FetchLike; onCall?: (failed: boolean) => void; onSessionEnded: () => void; onActivity?: (activity: RulesActivity | undefined) => void };

type Props = {
  sections: readonly SpecSection[];
  // The set with the accepted suggestions.
  set: QuestionSet;
  pictures: readonly PicturePage[];
  suggested: Omit<SuggestedQuestions, "suggestions"> & { suggestions: readonly (SuggestedText & SuggestedQuestions["suggestions"][number])[] };
  // The insurers of the reference scheme.
  insurers: readonly Insurer[];
  // The build is complete, and no call of it runs.
  isReady: boolean;
  calls: RulesCalls;
  progress?: ModelProgress;
};

export function RulesReview({ sections, set, pictures, suggested, insurers, isReady, calls, progress }: Props) {
  const id = useId();
  const review = useRulesReview({ send: calls.send, onCall: calls.onCall, onSessionEnded: calls.onSessionEnded, sections, set, pictures, suggested });
  const { items, pairs, units, counts, match, noLevel } = review;
  const [seen, setSeen] = useState(NOT_SEEN);
  let now = seen;
  if (seen.units !== units) {
    now = seenNow(seen, units, items);
    setSeen(now);
  }
  // A text that waits for its call has only a count.
  const rows = useMemo(() => items.filter(({ reason }) => reason !== "waiting"), [items]);
  const entries = useMemo(() => entriesOf(rows, pairs), [rows, pairs]);
  const names = useMemo(() => ruleTexts(set, plainText), [set]);

  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set());
  const filter = (next: Filters) => {
    setFilters(next);
    setKept(new Set(next.state === "all" ? [] : rows.filter(({ state }) => state === next.state).map((row) => row.id)));
  };
  // The texts that the person added a question for. Their new results stay with the decisions.
  const [asked, setAsked] = useState<ReadonlySet<string>>(new Set());
  const shown = useMemo(() => groupsOf(filtered(entries, filters, kept), now, asked), [entries, filters, kept, now, asked]);

  const root = useRef<HTMLElement>(null);
  const status = useRef<HTMLParagraphElement>(null);
  const [said, setSaid] = useState("");
  // Where the focus goes after the next render. An action keeps the focus on its control when the control is still there.
  const focus = useRef<{ sourceIds: readonly string[]; isMove: boolean }>();
  useLayoutEffect(() => {
    const next = focus.current;
    focus.current = undefined;
    if (next === undefined || (!next.isMove && document.activeElement !== document.body)) return;
    const row = items.find(({ sources }) => sources.some((source) => next.sourceIds.includes(source.id)));
    const box = [...(root.current?.querySelectorAll<HTMLElement>("[data-rule]") ?? [])].find((one) => one.dataset.rule === row?.id);
    (box?.querySelector<HTMLElement>("[data-rule-name]") ?? status.current)?.focus();
  });
  // "Show more" changes only its group, so the review renders too.
  const [, setMoves] = useState(0);
  const sourceIds = (row: Row | undefined) => row?.sources.map((source) => source.id) ?? [];
  const run = (row: Row | undefined, words: string, action: () => void) => {
    focus.current = { sourceIds: sourceIds(row), isMove: false };
    setSaid(words);
    action();
  };
  const goTo = (row: Row | undefined) => {
    focus.current = { sourceIds: sourceIds(row), isMove: true };
    setMoves((old) => old + 1);
  };

  const decisions = rows.filter(({ state }) => state === "decision");
  const decided = items.filter(({ can }) => can.setBack).length;
  const hasResult = units.some(({ state }) => state !== "waiting");
  const running = match.work !== undefined;
  const wasRunning = useRef(false);
  useEffect(() => {
    if (wasRunning.current && !running) setSaid(match.stopped === undefined ? RULES_TEXT.done.read : "");
    wasRunning.current = running;
  }, [running, match.stopped]);
  const { onActivity } = calls;
  useEffect(() => onActivity?.({ running, ...(hasResult ? { decisions: decided } : {}) }), [onActivity, running, hasResult, decided]);
  useEffect(() => () => onActivity?.(undefined), [onActivity]);

  const broken = rows.filter((row) => row.state !== "left-out" && isBroken(row, now)).length;
  const [level, setLevel] = useState("");
  const context: ItemContext = {
    review,
    run,
    names,
    insurers,
    suggestions: suggested.suggestions,
    accepted: suggested.accepted,
    notAdded: suggested.accepted.filter((one) => !suggested.added.some((item) => item.id === one)),
    canAsk: suggested.canAccept,
    canRead: isReady && !running,
    onAsked: (unitIds) => setAsked((old) => new Set([...old, ...unitIds])),
  };
  const goToFirst = () => {
    const next: Filters = { ...NO_FILTERS, state: "decision" };
    filter(next);
    goTo(groupsOf(filtered(entries, next, new Set()), now, asked)[0]?.entries[0]?.items.find(({ state }) => state === "decision"));
  };
  const waiting = units.filter(({ state }) => state === "waiting").length;
  const statusWords = [said, !running && match.stopped !== undefined ? RULES_TEXT.stopped[match.stopped] : "", hasResult && !running ? (decisions.length === 0 ? RULES_TEXT.noDecision : RULES_TEXT.decisions(decisions.length)) : ""].filter((text) => text !== "").join(" ");

  return (
    <section ref={root} className="export-card" aria-labelledby={id}>
      <h2 id={id} className="export-card__title">
        {RULES_TEXT.title}
      </h2>
      <p className="compare__note">{RULES_TEXT.lead}</p>
      <p className="compare__note">{RULES_TEXT.today}</p>
      <p className="compare__note">{RULES_TEXT.enabled}</p>
      <p ref={status} role="status" aria-label={RULES_TEXT.statusLabel} tabIndex={-1} className="mapping-row__name">
        {statusWords}
      </p>
      <RulesReviewCalls
        review={review}
        isReady={isReady}
        progress={progress}
        onLeaveOut={(ids, count) => run(undefined, RULES_TEXT.done.texts(count), () => review.leaveOut(ids))}
        onStop={() => run(undefined, "", match.stop)}
        onGoOn={() => run(undefined, "", match.goOn)}
      />
      {units.length > 0 && (
        <>
          {broken > 0 && (
            <p className="error" role="alert">
              {RULES_TEXT.brokenCount(broken)}
            </p>
          )}
          <dl className="import-facts" role="group" aria-label={RULES_TEXT.counts}>
            {(
              [
                [RULES_TEXT.count.needsDecision, counts.needsDecision],
                [RULES_TEXT.count.built, counts.built],
                [RULES_TEXT.count.leftOut, counts.leftOut],
                // The review counts a text with no rule, and a text that waits, as not built. Each one has its own count here.
                [RULES_TEXT.count.notBuilt, counts.notBuilt - counts.noRule - waiting],
                ...(waiting === 0 ? [] : [[RULES_TEXT.count.notRead, waiting] as const]),
                [RULES_TEXT.count.noRule, counts.noRule],
                [RULES_TEXT.count.total, counts.total],
              ] as const
            ).map(([term, value]) => (
              <div key={term} className="import-facts__row">
                <dt>{term}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <p className="compare__note">{RULES_TEXT.countsNote}</p>
          {insurers.length === 0 && <p className="compare__note">{RULES_TEXT.anyInsurerOnly}</p>}
        </>
      )}
      {rows.length > 0 && (
        <>
          <div className="export-row">
            <button type="button" className="small-button" disabled={decisions.length === 0} onClick={goToFirst}>
              {RULES_TEXT.toFirst}
            </button>
            <label>
              {`${RULES_TEXT.stateLabel} `}
              <select aria-label={RULES_TEXT.stateLabel} value={filters.state} onChange={({ target }) => filter({ ...filters, state: target.value as StateFilter })}>
                {STATE_FILTERS.map((state) => (
                  <option key={state} value={state}>{`${RULES_TEXT.filters[state]} (${state === "all" ? rows.length : rows.filter((row) => row.state === state).length})`}</option>
                ))}
              </select>
            </label>
            <label>
              {`${RULES_TEXT.kindLabel} `}
              <select aria-label={RULES_TEXT.kindLabel} value={filters.kind} onChange={({ target }) => filter({ ...filters, kind: target.value as RowKind | "all" })}>
                <option value="all">{RULES_TEXT.allKinds}</option>
                {KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {RULES_TEXT.groups[kind]}
                  </option>
                ))}
              </select>
            </label>
            <input type="search" className="input build-input" aria-label={RULES_TEXT.searchLabel} placeholder={RULES_TEXT.searchLabel} value={filters.search} onChange={({ target }) => filter({ ...filters, search: target.value })} />
          </div>
          {filters.state !== "all" && <p className="compare__note">{RULES_TEXT.filterNote}</p>}
          {noLevel.length > 1 && (
            <form
              className="export-row"
              onSubmit={(event) => {
                event.preventDefault();
                if (level === "") return;
                run(undefined, RULES_TEXT.done.levels(Number(level), noLevel.length), () => review.setLevel(noLevel, Number(level)));
                setLevel("");
              }}
            >
              <label>
                {`${RULES_TEXT.allLevels(noLevel.length)} `}
                <select aria-label={RULES_TEXT.allLevels(noLevel.length)} value={level} onChange={({ target }) => setLevel(target.value)}>
                  <LevelOptions />
                </select>
              </label>
              <button type="submit" className="small-button" disabled={level === ""}>
                {RULES_TEXT.setAllLevels(noLevel.length)}
              </button>
            </form>
          )}
          {shown.length === 0 && (
            <div className="export-row">
              <span className="compare__note">{RULES_TEXT.noMatch}</span>
              <button type="button" className="small-button" onClick={() => run(undefined, "", () => filter(NO_FILTERS))}>
                {RULES_TEXT.clear}
              </button>
            </div>
          )}
          {/* Each filter starts the groups again, with a new first part of each list. */}
          {shown.map((group) => (
            <RulesReviewGroup key={`${group.id}:${filters.state}:${filters.kind}`} group={group} startsOpen={group.id === "broken" || group.id === "decisions" || isFiltered(filters)} seen={now} context={context} onMore={goTo} />
          ))}
        </>
      )}
      <NoRuleLists review={review} />
    </section>
  );
}
