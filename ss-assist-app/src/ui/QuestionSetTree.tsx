import { memo, useDeferredValue, useEffect, useId, useMemo, useState, type KeyboardEvent } from "react";
import type { Question, QuestionOption, QuestionPage, QuestionSet } from "../domain/question-set/types";
import { controlTypeLabel } from "./control-type-labels";
import { plainText } from "./plain-text";
import { useDebug } from "./debug";
import { Chevron, PageIcon, QuestionIcon } from "./icons";
import { isCorePage, questionCount } from "./question-counts";
import {
  buildQuestionSearchIndex,
  matchSummary,
  searchQuestionSet,
  type ColumnFilter,
  type PageMatch,
  type QuestionSearchIndex,
} from "./question-search";

// The note on the tag of a page that SchemeServe generates.
const CORE_PAGE_NOTE = "SchemeServe generates this page. The admin screen does not show it.";

type LineProps = {
  formName: string | null;
  controlType: string | null;
  options: readonly QuestionOption[] | null | undefined;
  text: string | null | undefined;
};

// One question or one column: the text, the form name in mono, and the type label on the right.
// The text is plain text from plainText. React writes it as a text node, so it never renders as HTML.
// An empty text shows the form name as the label.
// memo keeps a line from parsing its text again when its page renders for another reason.
const Line = memo(function Line({ formName, controlType, options, text }: LineProps) {
  const plain = plainText(text);
  const label = plain || formName;
  return (
    <div className="qs-tree__line">
      <QuestionIcon />
      {label ? (
        <span className="qs-tree__label ellipsis" title={label}>
          {label}
        </span>
      ) : (
        <span className="qs-tree__label qs-tree__none">No text</span>
      )}
      {plain && formName ? (
        <code className="qs-tree__form-name" title={formName}>
          {formName}
        </code>
      ) : null}
      {!formName && <span className="qs-tree__none">No form name</span>}
      <span className="qs-tree__spacer" />
      <span className="qs-tree__type">{controlTypeLabel(controlType, options)}</span>
    </div>
  );
});

// A table or multi-page question also lists its columns, one level deeper. Any question with columns shows them.
// During a search, the filter limits the list to the matching columns. Each column keeps its index as the key.
function QuestionRow({ question, columnFilter = "all" }: { question: Question; columnFilter?: ColumnFilter }) {
  const columns = question.columns
    .map((column, index) => ({ column, index }))
    .filter(({ index }) => columnFilter === "all" || columnFilter.has(index));
  return (
    <li className="qs-tree__question">
      <Line formName={question.formName} controlType={question.controlType} options={question.options} text={question.text} />
      {columns.length > 0 && (
        <ol className="qs-tree__columns" aria-label={`Columns of ${question.formName ?? "the question"}`}>
          {columns.map(({ column, index }) => (
            <li key={index} className="qs-tree__column">
              <Line formName={column.formName} controlType={column.controlType} options={column.options} text={column.text} />
            </li>
          ))}
        </ol>
      )}
    </li>
  );
}

// The tag of a page that Core computes: the calculation page or the underwriting page.
function pageTag(page: QuestionPage): string | null {
  if (page.isCalculationPage) return "Calculation";
  if (page.isUnwritingPage) return "Underwriting";
  return null;
}

type ShownQuestion = { question: Question; index: number; columnFilter: ColumnFilter };

// The questions that a page shows: all of them, or during a search only the matching ones.
// Each question keeps its index in the page as the key.
function shownQuestions(page: QuestionPage, match: PageMatch | undefined): ShownQuestion[] {
  if (!match || match.whole) return page.questions.map((question, index) => ({ question, index, columnFilter: "all" }));
  return Array.from(match.questions, ([index, columnFilter]) => ({ question: page.questions[index], index, columnFilter }));
}

