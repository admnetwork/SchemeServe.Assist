import type { Step, StepResult, StepState } from "../domain/proposal";
import { useId, useLayoutEffect, useRef, useState } from "react";
import type { PlainChange, PlainItem, PlainRow } from "../jobs/scheme/plain-change";
import { PLANNED_STATE_LABEL, PLANNED_TEXT, plannedGroups, type PlannedChange, type PlannedChanges } from "../jobs/scheme/planned-changes";

// The parts of a scheme-edit proposal in plain words, as design A02, A04, A09, A10, and B02 show them.
// Proposal.tsx places them. Each text comes from the record or from code, never from model text, except the reason
// that AssistSays shows under its label.

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

// The summary tiles of part 3, as in A04: the pages and the questions that the change touches, and the business
// changes in total. Save and Publish are steps, not changes. The space between the number and the label keeps the text whole for assistive technology.
export function ChangeTiles({ pages, questions, changes }: { pages: number; questions: number; changes: number }) {
  const tiles = [
    { n: pages, label: pages === 1 ? "page" : "pages" },
    { n: questions, label: questions === 1 ? "question" : "questions" },
    { n: changes, label: changes === 1 ? "change in total" : "changes in total" },
  ];
  return (
    <ul className="change-tiles" aria-label="Summary">
      {tiles.map((tile) => (
        <li key={tile.label} className="change-tile">
          <span className="change-tile__n">{tile.n}</span> <span className="change-tile__label">{tile.label}</span>
        </li>
      ))}
    </ul>
  );
}

// "2 steps, applied in this order." A02 says "changes". The build says "steps" for Save and Publish, and "changes"
// for the business changes in the tiles and the cards.
export function stepOrderText(count: number): string {
  return `${plural(count, "step")}, applied in this order.`;
}

// One side of the Before | After grid, as the B02 "Change row" shows it: a label, then a box of "Label: value" lines.
// The values are record values in plain form, so the box keeps their white space.
function GridSide({ side, rows }: { side: "Before" | "After"; rows: readonly PlainRow[] }) {
  return <GridBox side={side} lines={rows.map((row) => ({ label: row.label, value: side === "Before" ? row.before : row.after }))} />;
}

const NOT_THERE_YET = "Does not exist yet";

