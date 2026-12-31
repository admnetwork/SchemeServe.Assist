import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import type { QuestionSetVersion } from "../../client/schemes";
import { DEFAULT_VERSION } from "../../domain/scheme-version";
import { findableKinds, type FindKind, type FindPurpose } from "../../jobs/find/kinds";
import { VERSIONS, type SchemeChoice } from "../../jobs/find/scheme-choice";
import type { FindGroup, FoundCase, Listed } from "../../jobs/find/search";
import type { Find } from "../../jobs/find/useFind";
import { FIND_WORDS, KIND_FIELD, KIND_GROUP, searchSummary } from "../../jobs/find/words";
import { plural } from "../../jobs/text";
import { RecordField } from "../case/RecordRow";
import { amountText, findDateText } from "../../jobs/case/find-format";
import { WarningIcon } from "../icons";
import { WorkingLine } from "../parts/WorkingLine";
import "./find.css";

// "Open or find": one box for schemes and cases, over the page (slice 19 Task 30). useFind has the searches and their states.
// Each kind of result has its own heading, and its own state. So a failed search never looks like a search with no result.
// The names of clients and agents show here only, so the whole dialog has the Clarity mask.

// The first results of a group. A button shows the others.
const FIRST_RESULTS = 10;

export type FindDialogProps = {
  id: string;
  find: Find;
  purpose: FindPurpose;
  // The open scheme. A case of another scheme shows its scheme id.
  openSchemeId?: number;
  // True during a run that keeps the panel in view. No case opens then.
  casesOff: boolean;
  onScheme: (choice: SchemeChoice) => void;
  onCase: (found: FoundCase, kind: FindKind) => void;
  // Shows the case list of the open scheme, with its filters. Absent with no open scheme.
  onListCases?: () => void;
  onClose: () => void;
};

export function FindDialog({ id, find, purpose, openSchemeId, casesOff, onScheme, onCase, onListCases, onClose }: FindDialogProps) {
  const { state, start, retry } = find;
  const ids = useId();
  const kinds = findableKinds(purpose);
  const [text, setText] = useState(state.text);
  const [version, setVersion] = useState<QuestionSetVersion>(DEFAULT_VERSION);
  // The chat can start a search too. The box then shows the text of that search.
  const seen = useRef(state.search);
  useEffect(() => {
    if (seen.current !== state.search) setText(state.text);
    seen.current = state.search;
  }, [state.search, state.text]);

  function submit(event: FormEvent) {
    event.preventDefault();
    void start(text, purpose);
  }

  function closeOnEscape(event: KeyboardEvent) {
    if (event.key !== "Escape") return;
    event.preventDefault();
    onClose();
  }

  const fields = kinds.map((kind) => ({ kind, id: `${ids}-${kind}` }));
  return (
    <section id={id} role="dialog" aria-labelledby={`${ids}-title`} className="find-page" tabIndex={-1} data-clarity-mask="true" onKeyDown={closeOnEscape}>
      <div className="find-page__body">
        <div className="find-page__head">
          <h2 className="find-page__title" id={`${ids}-title`}>
            {FIND_WORDS.title[purpose]}
          </h2>
          {onListCases && (
            <button type="button" className="small-button" disabled={casesOff} onClick={onListCases}>
              List the cases of this scheme
            </button>
          )}
          <button type="button" className="small-button" onClick={onClose}>
            Close
          </button>
        </div>
        <form className="find-page__form" onSubmit={submit}>
          <span className="find-page__question" id={`${ids}-question`}>
            {FIND_WORDS.question}
          </span>
          <ul className="find-page__fields">
            {fields.map((field) => (
              <li key={field.kind} id={field.id}>
                {KIND_FIELD[field.kind]}
              </li>
            ))}
          </ul>
          <div className="find-page__box">
            <input
              className="input find-page__input"
              type="search"
              autoComplete="off"
              aria-labelledby={[`${ids}-question`, ...fields.map((field) => field.id)].join(" ")}
              aria-describedby={`${ids}-hint`}
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
            <button type="submit" className="primary-button find-page__submit">
              Find
            </button>
          </div>
          <span className="field__hint" id={`${ids}-hint`}>
            {purpose === "open" ? FIND_WORDS.hint : FIND_WORDS.hintScheme}
          </span>
        </form>
        <fieldset className="find-scheme__versions">
          <legend className="field__label">Open a scheme at</legend>
          {VERSIONS.map((choice) => (
            <label key={choice.value} className="find-scheme__version">
              <input type="radio" name={`${ids}-version`} value={choice.value} checked={version === choice.value} onChange={() => setVersion(choice.value)} />
              {choice.label}
            </label>
          ))}
        </fieldset>
        <p className="visually-hidden" role="status">
          {searchSummary(state)}
        </p>
        {state.kinds.filter((kind) => kinds.includes(kind)).map((kind) => {
          const group = state.groups[kind];
          return (
            group && (
              <Group key={`${state.search}-${kind}`} kind={kind} group={group} onRetry={() => retry(kind)}>
                {(listed, limit) =>
                  kind === "scheme" ? (
                    listed.schemes.slice(0, limit).map(({ schemeId, name }) => (
                      <li key={schemeId}>
                        <button type="button" className="find-case__pick find-page__scheme" aria-label={name ? `Open ${name}, id ${schemeId}` : `Open scheme ${schemeId}`} onClick={() => onScheme({ schemeId, name, version })}>
                          <span className={name ? "find-case__name" : "message__muted"}>{name || "No name"}</span>
                          <span className="mono find-scheme__id">{schemeId}</span>
                        </button>
                      </li>
                    ))
                  ) : (
                    listed.cases.slice(0, limit).map((found) => (
                      <li key={found.row.caseId}>
                        <CaseRow found={found} isOther={found.row.schemeId !== openSchemeId} isOff={casesOff} onPick={() => onCase(found, kind)} />
                      </li>
                    ))
                  )
                }
              </Group>
            )
          );
        })}
      </div>
    </section>
  );
}

