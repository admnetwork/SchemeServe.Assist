import { useId } from "react";
import { decisionQuestionsText, EACH_TEXT, EMPTY_TEXT, TOTAL_TEXT, type DecisionGroup, type DecisionQuestion, type DecisionUse, type EmptyEffect, type RequiredChoice } from "../../domain/build/rules/decision-questions";

// The suggested questions that a decline, a referral, or a price uses, and the questions of the specification that the price of a cover needs
// (slice 18), each with a switch. decision-questions.ts has the rule.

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
  group: "Must each client who sees them answer these questions?",
  groupNote: "A decline, a referral, or a price uses them, and nobody sees an empty answer. The specification says that they are optional, or asks only some clients. They stay optional until you tick this box.",
  onlyFor: (words: string) => (words === "" ? "Only some clients. Assist cannot build the condition." : `Only some clients. The specification says: "${words}"`),
  isOptional: "The specification says that it is optional.",
} as const;

// lost: the names of the questions of a choice that the build does not have now.
type Props = { lines: readonly DecisionQuestion[]; group?: DecisionGroup; lost?: readonly string[]; onChoose: (id: string, choice: RequiredChoice) => void };

export function DecisionQuestions({ lines, group, lost = [], onChoose }: Props) {
  const title = useId();
  if (lines.length + lost.length === 0 && group === undefined) return null;
  return (
    <section aria-labelledby={title}>
      <h4 id={title}>{DECISION_QUESTIONS_TEXT.title}</h4>
      {lost.length > 0 && <p className="compare__note">{decisionQuestionsText.lost(lost)}</p>}
      <ul className="build-limits">
        {lines.map(({ id, text, uses, empty, state, why, readBy, isWithCover, mustAnswer, totals, isCoverChoice }) => (
          <li key={id}>
            {state === "required" || state === "optional" ? (
              <label className="document-part__check">
                <input type="checkbox" checked={state === "required"} onChange={({ target }) => onChoose(id, target.checked ? "required" : "optional")} />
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
          <label className="document-part__check">
            <input type="checkbox" checked={group.state === "required"} onChange={({ target }) => onChoose(group.id, target.checked ? "required" : "optional")} />
            <span>{DECISION_QUESTIONS_TEXT.group}</span>
          </label>
          <p className="compare__note">{DECISION_QUESTIONS_TEXT.groupNote}</p>
          <ul className="build-limits">
            {group.questions.map(({ id, text, onlyFor }) => (
              <li key={id}>
                <span>{text}</span>
                <p className="compare__note">{onlyFor === undefined ? DECISION_QUESTIONS_TEXT.isOptional : DECISION_QUESTIONS_TEXT.onlyFor(onlyFor)}</p>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
