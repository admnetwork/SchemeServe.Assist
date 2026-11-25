import { useId, useState } from "react";
import type { CheckLevel, CheckResult, CheckState } from "../domain/checks/types";

const STATE_LABEL: Readonly<Record<CheckState, string>> = {
  passed: "Passed",
  failed: "Failed",
  "not evaluated": "Not evaluated",
};

const STATE_CLASS: Readonly<Record<CheckState, string>> = {
  passed: "check-row--passed",
  failed: "check-row--failed",
  "not evaluated": "check-row--not-evaluated",
};

const LEVEL_LABEL: Readonly<Record<CheckLevel, string>> = { fail: "Fail", warn: "Warn" };

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

// One check in part 2. A failed row with findings opens to its findings. A row that was not evaluated shows the reason.
function CheckRow({ result }: { result: CheckResult }) {
  const [open, setOpen] = useState(false);
  const findingsId = useId();
  const titleId = useId();
  return (
    <li className={`check-row ${STATE_CLASS[result.state]}`}>
      <div className="check-row__head">
        <span className="check-row__state">{STATE_LABEL[result.state]}</span>
        <span id={titleId} className="check-row__title">
          {result.title}
        </span>
        <span className="check-row__level">{LEVEL_LABEL[result.level]}</span>
      </div>
      <code className="check-row__source mono">{result.source}</code>
      {result.state === "not evaluated" && <p className="check-row__reason">{result.reason}</p>}
      {result.state === "failed" && result.findings.length > 0 && (
        <>
          <button
            type="button"
            className="small-button check-row__toggle"
            aria-expanded={open}
            aria-controls={findingsId}
            aria-describedby={titleId}
            onClick={() => setOpen((value) => !value)}
          >
            Show {plural(result.findings.length, "finding")}
          </button>
          <ul id={findingsId} className="check-row__findings" hidden={!open}>
            {result.findings.map((finding, index) => (
              <li key={index} className="check-row__finding">
                <code className="mono">{finding.target}</code>
                <span>{finding.message}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </li>
  );
}

// The check rows in part 2, one row for each check.
export function CheckList({ results }: { results: CheckResult[] }) {
  return (
    <ul className="check-list" aria-label="Checks">
      {results.map((result) => (
        <CheckRow key={result.id} result={result} />
      ))}
    </ul>
  );
}
