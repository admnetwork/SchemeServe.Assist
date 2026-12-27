import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { LAYER_TEXT } from "../../domain/scheme-doc/document";
import { DECISIONS, SUMMARY_PARTS, type SummaryGroup, type SummaryItem, type SummarySentence } from "../../domain/scheme-doc/summary";
import { coverageTexts, DECISION_TEXT, groupMark, GROUPS_LEAD, groupTitle, inputTexts, markText, NO_SENTENCE, PART_TITLE, ruleDetails, summaryItemDetails, summaryItemWords, unitWords } from "../../domain/scheme-doc/summary-section";
import type { UnitFailureKind } from "../ingest/mapping-run";
import { WorkingLine } from "../parts/WorkingLine";
import { plural } from "../text";
import type { SummaryState } from "./useSummary";

// The summary in the panel of the specification (slice 13 Task 33). It says what goes to the model before the person starts the
// call. Each sentence shows with its items, and each item is a link to its place on the page. The words of the coverage are those
// of the document.

const partsText = (count: number) => plural(count, "part of the scheme", "parts of the scheme");

export const SUMMARY_TEXT = {
  title: "Summary",
  lead: "The model can write a summary: what the product covers, and who it is for. It also groups the rules that refer or decline by subject, and code writes these rules. The summary goes near the top of the document.",
  sends: "The facts and the notes of this scheme go to the model: its name, and the texts of its insurers, pages, questions, risk groups, rules, endorsements, and notes. No case data goes.",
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
  undo: "Use the text of the model",
  text: "Text of the sentence",
  subject: "Subject of the group",
  hint: "Nothing checks your text. An empty text removes the sentence.",
  subjectHint: "Nothing checks your text. An empty text gives the subject of the model back.",
  removed: "You removed this sentence:",
  all: (count: number) => `Show all ${count}`,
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
export const RULES_AT_ONCE = 50;

type OnGo = (item: SummaryItem) => void;

const ItemLink = ({ item, onGo }: { item: SummaryItem; onGo: OnGo }) => (
  <button type="button" className="spec__link" onClick={() => onGo(item)}>
    {summaryItemWords(item)}
  </button>
);

const ShowAll = ({ count, onPress }: { count: number; onPress: () => void }) => (
  <button type="button" className="spec__link" onClick={onPress}>
    {SUMMARY_TEXT.all(count)}
  </button>
);

function ItemLinks({ items, onGo }: { items: readonly SummaryItem[]; onGo: OnGo }) {
  const [isAll, setIsAll] = useState(false);
  const shown = isAll ? items : items.slice(0, LINKS_AT_ONCE);
  return (
    <>
      {shown.map((item, index) => (
        <span key={item.id}>
          {index > 0 && ", "}
          <ItemLink item={item} onGo={onGo} />
          {summaryItemDetails(item)}
        </span>
      ))}{" "}
      {shown.length < items.length && <ShowAll count={items.length} onPress={() => setIsAll(true)} />}
    </>
  );
}

// The field and the buttons for one text of the model. Each change counts at once, so a download never misses one. name tells the buttons
// apart, such as "sentence 1". children is the text while the field is closed.
type TextEditProps = { name: string; label: string; hint: string; text: string; isEdited: boolean; onChange: (text: string | undefined) => void; children?: ReactNode };
function TextEdit({ name, label, hint, text, isEdited, onChange, children }: TextEditProps) {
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
    <>
      {isOpen ? (
        <>
          <label htmlFor={id}>{label}</label>
          <textarea ref={field} id={id} className="spec__edit" rows={2} value={text} aria-describedby={`${id}-hint`} onChange={(event) => onChange(event.target.value)} />
          <p id={`${id}-hint`} className="compare__note">{hint}</p>
        </>
      ) : (
        children
      )}
      <div className="export-row">
        <button ref={button} type="button" className="small-button" aria-label={`${word}: ${name}`} onClick={() => setIsOpen(!isOpen)}>
          {word}
        </button>
        {isEdited && (
          <button type="button" className="small-button" aria-label={`${SUMMARY_TEXT.undo}: ${name}`} onClick={() => onChange(undefined)}>
            {SUMMARY_TEXT.undo}
          </button>
        )}
      </div>
    </>
  );
}

