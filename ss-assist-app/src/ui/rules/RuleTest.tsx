import { useId, useRef, useState, type FormEvent, type RefObject } from "react";
import { NO_INSURER_REASON, type RuleTestResult } from "../../domain/rule-test/run";
import { compareStatus } from "../../domain/rules/status-groups";
import { CombinedResult } from "./CombinedResult";
import { insurerLabel } from "./insurer-label";
import { ReadingLabel } from "./ReadingLabel";
import { RuleTrace } from "./RuleTrace";
import { coverageLine, evaluatedCount } from "./test-text";
import type { RulesData } from "./useRules";
import { RULE_TEST_TEXT, type CaseView, type TestChoices } from "./useRuleTest";

// The Test on a case tab, artboard R06. Task 12 opens a case and shows the test inputs. Task 15 runs the test and shows
// the coverage, the trace, and the combined result. Nothing here changes the case or the scheme.

const TEXT = {
  idLabel: "Case record id",
  read: "Read the case",
  note: "Assist reads the case record, its answers, its matrix, and its endorsements. The test changes nothing on the case or the scheme.",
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
} as const;

export type RuleTestProps = {
  data: RulesData;
  view: CaseView;
  onRead: (text: string) => void;
  onChoose: (choices: Partial<TestChoices>) => void;
  // Runs the test with the current inputs. A change of an input clears the result.
  onRun: () => void;
  // Opens the scheme of a case on another scheme, and reads its rules. It uses the scheme open path of the subject bar.
  onOpenScheme: (schemeId: number, name: string | null) => void;
};

function insurerHint(matrixInsurers: readonly number[] | null, chosen: number | null, data: RulesData): string {
  if (matrixInsurers === null) return TEXT.matrixNotRead;
  if (matrixInsurers.length === 0) return TEXT.noInsurer;
  if (matrixInsurers.length > 1) return `The matrix of the case names ${matrixInsurers.length} insurers. Choose the insurer to test.`;
  return chosen === matrixInsurers[0] ? TEXT.fromMatrix : `The matrix of the case names ${insurerLabel(matrixInsurers[0], data.insurerNames)}.`;
}

// The statuses of the rules and the status of the case, in the display order of the rules view.
export function statusOptions(data: RulesData, caseStatus: string | null): string[] {
  const statuses = new Set<string>();
  for (const rule of data.rules) if (rule.caseRecordStatus !== null) statuses.add(rule.caseRecordStatus);
  if (caseStatus !== null) statuses.add(caseStatus);
  return [...statuses].sort(compareStatus);
}

// The insurers of the scheme record, then any other named insurer of the matrix.
export function insurerOptions(data: RulesData, matrixInsurers: readonly number[] | null): number[] {
  return [...new Set([...(data.scheme.insurerIds ?? []), ...(matrixInsurers ?? [])])];
}

type LoadedView = Extract<CaseView, { kind: "loaded" }>;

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
  const statuses = statusOptions(data, record.status);
  const insurers = insurerOptions(data, view.matrixInsurers);
  return (
    <div role="group" aria-label="Test inputs" className="rule-test__inputs">
      <div className="rule-test__input">
        <span className="rule-test__name">Case</span>
        <code>{record.caseRecordId}</code>
      </div>
      <div className="rule-test__input">
        <span className="rule-test__name">Record type, from the case</span>
        <code>{record.type ?? TEXT.noType}</code>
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
        Case {view.caseRecordId} is on {where}. These are the rules of {data.scheme.name}. Assist tests a case only on the rules of its own scheme.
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
  const { coverage } = result;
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
    </div>
  );
}

function TestResult({ data, view, result, onChooseInsurer }: { data: RulesData; view: LoadedView; result: RuleTestResult; onChooseInsurer: () => void }) {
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
        What the rules would do on case <code>{view.read.record.caseRecordId}</code> at <code>{view.choices.status}</code>
      </p>
      <ReadingLabel />
      {result.notApplied.length > 0 && (
        <ul className="rule-test__not-applied" aria-label="Rules not in this test">
          {result.notApplied.map((item) => (
            <li key={item.ruleId}>
              Rule {item.ruleId} is not in this test. {item.reason}
            </li>
          ))}
        </ul>
      )}
      {result.stoppedAt !== null && (
        <p role="status" className="rule-test__stopped">
          The run stopped at rule {result.stoppedAt}. The rule needs an answer to{" "}
          {result.questions.map((field, index) => (
            <span key={field}>
              {index > 0 && ", "}
              <code>{field}</code>
            </span>
          ))}
          . Assist does not ask for this answer yet.
        </p>
      )}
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
  onRun: () => void;
  insurerRef: RefObject<HTMLSelectElement>;
}) {
  const { result, choices } = view;
  return (
    <>
      <div className="rule-test__run">
        <button type="button" className="small-button" disabled={choices.status === null} onClick={onRun}>
          {TEXT.run}
        </button>
        <span className="rule-test__note">{choices.status === null ? TEXT.chooseStatusFirst : TEXT.readingOnly}</span>
      </div>
      {result === null ? (
        <p className="rule-test__note">{TEXT.notRun}</p>
      ) : (
        <TestResult data={data} view={view} result={result} onChooseInsurer={() => insurerRef.current?.focus()} />
      )}
    </>
  );
}

// The inputs and the run share the ref of the insurer control, so that a refusal for no insurer can focus it.
function LoadedTest({ data, view, onChoose, onRun }: { data: RulesData; view: LoadedView; onChoose: RuleTestProps["onChoose"]; onRun: () => void }) {
  const insurerRef = useRef<HTMLSelectElement>(null);
  return (
    <>
      <TestInputs data={data} view={view} onChoose={onChoose} insurerRef={insurerRef} />
      <RunControl data={data} view={view} onRun={onRun} insurerRef={insurerRef} />
    </>
  );
}

function caseIdOf(view: CaseView): string {
  if (view.kind === "loaded") return String(view.read.record.caseRecordId);
  return "caseRecordId" in view ? String(view.caseRecordId) : "";
}

export function RuleTest({ data, view, onRead, onChoose, onRun, onOpenScheme }: RuleTestProps) {
  // The typed id. It starts from the case of this open, so a return to the tab keeps it.
  const [text, setText] = useState(() => caseIdOf(view));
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
        <p role="status" className="rule-test__note">
          Reading case {view.caseRecordId}
        </p>
      )}
      {view.kind === "failed" && (
        <p role="alert" className="rule-test__problem">
          {view.text}
        </p>
      )}
      {view.kind === "other-scheme" && <OtherScheme data={data} view={view} onOpenScheme={onOpenScheme} />}
      {view.kind === "loaded" && (
        <>
          <LoadedTest data={data} view={view} onChoose={onChoose} onRun={onRun} />
        </>
      )}
    </div>
  );
}
