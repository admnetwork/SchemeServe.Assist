import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { ConsequenceKind, ConsequenceLine } from "../../domain/rule-test/consequences";
import { QuestionCard } from "../parts/QuestionCard";
import { ReadingLabel } from "../rules/ReadingLabel";
import type { ConsequencesView } from "../../jobs/case/useConsequences";
import { WorkingLine } from "../parts/WorkingLine";

// The consequences block of a status proposal, artboard C04. Plan Task 11.
// It shows Assist's reading of the rules at the target status and the rules filed under On Save Questions: the
// referrals, declines, endorsements, documents, and emails, each with its rule and its group mark. The block is a view
// only. It never changes the steps, before, or after.
// The sizes and colours follow the inline styles of C04, mapped to the tokens of tokens.css.

export const CONSEQUENCES_UI_TEXT = {
  reading: "Assist is reading the rules of the case's scheme.",
  notRun: "Assist did not run the rule test, so it cannot list the consequences.",
  stopped: "The lines show after you answer. The run stopped at a question.",
  noLines: "No rule at this status or under On Save Questions gives a referral, a decline, an endorsement, a document, or an email.",
  useAnswer: "Use this answer",
  changeAnswer: "Change answer",
} as const;

const KIND_LABEL: Readonly<Record<ConsequenceKind, string>> = {
  referral: "Referral",
  decline: "Decline",
  "endorsement-add": "Endorsement added",
  "endorsement-remove": "Endorsement removed",
  document: "Document",
  email: "Email",
};

const STATE_LABEL = { "would run": "Would run", "may run": "May run", "may not send": "May not send" } as const;

// The groups of the summary line, with the words of C04: a group with no line says "none read".
const SUMMARY: readonly { label: string; kinds: readonly ConsequenceKind[]; none: string }[] = [
  { label: "Referrals", kinds: ["referral"], none: "none read" },
  { label: "Declines", kinds: ["decline"], none: "none read" },
  { label: "Endorsements", kinds: ["endorsement-add", "endorsement-remove"], none: "none added or removed" },
  { label: "Documents", kinds: ["document"], none: "none read" },
  { label: "Emails", kinds: ["email"], none: "none read" },
];

function summaryLine(lines: readonly ConsequenceLine[]): string | null {
  const empty = SUMMARY.filter((group) => !lines.some((line) => group.kinds.includes(line.kind)));
  return empty.length === 0 ? null : empty.map((group) => `${group.label}: ${group.none}.`).join(" ");
}

function Line({ line }: { line: ConsequenceLine }) {
  const label = KIND_LABEL[line.kind];
  return (
    <li className="consequence" aria-label={`${label}, from rule ${line.ruleId}, ${line.mark}`}>
      <div className="consequence__body">
        <div className="consequence__head">
          <span className="consequence__kind">{label}</span>
          <code className="rule-type">{line.actionType}</code>
          {line.parameters.map(({ name, value }, index) => (
            <span key={index} className="consequence__parameter">
              <span className="consequence__muted">{name}</span> <code>{value}</code>
            </span>
          ))}
          <span className="consequence__muted">from rule</span>
          <code>{line.ruleId}</code>
          <span className="consequence__group">{line.mark}</span>
        </div>
        {line.reason !== undefined && <p className="consequence__reason">{line.reason}</p>}
        {line.notes.map((note, index) => (
          <p key={index} className="consequence__reason">
            {note}
          </p>
        ))}
      </div>
      <span className={`consequence__state consequence__state--${line.state.replace(/ /g, "-")}`}>{STATE_LABEL[line.state]}</span>
    </li>
  );
}

function OpenQuestion({
  field,
  number,
  stoppedAt,
  initial,
  focus,
  onFocused,
  onAnswer,
}: {
  field: string;
  number: number;
  stoppedAt: number;
  initial: string;
  // True when Change answer reopened this question. The input then takes focus, as in the slice 3 rule test.
  focus: boolean;
  onFocused: () => void;
  onAnswer: (value: string) => void;
}) {
  const [value, setValue] = useState(initial);
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!focus) return;
    inputRef.current?.focus();
    onFocused();
  }, [focus, onFocused]);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (value.trim() !== "") onAnswer(value.trim());
  };
  return (
    <QuestionCard
      label={`Assist asks, question ${number}`}
      question={
        <>
          {`The run stopped at rule ${stoppedAt}. The rule reads `}
          <code>Agent.{field}</code>, and the case does not hold this fact.
        </>
      }
      note={
        <>
          Which value of <code>Agent.{field}</code> do you want to test? The answer is for this proposal only. It does not change the case.
        </>
      }
    >
      <form className="rule-test__answer" onSubmit={submit}>
        <label htmlFor={inputId} className="rule-test__name">
          Value of Agent.{field}
        </label>
        <input ref={inputRef} id={inputId} className="rule-test__value" autoComplete="off" value={value} onChange={(event) => setValue(event.target.value)} />
        <button type="submit" className="small-button" disabled={value.trim() === ""}>
          {CONSEQUENCES_UI_TEXT.useAnswer}
        </button>
      </form>
    </QuestionCard>
  );
}

