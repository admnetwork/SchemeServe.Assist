import { useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { DOCUMENTS_HAND_OVER_TEXT } from "../../domain/build/documents/hand-over-documents";
import type { DocumentKind } from "../../domain/build/documents/requested";
import { RULE_CASE_TYPES, sortedStatuses, STATUS_CHOICES, WITH_REFERRAL, type RuleCaseType } from "../../domain/build/documents/production";
import type { DocumentChoices, DocumentPart, DocumentQuestion, DocumentRow } from "../../domain/build/documents/review";
import { writeDocument } from "../../domain/build/documents/write";
import type { QuestionSet } from "../../domain/question-set/types";
import type { Download } from "../../jobs/download";
import { plural } from "../text";
import { Disclosure } from "./choice-parts";
import { QuestionOptions, TextLine } from "./DocumentFields";
import { DocumentPreview } from "./DocumentPreview";
import { DOCUMENT_NAMES, LEFT_OUT_TEXT, listOf, sentence, textOf } from "./documents-text";
import { withEntry, type DocumentsState } from "../../jobs/build/useDocumentsReview";

// One document of the build: its name, its switches, its preview, and its parts.

const COVER_SECTIONS: readonly string[] = ["Property schedule", "Cover summary"];

// The text of each question, by its name in the question set. The view never shows the name.
function textsOf(set: QuestionSet): Map<string, string> {
  return new Map(set.questionPages.flatMap(({ questions }) => questions.flatMap(({ formName, text, columns }) => [[formName ?? "", text ?? ""] as const, ...columns.map((column) => [`${formName}_${column.formName}`, column.text ?? ""] as const)])));
}

function AddQuestion({ section, questions, onAdd }: { section: string; questions: readonly DocumentQuestion[]; onAdd: (key: string) => void }) {
  const [next, setNext] = useState("");
  return (
    <div className="document-pick">
      <select className="input document-pick__select" aria-label={`Add to ${section}`} value={next} onChange={(event) => setNext(event.target.value)}>
        <QuestionOptions questions={questions} />
      </select>
      <button
        type="button"
        className="small-button"
        aria-label={`Add to ${section}`}
        data-add={section}
        onClick={() => {
          if (next !== "") onAdd(next);
          setNext("");
        }}
      >
        Add
      </button>
    </div>
  );
}

type Part = DocumentRow | DocumentPart;
// The switch of a part. The state with no switch is that of Assist, or that of an item that the person left out.
const withSwitch = (before: DocumentChoices, { key, isAutoOff }: Part, isOff: boolean): DocumentChoices => ({ ...before, off: withEntry(before.off, key, isOff === isAutoOff ? undefined : isOff) });
const noteOf = (row: DocumentRow) => [row.onAdjustment ? "Only on an adjustment." : "", row.kind === "sentence" ? "The specification does not ask for this sentence. Assist adds it as a default." : ""].filter((note) => note !== "").join(" ");

type PartProps = Pick<DocumentsState, "changeDocument"> & { kind: DocumentKind; part: DocumentPart; questions: readonly DocumentQuestion[]; onAdd: (part: DocumentPart, question: string) => void };

function PartEditor({ kind, part, questions, changeDocument, onAdd }: PartProps) {
  const line = (one: Part, own: string, name: string, field: string | null, note = "") => (
    <div className="document-part__row">
      <label className="document-part__check">
        <input type="checkbox" aria-label={name} checked={!one.isOff} onChange={() => changeDocument(kind, (before) => withSwitch(before, one, !one.isOff))} />
        <span>
          {own}
          {note !== "" && <span className="compare__note">{` ${note}`}</span>}
        </span>
      </label>
      {field !== null && <TextLine aria-label={field} value={one.shown} onText={(text) => changeDocument(kind, (before) => ({ ...before, labels: withEntry(before.labels, one.key, text.trim() === "" || text === own ? undefined : text) }))} />}
    </div>
  );
  return (
    <div className="document-part">
      <div className="document-part__head">{line(part, part.heading, `Section ${part.heading}`, `Heading of ${part.heading}`)}</div>
      {!part.isOff && part.rows.map((row) => <div key={row.key}>{line(row, row.label, row.label, row.kind === "row" || row.kind === "table" ? `Label of ${row.label}` : null, noteOf(row))}</div>)}
      {!part.isOff && kind === "schedule" && <AddQuestion section={part.heading} questions={questions} onAdd={(question) => onAdd(part, question)} />}
    </div>
  );
}

// When SchemeServe makes the document. The words of the specification are beside the choice, with who receives the document and why.
function TimesField({ kind, state: { review, base, changeDocument }, withoutRules }: { kind: DocumentKind; state: DocumentsState; withoutRules: boolean }) {
  const id = useId();
  const { statuses, recordType } = review.documents[kind].times;
  const defaults = base.documents[kind].times;
  const says = review.items.filter((item) => item.document === kind && item.kind === "production");
  const choose = (status: (typeof STATUS_CHOICES)[number]) =>
    changeDocument(kind, (before) => {
      const now = before.statuses ?? defaults.statuses;
      const next = sortedStatuses(now.includes(status) ? now.filter((one) => one !== status) : [...now, status]);
      return { ...before, statuses: next.join() === defaults.statuses.join() ? undefined : next };
    });
  return (
    <fieldset className="document-times">
      <legend className="field__label">{withoutRules ? "Times of this document" : "When SchemeServe makes this document"}</legend>
      <div className="export-row">
        {STATUS_CHOICES.map((status) => (
          <label key={status} className="document-part__check">
            <input type="checkbox" checked={statuses.includes(status)} onChange={() => choose(status)} />
            <span>{status}</span>
          </label>
        ))}
      </div>
      <div className="document-pick">
        <label className="field__label" htmlFor={id}>
          Type of case
        </label>
        <select
          id={id}
          className="input document-pick__select"
          value={recordType}
          onChange={(event) => {
            const next = event.target.value as RuleCaseType;
            changeDocument(kind, (before) => ({ ...before, recordType: next === defaults.recordType ? undefined : next }));
          }}
        >
          {RULE_CASE_TYPES.map((type) => (
            <option key={type} value={type}>
              {type}
            </option>
          ))}
        </select>
      </div>
      {says.length === 0 && <p className="compare__note">The specification does not say when. These are the defaults of Assist.</p>}
      {says.map((item) => (
        <p key={item.id} className="compare__note">{`The specification says: ${sentence(textOf(item.unit))}`}</p>
      ))}
      <p className="compare__note">
        {withoutRules
          ? "You chose to import with no rules, so no rule makes this document and these times have no effect. A person can add the document to a case."
          : statuses.length === 0
            ? "SchemeServe does not make this document by itself. A person can add it to a case."
            : "A rule makes the document. It sends no email. Another rule that sends an email with documents at the same status can send this document too. SchemeServe makes no document while a case has a referral or no insurer."}
        {!withoutRules && statuses.some((status) => WITH_REFERRAL.has(status)) && ` ${DOCUMENTS_HAND_OVER_TEXT.also}`}
      </p>
    </fieldset>
  );
}

export function DocumentCard({ kind, state, withoutRules, download }: { kind: DocumentKind; state: DocumentsState; withoutRules: boolean; download: Download }) {
  const id = useId();
  const { set, review, base, changeDocument } = state;
  const { layout, isOut, parts, empty } = review.documents[kind];
  const card = useRef<HTMLElement>(null);
  const add = (section: string, question: string, part?: DocumentPart) => {
    const row = part?.rows.find(({ key }) => key === `${part.key}/${question}`);
    // The first question of a section makes the section, so its button is a new one.
    flushSync(() => changeDocument(kind, (before) => (row === undefined ? { ...before, added: [...before.added.filter((one) => one.section !== section || one.question !== question), { section, question }] } : row.isOff ? withSwitch(before, row, false) : before)));
    [...(card.current?.querySelectorAll<HTMLButtonElement>("button[data-add]") ?? [])].find((button) => button.dataset.add === section)?.focus();
  };
  const name = DOCUMENT_NAMES[kind];
  const switches = parts.flatMap((part) => [{ part: part as Part, label: part.heading, note: "", isShown: part.isOffByDefault }, ...part.rows.map((row) => ({ part: row as Part, label: row.kind === "sentence" ? `"${row.label}"` : row.label, note: noteOf(row), isShown: (row.isOffByDefault && !row.isPrompt) || row.kind === "sentence" }))]).filter(({ isShown }) => isShown);
  const prompts = parts.flatMap(({ rows }) => rows.filter(({ isPrompt }) => isPrompt));
  const hasPrompts = prompts.length > 0 && prompts.every(({ isOff }) => !isOff);
  const promptTables = parts.filter(({ isOff }) => !isOff).flatMap(({ rows }) => rows.filter(({ isOff, prompts: own }) => !isOff && own.length > 0));
  const rowIntro = kind === "statement" ? review.intros.find(({ text }) => /\brow (?:per|for each)\b/i.test(text)) : undefined;
  const covers = parts.filter(({ heading, isOff }) => kind === "schedule" && COVER_SECTIONS.includes(heading) && !isOff).flatMap(({ rows }) => rows.filter(({ isOff, kind: rowKind }) => !isOff && rowKind !== "sentence").map(({ shown }) => shown));
  const leftOut = kind === "statement" ? review.leftOut : [];
  const texts = textsOf(set);
  return (
    <section ref={card} className="export-card" aria-labelledby={id}>
      <div className="export-card__head">
        <h3 id={id} className="export-card__title">
          {name}
        </h3>
        <label className="document-part__check">
          <input type="checkbox" checked={!isOut} onChange={() => changeDocument(kind, (before) => ({ ...before, isOut: isOut ? undefined : true }))} />
          <span>Make this document</span>
        </label>
      </div>
      {!isOut && (
        <>
          <div className="build-field">
            <label className="field__label" htmlFor={`${id}-name`}>
              Name of the document
            </label>
            <TextLine id={`${id}-name`} value={layout.title} onText={(text) => changeDocument(kind, (before) => ({ ...before, title: text.trim() === "" || text === base.documents[kind].layout.title ? undefined : text }))} />
          </div>
          <TimesField kind={kind} state={state} withoutRules={withoutRules} />
          <p className="compare__note">The document prints no logo and no standard header.</p>
          <div className="export-row">
            {switches.map(({ part, label, note }) => (
              <span key={part.key}>
                <label className="document-part__check">
                  <input type="checkbox" checked={!part.isOff} onChange={() => changeDocument(kind, (before) => withSwitch(before, part, !part.isOff))} />
                  <span>{`Show ${label}`}</span>
                </label>
                {note !== "" && <p className="compare__note">{note}</p>}
              </span>
            ))}
            {prompts.length > 0 && (
              <span>
                <label className="document-part__check">
                  <input type="checkbox" checked={hasPrompts} onChange={() => changeDocument(kind, (before) => prompts.reduce((sofar, row) => withSwitch(sofar, row, hasPrompts), before))} />
                  <span>{`Show the ${plural(prompts.length, "question", "questions")} that ${prompts.length === 1 ? "asks" : "ask"} the broker to check something`}</span>
                </label>
                <p className="compare__note">These questions come from the warnings of the specification. The client does not see them by default. When Assist adds such a question to a table question, it is in no document of the scheme, and it has no switch here.</p>
              </span>
            )}
          </div>
          {promptTables.map(({ key, shown, prompts: own }) => (
            <p key={key} className="compare__note">{`The table "${shown}" has ${own.length === 1 ? "a question that asks" : "questions that ask"} the broker to check something: ${own.map((text) => `"${text}"`).join(", ")} SchemeServe prints the whole table, so the client sees ${own.length === 1 ? "it" : "them"}. To prevent this, switch the table off in the parts, or exclude the column from documents in SchemeServe.`}</p>
          ))}
          {rowIntro !== undefined && <p className="compare__note">{`The specification says: "${rowIntro.text}" Assist makes one table for each property, because the fields are too many for one row.`}</p>}
          {covers.length > 0 && <p className="compare__note">{`Assist chose these for the properties and the covers: ${sentence(covers.join(", "))} To add or remove one, open the parts.`}</p>}
          {empty.length > 0 && <p className="compare__note">{`Assist found no question for ${listOf(empty)}, so the document does not have ${empty.length === 1 ? "this section" : "these sections"}. To add a question, open the parts.`}</p>}
          <div className="build-actions">
            <Disclosure label="the preview" of={name}>
              {() => <DocumentPreview layout={layout} set={set} />}
            </Disclosure>
            <Disclosure label="the parts" of={name}>
              {() => (
                <div className="document-parts">
                  {parts.map((part) => (
                    <PartEditor key={part.key} kind={kind} part={part} questions={review.questions} changeDocument={changeDocument} onAdd={(own, question) => add(own.heading, question, own)} />
                  ))}
                  {empty.map((heading) => (
                    <div key={heading} className="document-part">
                      <p className="compare__note">{`${heading}: no question.`}</p>
                      <AddQuestion section={heading} questions={review.questions} onAdd={(question) => add(heading, question)} />
                    </div>
                  ))}
                </div>
              )}
            </Disclosure>
            {leftOut.length > 0 && (
              <Disclosure label={`the list of ${plural(leftOut.length, "question", "questions")} that the document does not have`}>
                {() => (
                  <ul className="document-list">
                    {leftOut.map((one) => (
                      <li key={one.name}>{`${texts.get(one.name)?.trim() || "A question with no text"} (${one.page}): ${LEFT_OUT_TEXT[one.reason]}.`}</li>
                    ))}
                  </ul>
                )}
              </Disclosure>
            )}
            <div className="export-row">
              <button type="button" className="small-button" aria-label={`Download ${name}`} onClick={() => download(`${layout.title.replace(/[^\p{L}\p{N} ._-]/gu, " ").replace(/\s+/g, " ").trim() || name}.qsd`, new TextEncoder().encode(writeDocument(layout)), "text/html")}>
                Download
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
