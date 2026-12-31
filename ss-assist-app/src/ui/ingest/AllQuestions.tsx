import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { QuestionRow } from "../../domain/ingest/all-questions";
import { upper } from "../../domain/ingest/rule-match";
import { dropAnswerQuestion } from "../../jobs/leave";
import { useLeave } from "../../jobs/useLeave";
import { LeaveBox } from "../parts/LeaveBox";
import { plural } from "../text";
import { PartControl } from "./DecisionRow";
import type { Ingest } from "../../jobs/submission/useIngest";
import { ALL_QUESTIONS_TEXT, answerNames, answerText, hasBadDate, placeOf, questionsWith, titleOf } from "../../jobs/submission/question-list";

// Every question in play with its answer, and "Change" on each. The person can go to any question, also when a fact, a
// default, Clef, or a convention gave its answer. A pick from a list saves at once. A typed answer saves with "Save", so
// a half-typed value sends no check and makes no other question come or go.

// A jump to one question. n is new for each jump, so a second jump to the same question works too.
export type QuestionJump = { name: string; n: number };

function Editor({ row, ingest, labels, onTyped, onDone }: { onTyped: (typed: boolean) => void; row: QuestionRow; ingest: Ingest; labels: ReadonlyMap<string, string> | undefined; onDone: (text: string | null) => void }) {
  const [typed, setTyped] = useState<Record<string, string>>({});
  const { control } = row;
  const isTyped = Object.entries(typed).some(([name, value]) => value !== (row.values[name] ?? ""));
  useEffect(() => {
    onTyped(isTyped);
    return () => onTyped(false);
  }, [isTyped, onTyped]);
  const lookupId = control.kind === "lookup" ? control.lookupId : null;
  const { readQuestionLookup } = ingest;
  useEffect(() => {
    if (lookupId !== null) readQuestionLookup(lookupId);
  }, [lookupId, readQuestionLookup]);
  const lookup = lookupId === null ? undefined : ingest.lookups.get(lookupId);
  const title = titleOf(row);
  const onePart = row.parts.length === 1;
  // One pick is the whole answer. A question with parts has one Save for all of them.
  const atOnce = onePart && (control.kind === "options" || control.kind === "tick" || (control.kind === "lookup" && lookup?.kind === "read"));
  const save = (answers: Record<string, string>) => {
    ingest.changeAnswers(answers);
    onDone(ALL_QUESTIONS_TEXT.saved(title));
  };
  const badDate = hasBadDate(row, typed);
  const hasAnswer = Object.values(row.values).some((value) => value !== "");
  return (
    <form
      className="question-row__edit"
      onSubmit={(event) => {
        event.preventDefault();
        if (!badDate && Object.keys(typed).length > 0) save(typed);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        onDone(null);
      }}
    >
      {row.parts.map((part) => (
        <div key={part.name} className="decision-row__part">
          {part.label !== null && <span className="decision-row__part-label">{part.label}</span>}
          <PartControl
            part={part}
            label={part.label === null ? title : `${title}, ${part.label}`}
            value={typed[part.name] ?? row.values[part.name] ?? ""}
            lookup={lookup}
            labels={labels}
            answered={part.control.kind === "tick" ? row.source !== null : undefined}
            onAnswer={(name, value) => {
              const answers = Object.fromEntries([name, ...(part.copies ?? [])].map((item) => [item, value]));
              if (!atOnce) setTyped((current) => ({ ...current, ...answers }));
              // The first line of a drop-down, "Choose", is not an answer. "Remove the answer" empties the question.
              else if (value !== "" || control.kind === "tick") save(answers);
            }}
          />
        </div>
      ))}
      {badDate && <p className="decision-row__note">{ALL_QUESTIONS_TEXT.badDate}</p>}
      <div className="review-decisions__bar">
        {!atOnce && (
          <button type="submit" className="small-button" disabled={badDate || Object.keys(typed).length === 0}>
            {ALL_QUESTIONS_TEXT.save}
          </button>
        )}
        {hasAnswer && control.kind !== "tick" && (
          <button type="button" className="small-button" onClick={() => save(Object.fromEntries(answerNames(row).map((name) => [name, ""])))}>
            {ALL_QUESTIONS_TEXT.clear}
          </button>
        )}
        {row.byPerson && (
          <button
            type="button"
            className="small-button"
            onClick={() => {
              ingest.takeBackAnswers(answerNames(row));
              onDone(ALL_QUESTIONS_TEXT.tookBack(title));
            }}
          >
            {ALL_QUESTIONS_TEXT.takeBack}
          </button>
        )}
        <button type="button" className="small-button" onClick={() => onDone(null)}>
          {ALL_QUESTIONS_TEXT.cancel}
        </button>
      </div>
    </form>
  );
}

