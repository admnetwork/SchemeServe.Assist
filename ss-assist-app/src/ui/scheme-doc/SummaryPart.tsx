import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { LAYER_TEXT } from "../../domain/scheme-doc/document";
import { DECISIONS, OTHER_SUBJECT, SUMMARY_PARTS, type SummaryGroup, type SummaryItem, type SummarySentence } from "../../domain/scheme-doc/summary";
import { coverageTexts, DECISION_TEXT, endorsementDetails, exclusionsText, GROUPS_LEAD, groupTitle, inputTexts, markText, noGroupText, NO_SENTENCE, PART_TITLE, ruleDetails, summaryItemDetails, summaryItemWords, UNNAMED_LEAD, unnamedEndorsements, unitWords, warningText, type Titles } from "../../domain/scheme-doc/summary-section";
import type { UnitFailureKind } from "../../jobs/submission/mapping-run";
import { Chevron } from "../icons";
import { WorkingLine } from "../parts/WorkingLine";
import { plural } from "../text";
import { ShowAll, showAllText, useShowAll } from "./show-all";
import type { SummaryState } from "./useSummary";

// The summary in the panel of the specification (slice 13 Task 33). It says what goes to the model before the person starts the
// call. Each sentence shows with its items, and each item is a link to its place on the page. The words of the coverage are those
// of the document.

const partsText = (count: number) => plural(count, "part of the scheme", "parts of the scheme");

export const SUMMARY_TEXT = {
  title: "Summary",
  lead: "The model can write a summary: what the product covers, and who it is for. It also groups the rules that refer or decline by subject, and code writes these rules. The summary goes near the top of the document.",
  sends: "The facts and the notes of this scheme go to the model: its name, and the texts of its insurers, pages, questions, risk groups, rules, endorsements, and notes. No case data goes.",
  sendsFor: (insurer: string) => `Only the document for ${insurer} goes to the model: the name of the scheme, the texts of its items, and the notes that you picked. No case data goes.`,
  author: "The name of the author of a note does not go. A name inside the text of a note goes.",
  start: "Send the facts and write the summary",
  again: "Send the parts with no answer again",
  silent: "Send the parts with no sentence again",
  stop: "Stop",
  // The reason why the two download buttons are off.
  noFile: "You can download the document when the summary ends, or after you stop it.",
  working: "The answers that came are below. More can come.",
  slow: "One part can take several minutes. If its call fails, Assist sends the part one more time.",
  stopped: "You stopped the summary. The answers that came are below.",
  gaps: "Assist did not read each part of the scheme in full, so the summary can miss something.",
  drops: "A new read drops the summary.",
  missing: "What the summary does not have",
  edit: "Edit",
  done: "Done",
  undo: "Use the sentence of the model",
  text: "Text of the sentence",
  hint: "Assist looks only for words on which a rule refers or declines. Nothing else checks your text. An empty text removes the sentence.",
  warning: "Warning:",
  left: "You left this sentence out:",
  removed: "You removed this sentence:",
  all: showAllText,
  size: (items: number, units: number) => `Assist sends ${plural(items, "item", "items")} in ${partsText(units)}, with one call for each part.`,
  progress: (answered: number, units: number) => `Assist has the answer for ${answered} of ${partsText(units)}`,
} as const;

const FAILURE_TEXT: Readonly<Record<UnitFailureKind, string>> = {
  unavailable: "The model was not available, or it took too long.",
  "rate-limited": "The model had too many calls.",
  "bad-reply": "Assist could not read the reply of the model.",
  "too-large": "The part is too large for one call.",
  "session-ended": "Your session ended.",
  forbidden: "You are not allowed to use the model in Assist.",
  failed: "The call failed.",
};

// What shows at first. A sentence can name hundreds of items, and a group can have 2,000 rules.
export const LINKS_AT_ONCE = 10;
export const LINES_AT_ONCE = 50;

type OnGo = (item: SummaryItem) => void;

const ItemLink = ({ item, onGo }: { item: SummaryItem; onGo: OnGo }) => (
  <button type="button" className="spec__link" onClick={() => onGo(item)}>
    {summaryItemWords(item)}
  </button>
);

function ItemLinks({ items, onGo, hasDetails = true, titles }: { items: readonly SummaryItem[]; onGo: OnGo; hasDetails?: boolean; titles?: Titles }) {
  const { isAll, showAll, newAt } = useShowAll(LINKS_AT_ONCE);
  const shown = isAll ? items : items.slice(0, LINKS_AT_ONCE);
  return (
    <>
      {shown.map((item, index) => (
        <span key={item.id} {...newAt(index)}>
          {index > 0 && ", "}
          <ItemLink item={item} onGo={onGo} />
          {hasDetails && summaryItemDetails(item, titles)}
        </span>
      ))}
      {shown.length < items.length && (
        <>
          {" "}
          <ShowAll count={items.length} onPress={showAll} />
        </>
      )}
    </>
  );
}

