import {
  createContext,
  memo,
  useCallback,
  useContext,
  useDeferredValue,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import { buildNameIndex } from "../domain/question-set/names";
import { buildRowFacts, factsOf, type RowFacts, type RowFactsIndex } from "../domain/question-set/row-facts";
import type { Question, QuestionOption, QuestionPage, QuestionSet } from "../domain/question-set/types";
import { controlTypeLabel } from "../jobs/scheme/control-type-labels";
import { plainText } from "./plain-text";
import { useDebug } from "./debug";
import { NoteButton } from "./notes/NoteMarks";
import { Chevron, CopyIcon, FactIcon, PageIcon, QuestionIcon, type FactIconName } from "./icons";
import { isCorePage } from "../domain/question-set/core-page";
import { questionCount } from "../jobs/scheme/question-counts";
import {
  buildQuestionSearchIndex,
  matchSummary,
  searchQuestionSet,
  type ColumnFilter,
  type PageMatch,
  type QuestionSearchIndex,
} from "../jobs/scheme/question-search";

// The note on the tag of a page that SchemeServe generates.
const CORE_PAGE_NOTE = "SchemeServe generates this page. The admin screen does not show it.";

// The clipboard that the copy button writes to. The tree uses navigator.clipboard when no clipboard is given.
// Null means that the page has no clipboard, for example on an insecure connection.
export type ClipboardWriter = { writeText(text: string): Promise<void> };

// The time in milliseconds that a copy button shows its tick and the tree shows "Copied".
const COPY_NOTE_MS = 2000;

// Copy the name, show the result, and return true when the copy worked.
type CopyName = (name: string) => Promise<boolean>;
const CopyContext = createContext<CopyName | null>(null);

// The facts that a row shows, in the order of the Mono editor. Each label is the text for screen readers and the tool tip.
// "Used in another rule" covers question trigger rules, page trigger rules, and validators of other rows.
const FACTS: readonly { name: FactIconName & keyof RowFacts; label: string }[] = [
  { name: "required", label: "Required" },
  { name: "hasValidators", label: "Has validators" },
  { name: "hasTriggers", label: "Has triggers" },
  { name: "usedInTrigger", label: "Used in another rule" },
];

// The icons of the facts of a row. The text label beside each icon carries the meaning.
// The tool tip is on the icon, which screen readers do not read, so a screen reader speaks the label once.
function Facts({ facts }: { facts: RowFacts }) {
  const shown = FACTS.filter(({ name }) => facts[name]);
  if (shown.length === 0) return null;
  return (
    <span className="qs-tree__facts">
      {shown.map(({ name, label }) => (
        <span key={name} className="qs-tree__fact">
          <span className="qs-tree__fact-mark" aria-hidden="true" title={label}>
            <FactIcon name={name} />
          </span>
          <span className="visually-hidden">{label}</span>
        </span>
      ))}
    </span>
  );
}

// The button that copies the exact form name. The tree says the result in its live region.
// The click stops at the button, so it never reaches a page toggle or the search.
function CopyButton({ name }: { name: string }) {
  const copy = useContext(CopyContext);
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(() => setDone(false), COPY_NOTE_MS);
    return () => clearTimeout(timer);
  }, [done]);
  if (!copy) return null;
  const label = `Copy the form name ${name}`;
  async function onClick(event: MouseEvent<HTMLButtonElement>) {
    event.stopPropagation();
    if (copy && (await copy(name))) setDone(true);
  }
  return (
    <button type="button" className="qs-tree__copy" aria-label={label} title={label} onClick={onClick}>
      <CopyIcon done={done} />
    </button>
  );
}

type LineProps = {
  formName: string | null;
  // The name that the copy button copies: the form name, or "<question>_<column>" for a column. Null shows no button.
  copyName: string | null;
  // The system id of a question, for its note. A column has no note.
  noteId?: string | null;
  facts: RowFacts;
  controlType: string | null;
  options: readonly QuestionOption[] | null | undefined;
  text: string | null | undefined;
};

