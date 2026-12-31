import { useId } from "react";
import type { DecisionQuestion, DecisionUse, RequiredChoice } from "../../domain/build/rules/decision-questions";

// The suggested questions that a decline or a referral uses (slice 18), each with a switch. decision-questions.ts has the rule.

const usesText = (uses: readonly DecisionUse[]) => uses.map((use) => (use === "decline" ? "a decline" : "a referral")).join(" and ") + (uses.length === 1 ? " uses it" : " use it");
const NOT_APPLIED = "The rule does not apply to an empty answer.";

export const DECISION_QUESTIONS_TEXT = {
  title: "Suggested questions that a decline or a referral uses",
  isRequired: (text: string) => `Required: ${text}`,
  required: (uses: readonly DecisionUse[]) => (uses.length === 0 ? "Required, because you chose it. No decline or referral uses it now." : `Required, because ${usesText(uses)}.`),
  optional: (uses: readonly DecisionUse[]) => `Optional, because you chose it, but ${usesText(uses)}. ${NOT_APPLIED}`,
  table: (uses: readonly DecisionUse[]) => `Optional, but ${usesText(uses)}. ${NOT_APPLIED} Assist cannot make it required, because SchemeServe then refuses each quote whose table has no row.`,
  "can-be-empty": (uses: readonly DecisionUse[]) => `Optional, but ${usesText(uses)}. ${NOT_APPLIED} Assist cannot make it required, because the table needs no item now, and SchemeServe then refuses each quote with no item.`,
} as const;

type Props = { lines: readonly DecisionQuestion[]; onChoose: (id: string, choice: RequiredChoice) => void };

export function DecisionQuestions({ lines, onChoose }: Props) {
  const title = useId();
  if (lines.length === 0) return null;
  return (
    <section aria-labelledby={title}>
      <h4 id={title}>{DECISION_QUESTIONS_TEXT.title}</h4>
      <ul className="build-limits">
        {lines.map(({ id, text, uses, state }) => (
          <li key={id}>
            {state === "required" || state === "optional" ? (
              <label className="document-part__check">
                <input type="checkbox" checked={state === "required"} onChange={({ target }) => onChoose(id, target.checked ? "required" : "optional")} />
                <span>{DECISION_QUESTIONS_TEXT.isRequired(text)}</span>
              </label>
            ) : (
              <span>{text}</span>
            )}
            <p className="compare__note">{DECISION_QUESTIONS_TEXT[state](uses)}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
