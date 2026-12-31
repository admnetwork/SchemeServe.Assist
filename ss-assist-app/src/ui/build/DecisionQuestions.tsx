import { useId } from "react";
import { decisionQuestionsText, EACH_TEXT, EMPTY_TEXT, TOTAL_TEXT, type DecisionQuestion, type DecisionUse, type DecisionGroup, type EmptyEffect, type GroupQuestion, type SettingChoice } from "../../domain/build/rules/decision-questions";

// The suggested questions that a decline, a referral, or a price uses, and the questions of the specification that the price of a cover needs
// (slice 18), each with a switch. The questions that Assist does not force have a choice each, and an open one blocks the import.
// decision-questions.ts has the rule.

const WORDS: Readonly<Record<DecisionUse, string>> = { decline: "a decline", refer: "a referral", price: "a price" };
const usesText = (uses: readonly DecisionUse[]) => uses.map((use) => WORDS[use]).join(" and ") + (uses.length === 1 ? " uses it" : " use it");
const effect = (empty: readonly EmptyEffect[]) => empty.map((one) => ` ${EMPTY_TEXT[one]}`).join("");
const NO_USE = "No decline, referral, or price needs it now.";

type Reason = Pick<DecisionQuestion, "uses" | "empty" | "why" | "readBy" | "isWithCover" | "mustAnswer" | "totals" | "isCoverChoice">;
const namesOf = (texts: readonly string[]) => texts.map((one) => `"${one.replace(/\.$/, "")}"`).join(", ");
const whyText = ({ why, readBy = [], isCoverChoice }: Pick<Reason, "why" | "readBy" | "isCoverChoice">) =>
  isCoverChoice ? "because an answer shows that the client wants the cover" : ({
    chosen: "because you chose it",
    specification: "because the specification says so",
    everyone: "because a client without the cover sees it too",
    condition: "because its condition is not the one of the cover",
    rule: `because this also reads it when the client does not take the cover: ${namesOf(readBy)}`,
  })[why ?? "chosen"];
export const DECISION_QUESTIONS_TEXT = {
  title: "Questions that a decline, a referral, or a price uses",
  isRequired: (text: string) => `Required: ${text}`,
  required: ({ uses, isWithCover, mustAnswer, totals }: Reason) => (uses.length === 0 ? `Required, because you chose it. ${NO_USE}` : `Required, because ${usesText(uses)}.${isWithCover ? " Only a client who takes the cover sees it." : ""}${mustAnswer === undefined ? "" : ` ${EACH_TEXT[mustAnswer]}`}${totals === undefined ? "" : ` ${TOTAL_TEXT} ${namesOf(totals)}.`}`),
  optional: ({ uses, empty, why, readBy, isCoverChoice }: Reason) => (uses.length === 0 ? `Optional, because you chose it. ${NO_USE}` : `Optional, ${whyText({ why, readBy, isCoverChoice })}, but ${usesText(uses)}.${effect(empty)}`),
  table: ({ uses, empty }: Reason) => `Optional, but ${usesText(uses)}.${effect(empty)} Assist cannot make it required, because SchemeServe then refuses each quote whose table has no row.`,
  "can-be-empty": ({ uses, empty, readBy }: Reason) => `Optional, but ${usesText(uses)}.${effect(empty)} Assist cannot make it required, because the table needs no item now, and SchemeServe then refuses each quote with no item.${readBy === undefined ? "" : ` This also reads it when the client does not take the cover: ${namesOf(readBy)}.`}`,
  group: "Questions that not each client must answer",
  groupNote: (toMake: number) => `Choose for each question.${toMake === 0 ? "" : ` ${toMake === 1 ? "1 question has" : `${toMake} questions have`} no choice, and this blocks the import.`}`,
  onlyFor: (words: string) => (words === "" ? "The specification asks it only of some clients, and Assist cannot build that condition." : `The specification asks it only of some clients: "${words}"`),
  isOptional: "The specification says that it is optional.",
  "when-it-matters": (when: string) => `Ask it only when it matters: ${when}`,
  assumed: "The question is in the section of that cover. For a client without the cover, no rule that reads the question then starts.",
  cannotRequire: { table: "\"Required\" is not possible, because SchemeServe then refuses each quote whose table has no row.", "can-be-empty": "\"Required\" is not possible, because the list needs no item now, and SchemeServe then refuses each quote with no item." },
  isSign: "Each answer shows another question, so an answer can mean that the client wants a cover. There is no answer for \"not wanted\".",
  setRequired: "Required",
  setOptional: "Optional",
} as const;