function GridBox({ side, lines }: { side: "Before" | "After"; lines: readonly { label?: string; value: string }[] }) {
  return (
    <div className="change-grid__side">
      <span className="change-grid__title" aria-hidden="true">
        {side}
      </span>
      <div className="change-grid__box" role="group" aria-label={side}>
        {lines.map(({ label, value }, index) => (
          <div key={index} className="change-grid__line">
            {label !== undefined && (
              <>
                <span className="change-grid__label">{label}:</span>{" "}
              </>
            )}
            <span className="change-grid__value">{value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// One business change as a card: the action and the subject, the lead sentence where it helps, the Before | After
// grid of a change to fields or of a new question, and the other lines. A change card needs no lead: its head and its grid say it all.
function ChangeCard({ item }: { item: PlainItem }) {
  const notes = item.rows.filter((row) => row.note !== undefined);
  return (
    <li className={`change-card change-card--${item.kind}`} aria-label={`${item.action}: ${item.subject}`}>
      <div className="change-card__head">
        <span className="change-card__action">{item.action}</span> <span className="change-card__subject">{item.subject}</span>
      </div>
      {item.fields !== undefined && (
        <div className="change-grid">
          <GridBox side="Before" lines={[{ value: NOT_THERE_YET }]} />
          <GridBox side="After" lines={item.fields} />
        </div>
      )}
      {item.fields === undefined && (item.kind !== "change" || item.rows.length === 0) && <p className="plain-change__text">{item.text}</p>}
      {item.rows.length > 0 && (
        <div className="change-grid">
          <GridSide side="Before" rows={item.rows} />
          <GridSide side="After" rows={item.rows} />
        </div>
      )}
      {notes.map((row, index) => (
        <p key={index} className="change-grid__note">
          {row.label}: {row.note}
          {row.hint !== undefined && ` ${row.hint}`}
        </p>
      ))}
      {item.details.length > 0 && (
        <ul className="plain-change__details">
          {item.details.map((line, index) => (
            <li key={index} className="plain-change__detail">
              {line}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

// The changes of step 1, grouped by page, one card for each business change.
export function PlainChangeList({ change }: { change: PlainChange }) {
  return (
    <ul className="plain-change" aria-label="Changes in plain words">
      {change.groups.map((group, groupIndex) => (
        <li key={groupIndex} className="plain-change__group">
          <h3 className="plain-change__page">{group.page}</h3>
          <ul className="plain-change__items">
            {group.items.map((item, index) => (
              <ChangeCard key={index} item={item} />
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}

// What Publish does, in plain words. The count comes from the risk groups of the new set, in the step record.
// Publish deletes each risk group, except Main, that the set does not hold (QSA/DAL/QuestionSetsData.cs:525-532).
export function publishText(step: Step): string {
  const first = `Publish puts the saved set in use for new quotes on ${step.destination.environment}.`;
  const groups = step.after?.riskGroups;
  if (!Array.isArray(groups)) return `${first} Assist did not read the risk groups of the saved set.`;
  if (groups.length === 0) return `${first} Assist read no risk groups for the saved set.`;
  return `${first} The published set gets the ${plural(groups.length, "risk group")} of the saved set, and loses each other risk group except Main.`;
}

// The second sentence of the Publish step in the Confirm box: when Publish runs, and how to save only. A change that requires
// Publish gets the first part only.
export const PUBLISH_AFTER_SAVE = "Assist publishes only after the save passes its read-back.";
export const PUBLISH_ORDER = `${PUBLISH_AFTER_SAVE} Leave out this step to save only.`;

// What step 1 does, in plain words, for the Confirm box, as A02 "Step 1 of 2: save" shows. A save does not change the
// published set, which new quotes use (QSA/DAL/QuestionSetsData.cs:123-131 writes only the saved file).
export function saveText(changes: number, environment: string): string {
  return `Saves ${plural(changes, "change")} to the saved question set on ${environment}. New quotes do not use the saved set until it is published.`;
}

// The plain label of each step state, for the result pill in a step card and for the result summary.
export const RESULT_LABEL: Readonly<Record<StepState, string>> = {
  done: "Done",
  failed: "Failed",
  held: "Held",
  "not run": "Not run",
  "outcome unknown": "Outcome unknown",
};

// The order of A09: what went well, then what needs a check.
const SUMMARY_ORDER: readonly StepState[] = ["done", "outcome unknown", "failed", "held", "not run"];

// The count of the steps in each state, as in A09.
export function ResultSummary({ results }: { results: readonly StepResult[] }) {
  const rows = SUMMARY_ORDER.map((state) => ({ state, count: results.filter((result) => result.state === state).length })).filter((row) => row.count > 0);
  return (
    <ul className="result-summary" aria-label="Result summary">
      {rows.map((row) => (
        <li key={row.state} className={`state-label state-label--${row.state.replace(" ", "-")}`}>
          {RESULT_LABEL[row.state]}: {plural(row.count, "step")}
        </li>
      ))}
    </ul>
  );
}

// Words of the model, labelled, as the B02 part "Assist's words" shows them. Text shows as plain text only.
// shortFor names the item of a long text. The text then shows its first three lines, with a button for all of it. The page
// always holds the whole text.
export function AssistSays({ text, shortFor }: { text: string; shortFor?: string }) {
  const line = useRef<HTMLParagraphElement>(null);
  const [isOpen, setOpen] = useState(false);
  const [isLong, setLong] = useState(false);
  const isShort = shortFor !== undefined && !isOpen;
  useLayoutEffect(() => {
    const element = line.current;
    // An open text has no hidden line, so it keeps the last answer.
    if (!isShort || element === null) return;
    const measure = () => setLong(element.scrollHeight > element.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [isShort, text]);
  const verb = isOpen ? "Close" : "Read";
  return (
    <div role="group" aria-label="Assist says" className="assist-says">
      <span className="assist-says__label" aria-hidden="true">
        Assist says
      </span>
      <p ref={line} className={`assist-says__text${isShort ? " assist-says__text--short" : ""}`}>
        {text}
      </p>
      {isLong && shortFor !== undefined && (
        <button type="button" className="small-button assist-says__more" aria-expanded={isOpen} aria-label={`${verb} the whole note of ${shortFor}`} onClick={() => setOpen(!isOpen)}>
          {`${verb} the whole note`}
        </button>
      )}
    </div>
  );
}

// One change of the list of planned changes: a row that opens to show its change cards. It has no control that writes.
function PlannedRow({ change, of }: { change: PlannedChange; of: number }) {
  const place = `Change ${change.n} of ${of}`;
  return (
    <li className={`planned-change planned-change--${change.state}`} aria-label={`${place}: ${change.summary}`}>
      <details className="planned-change__details">
        <summary className="planned-change__summary">
          <span className="planned-change__n">{place}</span> <span className="planned-change__text">{change.summary}</span>{" "}
          <span className={`state-label state-label--planned-${change.state}`}>{PLANNED_STATE_LABEL[change.state]}</span>
        </summary>
        {change.note !== undefined && <p className="plain-change__text">{change.note}</p>}
        {change.items.length > 0 ? (
          <ul className="plain-change__items">
            {change.items.map((item, index) => (
              <ChangeCard key={index} item={item} />
            ))}
          </ul>
        ) : (
          change.note === undefined && <p className="plain-change__text">{PLANNED_TEXT.noValues}</p>
        )}
      </details>
    </li>
  );
}

// The list of planned changes of a request with more than one change (slice 2a Task 6): every change, grouped by
// page, with its state. It is read-only. Confirm in the Confirm box writes only the current change. The list is behind one line
// (SE8 of slice 19), because the current change shows below in full.
export function PlannedChangesSection({ list }: { list: PlannedChanges }) {
  const headingId = useId();
  const groups = plannedGroups(list);
  const current = list.changes.find(({ state }) => state === "current")?.n;
  const notApplied = list.changes.filter(({ state }) => state === "cannot-apply").length;
  const anyPlanned = list.changes.some((change) => change.state === "planned");
  return (
    <section className="planned" aria-labelledby={headingId}>
      <details>
        <summary className="planned__line">
          <h3 id={headingId} className="planned__title">
            {PLANNED_TEXT.title}
          </h3>
          <span>{PLANNED_TEXT.line(current, list.of, notApplied)}</span>
        </summary>
        <div className="planned__body">
          <p className="proposal-part__text">{PLANNED_TEXT.intro(list.of)}</p>
          {anyPlanned && <p className="proposal-part__text">{PLANNED_TEXT.planNote}</p>}
          <ul className="planned__pages">
            {groups.map((group, index) => (
              <li key={index} className="planned__page">
                <h4 className="planned__page-name">{group.page}</h4>
                <ul className="planned__changes" aria-label={group.page}>
                  {group.changes.map((change) => (
                    <PlannedRow key={change.n} change={change} of={list.of} />
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </div>
      </details>
    </section>
  );
}