// Items with one line each: the rules of a group, or the endorsements with an exclusion.
function ItemLines({ items, details, onGo }: { items: readonly SummaryItem[]; details: (item: SummaryItem) => string; onGo: OnGo }) {
  const { isAll, showAll, newAt } = useShowAll(LINES_AT_ONCE);
  const shown = isAll ? items : items.slice(0, LINES_AT_ONCE);
  return (
    <>
      <ul>
        {shown.map((item, index) => (
          <li key={item.id} {...newAt(index)}>
            <ItemLink item={item} onGo={onGo} />
            {details(item)}
          </li>
        ))}
      </ul>
      {shown.length < items.length && <ShowAll count={items.length} onPress={showAll} />}
    </>
  );
}

// Each change of the text counts at once, so a download never misses one.
// What the version for one insurer knows of a sentence: the decision on its warnings, and if a decision takes it out of the document.
type SentenceReview = { choice?: ReactNode; isDecided: boolean; isLeft: boolean };
function Sentence({ sentence, number, titles, review, onEdit, onGo }: { sentence: SummarySentence; number: number; titles?: Titles; review?: SentenceReview; onEdit: SummaryState["edit"]; onGo: OnGo }) {
  const { key, text, original, items, isEdited, warnings } = sentence;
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
  const word = isOpen ? SUMMARY_TEXT.done : SUMMARY_TEXT.edit;
  return (
    <li>
      {isOpen ? (
        <>
          <label htmlFor={id}>{SUMMARY_TEXT.text}</label>
          <textarea ref={field} id={id} className="spec__edit" rows={3} value={text} aria-describedby={`${id}-hint`} onChange={(event) => onEdit(key, event.target.value)} />
          <p id={`${id}-hint`} className="compare__note">{SUMMARY_TEXT.hint}</p>
        </>
      ) : text.trim() === "" ? (
        <p>
          {SUMMARY_TEXT.removed} <del>{original}</del>
        </p>
      ) : review?.isLeft ? (
        <p className="spec__left">
          <strong>{SUMMARY_TEXT.left}</strong> <del>{text}</del>
        </p>
      ) : (
        <p>{text}</p>
      )}
      {warnings.map((warning) => (
        <p key={warning.decision} className={review?.isDecided ? "spec__left" : "spec__warning"}>
          <strong>{SUMMARY_TEXT.warning}</strong> <ItemLinks items={warning.rules} onGo={onGo} hasDetails={false} />
          {warningText(warning)}
        </p>
      ))}
      {review?.choice}
      <p className="spec__rests">
        {markText({ isEdited })}
        <ItemLinks items={items} onGo={onGo} titles={titles} />
      </p>
      <div className="export-row">
        <button ref={button} type="button" className="small-button" aria-label={`${word}: sentence ${number}`} onClick={() => setIsOpen(!isOpen)}>
          {word}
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

function Group({ group, onGo }: { group: SummaryGroup; onGo: OnGo }) {
  const bodyId = useId();
  const [isOpen, setIsOpen] = useState(false);
  return (
    <div>
      <h4>
        <button type="button" className="spec__toggle" aria-expanded={isOpen} aria-controls={isOpen ? bodyId : undefined} onClick={() => setIsOpen(!isOpen)}>
          <Chevron open={isOpen} />
          {groupTitle(group)}
        </button>
      </h4>
      {isOpen && (
        <div id={bodyId}>
          <ItemLines items={group.rules} details={ruleDetails} onGo={onGo} />
        </div>
      )}
    </div>
  );
}

// allRules is false when Assist did not read the rules in full. insurer is there for the document of one insurer.
// blocked says why no call can start now. mark stands beside the title.
type SummaryPartProps = { state: SummaryState; insurer?: string; blocked?: string; hasGaps: boolean; allRules: boolean; titles?: Titles; mark?: ReactNode; reviewOf?: (sentence: SummarySentence) => SentenceReview; onGo: OnGo };
export function SummaryPart({ state, hasGaps, allRules, insurer, blocked, titles, mark, reviewOf, onGo }: SummaryPartProps) {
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
  const answered = run?.units.filter(({ answer }) => answer !== null).length ?? 0;
  const failed = run?.units.filter((one) => one.failure !== null) ?? [];
  const isOpen = answered < units.length;
  const isSilent = summary?.units.some((one) => one.state === "no-sentence") ?? false;
  // The rules of a part that still waits are not lost, so "Other rules" shows after the run.
  const groups = summary?.groups.filter(({ subject }) => !isWorking || subject !== OTHER_SUBJECT) ?? [];
  const unnamed = summary === undefined ? [] : unnamedEndorsements(summary);
  let number = 0;
  return (
    <section className="export-card" aria-label={SUMMARY_TEXT.title}>
      <h2 className="export-card__title">
        {SUMMARY_TEXT.title} {mark}
      </h2>
      {run === null && <p>{SUMMARY_TEXT.lead}</p>}
      {(isOpen || isSilent) && (
        <p>
          <strong>{insurer === undefined ? SUMMARY_TEXT.sends : SUMMARY_TEXT.sendsFor(insurer)}</strong> {SUMMARY_TEXT.author}
        </p>
      )}
      {(run === null || isWorking) && <p className="compare__note">{[SUMMARY_TEXT.size(input.items.length, units.length), ...inputTexts(input, insurer !== undefined)].join(" ")}</p>}
      {hasGaps && <p className="compare__note">{SUMMARY_TEXT.gaps}</p>}
      <div className="export-row">
        {(isOpen || isWorking) && (
          <button type="button" className="small-button" disabled={blocked !== undefined && !isWorking} aria-disabled={isWorking} onClick={() => !isWorking && write()}>
            {run === null || isWorking ? SUMMARY_TEXT.start : SUMMARY_TEXT.again}
          </button>
        )}
        {isSilent && !isWorking && (
          <button type="button" className="small-button" disabled={blocked !== undefined} onClick={() => write("no-sentence")}>
            {SUMMARY_TEXT.silent}
          </button>
        )}
        {isWorking && (
          <button type="button" className="small-button" onClick={stop}>
            {SUMMARY_TEXT.stop}
          </button>
        )}
      </div>
      {blocked !== undefined && (isOpen || isSilent) && <p className="compare__note">{blocked}</p>}
      {isWorking && (
        <>
          <WorkingLine text={(atWork) => `${SUMMARY_TEXT.progress(run.units.filter((one) => one.state === "answered").length, units.length)}${atWork}`} progress={progress} stop="keeps" startedAt={run.startedAt} />
          <p className="compare__note">
            {SUMMARY_TEXT.slow} {answered > 0 && SUMMARY_TEXT.working}
          </p>
        </>
      )}
      {summary !== undefined && run !== null && (!isWorking || answered > 0) && (
        <>
          <p className="spec__layer">
            <span className="spec__mark">{LAYER_TEXT.summary.name}</span> {LAYER_TEXT.summary.what}
          </p>
          {!isWorking && (
            <>
              <p ref={status} tabIndex={-1} role="status" className="compare__status">
                {run.status === "stopped" && `${SUMMARY_TEXT.stopped} `}
                The model answered for {answered} of {partsText(units.length)}. {SUMMARY_TEXT.drops}
              </p>
              <h3>{SUMMARY_TEXT.missing}</h3>
              <ul>
                {coverageTexts(summary, allRules, insurer !== undefined).map((text) => (
                  <li key={text}>{text}</li>
                ))}
                {failed.map(({ unit, failure }) => (
                  <li key={unit.number}>
                    The call for {unitWords(unit)} failed. {FAILURE_TEXT[failure!]}
                  </li>
                ))}
              </ul>
            </>
          )}
          {SUMMARY_PARTS.map((part) => {
            const own = summary.sentences.filter((sentence) => sentence.part === part);
            return (
              <div key={part}>
                <h3>{PART_TITLE[part]}</h3>
                {own.length > 0 ? (
                  <ul className="spec__sentences">
                    {own.map((sentence) => (
                      <Sentence key={sentence.key} sentence={sentence} number={(number += 1)} titles={titles} review={reviewOf?.(sentence)} onEdit={edit} onGo={onGo} />
                    ))}
                  </ul>
                ) : (
                  !isWorking && <p>{NO_SENTENCE}</p>
                )}
                {part === "covers" && (
                  <>
                    <p>{exclusionsText(summary, insurer !== undefined)}</p>
                    {summary.exclusions.length > 0 && <ItemLines items={summary.exclusions} details={endorsementDetails} onGo={onGo} />}
                    {!isWorking && unnamed.length > 0 && (
                      <>
                        <p>{UNNAMED_LEAD}</p>
                        <ItemLines items={unnamed} details={endorsementDetails} onGo={onGo} />
                      </>
                    )}
                  </>
                )}
              </div>
            );
          })}
          {DECISIONS.map((decision) => {
            const own = groups.filter((group) => group.decision === decision);
            const { title } = DECISION_TEXT[decision];
            const none = noGroupText(decision, insurer !== undefined);
            if (own.length === 0 && (isWorking || none === undefined)) return null;
            return (
              <div key={decision}>
                <h3>{title}</h3>
                <p className="compare__note">{own.length === 0 ? none : GROUPS_LEAD}</p>
                {own.map((group) => (
                  <Group key={group.key} group={group} onGo={onGo} />
                ))}
              </div>
            );
          })}
        </>
      )}
    </section>
  );
}
