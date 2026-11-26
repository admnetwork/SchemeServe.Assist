import { memo, useId, useState } from "react";
import type { Question, QuestionOption, QuestionPage, QuestionSet } from "../domain/question-set/types";
import { controlTypeLabel } from "./control-type-labels";
import { plainText } from "./plain-text";
import { useDebug } from "./debug";
import { Chevron, PageIcon, QuestionIcon } from "./icons";
import { isCorePage, questionCount } from "./question-counts";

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
function QuestionRow({ question }: { question: Question }) {
  return (
    <li className="qs-tree__question">
      <Line formName={question.formName} controlType={question.controlType} options={question.options} text={question.text} />
      {question.columns.length > 0 && (
        <ol className="qs-tree__columns" aria-label={`Columns of ${question.formName ?? "the question"}`}>
          {question.columns.map((column, index) => (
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

// A page starts closed. Its questions are in the DOM only when it is open, so the DOM stays small for a large set.
// The body element is always in the DOM, so aria-controls resolves when the page is closed.
function PageRow({ page }: { page: QuestionPage }) {
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const noteId = useId();
  const tag = pageTag(page);
  return (
    <li className="qs-tree__page">
      <button
        type="button"
        className="qs-tree__toggle"
        aria-expanded={open}
        aria-controls={bodyId}
        aria-describedby={tag ? noteId : undefined}
        onClick={() => setOpen((value) => !value)}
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
        {open && (
          <ol className="qs-tree__questions">
            {page.questions.map((question, index) => (
              <QuestionRow key={index} question={question} />
            ))}
          </ol>
        )}
      </div>
    </li>
  );
}

// The pages in Core's order, with their index in the set as the key.
function PageList({ label, pages }: { label: string; pages: { page: QuestionPage; index: number }[] }) {
  return (
    <ol className="qs-tree__pages" aria-label={label}>
      {pages.map(({ page, index }) => (
        <PageRow key={index} page={page} />
      ))}
    </ol>
  );
}

// The open body of the scheme source row. It reads the parsed set from memory and stores nothing.
// The post-quote pages follow under a heading, as the admin screen groups them. Each group keeps Core's order.
// The pages that SchemeServe generates show only with Debug on, at the end.
// The set reference does not change, so memo keeps the tree from a render on each composer keystroke.
// A change of Debug renders the tree again through the context.
export const QuestionSetTree = memo(function QuestionSetTree({ set }: { set: QuestionSet }) {
  const { debug } = useDebug();
  const indexed = set.questionPages.map((page, index) => ({ page, index }));
  const admin = indexed.filter(({ page }) => !isCorePage(page));
  const before = admin.filter(({ page }) => !page.isPostQuote);
  const after = admin.filter(({ page }) => page.isPostQuote);
  const core = debug ? indexed.filter(({ page }) => isCorePage(page)) : [];
  return (
    <div className="qs-tree" role="group" aria-label="Question-set pages">
      {before.length > 0 && <PageList label="Pages before the quotation" pages={before} />}
      {after.length > 0 && (
        <>
          <h3 className="qs-tree__group">Post quotation</h3>
          <PageList label="Post quotation pages" pages={after} />
        </>
      )}
      {core.length > 0 && <PageList label="Pages that SchemeServe generates" pages={core} />}
    </div>
  );
});
