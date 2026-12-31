import { createContext, useContext, useEffect, useId, useRef, useState, type FormEvent, type RefObject } from "react";
import { QuestionCard } from "../parts/QuestionCard";
import { plural } from "../text";
import { NO_INSURER_REASON, type RuleTestResult } from "../../domain/rule-test/run";
import { recordText } from "../../domain/rule-test/case";
import { compareStatus, isOnSaveQuestionsStatus, isReferralRuleStatus } from "../../domain/rules/status-groups";
import { CombinedResult } from "./CombinedResult";
import { insurerLabel } from "./insurer-label";
import { ReadingLabel } from "./ReadingLabel";
import { RuleTrace } from "./RuleTrace";
import { coverageLine, evaluatedCount } from "../../jobs/rules/test-text";
import type { Rule } from "../../domain/rules/types";
import type { RulesData } from "../../jobs/rules/useRules";
import { recordLine, RULE_TEST_TEXT, type CaseView, type TestChoices } from "../../jobs/rules/useRuleTest";
import { WorkingLine } from "../parts/WorkingLine";

// The Test on a case tab, artboard R06. Task 12 opens a case and shows the test inputs. Task 15 runs the test and shows
// the coverage, the trace, and the combined result. Task 16 adds the question card of R05 and the include controls of
// R07. Nothing here changes the case or the scheme. An answer of the person stays in React state only.

const TEXT = {
  idLabel: "Case id",
  read: "Read the case",
  note: "Enter the case id that the SchemeServe case screen shows. Assist reads the latest case record of the case, its answers, its matrix, and its endorsements. The test changes nothing on the case or the scheme.",
  noType: "Not set on the case",
  chooseStatus: "Choose a status",
  chooseInsurer: "Choose an insurer",
  fromMatrix: "From the matrix of the case.",
  matrixNotRead: "Assist did not read the matrix of the case. Choose the insurer to test.",
  noInsurer: "The matrix of the case names no insurer. Choose the insurer to test.",
  run: "Run the test",
  readingOnly: "Reading only. The test changes nothing on the case or the scheme.",
  chooseStatusFirst: "Choose a status to run the test.",
  notRun: "Run the test to see the trace and the combined result.",
  chooseInsurerControl: "Choose the insurer",
  combinedAfterStop: "The combined result shows when the run completes.",
  alsoInclude: "Also include",
  switchedOff: "Switched-off rules at this status",
  oneRule: "One rule you choose",
  ruleIdLabel: "Rule id to include",
  includeRule: "Include the rule",
  changeRule: "Change rule",
  invalidRuleId: "Enter the rule id as a whole number.",
  questions: "Questions from the run",
  useAnswer: "Use this answer",
  changeAnswer: "Change answer",
} as const;

export type RuleTestProps = {
  data: RulesData;
  view: CaseView;
  onRead: (text: string) => void;
  onChoose: (choices: Partial<TestChoices>) => void;
  // Runs the test with the current inputs and the change, if any. A change of an input with onChoose clears the result.
  // An answer to a question, and Change answer, give a change and run the test again at once.
  onRun: (change?: Partial<TestChoices>) => void;
  // Opens the scheme of a case on another scheme, and reads its rules. It uses the scheme open path of the subject bar.
  onOpenScheme: (schemeId: number, name: string | null) => void;
};

function insurerHint(matrixInsurers: readonly number[] | null, chosen: number | null, data: RulesData): string {
  if (matrixInsurers === null) return TEXT.matrixNotRead;
  if (matrixInsurers.length === 0) return TEXT.noInsurer;
  if (matrixInsurers.length > 1) return `The matrix of the case names ${matrixInsurers.length} insurers. Choose the insurer to test.`;
  return chosen === matrixInsurers[0] ? TEXT.fromMatrix : `The matrix of the case names ${insurerLabel(matrixInsurers[0], data.insurerNames)}.`;
}

