import { useEffect, useId, useRef, useState } from "react";
import { LAYER_TEXT } from "../../domain/scheme-doc/document";
import { SUMMARY_PARTS, type SummaryItem, type SummarySentence } from "../../domain/scheme-doc/summary";
import { coverageTexts, inputTexts, markText, NO_SENTENCE, PART_TITLE, summaryItemWords, unitWords } from "../../domain/scheme-doc/summary-section";
import type { UnitFailureKind } from "../ingest/mapping-run";
import { WorkingLine } from "../parts/WorkingLine";
import { plural } from "../text";
import type { SummaryState } from "./useSummary";

// The summary in the panel of the specification (slice 13 Task 33). It says what goes to the model before the person starts the
// call. Each sentence shows with its items, and each item is a link to its place on the page. The words of the coverage are those
// of the document.

export const SUMMARY_TEXT = {
  title: "Summary",
  lead: "The model can write a summary: what the product covers, who it is for, and what it refers or declines. The summary goes near the top of the document.",
  sends: "The facts and the notes of this scheme go to the model: its name, and the texts of its insurers, pages, questions, risk groups, rules, endorsements, and notes. No case data goes.",
  author: "The name of the author of a note does not go. A name inside the text of a note goes.",
  leaves: "The triggers, the charges, the document templates, the lookups, and the ratings do not go.",
  start: "Send the facts and write the summary",
  again: "Send the units with no answer again",
  stop: "Stop",
  working: "A file that you download now has no summary.",
  slow: "One unit can take several minutes. If its call fails, Assist sends the unit one more time.",
  stopped: "You stopped the summary. The answers that came are below.",
  gaps: "Assist did not read each part of the scheme in full, so the summary can miss something.",
  drops: "A new read drops the summary.",
  missing: "What the summary does not have",
  unnamed: "The rules in no sentence:",
  edit: "Edit",
  done: "Done",
  undo: "Use the sentence of the model",
  text: "Text of the sentence",
  hint: "Nothing checks your text. An empty text removes the sentence.",
  removed: "You removed this sentence:",
  all: (count: number) => `Show all ${count} items`,
  size: (items: number, units: number) => `Assist sends ${plural(items, "item", "items")} in ${plural(units, "unit", "units")}.`,
} as const;

const FAILURE_TEXT: Readonly<Record<UnitFailureKind, string>> = {
  unavailable: "The model was not available, or it took too long.",
  "rate-limited": "The model had too many calls.",
  "bad-reply": "Assist could not read the reply of the model.",
  "too-large": "The unit is too large for one call.",
  "session-ended": "Your session ended.",
  forbidden: "You are not allowed to use the model in Assist.",
  failed: "The call failed.",
};

// The links that show at first. A sentence can name hundreds of rules.
export const LINKS_AT_ONCE = 10;

type OnGo = (item: SummaryItem) => void;

function ItemLinks({ items, onGo }: { items: readonly SummaryItem[]; onGo: OnGo }) {
  const [isAll, setIsAll] = useState(false);
  const shown = isAll ? items : items.slice(0, LINKS_AT_ONCE);
  return (
    <>
      {shown.map((item, index) => (
        <span key={item.id}>
          {index > 0 && ", "}
          <button type="button" className="spec__link" onClick={() => onGo(item)}>
            {summaryItemWords(item)}
          </button>
        </span>
      ))}
      {shown.length < items.length && (
        <>
          {" "}
          <button type="button" className="spec__link" onClick={() => setIsAll(true)}>
            {SUMMARY_TEXT.all(items.length)}
          </button>
        </>
      )}
    </>
  );
}

function Sentence({ sentence, number, onEdit, onGo }: { sentence: SummarySentence; number: number; onEdit: SummaryState["edit"]; onGo: OnGo }) {
  const { key, text, original, items, isEdited } = sentence;
  const id = useId();
  const [isOpen, setIsOpen] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (isOpen) field.current?.focus();
    else if (wasOpen.current) button.current?.focus();
    wasOpen.current = isOpen;
  }, [isOpen]);
  const isRemoved = text.trim() === "";
  return (
    <li>
      {isOpen ? (
        <>
          <label htmlFor={id}>{SUMMARY_TEXT.text}</label>
          {/* Each change counts at once, so a download never misses one. */}
          <textarea ref={field} id={id} className="spec__edit" rows={3} value={text} aria-describedby={`${id}-hint`} onChange={(event) => onEdit(key, event.target.value)} />
          <p id={`${id}-hint`} className="compare__note">{SUMMARY_TEXT.hint}</p>
        </>
      ) : isRemoved ? (
        <p>
          {SUMMARY_TEXT.removed} <del>{original}</del>
        </p>
      ) : (
        <p>{text}</p>
      )}
      <p className="spec__rests">
        {markText({ isEdited })}
        <ItemLinks items={items} onGo={onGo} />
      </p>
      <div className="export-row">
        <button ref={button} type="button" className="small-button" aria-label={`${isOpen ? SUMMARY_TEXT.done : SUMMARY_TEXT.edit}: sentence ${number}`} onClick={() => setIsOpen(!isOpen)}>
          {isOpen ? SUMMARY_TEXT.done : SUMMARY_TEXT.edit}
        </button>
        {isEdited && (
          <button type="button" className="small-button" aria-label={`${SUMMARY_TEXT.undo}: sentence ${number}`} onClick={() => onEdit(key, undefined)}>
            {SUMMARY_TEXT.undo}
          </button>
        )}
      </div>
    </li>
  );
}

