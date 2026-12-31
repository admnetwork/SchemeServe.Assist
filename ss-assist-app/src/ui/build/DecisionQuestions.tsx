import { useId } from "react";
import { EMPTY_TEXT, type DecisionQuestion, type DecisionUse, type EmptyEffect, type RequiredChoice } from "../../domain/build/rules/decision-questions";

// The suggested questions that a decline, a referral, or a price uses, and the questions of the specification that the price of a cover needs
// (slice 18), each with a switch. decision-questions.ts has the rule.

const WORDS: Readonly<Record<DecisionUse, string>> = { decline: "a decline", refer: "a referral", price: "a price" };
const usesText = (uses: readonly DecisionUse[]) => uses.map((use) => WORDS[use]).join(" and ") + (uses.length === 1 ? " uses it" : " use it");
const effect = (empty: readonly EmptyEffect[]) => empty.map((one) => ` ${EMPTY_TEXT[one]}`).join("");
const NO_USE = "No decline, referral, or price needs it now.";

type Reason = Pick<DecisionQuestion, "uses" | "empty" | "why" | "isWithCover">;
const WHY = { specification: "because the specification says so", condition: "because a client without the cover sees it too" } as const;
export const DECISION_QUESTIONS_TEXT = {
  title: "Questions that a decline, a referral, or a price uses",
  isRequired: (text: string) => `Required: ${text}`,
  required: ({ uses, isWithCover }: Reason) => (uses.length === 0 ? `Required, because you chose it. ${NO_USE}` : `Required, because ${usesText(uses)}.${isWithCover ? " Only a client who takes the cover sees it." : ""}`),
  optional: ({ uses, empty, why }: Reason) => (uses.length === 0 ? `Optional, because you chose it. ${NO_USE}` : `Optional, ${why === undefined ? "because you chose it" : WHY[why]}, but ${usesText(uses)}.${effect(empty)}`),
  table: ({ uses, empty }: Reason) => `Optional, but ${usesText(uses)}.${effect(empty)} Assist cannot make it required, because SchemeServe then refuses each quote whose table has no row.`,
  "can-be-empty": ({ uses, empty }: Reason) => `Optional, but ${usesText(uses)}.${effect(empty)} Assist cannot make it required, because the table needs no item now, and SchemeServe then refuses each quote with no item.`,
} as const;

type Props = { lines: readonly DecisionQuestion[]; onChoose: (id: string, choice: RequiredChoice) => void };

export function DecisionQuestions({ lines, onChoose }: Props) {
  const title = useId();
  if (lines.length === 0) return null;
  return (
    <section aria-labelledby={title}>
      <h4 id={title}>{DECISION_QUESTIONS_TEXT.title}</h4>
      <ul className="build-limits">
        {lines.map(({ id, text, uses, empty, state, why, isWithCover }) => (
          <li key={id}>
            {state === "required" || state === "optional" ? (
              <label className="document-part__check">
                <input type="checkbox" checked={state === "required"} onChange={({ target }) => onChoose(id, target.checked ? "required" : "optional")} />
                <span>{DECISION_QUESTIONS_TEXT.isRequired(text)}</span>
              </label>
            ) : (
              <span>{text}</span>
            )}
            <p className="compare__note">{DECISION_QUESTIONS_TEXT[state]({ uses, empty, why, isWithCover })}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