// lost: the names of the questions of a choice that the build does not have now.
type Props = { lines: readonly DecisionQuestion[]; group?: DecisionGroup; lost?: readonly string[]; onChoose: (id: string, choice: SettingChoice) => void };

export function DecisionQuestions({ lines, group, lost = [], onChoose }: Props) {
  const title = useId();
  if (lines.length + lost.length === 0 && group === undefined) return null;
  return (
    <section aria-labelledby={title}>
      <h4 id={title}>{DECISION_QUESTIONS_TEXT.title}</h4>
      {lost.length > 0 && <p className="compare__note">{decisionQuestionsText.lost(lost)}</p>}
      <ul className="build-limits">
        {lines.map(({ id, text, uses, empty, state, why, readBy, isWithCover, mustAnswer, totals, isCoverChoice, optionalFor = "optional" }) => (
          <li key={id}>
            {state === "required" || state === "optional" ? (
              <label className="document-part__check">
                <input type="checkbox" checked={state === "required"} onChange={({ target }) => onChoose(id, target.checked ? "required" : optionalFor)} />
                <span>{DECISION_QUESTIONS_TEXT.isRequired(text)}</span>
              </label>
            ) : (
              <span>{text}</span>
            )}
            <p className="compare__note">{DECISION_QUESTIONS_TEXT[state]({ uses, empty, why, readBy, isWithCover, mustAnswer, totals, isCoverChoice })}</p>
          </li>
        ))}
      </ul>
      {group !== undefined && (
        <>
          <h5 className="export-card__label">{DECISION_QUESTIONS_TEXT.group}</h5>
          <p className="compare__note">{DECISION_QUESTIONS_TEXT.groupNote(group.toMake)}</p>
          {group.questions.map((one) => <GroupChoice key={one.id} question={one} onChoose={onChoose} />)}
        </>
      )}
    </section>
  );
}

function GroupChoice({ question: { id, text, table, choice, when, isAssumed, why, onlyFor, blank, cannotRequire, isCoverChoice, optionalFor = "optional" }, onChoose }: { question: GroupQuestion; onChoose: Props["onChoose"] }) {
  const name = useId();
  const options: { to: NonNullable<GroupQuestion["choice"]>; label: string }[] = [
    ...(when === undefined ? [] : [{ to: "when-it-matters" as const, label: DECISION_QUESTIONS_TEXT["when-it-matters"](when) }]),
    ...(cannotRequire === undefined ? [{ to: "required" as const, label: DECISION_QUESTIONS_TEXT.setRequired }] : []),
    { to: "optional", label: DECISION_QUESTIONS_TEXT.setOptional },
  ];
  return (
    <fieldset className="rating-switch">
      <legend className="export-card__label">{table === null ? text : `${text} (${table})`}</legend>
      {onlyFor !== undefined && <p className="compare__note">{DECISION_QUESTIONS_TEXT.onlyFor(onlyFor)}</p>}
      {why === "specification" && <p className="compare__note">{DECISION_QUESTIONS_TEXT.isOptional}</p>}
      {isCoverChoice && <p className="compare__note">{DECISION_QUESTIONS_TEXT.isSign}</p>}
      <p className="compare__note">{blank.join(" ")}</p>
      {isAssumed && <p className="compare__note">{DECISION_QUESTIONS_TEXT.assumed}</p>}
      {cannotRequire !== undefined && <p className="compare__note">{DECISION_QUESTIONS_TEXT.cannotRequire[cannotRequire]}</p>}
      {options.map(({ to, label }) => (
        <label key={to} className="rating-switch__option">
          <input type="radio" name={name} checked={choice === to} onChange={() => onChoose(id, to === "optional" ? optionalFor : to)} /> {label}
        </label>
      ))}
    </fieldset>
  );
}