export function SummaryPart({ state, hasGaps, onGo }: { state: SummaryState; hasGaps: boolean; onGo: OnGo }) {
  const { input, units, run, summary, progress, write, stop, edit } = state;
  const status = useRef<HTMLParagraphElement>(null);
  const isWorking = run?.status === "working";
  const wasWorking = useRef(false);
  useEffect(() => {
    // The button with the focus goes away at the end of the run.
    if (wasWorking.current && !isWorking && document.activeElement === document.body) status.current?.focus({ preventScroll: true });
    wasWorking.current = isWorking;
  }, [isWorking]);
  if (input === undefined) return null;
  const answered = run?.units.filter((one) => one.state === "answered").length ?? 0;
  const failed = run?.units.filter((one) => one.failure !== null) ?? [];
  const isOpen = answered < units.length;
  let number = 0;
  return (
    <section className="export-card" aria-label={SUMMARY_TEXT.title}>
      <h2 className="export-card__title">{SUMMARY_TEXT.title}</h2>
      {isOpen && (
        <>
          {run === null && <p>{SUMMARY_TEXT.lead}</p>}
          <p>
            <strong>{SUMMARY_TEXT.sends}</strong> {SUMMARY_TEXT.author} {SUMMARY_TEXT.leaves}
          </p>
          {run === null && <p className="compare__note">{[SUMMARY_TEXT.size(input.items.length, units.length), ...inputTexts(input)].join(" ")}</p>}
        </>
      )}
      {hasGaps && <p className="compare__note">{SUMMARY_TEXT.gaps}</p>}
      {(isOpen || isWorking) && (
        <div className="export-row">
          <button type="button" className="small-button" aria-disabled={isWorking} onClick={() => !isWorking && write()}>
            {run === null || isWorking ? SUMMARY_TEXT.start : SUMMARY_TEXT.again}
          </button>
          {isWorking && (
            <button type="button" className="small-button" onClick={stop}>
              {SUMMARY_TEXT.stop}
            </button>
          )}
        </div>
      )}
      {isWorking && (
        <>
          <WorkingLine text={(atWork) => `Assist has the answer for ${answered} of ${plural(units.length, "unit", "units")}${atWork}`} progress={progress} stop="keeps" startedAt={run.startedAt} />
          <p className="compare__note">
            {SUMMARY_TEXT.slow} {SUMMARY_TEXT.working}
          </p>
        </>
      )}
      {summary !== undefined && run !== null && (
        <>
          <p ref={status} tabIndex={-1} role="status" className="compare__status">
            {run.status === "stopped" && `${SUMMARY_TEXT.stopped} `}
            The model answered for {answered} of {plural(units.length, "unit", "units")}. {SUMMARY_TEXT.drops}
          </p>
          <p className="spec__layer">
            <span className="spec__mark">{LAYER_TEXT.summary.name}</span> {LAYER_TEXT.summary.what}
          </p>
          <h3>{SUMMARY_TEXT.missing}</h3>
          <ul>
            {coverageTexts(summary).map((text) => (
              <li key={text}>{text}</li>
            ))}
            {failed.map(({ unit, failure }) => (
              <li key={unit.number}>
                The call for {unitWords(unit)} failed. {FAILURE_TEXT[failure!]}
              </li>
            ))}
            {summary.unnamed.length > 0 && (
              <li>
                {SUMMARY_TEXT.unnamed} <ItemLinks items={summary.unnamed} onGo={onGo} />
              </li>
            )}
          </ul>
          {SUMMARY_PARTS.map((part) => {
            const own = summary.sentences.filter((sentence) => sentence.part === part);
            return (
              <div key={part}>
                <h3>{PART_TITLE[part]}</h3>
                {own.length === 0 ? (
                  <p>{NO_SENTENCE}</p>
                ) : (
                  <ul className="spec__sentences">
                    {own.map((sentence) => (
                      <Sentence key={sentence.key} sentence={sentence} number={(number += 1)} onEdit={edit} onGo={onGo} />
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </>
      )}
    </section>
  );
}
