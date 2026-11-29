import { useMemo, useState } from "react";
import { answerRows, searchAnswers, type AnswerNames } from "../../domain/case/answers";
import type { CaseAnswer } from "../../domain/rule-test/case";
import { Chevron, FindTabIcon } from "../icons";
import { WorkingLine } from "../parts/WorkingLine";

// The answers of the latest record in a table with a search, from artboard C03.
// Each row shows the question text, the form name in mono, and the value in the record style.
// A row of a deleted table row also shows "deleted row", so that a person does not take its value as current.
// The answers come from React state. They never go to a Source, a log, or browser storage.

// The number of rows that the table shows at first, and the number that it adds on each request, as in C03.
export const ANSWERS_FIRST = 8;
export const ANSWERS_PAGE = 20;

// reading is true while Assist reads the question set. The table then shows the form names.
export function CaseAnswers({ answers, names, reading }: { answers: readonly CaseAnswer[]; names: AnswerNames | null; reading: boolean }) {
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(ANSWERS_FIRST);
  const rows = useMemo(() => answerRows(answers, names), [answers, names]);
  const matches = useMemo(() => searchAnswers(rows, search), [rows, search]);
  const shown = matches.slice(0, limit);

  return (
    <div className="case-answers">
      {/* The label holds the icon, a name that only a screen reader reads, and the input, as in C03. */}
      <label className="case-answers__search">
        <FindTabIcon name="search" />
        <span className="visually-hidden">Search the answers</span>
        <input
          type="search"
          className="case-answers__input"
          placeholder={`Search ${rows.length} answers by question, form name, or value`}
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setLimit(ANSWERS_FIRST);
          }}
        />
      </label>
      {reading && (
        <WorkingLine text="Reading the question text." size="small" className="case-answers__reading" />
      )}
      {matches.length === 0 ? (
        <p className="case-answers__none">No answer matches the search.</p>
      ) : (
        <div className="case-answers__scroll">
          <table className="case-answers__table" aria-label="Answers of the latest record">
            <thead>
              <tr>
                <th scope="col">Question</th>
                <th scope="col">Value</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((row, index) => (
                <tr key={`${index}:${row.name}`} className={row.deleted ? "case-answers__row--deleted" : undefined}>
                  <td>
                    {row.deleted && <span className="case-answers__deleted">deleted row</span>}
                    {row.text !== null && <span className="case-answers__text">{row.text}</span>}
                    <code className="mono case-answers__name">{row.name}</code>
                  </td>
                  <td>{row.value === null ? <span className="case-answers__empty">No value</span> : <span className="case-value">{row.value}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {matches.length > limit && (
        <button type="button" className="find-case__link case-answers__more" onClick={() => setLimit((value) => value + ANSWERS_PAGE)}>
          <Chevron open size={13} />
          Showing {limit} of {matches.length} answers. Show the next {ANSWERS_PAGE}.
        </button>
      )}
    </div>
  );
}
