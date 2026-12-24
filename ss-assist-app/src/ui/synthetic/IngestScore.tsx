import { useId } from "react";
import type { AnswerComparison, ApartAnswer, ComparedAnswer, GivenAnswer } from "../../domain/synthetic/compare-answers";
import { SYNTHETIC_MARK } from "../../domain/synthetic/document";
import { plural } from "../text";
import { PROOF_TEXT } from "./Presentation";
import type { IngestScore as Score } from "./useIngestScore";

// The result of the test of the ingestion with a made-up document (slice 13 Task 39). It stands above the review of the same
// submission. The extra answers come first, because a value that no document gives is the most dangerous fault.

const TEXT = {
  title: "Test of the ingestion",
  waiting: "Assist compares the answers when the mapping is done.",
  none: "There is no comparison, because the model did not map this document.",
  otherSet: "The answer set and the ingestion use different versions of the question set. A difference can come from that.",
  person: "The comparison shows the work of the ingestion only. Your changes in the review do not change it.",
  extra: "The document does not have these answers. A wrong case can come from them.",
  asked: "The review asks you for this answer.",
  notSent: "Assist does not use this value by itself. The review shows it.",
  wrongDocument: "The document has this text, but no answer of the set gives it. So the document is wrong too.",
  tick: "The document says Yes for a tick. SchemeServe knows a tick as \"checked\", and it does not read Yes as a tick.",
  apart: "These answers are not a fault of the ingestion, and they are not in the count.",
} as const;

const REASON_TEXT: Readonly<Record<Exclude<ApartAnswer["reason"], "proof">, string>> = {
  typed: "You typed this answer, so Assist did not send it to the model.",
  "not-mapped": "The model call for its page failed.",
  "row-place": "Assist cannot tell the place of this row in the document. This row, or a row before it, failed the check.",
  "not-in-set": "The question set of the ingestion does not have this question.",
};

function Given({ given }: { given: readonly GivenAnswer[] }) {
  return given.map(({ value, quote, isSent }, index) => (
    <div key={index}>
      Ingestion: <strong>{value}</strong>. Quote: <q>{quote}</q>
      {!isSent && <> {TEXT.notSent}</>}
    </div>
  ));
}

function Answer({ answer }: { answer: ComparedAnswer | ApartAnswer }) {
  const { label, known, given, stated } = answer;
  return (
    <li>
      <strong>{label}</strong>
      <div>Document: {known.join(" ")}</div>
      <Given given={given} />
      {given.length === 0 && stated !== null && (
        <div>
          Text of the document: <q>{stated}</q>
        </div>
      )}
      {"reason" in answer ? (
        <div>{answer.reason !== "proof" ? REASON_TEXT[answer.reason] : `The document failed the check of this answer. ${answer.proof === null || answer.proof === "held" ? "" : PROOF_TEXT[answer.proof]}`}</div>
      ) : (
        <>
          {answer.isAsked && <div>{TEXT.asked}</div>}
          {answer.isTickText && <div>{TEXT.tick}</div>}
        </>
      )}
    </li>
  );
}

function Answers({ title, note, answers }: { title: string; note?: string; answers: readonly (ComparedAnswer | ApartAnswer)[] }) {
  if (answers.length === 0) return null;
  return (
    <>
      <h4 className="synthetic__title">{title}</h4>
      {note !== undefined && <p className="synthetic__hint">{note}</p>}
      <ul className="synthetic__list" aria-label={title}>
        {answers.map((answer, index) => (
          <Answer key={index} answer={answer} />
        ))}
      </ul>
    </>
  );
}

const inState = ({ answers }: AnswerComparison, state: ComparedAnswer["state"]) => answers.filter((answer) => answer.state === state);

function summaryOf(comparison: Score["comparison"]): { text: string; isGood: boolean } {
  if (comparison === null) return { text: TEXT.waiting, isGood: true };
  if (comparison === "none") return { text: TEXT.none, isGood: false };
  const { answers, apart, extras } = comparison;
  const [right, wrong, missing] = [inState(comparison, "right"), inState(comparison, "wrong"), inState(comparison, "missing")];
  // A right answer is not in the request when its question is not in play, or when the review asks the person first.
  const unsent = right.filter(({ given }) => given.every(({ isSent }) => !isSent)).length;
  const counts = `${right.length} of ${plural(answers.length, "answer", "answers")} right, ${wrong.length} wrong, ${missing.length} missing. ${plural(extras.length, "extra answer", "extra answers")}.`;
  const notes = [
    ...(unsent > 0 ? [`${plural(unsent, "right answer is", "right answers are")} not in the request.`] : []),
    ...(apart.length > 0 ? [`${plural(apart.length, "answer does", "answers do")} not count.`] : []),
  ];
  // A result with no answer that counts proves nothing, so it is not good.
  return { text: [counts, ...notes].join(" "), isGood: right.length > 0 && extras.length + wrong.length + missing.length + unsent === 0 };
}

function Comparison({ comparison }: { comparison: AnswerComparison }) {
  const { apart, extras } = comparison;
  const [right, wrong, missing] = [inState(comparison, "right"), inState(comparison, "wrong"), inState(comparison, "missing")];
  return (
    <>
      <p className="synthetic__hint">{TEXT.person}</p>
      {extras.length > 0 && (
        <>
          <h4 className="synthetic__title">Extra answers</h4>
          <p className="synthetic__hint">{TEXT.extra}</p>
          <ul className="synthetic__list" aria-label="Extra answers">
            {extras.map(({ label, given, isInDocument }, index) => (
              <li key={index}>
                <strong>{label}</strong>
                <Given given={given} />
                {isInDocument && <div>{TEXT.wrongDocument}</div>}
              </li>
            ))}
          </ul>
        </>
      )}
      <Answers title="Wrong answers" answers={wrong} />
      <Answers title="Missing answers" answers={missing} />
      <Answers title="Answers that do not count" note={TEXT.apart} answers={apart} />
      {right.length > 0 && (
        <details>
          <summary>Right answers: {right.length}</summary>
          <ul className="synthetic__list" aria-label="Right answers">
            {right.map((answer, index) => (
              <Answer key={index} answer={answer} />
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

export function IngestScore({ score: { document, comparison, isOtherSet } }: { score: Score }) {
  const id = useId();
  const { text, isGood } = summaryOf(comparison);
  return (
    <section className="synthetic__presentation" aria-labelledby={id}>
      <h3 id={id} className="manual-form__heading">
        {TEXT.title}
      </h3>
      <p>
        <span className="synthetic__made-up">Synthetic</span> Answer set {document.setNumber}
      </p>
      <p className="synthetic__hint">{SYNTHETIC_MARK}</p>
      {isOtherSet && <p className="compare__note">{TEXT.otherSet}</p>}
      {/* This element stays in the page, so that a screen reader says the result when it comes. */}
      <p role="status" className={isGood ? "compare__status" : "compare__status compare__status--failed"}>
        {text}
      </p>
      {comparison !== null && comparison !== "none" && <Comparison comparison={comparison} />}
    </section>
  );
}