// The statuses of the rules and the status of the case, in the display order of the rules view. On Save Questions is
// offered (reading ON_SAVE_QUESTIONS_TESTED). Referral is not offered (reading REFERRAL_NOT_TESTED).
export function statusOptions(data: { rules: readonly Rule[] }, caseStatus: string | null): string[] {
  const statuses = new Set<string>();
  for (const rule of data.rules) if (rule.caseRecordStatus !== null && !isReferralRuleStatus(rule.caseRecordStatus)) statuses.add(rule.caseRecordStatus);
  if (caseStatus !== null) statuses.add(caseStatus);
  return [...statuses].sort(compareStatus);
}

// The stored forms of a rule status that the rules use, in the display order of the rules view.
export function statusesInUse(data: RulesData, matches: (status: string) => boolean): string[] {
  const statuses = new Set<string>();
  for (const rule of data.rules) if (rule.caseRecordStatus !== null && matches(rule.caseRecordStatus)) statuses.add(rule.caseRecordStatus);
  return [...statuses].sort(compareStatus);
}

// Each stored value in quotes, so that a stored space is visible. Three or more values take commas and a final "and".
function quotedList(values: readonly string[]): string {
  const quoted = values.map((value) => `"${value}"`);
  return quoted.length <= 1 ? quoted.join("") : `${quoted.slice(0, -1).join(", ")} and ${quoted[quoted.length - 1]}`;
}

// The note under the status to test when a rule uses Referral. Nic stated the reason on 2026-11-27.
export function referralNote(statuses: readonly string[]): string {
  return `Not offered: ${quotedList(statuses)}. Referral is a status that the rules apply. A change to it does not run the rules.`;
}

// The note under the status to test when a rule uses On Save Questions. Nic stated the reason on 2026-11-27.
export function onSaveQuestionsNote(statuses: readonly string[]): string {
  return `Offered: ${quotedList(statuses)}. The platform runs these rules when a status change is written. At this status, [Record.Status] reads the status of the case record.`;
}

// The insurers of the scheme record, then any other named insurer of the matrix.
export function insurerOptions(data: RulesData, matrixInsurers: readonly number[] | null): number[] {
  return [...new Set([...(data.scheme.insurerIds ?? []), ...(matrixInsurers ?? [])])];
}

type LoadedView = Extract<CaseView, { kind: "loaded" }>;

// A switch, as in artboard R07. The state is in aria-checked, so colour is never the only signal. The visible text is
// the label of the switch, so its name holds the visible text, and a click on the text also toggles it.
function Switch({ text, checked, onToggle }: { text: string; checked: boolean; onToggle: () => void }) {
  const id = useId();
  return (
    <span className="switch">
      <button id={id} type="button" role="switch" aria-checked={checked} className="switch__control" onClick={onToggle}>
        <span className="switch__knob" />
      </button>
      <label htmlFor={id} className="switch__text">
        {text}
      </label>
    </span>
  );
}