export function AllQuestions({ ingest, jump = null }: { ingest: Ingest; jump?: QuestionJump | null }) {
  const { questions } = ingest;
  const headingId = useId();
  const [open, setOpen] = useState(false);
  const [openPages, setOpenPages] = useState<ReadonlySet<string>>(() => new Set());
  const [find, setFind] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  // The question that gets the focus: its control while it is open, else its Change button. A new object for each move.
  const [focusOn, setFocusOn] = useState<{ name: string } | null>(null);
  // True while the open question has typed text that is not saved. A click that closes the question asks first.
  const typedNow = useRef(false);
  const onTyped = useCallback((typed: boolean) => {
    typedNow.current = typed;
  }, []);
  const leaving = useLeave();
  const { ask } = leaving;
  const closing = useCallback((go: () => void) => ask(typedNow.current ? dropAnswerQuestion() : undefined, go), [ask]);
  const jumped = useRef<QuestionJump | null>(null);
  useEffect(() => {
    if (jump === null || jumped.current === jump) return;
    jumped.current = jump;
    const place = placeOf(questions, jump.name);
    if (place === undefined) return;
    const { page, row } = place;
    closing(() => {
      setOpen(true);
      setFind("");
      setOpenPages((current) => new Set(current).add(page.pageId));
      setEditing(row.name);
      setFocusOn({ name: row.name });
    });
  }, [jump, questions, closing]);
  useEffect(() => {
    if (focusOn === null) return;
    const row = [...(list.current?.querySelectorAll<HTMLElement>("[data-question]") ?? [])].find((item) => item.dataset.question === focusOn.name);
    // The new answer can take the question out of play. The focus then goes to the search box.
    if (row === undefined) return search.current?.focus();
    // jsdom has no scrollIntoView.
    row.scrollIntoView?.({ block: "center" });
    (row.querySelector<HTMLElement>("form input, form select, form textarea, form button, button") ?? row).focus();
  }, [focusOn]);
  const searching = find.trim() !== "";
  const shown = useMemo(() => questionsWith(questions, find, ingest.labels), [questions, find, ingest.labels]);
  const total = questions.reduce((sum, page) => sum + page.rows.length, 0);
  const edit = (name: string | null, focus: string) => {
    setEditing(name);
    setFocusOn({ name: focus });
  };
  return (
    <details className="review-done" open={open} onToggle={(event) => {
        if (event.target !== event.currentTarget) return;
        const details = event.currentTarget;
        if (details.open) return setOpen(true);
        if (!open) return;
        // The list stays open until the person answers.
        if (typedNow.current) details.open = true;
        closing(() => setOpen(false));
      }} data-clarity-mask="true">
      <summary id={headingId} className="page-group__summary">
        {ALL_QUESTIONS_TEXT.title(total)}
      </summary>
      {open && (
        <div ref={list} role="region" aria-labelledby={headingId} className="all-questions">
          <p className="proposal-part__text">{ALL_QUESTIONS_TEXT.note}</p>
          <input ref={search} type="search" className="decision-row__input" aria-label={ALL_QUESTIONS_TEXT.find} placeholder={ALL_QUESTIONS_TEXT.find} value={find} onChange={(event) => {
              const text = event.target.value;
              // A search that still shows the open question closes nothing.
              const stays = questionsWith(questions, text, ingest.labels).some((page) => (text.trim() !== "" || openPages.has(page.pageId)) && page.rows.some((row) => row.name === editing));
              if (stays) setFind(text);
              else closing(() => setFind(text));
            }} />
          {shown.length === 0 && <p className="proposal-part__text">{ALL_QUESTIONS_TEXT.none}</p>}
          {shown.map((page) => {
            const isOpen = searching || openPages.has(page.pageId);
            return (
              <section key={page.pageId} className="page-group">
                <button
                  type="button"
                  className="page-group__summary all-questions__page"
                  aria-expanded={isOpen}
                  disabled={searching}
                  onClick={() => {
                    const toggle = () =>
                      setOpenPages((current) => {
                        const next = new Set(current);
                        if (!next.delete(page.pageId)) next.add(page.pageId);
                        return next;
                      });
                    if (isOpen && page.rows.some((row) => row.name === editing)) closing(toggle);
                    else toggle();
                  }}
                >
                  {`${page.title}: ${plural(page.rows.length, "question", "questions")}`}
                </button>
                {isOpen && (
                  <ul className="manual-form__rows all-questions__rows">
                    {page.rows.map((row) => {
                      const labels = ingest.labels.get(upper(row.formName));
                      return (
                        <li key={row.name} data-question={row.name} tabIndex={-1} aria-label={`Question ${row.name}`} className="fact-row">
                          <div className="fact-row__head">
                            <span className="fact-row__label">{titleOf(row)}</span>
                            <code className="mono">{row.name}</code>
                          </div>
                          <p className="fact-row__value">
                            <span className="fact-row__value-text">{answerText(row, ingest.labels)}</span>
                          </p>
                          {editing === row.name ? (
                            <Editor
                              row={row}
                              ingest={ingest}
                              labels={labels}
                              onTyped={onTyped}
                              onDone={(text) => {
                                if (text !== null) setStatus(text);
                                edit(null, row.name);
                              }}
                            />
                          ) : (
                            <button type="button" className="check-status__link" aria-label={ALL_QUESTIONS_TEXT.changeOf(titleOf(row))} onClick={() => closing(() => edit(row.name, row.name))}>
                              {ALL_QUESTIONS_TEXT.change}
                            </button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      )}
      <p role="status" aria-live="polite" aria-label={ALL_QUESTIONS_TEXT.status} className="visually-hidden">
        {status}
      </p>
      <LeaveBox leaving={leaving} onNoOpener={() => search.current?.focus()} />
    </details>
  );
}