function Sentence({ sentence, number, onEdit, onGo }: { sentence: SummarySentence; number: number; onEdit: SummaryState["edit"]; onGo: OnGo }) {
  const { key, text, original, items, isEdited } = sentence;
  return (
    <li>
      <TextEdit name={`sentence ${number}`} label={SUMMARY_TEXT.text} hint={SUMMARY_TEXT.hint} text={text} isEdited={isEdited} onChange={(next) => onEdit(key, next)}>
        {text.trim() === "" ? (
          <p>
            {SUMMARY_TEXT.removed} <del>{original}</del>
          </p>
        ) : (
          <p>{text}</p>
        )}
      </TextEdit>
      <p className="spec__rests">
        {markText({ isEdited })}
        <ItemLinks items={items} onGo={onGo} />
      </p>
    </li>
  );
}

// draft is the text of the field. It can be empty, and the group then has the subject of the model.
function Group({ group, draft, onEdit, onGo }: { group: SummaryGroup; draft?: string; onEdit: SummaryState["edit"]; onGo: OnGo }) {
  const { key, original, rules, isEdited } = group;
  const bodyId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const [isAll, setIsAll] = useState(false);
  const shown = isAll ? rules : rules.slice(0, RULES_AT_ONCE);
  const mark = groupMark(group);
  return (
    <div>
      <h4>
        <button type="button" className="spec__toggle" aria-expanded={isOpen} aria-controls={isOpen ? bodyId : undefined} onClick={() => setIsOpen(!isOpen)}>
          {groupTitle(group)}
        </button>
      </h4>
      {mark !== undefined && <p className="compare__note">{mark}</p>}
      {isOpen && (
        <div id={bodyId}>
          {original !== null && <TextEdit name={`the subject “${original}”`} label={SUMMARY_TEXT.subject} hint={SUMMARY_TEXT.subjectHint} text={draft ?? original} isEdited={isEdited} onChange={(next) => onEdit(key, next)} />}
          <ul>
            {shown.map((item) => (
              <li key={item.id}>
                <ItemLink item={item} onGo={onGo} />
                {ruleDetails(item)}
              </li>
            ))}
          </ul>
          {shown.length < rules.length && <ShowAll count={rules.length} onPress={() => setIsAll(true)} />}
        </div>
      )}
    </div>
  );
}

// allRules is false when Assist did not read the rules in full.
export function SummaryPart({ state, hasGaps, allRules, onGo }: { state: SummaryState; hasGaps: boolean; allRules: boolean; onGo: OnGo }) {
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
  const groups = summary?.groups.filter(({ original }) => !isWorking || original !== null) ?? [];
  let number = 0;
  return (
    <section className="export-card" aria-label={SUMMARY_TEXT.title}>
      <h2 className="export-card__title">{SUMMARY_TEXT.title}</h2>
      {run === null && <p>{SUMMARY_TEXT.lead}</p>}
      {(isOpen || isSilent) && (
        <p>
          <strong>{SUMMARY_TEXT.sends}</strong> {SUMMARY_TEXT.author}
        </p>
      )}
      {(run === null || isWorking) && <p className="compare__note">{[SUMMARY_TEXT.size(input.items.length, units.length), ...inputTexts(input)].join(" ")}</p>}
      {hasGaps && <p className="compare__note">{SUMMARY_TEXT.gaps}</p>}
      <div className="export-row">
        {(isOpen || isWorking) && (
          <button type="button" className="small-button" aria-disabled={isWorking} onClick={() => !isWorking && write()}>
            {run === null || isWorking ? SUMMARY_TEXT.start : SUMMARY_TEXT.again}
          </button>
        )}
        {isSilent && !isWorking && (
          <button type="button" className="small-button" onClick={() => write("no-sentence")}>
            {SUMMARY_TEXT.silent}
          </button>
        )}
        {isWorking && (
          <button type="button" className="small-button" onClick={stop}>
            {SUMMARY_TEXT.stop}
          </button>
        )}
      </div>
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
                {coverageTexts(summary, allRules).map((text) => (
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
                      <Sentence key={sentence.key} sentence={sentence} number={(number += 1)} onEdit={edit} onGo={onGo} />
                    ))}
                  </ul>
                ) : (
                  !isWorking && <p>{NO_SENTENCE}</p>
                )}
              </div>
            );
          })}
          {DECISIONS.map((decision) => {
            const own = groups.filter((group) => group.decision === decision);
            const { title, none } = DECISION_TEXT[decision];
            if (own.length === 0 && (isWorking || none === undefined)) return null;
            return (
              <div key={decision}>
                <h3>{title}</h3>
                <p className="compare__note">{own.length === 0 ? none : GROUPS_LEAD}</p>
                {own.map((group) => (
                  <Group key={group.key} group={group} draft={run.edits.get(group.key)} onEdit={edit} onGo={onGo} />
                ))}
              </div>
            );
          })}
        </>
      )}
    </section>
  );
}