// One question or one column: the text, the form name in mono, the copy button, the fact icons, and the type label.
// The text is plain text from plainText. React writes it as a text node, so it never renders as HTML.
// An empty text shows the form name as the label.
// memo keeps a line from parsing its text again when its page renders for another reason.
const Line = memo(function Line({ formName, copyName, noteId, facts, controlType, options, text }: LineProps) {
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
      {copyName && <CopyButton name={copyName} />}
      <Facts facts={facts} />
      <span className="qs-tree__spacer" />
      {noteId && <NoteButton item={{ kind: "question", id: noteId }} name={label || noteId} />}
      <span className="qs-tree__type">{controlTypeLabel(controlType, options)}</span>
    </div>
  );
});

// A table or multi-page question also lists its columns, one level deeper. Any question with columns shows them.
// During a search, the filter limits the list to the matching columns. Each column keeps its index as the key.
type QuestionRowProps = {
  question: Question;
  columnFilter?: ColumnFilter;
  facts: RowFactsIndex;
  pageIndex: number;
  questionIndex: number;
};

function QuestionRow({ question, columnFilter = "all", facts, pageIndex, questionIndex }: QuestionRowProps) {
  const columns = question.columns
    .map((column, index) => ({ column, index }))
    .filter(({ index }) => columnFilter === "all" || columnFilter.has(index));
  return (
    <li className="qs-tree__question">
      <Line
        formName={question.formName}
        copyName={question.formName}
        noteId={question.formName}
        facts={factsOf(facts, pageIndex, questionIndex)}
        controlType={question.controlType}
        options={question.options}
        text={question.text}
      />
      {columns.length > 0 && (
        <ol className="qs-tree__columns" aria-label={`Columns of ${question.formName ?? "the question"}`}>
          {columns.map(({ column, index }) => {
            // A column shows and copies its full "<question>_<column>" name, the name that triggers and the name index use.
            // When the question has no form name, the column shows its own form name and has no copy button.
            const fullName = question.formName !== null && column.formName !== null ? `${question.formName}_${column.formName}` : null;
            return (
            <li key={index} className="qs-tree__column">
              <Line
                formName={fullName ?? column.formName}
                copyName={fullName}
                facts={factsOf(facts, pageIndex, questionIndex, index)}
                controlType={column.controlType}
                options={column.options}
                text={column.text}
              />
            </li>
            );
          })}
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
type PageRowProps = { page: QuestionPage; pageIndex: number; facts: RowFactsIndex; match?: PageMatch; hidden: boolean };

function PageRow({ page, pageIndex, facts, match, hidden }: PageRowProps) {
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
      <div className="qs-tree__page-head">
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
        {page.questionPageId && <NoteButton item={{ kind: "page", id: page.questionPageId }} name={page.pageTitle || page.questionPageId} />}
      </div>
      {tag && (
        <span id={noteId} hidden>
          {CORE_PAGE_NOTE}
        </span>
      )}
      <div id={bodyId} className="qs-tree__body" hidden={!open}>
        {open && !hidden && (
          <ol className="qs-tree__questions">
            {shownQuestions(page, match).map(({ question, index, columnFilter }) => (
              <QuestionRow
                key={index}
                question={question}
                columnFilter={columnFilter}
                facts={facts}
                pageIndex={pageIndex}
                questionIndex={index}
              />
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
type PageListProps = { label: string; pages: IndexedPage[]; matches: Matches; facts: RowFactsIndex };

function PageList({ label, pages, matches, facts }: PageListProps) {
  return (
    <ol className="qs-tree__pages" aria-label={label} hidden={!anyShown(pages, matches)}>
      {pages.map(({ page, index }) => (
        <PageRow
          key={index}
          page={page}
          pageIndex={index}
          facts={facts}
          match={matches?.get(index)}
          hidden={matches !== null && !matches.has(index)}
        />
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

// The row facts of each loaded set, cached in the same way as the search index and with the same rule.
// The tree builds the name index of the set here, because it gets the set only.
const rowFactsCache = new WeakMap<QuestionSet, RowFactsIndex>();

function rowFactsFor(set: QuestionSet): RowFactsIndex {
  let facts = rowFactsCache.get(set);
  if (!facts) {
    facts = buildRowFacts(set, buildNameIndex(set));
    rowFactsCache.set(set, facts);
  }
  return facts;
}

type CopyNote = { text: string; failed: boolean };

function copiedNote(name: string): CopyNote {
  return { text: `Copied ${name}`, failed: false };
}

function failedNote(name: string): CopyNote {
  return { text: `Assist cannot copy ${name}. Select the form name and copy it.`, failed: true };
}

// The pause in milliseconds before the tree sets the same note again. See showNote.
const REANNOUNCE_MS = 100;

function defaultClipboard(): ClipboardWriter | null {
  if (typeof navigator === "undefined") return null;
  // navigator.clipboard is undefined on an insecure connection.
  return (navigator.clipboard as Clipboard | undefined) ?? null;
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
// The copy button of a row copies the form name. The tree says the result in a polite live region.
// A note of a copy is for screen readers only, because the tick on the button shows the result. It goes after a short time.
// A note of a failed copy shows, and stays until the next copy or a new set.
type QuestionSetTreeProps = { set: QuestionSet; clipboard?: ClipboardWriter | null };

export const QuestionSetTree = memo(function QuestionSetTree({ set, clipboard }: QuestionSetTreeProps) {
  const { debug } = useDebug();
  const facts = rowFactsFor(set);
  const [copyNote, setCopyNote] = useState<CopyNote | null>(null);
  // The refs keep the copy function the same across renders, so a line does not render again for it.
  const clipboardRef = useRef(clipboard);
  clipboardRef.current = clipboard;
  const shownNoteRef = useRef(copyNote);
  shownNoteRef.current = copyNote;
  const reannounceRef = useRef<ReturnType<typeof setTimeout>>();
  // A live region does not announce the same text again. When the note is already shown, the tree clears it and
  // sets it again after a short pause, so that a second copy of the same name is announced too.
  const showNote = useCallback((note: CopyNote) => {
    clearTimeout(reannounceRef.current);
    if (shownNoteRef.current?.text !== note.text) {
      setCopyNote(note);
      return;
    }
    setCopyNote(null);
    reannounceRef.current = setTimeout(() => setCopyNote(note), REANNOUNCE_MS);
  }, []);
  const copy = useCallback(async (name: string) => {
    const writer = clipboardRef.current === undefined ? defaultClipboard() : clipboardRef.current;
    let note = failedNote(name);
    if (writer) {
      try {
        await writer.writeText(name);
        note = copiedNote(name);
      } catch {
        // The browser refused the write. The note says so.
      }
    }
    showNote(note);
    return !note.failed;
  }, [showNote]);
  useEffect(() => {
    if (!copyNote || copyNote.failed) return;
    const timer = setTimeout(() => setCopyNote(null), COPY_NOTE_MS);
    return () => clearTimeout(timer);
  }, [copyNote]);
  // A note of a failed copy is about the set that the tree showed. A new set clears it.
  useEffect(() => {
    clearTimeout(reannounceRef.current);
    setCopyNote(null);
  }, [set]);
  useEffect(() => () => clearTimeout(reannounceRef.current), []);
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
    <CopyContext.Provider value={copy}>
      <div className="qs-tree-view">
        <QuestionSearch text={text} onText={setText} summary={summary} />
        <p className={copyNote?.failed ? "qs-tree__copy-status qs-tree__copy-status--failed" : "qs-tree__copy-status visually-hidden"} aria-live="polite">
          {copyNote?.text ?? ""}
        </p>
        <div className="qs-tree" role="group" aria-label="Question-set pages">
          {before.length > 0 && <PageList label="Pages before the quotation" pages={before} matches={matches} facts={facts} />}
          {after.length > 0 && (
            <>
              <h3 className="qs-tree__group" hidden={!anyShown(after, matches)}>
                Post quotation
              </h3>
              <PageList label="Post quotation pages" pages={after} matches={matches} facts={facts} />
            </>
          )}
          {core.length > 0 && <PageList label="Pages that SchemeServe generates" pages={core} matches={matches} facts={facts} />}
        </div>
      </div>
    </CopyContext.Provider>
  );
});
