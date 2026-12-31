import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { ConditionOutcome } from "../../domain/rule-test/conditions";
import type { RuleTestResult, TraceEntry } from "../../domain/rule-test/run";
import { conditionRaw, conditionWords, ruleSummary, type QuestionTexts } from "../../domain/rules/words";
import { Chevron } from "../icons";
import { plural } from "../text";
import { useRuleMarks } from "./rule-marks";
import { ReadingLabel } from "./ReadingLabel";
import { ruleList, ruleListAtStart } from "../../domain/rules/rule-list";
import { laterReaders, outcomeCount, traceMatches, type LaterReads, type OutcomeKind, type TraceFilter } from "../../jobs/rules/rule-trace";
import { changeWords, readWords, unknownChangeWords } from "../../jobs/rules/read-words";
import { WordsText } from "./WordsText";

// The trace of the rule test, artboard R06: each rule that applies, in run order, with its outcome and the reason.
// The outcome shows as text and an icon, so colour is never the only signal. Each rule id opens the rule.
// The reasons come from the run. They name questions and parameters of the rules, never a case value.

// With the filter "All", the trace shows its first rows. "N more rules" shows the rest. Another filter shows every match.
export const TRACE_ROWS = 8;

const OUTCOME_TEXT: Readonly<Record<OutcomeKind, string>> = {
  fired: "Fired",
  "did not fire": "Did not fire",
  "not evaluated": "Not evaluated",
  question: "Needs an answer",
};

const OUTCOME_CLASS: Readonly<Record<OutcomeKind, string>> = {
  fired: "fired",
  "did not fire": "not-fired",
  "not evaluated": "not-evaluated",
  question: "question",
};

const OUTCOME_PILL: Readonly<Record<OutcomeKind, string>> = {
  fired: "mapping-pill--matched",
  "did not fire": "mapping-pill--quiet",
  "not evaluated": "mapping-pill--choice",
  question: "mapping-pill--choice",
};

const ICON_PATHS: Readonly<Record<OutcomeKind, ReactNode>> = {
  fired: <path d="M13 3L5 13h6l-1 8 8-10h-6z" />,
  "did not fire": <path d="M5 12h14" />,
  "not evaluated": (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M9.5 9.5a2.5 2.5 0 114 2c-.9.6-1.5 1.2-1.5 2.2M12 16.8v.1" />
    </>
  ),
  question: <path d="M9 6v12M15 6v12" />,
};

function OutcomeIcon({ kind }: { kind: OutcomeKind }) {
  return (
    <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      {ICON_PATHS[kind]}
    </svg>
  );
}

function conditionOutcomeText(outcome: ConditionOutcome): string {
  switch (outcome.kind) {
    case "true":
      return "true";
    case "false":
      return "false";
    case "not evaluated":
      return `not evaluated. ${outcome.reason}`;
    case "question":
      return `needs an answer to ${outcome.fields.join(", ")}`;
  }
}

// One reason on one line (row RT4 of slice 19). A condition that read one value has the value of the case, which says the
// outcome too. A formula has its words, its outcome, and each value that it read. Another condition has its words and its outcome.
function Reason({ condition, outcome, read, names }: TraceEntry["conditions"][number] & { names: QuestionTexts }) {
  const decided = outcome.kind === "true" || outcome.kind === "false";
  if (decided && read !== null && read.kind !== "formula") return <WordsText words={readWords(condition, outcome.kind, read, names)} />;
  const words = conditionWords(condition, names);
  const lead = words === null ? <code className="rule-raw">{conditionRaw(condition)}</code> : <WordsText words={words} />;
  // The words of this type are "Always true".
  if (condition.conditionTypeName === "Always Run" && outcome.kind === "true" && words !== null) return <>{lead}.</>;
  return (
    <>
      {lead}
      {": "}
      <strong>{conditionOutcomeText(outcome)}</strong>
      {decided && read !== null && (
        <>
          {". "}
          <WordsText words={readWords(condition, outcome.kind, read, names)} />
        </>
      )}
    </>
  );
}

