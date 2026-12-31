import { useEffect, useId, useLayoutEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode } from "react";
import type { DecisionKind } from "../../domain/ingest/resolve";
import { issueText, lineText, type IssueFact } from "../../domain/ingest/review";
import { plural } from "../text";
import { WorkingLine } from "../parts/WorkingLine";
import { addValueOf } from "./AddLookupValue";
import { DecisionRow } from "./DecisionRow";
import { FactRow } from "./FactRow";
import { showFactRow } from "./show-fact";
import { QuotePlaces } from "./QuotePlaces";
import { doneLine, reviewText } from "../../jobs/submission/review-text";
import { VisionMarks } from "./VisionMarks";
import type { Ingest, ReviewRow } from "../../jobs/submission/useIngest";

// The facts review in part 2 Action, artboards S03 and S04 and the canvas note factsreview. The order: the summary
// line with counts as links, the decisions D1 to Dn, the facts with an issue, the mapped facts folded by page, then
// not relevant and replaced. IngestColumn adds the validation status after it.

export const REVIEW_TEXT = {
  summary: "Summary",
  decisions: "Decisions",
  keyboard: "Keyboard: Up and Down move between decisions. Enter accepts the selected option.",
  noneOpen: "None open.",
  readingList: (count: number) => `The model reads the full list for ${plural(count, "value", "values")}`,
  mapped: "Mapped facts",
  withIssue: "Facts with an issue",
  issueNote: "Resolve this fact before Confirm. Mark it as not needed, or comment to get a new mapping.",
  notMapped: "No question in this scheme takes these facts",
  notMappedNote: "Mark each fact as not needed, or comment to get a new mapping. Confirm stays blocked until each fact is resolved.",
  markAll: "Mark all as not needed",
  mark: "Mark as not needed",
  notNeededLine: "not needed",
  // Task 9q, sub-task 3: the copy of the review as text. It goes to the clipboard only on the click.
  copy: "Copy the review as text",
  copyStatus: "Copy of the review",
  copied: "Copied the review as text.",
  copyFailed: "Assist could not copy the review. The browser refused the clipboard.",
  undo: "Undo",
  unplaced: "Facts that a failed unit may take",
  unplacedNote: "A unit failed, so a question of its pages may take these facts. Try the unit again, or mark each fact as not needed.",
  marks: "Fact marks",
  marked: (count: number) => `Marked ${count} ${count === 1 ? "fact" : "facts"} as not needed.`,
  tookBack: "Took back 1 mark.",
  modelQuestion: "The model asks:",
  modelReason: "The model's reason:",
  unused: "Not relevant and replaced",
  noMapped: "No fact maps to a question with no decision.",
  noUnused: "No fact is not relevant or replaced.",
  replaced: "Replaced",
  notRelevant: "Not relevant",
  notInPlay: "Not in play",
  // Task 9z: the closed decisions, in their own group at the end of the decisions.
  openList: "Open decisions",
  doneList: "Done decisions",
  done: (count: number) => `Done: ${plural(count, "decision", "decisions")}`,
  movedToDone: (n: number) => `D${n} moved to Done.`,
  openAgain: (n: number) => `D${n} is open again.`,
  showDecision: (n: number) => `Show the decision D${n}`,
} as const;

// The kinds in the order of the open count line, each with its singular and plural word.
const KIND_WORDS: [DecisionKind, string, string][] = [
  ["misfit", "misfit", "misfits"],
  ["conflict", "conflict", "conflicts"],
  ["gate", "gate", "gates"],
  ["required", "required", "required"],
  ["invalid", "invalid", "invalid"],
  ["derive", "derived value", "derived values"],
  ["of-which", '"of which" amount', '"of which" amounts'],
  ["answers", "fact with answers", "facts with answers"],
  ["conversion", "unproven conversion", "unproven conversions"],
];