function Group({ kind, group, onRetry, children }: { kind: FindKind; group: FindGroup; onRetry: () => void; children: (listed: Listed, limit: number) => ReactNode }) {
  const [isAll, setAll] = useState(false);
  const titleId = useId();
  const rows = useRef<HTMLUListElement>(null);
  const goTo = useRef(false);
  // The button "Show" goes away, so the focus goes to the first new row.
  useEffect(() => {
    if (!goTo.current) return;
    goTo.current = false;
    rows.current?.children[FIRST_RESULTS]?.querySelector<HTMLElement>("button")?.focus();
  });
  const words = KIND_GROUP[kind];
  const count = group.kind === "listed" ? group.schemes.length + group.cases.length : 0;
  return (
    <section className="find-group" aria-labelledby={titleId}>
      <h3 className="find-group__title" id={titleId}>
        {words.title}
      </h3>
      {group.kind === "reading" && <WorkingLine text={words.reading} size="small" />}
      {group.kind === "failed" && (
        <div className="find-group__failed">
          <p className="error" role="alert">
            {group.text}
          </p>
          {group.canRetry && (
            <button type="button" className="small-button" aria-describedby={titleId} onClick={onRetry}>
              Try again
            </button>
          )}
        </div>
      )}
      {group.kind === "listed" && (
        <>
          {count === 0 && group.notes.length === 0 && <p className="message__muted find-group__note">{words.none}</p>}
          {group.notes.map((note) => (
            <p key={note} className="message__muted find-group__note">
              {note}
            </p>
          ))}
          {count > 0 && (
            <ul ref={rows} className="find-case__rows" aria-labelledby={titleId}>
              {children(group, isAll ? count : FIRST_RESULTS)}
            </ul>
          )}
          {!isAll && count > FIRST_RESULTS && (
            <button
              type="button"
              className="small-button find-group__more"
              onClick={() => {
                goTo.current = true;
                setAll(true);
              }}
            >
              Show {count - FIRST_RESULTS} more
            </button>
          )}
        </>
      )}
    </section>
  );
}

// One case. The words of the row are its name for a screen reader, so a name of a person is not in an attribute.
function CaseRow({ found: { row, records, name }, isOther, isOff, onPick }: { found: FoundCase; isOther: boolean; isOff: boolean; onPick: () => void }) {
  return (
    <button type="button" className="find-case__pick" disabled={isOff} title={isOff ? FIND_WORDS.casesOff : FIND_WORDS.latest} onClick={onPick}>
      <span className="find-case__line">
        {name !== undefined && <span className="find-case__name">{name}</span>} <RecordField label="case" value={String(row.caseId)} /> <RecordField label="record" value={String(row.caseRecordId)} />{" "}
        {isOther && <span className="find-case__other mono">on scheme {row.schemeId}</span>} <span className="find-case__spacer" />
        {row.referred && (
          <span className="find-case__referred">
            <WarningIcon />
            Referred
          </span>
        )}{" "}
        <span className="find-case__tag">{row.status}</span>
      </span>
      <span className="find-case__line">
        <span className="find-case__tag">{row.type}</span> <RecordField label="inception" value={findDateText(row.inceptionDate)} /> <RecordField label="total premium" value={amountText(row.totalPremium)} />
        <span className="find-case__spacer" />
        {records > 1 && <span className="find-case__count-mark"> {plural(records, "record", "records")} found</span>}
      </span>
    </button>
  );
}