// The reason of a rule that fired or did not fire: each condition, with its outcome.
function ConditionReasons({ entry, names }: { entry: TraceEntry; names: QuestionTexts }) {
  return (
    <div className="trace-row__conditions">
      {entry.conditions.map((item, index) => (
        <div key={item.condition.conditionId} className="trace-row__condition">
          {entry.conditions.length > 1 && <span className="rule-detail__label">C{index + 1}</span>}
          <span className="trace-row__condition-body">
            <Reason {...item} names={names} />
          </span>
        </div>
      ))}
    </div>
  );
}

function Why({ entry, names }: { entry: TraceEntry; names: QuestionTexts }) {
  const { outcome } = entry;
  if (outcome.kind === "not evaluated") {
    return (
      <div className="trace-row__why">
        <span className="trace-row__why-label">Why:</span> <span>{outcome.reason}</span>
      </div>
    );
  }
  if (outcome.kind === "question") {
    return (
      <div className="trace-row__why">
        <span className="trace-row__why-label">Why:</span>{" "}
        <span>
          The rule needs an answer to{" "}
          {outcome.fields.map((field, index) => (
            <span key={field}>
              {index > 0 && ", "}
              <code>{field}</code>
            </span>
          ))}
          .
        </span>
      </div>
    );
  }
  return (
    <div className="trace-row__why">
      <span className="trace-row__why-label">Why:</span>
      <ConditionReasons entry={entry} names={names} />
      {outcome.reason !== undefined && <span className="trace-row__rows">{outcome.reason}</span>}
    </div>
  );
}

function Name({ name, names }: { name: string; names: QuestionTexts }) {
  const found = names.get(name);
  return found === undefined ? <code>{name}</code> : <>“{found}”</>;
}

// The values that this rule read and an earlier rule of the run changed.
function Reads({ entry, names }: { entry: TraceEntry; names: QuestionTexts }) {
  const lines = [
    ...entry.usedSetAnswers.map(({ questionName, setBy }) => (
      <span key={`a-${questionName}`}>
        Reads <Name name={questionName} names={names} />, which {ruleList(setBy)} set in this run.
      </span>
    )),
    ...entry.usedEndorsementChanges.map(({ identifier, changedBy }) => (
      <span key={`e-${identifier}`}>
        Reads endorsement <code>{identifier}</code>, which {ruleList(changedBy)} changed in this run.
      </span>
    )),
    ...entry.usedMatrixChanges.map(({ question, field, changedBy }) => (
      <span key={`m-${question}-${field}`}>
        Reads the {field} of <code>{question}</code>, which {ruleList(changedBy)} made unknown in this run.
      </span>
    )),
  ];
  if (lines.length === 0) return null;
  return <div className="trace-row__links">{lines}</div>;
}

const below = (readers: readonly number[]) => `${ruleListAtStart(readers)} below ${readers.length === 1 ? "reads" : "read"}`;

// What this rule changed: the old and the new value of each answer, and the later rules that read it (row RT5 of slice 19).
// The line does not say that a later rule fires because of the change. Code ran no test without the change.
function Changes({ entry, reads, names }: { entry: TraceEntry; reads: LaterReads | undefined; names: QuestionTexts }) {
  const endorsements = reads?.endorsements ?? [];
  const changes = [
    ...entry.setAnswers.map((change) => ({ name: change.questionName, words: changeWords(change, names) })),
    ...entry.setUnknown.map((name) => ({ name, words: unknownChangeWords(name, names) })),
  ];
  if (changes.length === 0 && endorsements.length === 0) return null;
  return (
    <div className="trace-row__links">
      {changes.map(({ name, words }) => {
        const readers = reads?.answers.get(name) ?? [];
        return (
          <span key={name}>
            <WordsText words={words} />
            {readers.length > 0 && ` ${below(readers)} this value.`}
          </span>
        );
      })}
      {endorsements.length > 0 && <span>{below(endorsements)} an endorsement that this rule changed.</span>}
    </div>
  );
}