// The element id of decision row n. The validation status links to it.
export function reviewDecisionId(n: number): string {
  return `ingest-decision-${n}`;
}

function focusId(id: string) {
  const element = document.getElementById(id);
  if (!element) return;
  // A row in the Done group is inside closed details. Open each one, so that the row shows (Task 9z).
  for (let parent = element.parentElement?.closest("details"); parent; parent = parent.parentElement?.closest("details")) parent.open = true;
  // jsdom has no scrollIntoView.
  element.scrollIntoView?.({ block: "nearest" });
  element.focus();
}

// True for a control that the person types in or picks from with the arrow keys. A decision that closes while such a
// control has the focus stays where it is until the focus leaves its row (Task 9z).
function typesIn(target: EventTarget): boolean {
  if (target instanceof HTMLInputElement) return target.type !== "checkbox" && target.type !== "radio";
  return target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement;
}

// The counts of a group in its summary (Task 9ac): "(27)", or "(27, 3 marked)" when the person marked some facts.
export function groupCounts(total: number, marked = 0): string {
  return marked === 0 ? `(${total})` : `(${total}, ${marked} marked)`;
}

// One group below the decisions (Task 9ac, Nic, 2026-11-30). A native details element, so that the summary is focusable
// and a screen reader reads its open state. The summary holds the group heading and the counts. The group starts open
// when a fact in it needs the person, else collapsed. It keeps the state of its first render: a group does not close
// when the person resolves its last open fact. FactsReview mounts it again for a new mapping.
function ReviewGroup({ id, title, counts, startOpen, children }: { id: string; title: string; counts: string; startOpen: boolean; children: ReactNode }) {
  const [initial] = useState(startOpen);
  return (
    <section aria-labelledby={id} className="review-section">
      <details open={initial} className="review-group">
        <summary className="review-group__summary">
          <h3 id={id} tabIndex={-1} className="manual-form__heading review-group__heading">
            {title}
          </h3>{" "}
          <span className="review-group__counts">{counts}</span>
        </summary>
        <div className="review-group__body">{children}</div>
      </details>
    </section>
  );
}

function sameIds(a: readonly string[], b: readonly string[]): boolean {
  return a.length > 0 && a.length === b.length && a.every((id) => b.includes(id));
}

