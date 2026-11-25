import { memo, useId, useState } from "react";
import type { Question, QuestionPage, QuestionSet, TableColumn } from "../domain/question-set/types";

// "4 questions", "1 question".
function questionCount(count: number): string {
  return `${count} ${count === 1 ? "question" : "questions"}`;
}

// One question or one column: form name in mono, control type, and text.
// React writes the text as a text node, so HTML in the text from Core shows as plain text.
function Fields({ formName, controlType, text }: { formName: string | null; controlType: string | null; text: string | null | undefined }) {
  return (
    <span className="qs-tree__fields">
      {formName ? <code className="qs-tree__form-name">{formName}</code> : <span className="qs-tree__none">No form name</span>}
      {controlType ? <span className="qs-tree__type">{controlType}</span> : <span className="qs-tree__none">No control type</span>}
      {text ? <span className="qs-tree__text">{text}</span> : <span className="qs-tree__none">No text</span>}
    </span>
  );
}

function ColumnRow({ column }: { column: TableColumn }) {
  return (
    <li className="qs-tree__column">
      <Fields formName={column.formName} controlType={column.controlType} text={column.text} />
    </li>
  );
}

// A table or multi-page question also lists its columns. Any question with columns shows them, so none is hidden.
function QuestionRow({ question }: { question: Question }) {
  return (
    <li className="qs-tree__question">
      <Fields formName={question.formName} controlType={question.controlType} text={question.text} />
      {question.columns.length > 0 && (
        <ol className="qs-tree__columns" aria-label={`Columns of ${question.formName ?? "the question"}`}>
          {question.columns.map((column, index) => (
            <ColumnRow key={index} column={column} />
          ))}
        </ol>
      )}
    </li>
  );
}

// A page starts closed. Its questions are in the DOM only when it is open, so the DOM stays small for a large set.
// The body element is always in the DOM, so aria-controls resolves when the page is closed.
function PageRow({ page }: { page: QuestionPage }) {
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  return (
    <li className="qs-tree__page">
      <button
        type="button"
        className="qs-tree__toggle"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="qs-tree__title">{page.pageTitle ?? "No title"}</span>
        {page.questionPageId ? <code>{page.questionPageId}</code> : <span className="qs-tree__none">No page id</span>}
        <span className="qs-tree__count">{questionCount(page.questions.length)}</span>
      </button>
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

// The open body of the question-set source row. It reads the parsed set from memory and stores nothing.
// The set reference does not change, so memo keeps the tree from a render on each composer keystroke.
export const QuestionSetTree = memo(function QuestionSetTree({ set }: { set: QuestionSet }) {
  return (
    <ol className="qs-tree" aria-label="Question-set pages">
      {set.questionPages.map((page, index) => (
        <PageRow key={index} page={page} />
      ))}
    </ol>
  );
});