function MadeUnknown({ entry }: { entry: TraceEntry }) {
  const { answers, endorsements } = entry.madeUnknown;
  if (answers.length === 0 && endorsements.length === 0) return null;
  const parts: ReactNode[] = [];
  if (answers.length > 0) {
    parts.push(
      <span key="answers">
        {answers.length === 1 ? "the answer " : "the answers "}
        {answers.map((name, index) => (
          <span key={name}>
            {index > 0 && ", "}
            <code>{name}</code>
          </span>
        ))}
      </span>,
    );
  }
  if (endorsements.length > 0) {
    parts.push(
      <span key="endorsements">
        {parts.length > 0 && " or "}
        {endorsements.length === 1 ? "the endorsement " : "the endorsements "}
        {endorsements.map((identifier, index) => (
          <span key={identifier}>
            {index > 0 && ", "}
            <code>{identifier}</code>
          </span>
        ))}
      </span>,
    );
  }
  return (
    <div className="trace-row__links">
      <span>Assist did not decide this rule, so later rules do not know {parts}.</span>
    </div>
  );
}

function actionTypes(entry: TraceEntry): string[] {
  return [...new Set(entry.rule.actions.map((action) => action.actionTypeName ?? `Type ${action.actionTypeId}`))];
}

// For a rule that the person included, artboard R07: the rule is off on the scheme, and where it runs in the test.
function Included({ entry, before, after }: { entry: TraceEntry; before: TraceEntry | undefined; after: TraceEntry | undefined }) {
  const where = [before, after].filter((item): item is TraceEntry => item !== undefined).map((item) => `rule ${item.rule.ruleId}`);
  let text = `Runs at position ${entry.position} by its priority ${entry.rule.priority}`;
  if (where.length === 2) text += `, between ${where[0]} and ${where[1]}`;
  else if (before) text += `, after ${where[0]}`;
  else if (after) text += `, before ${where[0]}`;
  return (
    <div className="trace-row__included">
      <span>Included by you. This rule is switched off on the scheme.</span>
      <span>{text}.</span>
    </div>
  );
}

function TraceRow({
  entry,
  names,
  reads,
  before,
  after,
}: {
  entry: TraceEntry;
  names: QuestionTexts;
  reads: LaterReads | undefined;
  // The rules just before and after this rule in the run.
  before: TraceEntry | undefined;
  after: TraceEntry | undefined;
}) {
  const { openRule } = useRuleMarks();
  const { rule, outcome } = entry;
  const summary = ruleSummary(rule, names);
  const types = actionTypes(entry);
  return (
    <li className={`trace-row trace-row--${OUTCOME_CLASS[outcome.kind]}`} aria-label={`Rule ${rule.ruleId}`}>
      <span className="trace-row__icon">
        <OutcomeIcon kind={outcome.kind} />
      </span>
      <div className="trace-row__main">
        <div className="trace-row__head">
          <span className="rule-position" title="Run position">
            {entry.position}
          </span>
          <button type="button" className="trace-row__rule" aria-label={`Open rule ${rule.ruleId}`} onClick={() => openRule(rule.ruleId)}>
            {rule.ruleId}
          </button>
          <span className="trace-row__summary">{summary === null ? "No wording from code for this rule" : <WordsText words={summary} />}</span>
          {entry.includedByYou && <span className="rule-chip">Included by you</span>}
          <span className={`mapping-pill ${OUTCOME_PILL[outcome.kind]}`}>{OUTCOME_TEXT[outcome.kind]}</span>
        </div>
        {entry.includedByYou && <Included entry={entry} before={before} after={after} />}
        <Why entry={entry} names={names} />
        <Reads entry={entry} names={names} />
        {outcome.kind === "fired" && <Changes entry={entry} reads={reads} names={names} />}
        <MadeUnknown entry={entry} />
        {types.length > 0 && (
          <span className="rule-row__types" aria-label="Action kinds">
            {types.map((name) => (
              <code key={name} className="rule-type">
                {name}
              </code>
            ))}
          </span>
        )}
      </div>
    </li>
  );
}