export function FactsReview({ ingest }: { ingest: Ingest }) {
  const { review, reviewRows, selected } = ingest;
  const ids = {
    decisions: useId(),
    mapped: useId(),
    issues: useId(),
    notMapped: useId(),
    unplaced: useId(),
    unused: useId(),
  };
  // Task 9ac: each new mapping mounts the groups again, so that the open or collapsed rule applies to the new review.
  const mappingNow = ingest.state.kind === "ready" ? (ingest.state.review?.mapping ?? null) : null;
  const generation = useRef({ mapping: mappingNow, n: 0 });
  if (generation.current.mapping !== mappingNow) generation.current = { mapping: mappingNow, n: generation.current.n + 1 };
  const groupKey = (name: string) => `${name} ${generation.current.n}`;
  // The polite announcement of the last mark or undo (review N1 of Task 9n).
  const [announcement, setAnnouncement] = useState("");
  // The outcome of the last copy of the review as text.
  const [copyOutcome, setCopyOutcome] = useState("");
  // A copy status is for the review as it was. A change of the review clears it (review N2 of Task 9q).
  useEffect(() => setCopyOutcome(""), [review]);
  // Task 9z: open decisions first, then the closed ones in the group "Done". A row whose control the person types in
  // keeps its place until the focus leaves the row, so that a typed answer does not move the row under the cursor.
  const [held, setHeld] = useState<{ key: string; done: boolean } | null>(null);
  const isDone = (item: ReviewRow) => (held?.key === item.decision.key ? held.done : !item.view.open);
  const openRows = reviewRows.filter((item) => !isDone(item));
  const doneRows = reviewRows.filter(isDone);
  // The decision row that has the focus, and the place of each row at the last render.
  const focused = useRef<string | null>(null);
  const places = useRef(new Map<string, boolean>());
  // When the row with the focus moves, the focus goes to the next open decision, or to the row in its new place.
  useLayoutEffect(() => {
    const before = places.current;
    places.current = new Map(reviewRows.map((item) => [item.decision.key, isDone(item)]));
    const key = focused.current;
    if (key === null || before.get(key) === undefined || before.get(key) === places.current.get(key)) return;
    if (document.activeElement !== null && document.activeElement !== document.body) return;
    const moved = reviewRows.find((item) => item.decision.key === key);
    if (moved === undefined) return;
    const { number } = moved.decision;
    if (places.current.get(key) === true) {
      const next = openRows.find((item) => item.decision.number > number) ?? openRows[openRows.length - 1];
      focusId(next === undefined ? ids.decisions : reviewDecisionId(next.decision.number));
      setAnnouncement(REVIEW_TEXT.movedToDone(number));
    } else {
      focusId(reviewDecisionId(number));
      setAnnouncement(REVIEW_TEXT.openAgain(number));
    }
  });
  if (review === null) return null;
  const rowFocus = (item: ReviewRow) => ({
    onFocus: (event: FocusEvent<HTMLLIElement>) => {
      focused.current = item.decision.key;
      if (typesIn(event.target) && held?.key !== item.decision.key) setHeld({ key: item.decision.key, done: isDone(item) });
    },
    onBlur: (event: FocusEvent<HTMLLIElement>) => {
      const to = event.relatedTarget;
      if (to instanceof Node && event.currentTarget.contains(to)) return;
      // A row that leaves the list takes the focus with it. The layout effect moves the focus then.
      if (to === null && !event.currentTarget.isConnected) return;
      focused.current = null;
      if (held?.key === item.decision.key) setHeld(null);
    },
  });
  // The text is built from the review in memory at the click, and goes only to the clipboard (Task 9q, sub-task 3).
  const copy = () => {
    const done = () => setCopyOutcome(REVIEW_TEXT.copied);
    const failed = () => setCopyOutcome(REVIEW_TEXT.copyFailed);
    try {
      const clipboard = typeof navigator === "undefined" ? undefined : navigator.clipboard;
      if (clipboard === undefined) return failed();
      // Task 9ad: the copy also names the sources, the extract counts, the failed units, and the dropped facts.
      // Task 35: and each answer of the body that the quote request sends, with its source.
      const { state, quote } = ingest;
      const run = state.kind === "ready" ? state.review?.run : undefined;
      const sources = state.kind === "ready" ? { submission: state.submission ?? undefined, calls: run?.calls, titles: run?.titles, body: quote?.sourcedBody, changesOnly: quote?.adjustment !== undefined } : {};
      clipboard.writeText(reviewText(review, reviewRows, ingest.notNeeded, sources)).then(done, failed);
    } catch {
      failed();
    }
  };
  const { counts } = review;
  const open = reviewRows.filter((item) => item.view.open);
  const byKind = KIND_WORDS.flatMap(([kind, one, many]) => {
    const n = open.filter((item) => item.decision.kind === kind).length;
    return n === 0 ? [] : [`${n} ${n === 1 ? one : many}`];
  });
  const clefChoices = open.filter((item) => item.decision.clef?.preselected === true).length;
  const derivedChoices = open.filter((item) => item.decision.derived !== null && item.decision.derived.by === undefined).length;
  const conventionChoices = open.filter((item) => item.decision.convention !== null).length;
  const pageCount = review.pages.length;
  // The facts of the group that no question takes and that the person did not mark (Task 9n).
  const notMappedOpen = review.notMapped.filter((item) => ingest.notNeeded.get(item.id) !== item.issueKey).map((item) => item.id);
  const mark = (ids: readonly string[]) => {
    ingest.markNotNeeded(ids);
    setAnnouncement(REVIEW_TEXT.marked(ids.length));
  };
  const undo = (id: string) => {
    ingest.undoNotNeeded(id);
    setAnnouncement(REVIEW_TEXT.tookBack);
  };
  const rowActions = { mark: (id: string) => mark([id]), undo };
  // The count of the facts of a group that the person marked as not needed (Task 9ac).
  const markedIn = (items: readonly IssueFact[]) => items.filter((item) => ingest.notNeeded.get(item.id) === item.issueKey).length;

  // Up and Down move between decision rows. Enter on a row accepts the derived value, Clef's preselected option, or a convention. A key that a control
  // inside the row gets, such as Down in a drop-down, stays with that control.
  const onKeyDown = (key: string, index: number) => (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const next = openRows[index + (event.key === "ArrowDown" ? 1 : -1)];
      if (next === undefined) return;
      event.preventDefault();
      focusId(reviewDecisionId(next.decision.number));
    } else if (event.key === "Enter") {
      event.preventDefault();
      ingest.acceptClef(key);
    }
  };

  return (
    <div className="facts-review" data-clarity-mask="true">
      <div role="group" aria-label={REVIEW_TEXT.summary} className="review-summary">
        <button type="button" className="review-summary__link" onClick={() => focusId(ids.mapped)}>
          {plural(counts.facts, "fact", "facts")}
        </button>
        .{" "}
        <button type="button" className="review-summary__link" onClick={() => focusId(ids.mapped)}>
          {`${counts.mapped} mapped`}
        </button>
        .{" "}
        <button type="button" className="review-summary__link" onClick={() => focusId(ids.decisions)}>
          {`${counts.needYou} need you`}
        </button>
        .{" "}
        <button type="button" className="review-summary__link" onClick={() => focusId(ids.unused)}>
          {`${counts.notRelevant} not relevant`}
        </button>
        .
        {counts.withIssue > 0 && (
          <>
            {" "}
            <button type="button" className="review-summary__link" onClick={() => focusId(ids.issues)}>
              {`${counts.withIssue} with an issue`}
            </button>
            .
          </>
        )}
        {counts.notMapped > 0 && (
          <>
            {" "}
            <button type="button" className="review-summary__link" onClick={() => focusId(ids.notMapped)}>
              {`${counts.notMapped} with no question`}
            </button>
            .
          </>
        )}
      </div>

      <div className="review-decisions__bar">
        <button type="button" className="small-button" onClick={copy}>
          {REVIEW_TEXT.copy}
        </button>
        <span role="status" aria-live="polite" aria-label={REVIEW_TEXT.copyStatus} className="proposal-part__text">
          {copyOutcome}
        </span>
      </div>

      <h3 id={ids.decisions} tabIndex={-1} className="manual-form__heading">
        {REVIEW_TEXT.decisions}
      </h3>
      <div className="review-decisions__bar">
        <span className="review-decisions__open">{open.length === 0 ? REVIEW_TEXT.noneOpen : `${open.length} open: ${byKind.join(", ")}`}</span>
        {ingest.listsAsked > 0 && <WorkingLine text={(atWork) => `${REVIEW_TEXT.readingList(ingest.listsAsked)}${atWork}.`} progress={ingest.jobs.progress} size="small" />}
        {clefChoices > 0 && (
          <button type="button" className="small-button" onClick={ingest.acceptAllClef}>
            {`Accept the ${clefChoices} ${clefChoices === 1 ? "choice" : "choices"} Clef made`}
          </button>
        )}
        {derivedChoices > 0 && (
          <button type="button" className="small-button" onClick={ingest.acceptAllDerived}>
            {`Accept the ${derivedChoices} ${derivedChoices === 1 ? "value" : "values"} that code worked out`}
          </button>
        )}
        {conventionChoices > 0 && (
          <button type="button" className="small-button" onClick={ingest.acceptAllConventions}>
            {`Accept the ${conventionChoices} ${conventionChoices === 1 ? "convention" : "conventions"}`}
          </button>
        )}
      </div>
      <p className="review-decisions__keys">{REVIEW_TEXT.keyboard}</p>
      <ul aria-label={REVIEW_TEXT.openList} className="manual-form__rows">
        {openRows.map((item, index) => (
          <li key={item.decision.key} {...rowFocus(item)}>
            <ReviewDecisionRow item={item} ingest={ingest} onKeyDown={onKeyDown(item.decision.key, index)} setAnnouncement={setAnnouncement} />
          </li>
        ))}
      </ul>
      {doneRows.length > 0 && (
        <details className="review-done">
          <summary className="page-group__summary">{REVIEW_TEXT.done(doneRows.length)}</summary>
          <ul aria-label={REVIEW_TEXT.doneList} className="manual-form__rows">
            {doneRows.map((item) => (
              <li key={item.decision.key} {...rowFocus(item)}>
                <details className="review-done__item">
                  <summary className="review-done__line">{doneLine(item.decision, item.view) ?? `D${item.decision.number} ${item.view.name}`}</summary>
                  <ReviewDecisionRow item={item} ingest={ingest} setAnnouncement={setAnnouncement} />
                </details>
              </li>
            ))}
          </ul>
        </details>
      )}

      {review.withIssue.length > 0 && (
        <ReviewGroup
          key={groupKey("issues")}
          id={ids.issues}
          title={REVIEW_TEXT.withIssue}
          counts={groupCounts(review.withIssue.length, markedIn(review.withIssue))}
          startOpen={markedIn(review.withIssue) < review.withIssue.length}
        >
          <ul className="manual-form__rows">
            {review.withIssue.map((item) => (
              <li key={item.id} data-issue-fact-id={item.id}>
                <OpenFactRow item={item} ingest={ingest} actions={rowActions} note={REVIEW_TEXT.issueNote} />
              </li>
            ))}
          </ul>
        </ReviewGroup>
      )}

      {review.notMapped.length > 0 && (
        <ReviewGroup
          key={groupKey("notMapped")}
          id={ids.notMapped}
          title={REVIEW_TEXT.notMapped}
          counts={groupCounts(review.notMapped.length, review.notMapped.length - notMappedOpen.length)}
          startOpen={notMappedOpen.length > 0}
        >
          <div className="review-decisions__bar">
            <span className="proposal-part__text">{REVIEW_TEXT.notMappedNote}</span>
            {notMappedOpen.length > 0 && (
              <button
                type="button"
                className="small-button"
                onClick={() => {
                  mark(notMappedOpen);
                  // The button goes when no fact of the group is open, so the focus moves to the group heading.
                  focusId(ids.notMapped);
                }}
              >
                {REVIEW_TEXT.markAll}
              </button>
            )}
          </div>
          <ul className="manual-form__rows">
            {review.notMapped.map((item) => (
              <li key={item.id} data-issue-fact-id={item.id}>
                <OpenFactRow item={item} ingest={ingest} actions={rowActions} />
              </li>
            ))}
          </ul>
        </ReviewGroup>
      )}

      {review.unplaced.length > 0 && (
        <ReviewGroup
          key={groupKey("unplaced")}
          id={ids.unplaced}
          title={REVIEW_TEXT.unplaced}
          counts={groupCounts(review.unplaced.length, markedIn(review.unplaced))}
          startOpen={markedIn(review.unplaced) < review.unplaced.length}
        >
          <p className="proposal-part__text">{REVIEW_TEXT.unplacedNote}</p>
          <ul className="manual-form__rows">
            {review.unplaced.map((item) => (
              <li key={item.id} data-issue-fact-id={item.id}>
                <OpenFactRow item={item} ingest={ingest} actions={rowActions} />
              </li>
            ))}
          </ul>
        </ReviewGroup>
      )}

      <p role="status" aria-live="polite" aria-label={REVIEW_TEXT.marks} className="visually-hidden">
        {announcement}
      </p>

      {/* Nothing in the mapped facts needs the person, so the group starts collapsed. Its pages stay nested. */}
      <ReviewGroup key={groupKey("mapped")} id={ids.mapped} title={REVIEW_TEXT.mapped} counts={groupCounts(counts.mapped)} startOpen={false}>
        {pageCount === 0 ? (
          <p className="proposal-part__text">{REVIEW_TEXT.noMapped}</p>
        ) : (
          <>
            <p className="proposal-part__text">{`${plural(counts.mapped, "fact", "facts")} on ${plural(pageCount, "page", "pages")}. Open a page to check a value.`}</p>
            {review.pages.map((page) => (
              <details key={page.pageId} className="page-group">
                <summary className="page-group__summary">{`${page.title}: ${plural(page.facts.length + (page.decided?.length ?? 0), "fact", "facts")} mapped`}</summary>
                <ul className="manual-form__rows">
                  {page.facts.map((fact, index) => (
                    // Each part of a split fact has its own row with the same fact id (T9e).
                    <li key={`${fact.id} ${index}`} data-fact-id={fact.id}>
                      <FactRow fact={fact} selected={sameIds([fact.id], selected)} onSelect={() => ingest.select([fact.id])} />
                    </li>
                  ))}
                  {/* Task 9z: a fact whose value came from a closed decision shows once, as a line that links to it. */}
                  {(page.decided ?? []).map((fact) => (
                    <li key={`decided ${fact.id}`} data-fact-id={fact.id} className="fact-row fact-row--decided">
                      {`${fact.label}: ${fact.value}, from `}
                      <button type="button" className="check-status__link" aria-label={REVIEW_TEXT.showDecision(fact.decision)} onClick={() => focusId(reviewDecisionId(fact.decision))}>
                        {`D${fact.decision}`}
                      </button>
                    </li>
                  ))}
                </ul>
              </details>
            ))}
          </>
        )}
      </ReviewGroup>

      <ReviewGroup key={groupKey("unused")} id={ids.unused} title={REVIEW_TEXT.unused} counts={groupCounts(review.unused.length)} startOpen={false}>
        {review.unused.length === 0 ? (
          <p className="proposal-part__text">{REVIEW_TEXT.noUnused}</p>
        ) : (
          <ul className="manual-form__rows">
            {review.unused.map((item, index) => (
              // Two parts of a split fact can both be not in play, with the same fact id.
              <li key={`${item.id} ${index}`} className="fact-row">
                <div className="fact-row__head">
                  <span className="fact-row__label">{item.label}</span>
                  <span className="fact-row__state">
                    {item.state === "replaced" ? REVIEW_TEXT.replaced : item.state === "not relevant" ? REVIEW_TEXT.notRelevant : REVIEW_TEXT.notInPlay}
                  </span>
                </div>
                <p className="fact-row__quote">
                  <q>{item.excerpt}</q>
                  {item.quote !== null && <span className="decision-row__locator">{lineText(item.quote)}</span>}
                  <QuotePlaces places={item.places} />
                  <VisionMarks mark={item.vision} />
                </p>
                <p className="decision-row__note">{item.reason}</p>
                <button type="button" className="check-status__link" onClick={() => ingest.select([item.id])}>
                  Show in the submission
                </button>
              </li>
            ))}
          </ul>
        )}
      </ReviewGroup>
    </div>
  );
}