type ConsequencesProps = {
  view: ConsequencesView;
  onAnswer: (field: string, value: string) => void;
  onChangeAnswer: (field: string) => void;
};

export function ConsequencesBlock({ view, onAnswer, onChangeAnswer }: ConsequencesProps) {
  // The value of a question that Change answer opened again. The input starts with it.
  const [reopened, setReopened] = useState<ReadonlyMap<string, string>>(() => new Map());
  return (
    <section className="consequences" aria-label="Consequences">
      <div className="consequences__header">
        <h3 className="consequences__title">
          Consequences: what the rules would give when the status change to <code>{view.target}</code> is written
        </h3>
        <ReadingLabel />
      </div>
      {view.kind === "reading" && (
        <WorkingLine text={CONSEQUENCES_UI_TEXT.reading} className="consequences__note" />
      )}
      {view.kind !== "reading" && view.notRead.length > 0 && (
        <div className="consequences__not-read" role="group" aria-label="Not read">
          {view.notRead.map((text, index) => (
            <p key={index}>{text}</p>
          ))}
        </div>
      )}
      {view.kind === "not-read" && <p className="consequences__note">{CONSEQUENCES_UI_TEXT.notRun}</p>}
      {view.kind === "ready" && <ReadyBlock view={view} reopened={reopened} setReopened={setReopened} onAnswer={onAnswer} onChangeAnswer={onChangeAnswer} />}
    </section>
  );
}

function ReadyBlock({
  view,
  reopened,
  setReopened,
  onAnswer,
  onChangeAnswer,
}: {
  view: Extract<ConsequencesView, { kind: "ready" }>;
  reopened: ReadonlyMap<string, string>;
  setReopened: (value: ReadonlyMap<string, string>) => void;
  onAnswer: ConsequencesProps["onAnswer"];
  onChangeAnswer: ConsequencesProps["onChangeAnswer"];
}) {
  const { consequences, answers, questionOrder } = view;
  const { lines, questions, refused } = consequences;
  const fresh = questions.map((item) => item.field).filter((field) => !questionOrder.includes(field));
  const number = (field: string) => (questionOrder.includes(field) ? questionOrder.indexOf(field) + 1 : questionOrder.length + fresh.indexOf(field) + 1);
  const answered = [...answers].sort(([a], [b]) => number(a) - number(b));
  const summary = summaryLine(lines);
  // Where focus goes after the next render: the answered question, or the input of a reopened question.
  const [focus, setFocus] = useState<{ kind: "answered" | "question"; field: string } | null>(null);
  const answeredRefs = useRef(new Map<string, HTMLDivElement>());
  useEffect(() => {
    if (focus?.kind !== "answered") return;
    const element = answeredRefs.current.get(focus.field);
    if (!element) return;
    element.focus();
    setFocus(null);
  }, [focus, view]);
  const focused = () => setFocus(null);
  return (
    <>
      {answered.map(([field, value]) => (
        <div
          key={field}
          ref={(element) => {
            if (element) answeredRefs.current.set(field, element);
            else answeredRefs.current.delete(field);
          }}
          role="group"
          tabIndex={-1}
          aria-label={`Assist asked, question ${number(field)}. Answered.`}
          className="consequences__answered"
        >
          <span className="consequences__answered-label">Assist asked, question {number(field)}. Answered.</span>
          <span>
            A rule reads <code>Agent.{field}</code>.
          </span>
          <span className="consequence__muted">your answer</span>
          <code>{value}</code>
          <button
            type="button"
            className="small-button"
            aria-label={`Change answer to question ${number(field)}`}
            onClick={() => {
              setReopened(new Map(reopened).set(field, value));
              onChangeAnswer(field);
              setFocus({ kind: "question", field });
            }}
          >
            {CONSEQUENCES_UI_TEXT.changeAnswer}
          </button>
        </div>
      ))}
      {refused !== null && <p className="consequences__note">{refused}</p>}
      {refused === null &&
        questions.map(({ field, stoppedAt }) => (
          <OpenQuestion
            key={field}
            field={field}
            number={number(field)}
            stoppedAt={stoppedAt}
            initial={reopened.get(field) ?? ""}
            focus={focus?.kind === "question" && focus.field === field}
            onFocused={focused}
            onAnswer={(value) => {
              onAnswer(field, value);
              setFocus({ kind: "answered", field });
            }}
          />
        ))}
      {refused === null && questions.length > 0 && <p className="consequences__note">{CONSEQUENCES_UI_TEXT.stopped}</p>}
      {refused === null && questions.length === 0 && (
        <>
          {lines.length > 0 ? (
            <ul className="consequences__lines" aria-label="Consequences of the status change">
              {lines.map((line) => (
                <Line key={`${line.ruleId}-${line.actionId}`} line={line} />
              ))}
            </ul>
          ) : (
            <p className="consequences__note">{CONSEQUENCES_UI_TEXT.noLines}</p>
          )}
          {summary !== null && lines.length > 0 && <p className="consequences__summary">{summary}</p>}
        </>
      )}
    </>
  );
}