// "36 more rules: 3 fired, 28 did not fire, 5 not evaluated".
function moreText(rest: readonly TraceEntry[]): string {
  const parts = [`${outcomeCount(rest, "fired")} fired`, `${outcomeCount(rest, "did not fire")} did not fire`, `${outcomeCount(rest, "not evaluated")} not evaluated`];
  const questions = outcomeCount(rest, "question");
  if (questions > 0) parts.push(`${questions} ${questions === 1 ? "needs" : "need"} an answer`);
  return `${plural(rest.length, "more rule", "more rules")}: ${parts.join(", ")}`;
}

export function RuleTrace({ result, names }: { result: RuleTestResult; names: QuestionTexts }) {
  const [filter, setFilter] = useState<TraceFilter>("all");
  // The result for which the person asked for every row. A new result or a filter change shows the first rows again.
  const [allFor, setAllFor] = useState<RuleTestResult | null>(null);
  const all = allFor === result;
  // The button for more rules goes away, so the focus goes to the first rule that it showed.
  const listRef = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (all) listRef.current?.children[TRACE_ROWS]?.querySelector("button")?.focus();
  }, [all]);
  const { trace } = result;
  const readers = useMemo(() => laterReaders(trace), [trace]);
  const filters: { id: TraceFilter; label: string }[] = [
    { id: "all", label: `All, ${plural(trace.length, "rule", "rules")}` },
    { id: "fired", label: `Fired, ${outcomeCount(trace, "fired")}` },
    { id: "did not fire", label: `Did not fire, ${outcomeCount(trace, "did not fire")}` },
    { id: "not evaluated", label: `Not evaluated, ${outcomeCount(trace, "not evaluated")}` },
  ];
  if (outcomeCount(trace, "question") > 0) filters.push({ id: "question", label: `Needs an answer, ${outcomeCount(trace, "question")}` });
  const included = trace.filter((entry) => entry.includedByYou).length;
  if (included > 0) filters.push({ id: "included", label: `Included by you, ${included}` });
  const matches = traceMatches(trace, filter);
  const shown = filter === "all" && !all ? matches.slice(0, TRACE_ROWS) : matches;
  const rest = matches.slice(shown.length);
  return (
    <section className="rule-test__section" aria-label="Trace">
      <h3 className="rule-test__heading">
        Trace <span className="rule-test__heading-note">in run order</span>
      </h3>
      <ReadingLabel />
      <div className="trace-filter" role="group" aria-label="Filter the trace by outcome">
        <span className="rules-controls__label">State</span>
        {filters.map((item) => (
          <button
            key={item.id}
            type="button"
            className="trace-filter__choice"
            aria-pressed={filter === item.id}
            onClick={() => {
              setFilter(item.id);
              setAllFor(null);
            }}
          >
            {item.label}
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <p className="rule-test__note">No rule of the trace has this outcome.</p>
      ) : (
        <ul ref={listRef} className="trace-list">
          {shown.map((entry) => {
            const index = trace.indexOf(entry);
            return (
              <TraceRow
                key={entry.rule.ruleId}
                entry={entry}
                names={names}
                reads={readers.get(entry.rule.ruleId)}
                before={trace[index - 1]}
                after={trace[index + 1]}
              />
            );
          })}
        </ul>
      )}
      {rest.length > 0 && (
        <button type="button" className="export-link" onClick={() => setAllFor(result)}>
          <Chevron open />
          {moreText(rest)}
        </button>
      )}
    </section>
  );
}