// A whole number above 0, or null.
function parseRuleId(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const id = Number(trimmed);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

// Also include: the switched-off rules at the status, and one rule that the person chooses. Artboard R07.
// The reasons of a chosen rule that does not run show here, from the last run.
function IncludeControls({ data, view, onChoose }: { data: RulesData; view: LoadedView; onChoose: RuleTestProps["onChoose"] }) {
  const { includeSwitchedOff, includeRuleId } = view.choices;
  // The person turned on "One rule you choose", or asked to change the rule, and has not given a rule id yet.
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [invalid, setInvalid] = useState(false);
  const inputId = useId();
  const oneOn = editing || includeRuleId !== null;
  const chosen = includeRuleId === null ? undefined : data.rules.find((rule) => rule.ruleId === includeRuleId);
  const notApplied = view.result?.notApplied ?? [];

  const toggleOne = () => {
    setInvalid(false);
    setText("");
    if (oneOn) {
      setEditing(false);
      if (includeRuleId !== null) onChoose({ includeRuleId: null });
    } else {
      setEditing(true);
    }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const id = parseRuleId(text);
    setInvalid(id === null);
    if (id === null) return;
    setEditing(false);
    onChoose({ includeRuleId: id });
  };

  return (
    <div role="group" aria-label={TEXT.alsoInclude} className="rule-test__include">
      <div className="rule-test__include-row">
        <span className="rule-test__name">{TEXT.alsoInclude}</span>
        <Switch
          text={TEXT.switchedOff}
          checked={includeSwitchedOff}
          onToggle={() => onChoose({ includeSwitchedOff: !includeSwitchedOff })}
        />
        <Switch text={TEXT.oneRule} checked={oneOn} onToggle={toggleOne} />
        {oneOn && (editing || includeRuleId === null) && (
          <form className="rule-test__include-form" onSubmit={submit}>
            <label htmlFor={inputId} className="visually-hidden">
              {TEXT.ruleIdLabel}
            </label>
            <input
              id={inputId}
              className="rule-test__id"
              inputMode="numeric"
              autoComplete="off"
              placeholder="Rule id"
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
            <button type="submit" className="small-button">
              {TEXT.includeRule}
            </button>
          </form>
        )}
        {includeRuleId !== null && !editing && (
          <>
            <code>{includeRuleId}</code>
            <button
              type="button"
              className="small-button"
              onClick={() => {
                setText(String(includeRuleId));
                setEditing(true);
              }}
            >
              {TEXT.changeRule}
            </button>
          </>
        )}
      </div>
      {invalid && (
        <p role="alert" className="rule-test__problem">
          {TEXT.invalidRuleId}
        </p>
      )}
      {chosen?.enabled === true && (
        <p className="rule-test__note">
          Rule {chosen.ruleId} is switched on. It is in the test without an include.
        </p>
      )}
      {notApplied.length > 0 && (
        <ul className="rule-test__not-applied" aria-label="Rules not in this test">
          {notApplied.map((item) => (
            <li key={item.ruleId}>
              Rule {item.ruleId} is not in this test. {item.reason}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function TestInputs({
  data,
  view,
  onChoose,
  insurerRef,
}: {
  data: RulesData;
  view: LoadedView;
  onChoose: RuleTestProps["onChoose"];
  insurerRef: RefObject<HTMLSelectElement>;
}) {
  const hintId = useId();
  const statusId = useId();
  const insurerSelectId = useId();
  const { record } = view.read;
  const { status, insurerId } = view.choices;
  const statuses = statusOptions(data, recordText(record, "Status"));
  const referral = statusesInUse(data, isReferralRuleStatus);
  const onSave = statusesInUse(data, isOnSaveQuestionsStatus);
  // An insurer that a request in words chose can be on the rules only. It still shows as the choice.
  const offered = insurerOptions(data, view.matrixInsurers);
  const insurers = insurerId !== null && !offered.includes(insurerId) ? [...offered, insurerId] : offered;
  return (
    <div role="group" aria-label="Test inputs" className="rule-test__inputs">
      <div className="rule-test__input">
        <span className="rule-test__name">Case</span>
        <code>{view.caseId}</code>
      </div>
      <div className="rule-test__input">
        <span className="rule-test__name">Record type, from the case</span>
        <code>{recordText(record, "Type") ?? TEXT.noType}</code>
      </div>
      <div className="rule-test__input">
        <label htmlFor={statusId} className="rule-test__name">
          Status to test
        </label>
        <select id={statusId} className="rules-filter__select" value={status ?? ""} onChange={(event) => onChoose({ status: event.target.value || null })}>
          {status === null && <option value="">{TEXT.chooseStatus}</option>}
          {statuses.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
        {onSave.length > 0 && <span className="rule-test__hint">{onSaveQuestionsNote(onSave)}</span>}
        {referral.length > 0 && <span className="rule-test__hint">{referralNote(referral)}</span>}
      </div>
      <div className="rule-test__input">
        <label htmlFor={insurerSelectId} className="rule-test__name">
          Insurer
        </label>
        <select
          ref={insurerRef}
          id={insurerSelectId}
          className="rules-filter__select"
          value={insurerId === null ? "" : String(insurerId)}
          aria-describedby={hintId}
          onChange={(event) => onChoose({ insurerId: event.target.value === "" ? null : Number(event.target.value) })}
        >
          <option value="">{TEXT.chooseInsurer}</option>
          {insurers.map((id) => (
            <option key={id} value={String(id)}>
              {insurerLabel(id, data.insurerNames)}
            </option>
          ))}
        </select>
        <span id={hintId} className="rule-test__hint">
          {insurerHint(view.matrixInsurers, insurerId, data)}
        </span>
      </div>
      <IncludeControls data={data} view={view} onChoose={onChoose} />
    </div>
  );
}

function OtherScheme({
  data,
  view,
  onOpenScheme,
}: {
  data: RulesData;
  view: Extract<CaseView, { kind: "other-scheme" }>;
  onOpenScheme: RuleTestProps["onOpenScheme"];
}) {
  const name = view.schemeName ?? `scheme ${view.schemeId}`;
  const where = view.schemeName === null ? `scheme ${view.schemeId}` : `${view.schemeName}, scheme ${view.schemeId}`;
  return (
    <div role="alert" className="rule-test__refusal">
      <p>
        Case {view.caseId} is on {where}. These are the rules of {data.scheme.name}. Assist tests a case only on the rules of its own scheme.
      </p>
      <button type="button" className="small-button" onClick={() => onOpenScheme(view.schemeId, view.schemeName)}>
        Open {name} and read its rules
      </button>
    </div>
  );
}

// Coverage: the line, the share as a bar, and the share in per cent. The line says what the bar shows, so the bar
// is hidden from assistive technology.
function CoverageBar({ result }: { result: RuleTestResult }) {
  const { coverage, includedRuleIds } = result;
  const included = includedRuleIds.length;
  const line = coverageLine(coverage);
  const share = coverage.rules === 0 ? 0 : Math.round((evaluatedCount(coverage) / coverage.rules) * 100);
  return (
    <div className="coverage">
      <div className="coverage__line">
        <span>{line}</span>
        {coverage.rules > 0 && <span>{share}%</span>}
      </div>
      {coverage.rules > 0 && (
        <div aria-hidden="true" className="coverage__bar">
          <div className="coverage__fill" style={{ width: `${share}%` }} />
        </div>
      )}
      {included > 0 && (
        <p className="rule-test__note">
          {plural(coverage.rules - included, "rule", "rules")} that {coverage.rules - included === 1 ? "is" : "are"} on, plus{" "}
          {plural(included, "switched-off rule", "switched-off rules")} that you included.
        </p>
      )}
    </div>
  );
}

// The answer controls of the loaded test. An answer and Change answer run the test again at once, then move focus:
// after an answer to the answers, after Change answer to the input of the reopened question.
type AnswerControls = {
  answer: (field: string, value: string) => void;
  changeAnswer: (field: string) => void;
  // The field of the reopened question that takes focus when it shows, or null.
  focusField: string | null;
  focused: () => void;
  answersRef: RefObject<HTMLDivElement>;
};

const AnswerContext = createContext<AnswerControls | null>(null);

function useAnswerControls(): AnswerControls {
  const controls = useContext(AnswerContext);
  if (!controls) throw new Error("AnswerContext is missing.");
  return controls;
}

// The number of a question: its place in the order that the runs first asked the fields.
function questionNumber(view: LoadedView, field: string): number {
  return view.choices.questionOrder.indexOf(field) + 1;
}

// One open question: the value of an Agent field. A reopened question starts with the old answer.
function AgentQuestion({ view, field, stoppedAt }: { view: LoadedView; field: string; stoppedAt: number }) {
  const { answer, focusField, focused } = useAnswerControls();
  const [value, setValue] = useState(() => view.choices.reopened.get(field) ?? "");
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focusField !== field) return;
    inputRef.current?.focus();
    focused();
  }, [focusField, field, focused]);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (value.trim() !== "") answer(field, value.trim());
  };
  return (
    <QuestionCard
      label={`Assist asks, question ${questionNumber(view, field)}`}
      question={
        <>
          {`The run stopped at rule ${stoppedAt}. The rule reads `}
          <code>Agent.{field}</code>, and the case does not hold this fact.
        </>
      }
      note={<>Which value of <code>Agent.{field}</code> do you want to test?</>}
    >
      <form className="rule-test__answer" onSubmit={submit}>
        <label htmlFor={inputId} className="rule-test__name">
          Value of Agent.{field}
        </label>
        <input
          ref={inputRef}
          id={inputId}
          className="rule-test__value"
          autoComplete="off"
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
        <button type="submit" className="small-button" disabled={value.trim() === ""}>
          {TEXT.useAnswer}
        </button>
      </form>
    </QuestionCard>
  );
}

// The questions that stopped the run, as in artboard R05.
function Questions({ view, result }: { view: LoadedView; result: RuleTestResult }) {
  const { stoppedAt, questions } = result;
  if (stoppedAt === null || questions.length === 0) return null;
  return (
    <section className="rule-test__section" aria-label={TEXT.questions}>
      <h3 className="rule-test__heading">
        {TEXT.questions} <span className="rule-test__heading-note">{questions.length} open. One answer applies to the whole test.</span>
      </h3>
      {questions.map((field) => (
        <AgentQuestion key={field} view={view} field={field} stoppedAt={stoppedAt} />
      ))}
    </section>
  );
}

// The answers of the person, as in artboard R07, in the order of their question numbers. Change answer removes the
// answer and runs the test again at once, so the question shows again.
function Answers({ view }: { view: LoadedView }) {
  const { changeAnswer, answersRef } = useAnswerControls();
  const answers = [...view.choices.agentAnswers].sort(([a], [b]) => questionNumber(view, a) - questionNumber(view, b));
  if (answers.length === 0) return null;
  return (
    <div ref={answersRef} role="group" aria-label="Your answers" tabIndex={-1} className="rule-test__answers">
      {answers.map(([field, value]) => {
        const number = questionNumber(view, field);
        return (
          <div key={field} className="rule-test__answered">
            <span className="rule-test__name">Your answer to question {number}, used for the whole test:</span>
            <code>{value}</code>
            <button
              type="button"
              className="small-button"
              aria-label={`Change answer to question ${number}`}
              disabled={view.choices.status === null}
              onClick={() => changeAnswer(field)}
            >
              {TEXT.changeAnswer}
            </button>
          </div>
        );
      })}
    </div>
  );
}

function TestResult({
  data,
  view,
  result,
  onChooseInsurer,
}: {
  data: RulesData;
  view: LoadedView;
  result: RuleTestResult;
  onChooseInsurer: () => void;
}) {
  if (result.refused !== null) {
    return (
      <div role="alert" className="rule-test__refusal">
        <p>{result.refused}</p>
        {result.refused === NO_INSURER_REASON && (
          <button type="button" className="small-button" onClick={onChooseInsurer}>
            {TEXT.chooseInsurerControl}
          </button>
        )}
      </div>
    );
  }
  return (
    <div className="rule-test__result">
      <p className="rule-test__title">
        What the rules would do on case <code>{view.caseId}</code> at <code>{view.choices.status}</code>
      </p>
      <ReadingLabel />
      <Questions view={view} result={result} />
      <CoverageBar result={result} />
      {result.trace.length > 0 && <RuleTrace result={result} names={data.questionTexts} />}
      {result.stoppedAt === null ? (
        <CombinedResult lines={result.combined} fired={result.coverage.fired} />
      ) : (
        <p className="rule-test__note">{TEXT.combinedAfterStop}</p>
      )}
    </div>
  );
}

function RunControl({
  data,
  view,
  onRun,
  insurerRef,
}: {
  data: RulesData;
  view: LoadedView;
  onRun: RuleTestProps["onRun"];
  insurerRef: RefObject<HTMLSelectElement>;
}) {
  const { result, choices } = view;
  return (
    <>
      <div className="rule-test__run">
        <button type="button" className="small-button" disabled={choices.status === null} onClick={() => onRun()}>
          {TEXT.run}
        </button>
        <span className="rule-test__note">{choices.status === null ? TEXT.chooseStatusFirst : TEXT.readingOnly}</span>
      </div>
      <Answers view={view} />
      {result === null ? (
        <p className="rule-test__note">{TEXT.notRun}</p>
      ) : (
        <TestResult data={data} view={view} result={result} onChooseInsurer={() => insurerRef.current?.focus()} />
      )}
    </>
  );
}

// The inputs and the run share the ref of the insurer control, so that a refusal for no insurer can focus it.
function LoadedTest({
  data,
  view,
  onChoose,
  onRun,
}: {
  data: RulesData;
  view: LoadedView;
  onChoose: RuleTestProps["onChoose"];
  onRun: RuleTestProps["onRun"];
}) {
  const insurerRef = useRef<HTMLSelectElement>(null);
  const answersRef = useRef<HTMLDivElement>(null);
  // Where focus goes after the next run: the answers, or the input of a reopened question.
  const [focus, setFocus] = useState<{ kind: "answers" } | { kind: "question"; field: string } | null>(null);
  const { agentAnswers, reopened } = view.choices;

  useEffect(() => {
    if (focus?.kind !== "answers" || !answersRef.current) return;
    answersRef.current.focus();
    setFocus(null);
  }, [focus, view]);

  const controls: AnswerControls = {
    answer: (field, value) => {
      const stillOpen = new Map(reopened);
      stillOpen.delete(field);
      onRun({ agentAnswers: new Map([...agentAnswers, [field, value]]), reopened: stillOpen });
      setFocus({ kind: "answers" });
    },
    changeAnswer: (field) => {
      const answers = new Map(agentAnswers);
      answers.delete(field);
      onRun({ agentAnswers: answers, reopened: new Map([...reopened, [field, agentAnswers.get(field) ?? ""]]) });
      setFocus({ kind: "question", field });
    },
    focusField: focus?.kind === "question" ? focus.field : null,
    focused: () => setFocus(null),
    answersRef,
  };
  return (
    <AnswerContext.Provider value={controls}>
      <TestInputs data={data} view={view} onChoose={onChoose} insurerRef={insurerRef} />
      <RunControl data={data} view={view} onRun={onRun} insurerRef={insurerRef} />
    </AnswerContext.Provider>
  );
}

function caseIdOf(view: CaseView): string {
  return "caseId" in view ? String(view.caseId) : "";
}

export function RuleTest({ data, view, onRead, onChoose, onRun, onOpenScheme }: RuleTestProps) {
  // The typed id. It starts from the case of this open, so a return to the tab keeps it.
  const [text, setText] = useState(() => caseIdOf(view));
  // A request in words reads a case. The input then shows its id, and stays editable.
  const viewCaseId = caseIdOf(view);
  useEffect(() => {
    if (viewCaseId !== "") setText(viewCaseId);
  }, [viewCaseId]);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onRead(text);
  };
  return (
    <div className="rule-test">
      <form className="rule-test__case" onSubmit={submit}>
        <label className="rule-test__input">
          <span className="rule-test__name">{TEXT.idLabel}</span>
          <input className="rule-test__id" inputMode="numeric" autoComplete="off" value={text} onChange={(event) => setText(event.target.value)} />
        </label>
        <button type="submit" className="small-button" disabled={view.kind === "reading"}>
          {TEXT.read}
        </button>
      </form>
      <p className="rule-test__note">{TEXT.note}</p>
      {view.kind === "invalid" && (
        <p role="alert" className="rule-test__problem">
          {RULE_TEST_TEXT.invalidId}
        </p>
      )}
      {view.kind === "reading" && (
        <WorkingLine text={`Reading case ${view.caseId}`} className="rule-test__note" />
      )}
      {view.kind === "failed" && (
        <p role="alert" className="rule-test__problem">
          {view.text}
        </p>
      )}
      {view.kind === "other-scheme" && <OtherScheme data={data} view={view} onOpenScheme={onOpenScheme} />}
      {view.kind === "loaded" && (
        <>
          <p className="rule-test__note">{recordLine(view.caseId, view.read.record.caseRecordId, view.records)}</p>
          <LoadedTest data={data} view={view} onChoose={onChoose} onRun={onRun} />
        </>
      )}
    </div>
  );
}
