import { lineText, NO_AMOUNT_NOTE, type FactView } from "../../domain/ingest/review";
import { plainText } from "../plain-text";
import { QuotePlaces } from "./QuotePlaces";
import { VisionMarks } from "./VisionMarks";

// One mapped fact of the facts review, artboard S03 and the Fact row of B02: the label, the quote with its locator,
// the question, the form name, the value, and the conversion. The row carries its own quote, so the review reads
// without Context. "Show in the submission" marks the quote in the submission in Context.
// The quote is the span that code found in the submission. Every text shows as plain text only.

export const FACT_TEXT = {
  show: "Show in the submission",
  change: "Change the answer",
  yourAnswer: (value: string) => `Your answer: ${value === "" ? "no answer" : value}`,
  changed: "Changed by you",
  converted: "Converted",
  mapped: "Mapped",
  // Task 9q, sub-task 2: the other facts that give the question the same value.
  sameAnswer: (labels: readonly string[]) => `Same answer from: ${labels.join(", ")}`,
} as const;

export type FactRowProps = {
  fact: FactView;
  selected: boolean;
  onSelect: () => void;
  // Opens the question of the fact, to change its answer. Absent when the question is not in play.
  onChange?: () => void;
  // The answer of the person, when it replaced the value of the fact.
  answer?: string;
};

export function FactRow({ fact, selected, onSelect, onChange, answer }: FactRowProps) {
  const question = plainText(fact.questionText) || fact.formName;
  let className = "fact-row";
  if (selected) className += " fact-row--selected";
  return (
    <div role="group" aria-label={`Fact ${fact.label}`} className={className}>
      <div className="fact-row__head">
        <span className="fact-row__label">{fact.label}</span>
        <span className={fact.changedByYou ? "fact-row__state fact-row__state--changed" : "fact-row__state"}>
          {fact.changedByYou ? FACT_TEXT.changed : fact.conversion !== null ? FACT_TEXT.converted : FACT_TEXT.mapped}
        </span>
      </div>
      <p className="fact-row__quote">
        <q>{fact.excerpt}</q>
        {fact.quote !== null && <span className="decision-row__locator">{lineText(fact.quote)}</span>}
        <QuotePlaces places={fact.places} />
        <VisionMarks mark={fact.vision} />
      </p>
      <p className="fact-row__target">
        {question !== null && question !== "" && <span>{question}</span>} {fact.formName !== null && <code className="mono">{fact.formName}</code>}
      </p>
      <p className="fact-row__value">
        <span className="fact-row__value-text">{fact.value}</span>
      </p>
      {fact.changedByYou && answer !== undefined && <p className="fact-row__value">{FACT_TEXT.yourAnswer(answer)}</p>}
      {fact.conversion !== null && <p className="fact-row__conversion">{fact.conversion}</p>}
      {fact.sameAnswer !== undefined && fact.sameAnswer.length > 0 && <p className="decision-row__note">{FACT_TEXT.sameAnswer(fact.sameAnswer)}</p>}
      {fact.noAmountQuestion === true && <p className="decision-row__note">{NO_AMOUNT_NOTE}</p>}
      <div className="review-decisions__bar">
        <button type="button" className="check-status__link" onClick={onSelect}>
          {FACT_TEXT.show}
        </button>
        {onChange !== undefined && (
          <button type="button" className="check-status__link" onClick={onChange}>
            {FACT_TEXT.change}
          </button>
        )}
      </div>
    </div>
  );
}