// One decision row of the review, in the open list or in the Done group (Task 9z). A row in the Done group gets no
// onKeyDown: Up and Down move between open decisions only.
function ReviewDecisionRow({ item, ingest, onKeyDown, setAnnouncement }: { item: ReviewRow; ingest: Ingest; onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void; setAnnouncement: (text: string) => void }) {
  const { decision, view } = item;
  return (
    <DecisionRow
      id={reviewDecisionId(decision.number)}
      number={decision.number}
      view={view}
      values={ingest.values}
      lookup={decision.control.kind === "lookup" && decision.control.lookupId !== null ? ingest.lookups.get(decision.control.lookupId) : undefined}
      onAnswer={ingest.answer}
      onSelect={() => ingest.select(decision.factIds)}
      onKeyDown={onKeyDown}
      onAcceptClef={() => ingest.acceptClef(decision.key)}
      onShowFact={(factId) => {
        ingest.select([factId]);
        showFactRow(factId, setAnnouncement);
      }}
      selected={sameIds(decision.factIds, ingest.selected)}
      addValue={addValueOf(ingest.lookupWrite, decision, decision.kind === "misfit" || decision.kind === "conversion" ? decision.value : "")}
      onPicks={
        decision.kind === "answers"
          ? {
              accept: (key) => ingest.acceptPick(decision.key, key),
              decline: ingest.declinePick,
              undo: (key) => ingest.undoPick(decision.key, key),
              acceptAll: () => ingest.acceptAllPicks(decision.key),
            }
          : undefined
      }
    />
  );
}

