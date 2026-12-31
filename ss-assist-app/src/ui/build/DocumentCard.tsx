import { useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { DocumentKind } from "../../domain/build/documents/requested";
import type { DocumentChoices, DocumentPart, DocumentQuestion, DocumentRow } from "../../domain/build/documents/review";
import { writeDocument } from "../../domain/build/documents/write";
import type { QuestionSet } from "../../domain/question-set/types";
import type { Download } from "../../jobs/download";
import { plural } from "../text";
import { Disclosure } from "./choice-parts";
import { QuestionOptions, TextLine } from "./DocumentFields";
import { DocumentPreview } from "./DocumentPreview";
import { DOCUMENT_NAMES, LEFT_OUT_TEXT, listOf, sentence } from "./documents-text";
import { withEntry, type DocumentsState } from "./useDocumentsReview";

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

export function DocumentCard({ kind, state, download }: { kind: DocumentKind; state: DocumentsState; download: Download }) {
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
  const switches = parts.flatMap((part) => [{ part: part as Part, label: part.heading, note: "", isShown: part.isOffByDefault }, ...part.rows.map((row) => ({ part: row as Part, label: row.kind === "sentence" ? `"${row.label}"` : row.label, note: noteOf(row), isShown: row.isOffByDefault || row.kind === "sentence" }))]).filter(({ isShown }) => isShown);
  const rowIntro = kind === "statement" ? review.intros.find(({ text }) => /\brow (?:per|for each)\b/i.test(text)) : undefined;
  const covers = parts.filter(({ heading, isOff }) => kind === "schedule" && COVER_SECTIONS.includes(heading) && !isOff).flatMap(({ rows }) => rows.filter(({ isOff }) => !isOff).map(({ shown }) => shown));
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
          </div>
          {rowIntro !== undefined && <p className="compare__note">{`The specification says: "${rowIntro.text}" Assist makes one table for each property, because the fields are too many for one row.`}</p>}
          {covers.length > 0 && <p className="compare__note">{`Assist chose these for the properties and the covers: ${sentence(covers.join(", "))} To add or remove one, open the parts.`}</p>}
          {empty.length > 0 && <p className="compare__note">{`Assist found no question for ${listOf(empty)}, so the document does not have ${empty.length === 1 ? "this section" : "these sections"}. To add a question, open the parts.`}</p>}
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
        </>
      )}
    </section>
  );
}
