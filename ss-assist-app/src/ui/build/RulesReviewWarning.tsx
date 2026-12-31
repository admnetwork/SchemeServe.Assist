import type { WarningAnswer } from "../../domain/build/rules/warning-questions";
import type { ItemContext } from "./RulesReviewItem";
import type { Row } from "./rules-review-list";

// The question that Assist makes from a warning (slice 18 Task 13): its place, its kind of answer, and the reason when it has no place.

export const WARNING_TEXT = {
  onPage: (title: string) => `The broker sees the text of the warning as a question on the page "${title}", and must answer it.`,
  inTable: (table: string) => `The broker sees the text of the warning as a question in the rows of "${table}", and must answer it.`,
  notWith: (texts: readonly string[]) => `The other warning: ${texts.map((text) => `"${text}"`).join(", ")}.`,
  kind: "Kind of answer",
  kinds: { details: "A text box", confirm: "A tick" } satisfies Record<WarningAnswer, string>,
  noTick: "This table cannot have a tick, so the question gets a text box.",
  changed: (label: string, answer: WarningAnswer) => `The answer of ${label} is now: ${WARNING_TEXT.kinds[answer]}.`,
} as const;

export function WarningQuestionLine({ row, label, context: { run, setAnswer, names, pages } }: { row: Row; label: string; context: ItemContext }) {
  const { warning, can, state } = row;
  if (warning === undefined) return null;
  if (warning.reason !== null) return <p className="compare__note">{warning.reason}</p>;
  if (state === "left-out") return null;
  const places = [...new Set(warning.added.map(({ table, page }) => (table === null ? WARNING_TEXT.onPage(pages.get(page ?? "") ?? "") : WARNING_TEXT.inTable(names.get(table) ?? table))))];
  return (
    <>
      {places.map((text) => (
        <p key={text} className="compare__note">
          {text}
        </p>
      ))}
      {warning.notWith !== undefined && warning.notWith.length > 0 && <p className="compare__note">{WARNING_TEXT.notWith(warning.notWith)}</p>}
      {can.answer && (
        <label>
          {`${WARNING_TEXT.kind} `}
          <select
            aria-label={`${WARNING_TEXT.kind}: ${label}`}
            value={warning.answer}
            onChange={({ target }) => {
              const answer = target.value as WarningAnswer;
              run(row, WARNING_TEXT.changed(label, answer), () => setAnswer(row.id, answer));
            }}
          >
            {(["details", "confirm"] as const).map((answer) => (
              <option key={answer} value={answer}>
                {WARNING_TEXT.kinds[answer]}
              </option>
            ))}
          </select>
        </label>
      )}
      {warning.answer === "confirm" && warning.added.some(({ controlType }) => controlType !== "CheckBox") && <p className="compare__note">{WARNING_TEXT.noTick}</p>}
    </>
  );
}
