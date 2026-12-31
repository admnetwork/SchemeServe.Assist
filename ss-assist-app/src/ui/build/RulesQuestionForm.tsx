import { useId, useState } from "react";
import { WRITTEN_TYPES, type NotWritten, type WrittenQuestion } from "../../domain/build/spec-suggest";
import { GROUP_TEXT, QUESTION_TEXT } from "./rules-groups-text";
import type { Row } from "./rules-review-list";
import { typeWords } from "./SpecCorrection";

// The form for a question that the person writes for the rules that need a fact (slice 18). A model can miss such a question, and a decline
// must not go out only because of that. The question goes in the build as an accepted suggestion, and Assist reads the texts again.

// Where a question can go: a page, or each row of a table.
export type QuestionPlace = { value: string; text: string; page: string | null; table: string | null };
// Asks the question for the rules. onEnd gets why the build cannot have it, or null. It does not run when the person uses a question of the build.
export type WriteQuestion = (rows: readonly Row[], question: WrittenQuestion, onEnd: (failed: NotWritten | null) => void) => void;

// The words that the person typed. The review holds them (useRulesReview.ts), so a closed form, a search, or a filter does not lose them.
export type QuestionDraft = { text: string; type: string; answers: string; place: string; selected: readonly string[] };
const NO_DRAFT: QuestionDraft = { text: "", type: "DropDown", answers: "", place: "", selected: [] };
// A place or a rule that the person selected has no typed words.
export const hasWords = ({ text, answers }: QuestionDraft): boolean => `${text}${answers}`.trim() !== "";

// Says at a closed form that it has words.
export function QuestionDraftNote({ draft }: { draft: QuestionDraft | undefined }) {
  return draft !== undefined && hasWords(draft) ? <p className="compare__note">{QUESTION_TEXT.notAdded}</p> : null;
}

// rows: the rules that can need the question. With one rule there is nothing to select.
type Props = { rows: readonly Row[]; labels?: ReadonlyMap<string, string>; name: string; places: readonly QuestionPlace[]; canAsk: boolean; draft: QuestionDraft | undefined; onDraft: (next: QuestionDraft | undefined) => void; onWrite: WriteQuestion };

export function QuestionForm({ rows, labels, name, places, canAsk, draft = NO_DRAFT, onDraft, onWrite }: Props) {
  const id = useId();
  const [problem, setProblem] = useState<string>();
  const { text, type, answers, place, selected } = draft;
  const own = rows.length === 1 ? rows : rows.filter((row) => selected.includes(row.id));
  const where = places.find(({ value }) => value === place);
  const isReady = canAsk && own.length > 0 && text.trim() !== "" && where !== undefined;
  const texts = new Set(own.flatMap(({ unitIds }) => unitIds)).size;
  const send = texts === 0 ? QUESTION_TEXT.send : GROUP_TEXT.choices["add-question"]("missing-question", texts, rows.length);
  const change = (next: Partial<QuestionDraft>) => {
    setProblem(undefined);
    onDraft({ ...draft, ...next });
  };
  return (
    <form
      className="rule-group__form"
      aria-label={QUESTION_TEXT.form(name)}
      onSubmit={(event) => {
        event.preventDefault();
        if (!isReady) return;
        onWrite(own, { question: text, controlType: type, options: type === "DropDown" ? answers.split("\n") : [], table: where.table, page: where.page }, (failed) => {
          if (failed === null) onDraft(undefined);
          else setProblem(QUESTION_TEXT.problem(failed, text.trim()));
        });
      }}
    >
      <p className="compare__note">{QUESTION_TEXT.note}</p>
      {rows.length > 1 && (
        <fieldset className="rule-group__choices">
          <legend>{QUESTION_TEXT.legend}</legend>
          {rows.map((row) => (
            <label key={row.id} className="rule-group__choice">
              <input type="checkbox" checked={selected.includes(row.id)} onChange={({ target: { checked } }) => change({ selected: checked ? [...selected, row.id] : selected.filter((one) => one !== row.id) })} />
              <span>{labels?.get(row.id) ?? ""}</span>
            </label>
          ))}
        </fieldset>
      )}
      <label htmlFor={`${id}-text`}>{QUESTION_TEXT.text}</label>
      <input id={`${id}-text`} className="input" value={text} aria-describedby={problem === undefined ? undefined : `${id}-problem`} onChange={({ target }) => change({ text: target.value })} />
      <label htmlFor={`${id}-type`}>{QUESTION_TEXT.type}</label>
      <select id={`${id}-type`} className="mapping-row__picker" value={type} onChange={({ target }) => change({ type: target.value })}>
        {WRITTEN_TYPES.map((one) => (
          <option key={one} value={one}>
            {typeWords(one)}
          </option>
        ))}
      </select>
      {type === "DropDown" && (
        <>
          <label htmlFor={`${id}-answers`}>{QUESTION_TEXT.answers}</label>
          <textarea id={`${id}-answers`} className="input" rows={4} value={answers} onChange={({ target }) => change({ answers: target.value })} />
        </>
      )}
      <label htmlFor={`${id}-place`}>{QUESTION_TEXT.place}</label>
      <select id={`${id}-place`} className="mapping-row__picker" value={place} onChange={({ target }) => change({ place: target.value })}>
        <option value="" disabled>
          {QUESTION_TEXT.choosePlace}
        </option>
        {places.map(({ value, text: words }) => (
          <option key={value} value={value}>
            {words}
          </option>
        ))}
      </select>
      {problem !== undefined && (
        <p id={`${id}-problem`} role="alert" className="error">
          {problem}
        </p>
      )}
      <div className="export-row">
        <button type="submit" className="small-button" disabled={!isReady} aria-label={`${send}: ${name}`}>
          {send}
        </button>
      </div>
    </form>
  );
}
