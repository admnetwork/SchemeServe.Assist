import { useId, useState, type FormEvent } from "react";
import { compareStatus } from "../../domain/rules/status-groups";
import { insurerLabel } from "./insurer-label";
import type { RulesData } from "./useRules";
import { RULE_TEST_TEXT, type CaseView, type TestChoices } from "./useRuleTest";

// The Test on a case tab, artboard R06. Task 12 opens a case and shows the test inputs.
// The run, the trace, and the combined result come in later tasks. Nothing here changes the case or the scheme.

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
  notBuilt: "Assist does not run the rules yet. A later step adds the trace and the combined result.",
} as const;

export type RuleTestProps = {
  data: RulesData;
  view: CaseView;
  onRead: (text: string) => void;
  onChoose: (choices: Partial<TestChoices>) => void;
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

function TestInputs({ data, view, onChoose }: { data: RulesData; view: Extract<CaseView, { kind: "loaded" }>; onChoose: RuleTestProps["onChoose"] }) {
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

function caseIdOf(view: CaseView): string {
  if (view.kind === "loaded") return String(view.read.record.caseRecordId);
  return "caseRecordId" in view ? String(view.caseRecordId) : "";
}

export function RuleTest({ data, view, onRead, onChoose, onOpenScheme }: RuleTestProps) {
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
          <TestInputs data={data} view={view} onChoose={onChoose} />
          <p className="rule-test__note">{TEXT.notBuilt}</p>
        </>
      )}
    </div>
  );
}