// A page starts closed. Its questions are in the DOM only when it is open, so the DOM stays small for a large set.
// The body element is always in the DOM, so aria-controls resolves when the page is closed.
// During a search, a page with a match opens. The person can close it. A new search result opens it again.
// The open state from before the search stays, so an empty search shows the page as before.
// A page with no match stays in the DOM but hidden, so it keeps that state.
function PageRow({ page, match, hidden }: { page: QuestionPage; match?: PageMatch; hidden: boolean }) {
  const [openBefore, setOpenBefore] = useState(false);
  // The search result at which the person closed the page. Each new search text gives a new result.
  const [closedAt, setClosedAt] = useState<PageMatch | null>(null);
  const open = match ? closedAt !== match : openBefore;
  function toggle() {
    if (match) setClosedAt(open ? match : null);
    else setOpenBefore((value) => !value);
  }
  const bodyId = useId();
  const noteId = useId();
  const tag = pageTag(page);
  return (
    <li className="qs-tree__page" hidden={hidden}>
      <button
        type="button"
        className="qs-tree__toggle"
        aria-expanded={open}
        aria-controls={bodyId}
        aria-describedby={tag ? noteId : undefined}
        onClick={toggle}
      >
        <Chevron open={open} />
        <PageIcon />
        {page.pageTitle ? (
          <span className="qs-tree__title ellipsis" title={page.pageTitle}>
            {page.pageTitle}
          </span>
        ) : (
          <span className="qs-tree__title qs-tree__none">No title</span>
        )}
        {page.questionPageId ? (
          <code className="qs-tree__page-id" title={page.questionPageId}>
            {page.questionPageId}
          </code>
        ) : (
          <span className="qs-tree__none">No page id</span>
        )}
        {tag && (
          <span className="qs-tree__tag" title={CORE_PAGE_NOTE}>
            {tag}
          </span>
        )}
        <span className="qs-tree__spacer" />
        <span className="qs-tree__count">{questionCount(page.questions.length)}</span>
      </button>
      {tag && (
        <span id={noteId} hidden>
          {CORE_PAGE_NOTE}
        </span>
      )}
      <div id={bodyId} className="qs-tree__body" hidden={!open}>
        {open && !hidden && (
          <ol className="qs-tree__questions">
            {shownQuestions(page, match).map(({ question, index, columnFilter }) => (
              <QuestionRow key={index} question={question} columnFilter={columnFilter} />
            ))}
          </ol>
        )}
      </div>
    </li>
  );
}

type IndexedPage = { page: QuestionPage; index: number };

// The search result of each page by page index. Null when no search is set.
type Matches = ReadonlyMap<number, PageMatch> | null;

// The pages in Core's order, with their index in the set as the key.
// During a search, a page with no match is hidden. A list with no match in it is hidden too.
function PageList({ label, pages, matches }: { label: string; pages: IndexedPage[]; matches: Matches }) {
  return (
    <ol className="qs-tree__pages" aria-label={label} hidden={!anyShown(pages, matches)}>
      {pages.map(({ page, index }) => (
        <PageRow key={index} page={page} match={matches?.get(index)} hidden={matches !== null && !matches.has(index)} />
      ))}
    </ol>
  );
}

function anyShown(pages: IndexedPage[], matches: Matches): boolean {
  return matches === null || pages.some(({ index }) => matches.has(index));
}

// The search index of each loaded set. The WeakMap builds it once for each set, also when the tree mounts again.
// It holds scheme configuration in memory only, and it goes when the set goes.
// The cache key is the set object. A loaded set must not change after it is loaded: a change in place would leave
// the index out of date. A new set, for example the set that Core returns after a save, is a new object.
const searchIndexes = new WeakMap<QuestionSet, QuestionSearchIndex>();

function searchIndexFor(set: QuestionSet): QuestionSearchIndex {
  let index = searchIndexes.get(set);
  if (!index) {
    index = buildQuestionSearchIndex(set);
    searchIndexes.set(set, index);
  }
  return index;
}

// The pause in the typing, in milliseconds, before the live region announces the count.
const ANNOUNCE_PAUSE_MS = 400;

