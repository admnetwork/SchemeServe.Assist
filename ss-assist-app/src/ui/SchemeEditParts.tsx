import type { Step, StepResult, StepState } from "../domain/proposal";
import type { PlainChange } from "./plain-change";

// The parts of a scheme-edit proposal in plain words, as design A02, A04, A09, A10, and B02 show them.
// Proposal.tsx places them. Each text comes from the record or from code, never from model text, except the reason
// that AssistSays shows under its label.

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

// The summary tiles of part 3, as in A04: the pages and the questions that the change touches, and the changes in
// total. The space between the number and the label keeps the text whole for assistive technology.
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

// "2 changes, applied in this order." as in A02.
export function changeOrderText(count: number): string {
  return `${plural(count, "change")}, applied in this order.`;
}

// The changes of step 1, grouped by page. Each change has its text and the lines under it.
export function PlainChangeList({ change }: { change: PlainChange }) {
  return (
    <ul className="plain-change" aria-label="Changes in plain words">
      {change.groups.map((group, groupIndex) => (
        <li key={groupIndex} className="plain-change__group">
          <h3 className="plain-change__page">{group.page}</h3>
          <ul className="plain-change__items">
            {group.items.map((item, index) => (
              <li key={index} className="plain-change__item">
                <p className="plain-change__text">{item.text}</p>
                {item.details.length > 0 && (
                  <ul className="plain-change__details">
                    {item.details.map((line, lineIndex) => (
                      <li key={lineIndex} className="plain-change__detail">
                        {line}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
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
          {RESULT_LABEL[row.state]}: {plural(row.count, "change")}
        </li>
      ))}
    </ul>
  );
}

// Words of the model, labelled, as the B02 part "Assist's words" shows them. Text shows as plain text only.
export function AssistSays({ text }: { text: string }) {
  return (
    <div role="group" aria-label="Assist says" className="assist-says">
      <span className="assist-says__label" aria-hidden="true">
        Assist says
      </span>
      <p className="assist-says__text">{text}</p>
    </div>
  );
}