// One fact with an issue, or one fact that no question takes (Task 9n, sub-tasks 4 and 5): the label, the quote, the
// fixed message, the model's question in its own field as plain text, and the person's resolution. A fact marked as not
// needed shows so, with an action to take the mark back. Confirm stays blocked until each such fact is resolved.
// A mark counts only for the issues that it resolved (review R4 of Task 9n). A marked fact gives no value (review R3).
function OpenFactRow({ item, ingest, actions, note }: { item: IssueFact; ingest: Ingest; actions: { mark: (id: string) => void; undo: (id: string) => void }; note?: string }) {
  const done = ingest.notNeeded.get(item.id) === item.issueKey;
  // Task 9ac: a marked fact is one line: "<label> <value>: not needed · Undo · Show in the submission". "not needed"
  // says that the fact gives no value to the quote (review R3).
  if (done) {
    return (
      <div role="group" aria-label={`Fact ${item.label}`} className="fact-row fact-row--marked">
        <span className="fact-row__marked">{`${[item.label, item.value].filter((part) => part.trim() !== "").join(" ")}: ${REVIEW_TEXT.notNeededLine}`}</span>
        <span aria-hidden="true">·</span>
        <button type="button" className="check-status__link" onClick={() => actions.undo(item.id)}>
          {REVIEW_TEXT.undo}
        </button>
        <span aria-hidden="true">·</span>
        <button type="button" className="check-status__link" onClick={() => ingest.select([item.id])}>
          Show in the submission
        </button>
      </div>
    );
  }
  return (
    <div role="group" aria-label={`Fact ${item.label}`} className="fact-row">
      <div className="fact-row__head">
        <span className="fact-row__label">{item.label}</span>
      </div>
      <p className="fact-row__quote">
        <q>{item.excerpt}</q>
        {item.quote !== null && <span className="decision-row__locator">{lineText(item.quote)}</span>}
        <QuotePlaces places={item.places} />
        <VisionMarks mark={item.vision} />
      </p>
      <p className="decision-row__note">{issueText(item)}</p>
      {item.question !== undefined && (
        <p className="decision-row__note">
          {REVIEW_TEXT.modelQuestion} <q>{item.question}</q>
        </p>
      )}
      {item.reason !== undefined && (
        <p className="decision-row__note">
          {REVIEW_TEXT.modelReason} <q>{item.reason}</q>
        </p>
      )}
      {note !== undefined && <p className="decision-row__note">{note}</p>}
      <div className="review-decisions__bar">
        <button type="button" className="small-button" onClick={() => actions.mark(item.id)}>
          {REVIEW_TEXT.mark}
        </button>
        <button type="button" className="check-status__link" onClick={() => ingest.select([item.id])}>
          Show in the submission
        </button>
      </div>
    </div>
  );
}