const SEARCH_TEXT = {
  label: "Search the questions",
  placeholder: "Search form names, question text, types, page titles",
} as const;

// The search box of the tree, in the form of the rules view search, artboard R02.
// The search is view state only. It never changes the set or a proposal, and it calls nothing.
// Escape clears the search text. When the box is already empty, Escape goes on to the parent.
// The visible count changes on each keystroke. The live region gets the count only after a pause in the typing,
// so that a screen reader does not announce each keystroke. The live region stays in the DOM, also when empty.
function QuestionSearch({ text, onText, summary }: { text: string; onText: (text: string) => void; summary: string }) {
  const [announced, setAnnounced] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setAnnounced(summary), ANNOUNCE_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [text, summary]);
  function clearOnEscape(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Escape" || text === "") return;
    event.preventDefault();
    event.stopPropagation();
    onText("");
  }
  return (
    <div role="search" aria-label="Question search" className="qs-search">
      <label className="qs-search__box">
        <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
          <circle cx="11" cy="11" r="6" />
          <path d="M20 20l-4.5-4.5" />
        </svg>
        <span className="visually-hidden">{SEARCH_TEXT.label}</span>
        <input
          type="search"
          className="qs-search__input"
          autoComplete="off"
          spellCheck={false}
          value={text}
          placeholder={SEARCH_TEXT.placeholder}
          onChange={(event) => onText(event.target.value)}
          onKeyDown={clearOnEscape}
        />
      </label>
      <p className="qs-search__count" aria-hidden="true">
        {summary}
      </p>
      <p className="qs-search__live visually-hidden" role="status" aria-live="polite">
        {announced}
      </p>
    </div>
  );
}

// The open body of the scheme source row. It reads the parsed set from memory and stores nothing.
// The post-quote pages follow under a heading, as the admin screen groups them. Each group keeps Core's order.
// The pages that SchemeServe generates show only with Debug on, at the end.
// The set reference does not change, so memo keeps the tree from a render on each composer keystroke.
// A change of Debug renders the tree again through the context.
// The search filters the pages that the tree shows. With Debug off, the generated pages do not count as matches.
export const QuestionSetTree = memo(function QuestionSetTree({ set }: { set: QuestionSet }) {
  const { debug } = useDebug();
  const [text, setText] = useState("");
  // The input shows each keystroke at once. The filter of a large set follows when React has time.
  const deferredText = useDeferredValue(text);
  const term = deferredText.trim().toLowerCase();
  // The index builds on the first search of the set, not at open. A keystroke reads the index only.
  const matches = useMemo(() => (term === "" ? null : searchQuestionSet(searchIndexFor(set), term)), [set, term]);
  const indexed = set.questionPages.map((page, index) => ({ page, index }));
  const admin = indexed.filter(({ page }) => !isCorePage(page));
  const before = admin.filter(({ page }) => !page.isPostQuote);
  const after = admin.filter(({ page }) => page.isPostQuote);
  const core = debug ? indexed.filter(({ page }) => isCorePage(page)) : [];
  let summary = "";
  if (matches) {
    const shown = [...before, ...after, ...core].flatMap(({ index }) => matches.get(index) ?? []);
    summary = matchSummary(
      shown.reduce((sum, match) => sum + match.count, 0),
      shown.length,
    );
  }
  return (
    <div className="qs-tree-view">
      <QuestionSearch text={text} onText={setText} summary={summary} />
      <div className="qs-tree" role="group" aria-label="Question-set pages">
        {before.length > 0 && <PageList label="Pages before the quotation" pages={before} matches={matches} />}
        {after.length > 0 && (
          <>
            <h3 className="qs-tree__group" hidden={!anyShown(after, matches)}>
              Post quotation
            </h3>
            <PageList label="Post quotation pages" pages={after} matches={matches} />
          </>
        )}
        {core.length > 0 && <PageList label="Pages that SchemeServe generates" pages={core} matches={matches} />}
      </div>
    </div>
  );
});
