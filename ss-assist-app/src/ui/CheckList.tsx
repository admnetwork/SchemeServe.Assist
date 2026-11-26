import type { CheckResult } from "../domain/checks/types";
import { useDebug } from "./debug";

// The state of a check result in plain words. A failed fail check is a problem. A failed warn check is a note.
type PlainState = "passed" | "problem" | "note" | "not run";

const STATE_LABEL: Readonly<Record<PlainState, string>> = {
  passed: "Passed",
  problem: "Problem",
  note: "Note",
  "not run": "Not run",
};

const STATE_CLASS: Readonly<Record<PlainState, string>> = {
  passed: "check-row--passed",
  problem: "check-row--failed",
  note: "check-row--note",
  "not run": "check-row--not-evaluated",
};

function plainState(result: CheckResult): PlainState {
  if (result.state === "passed") return "passed";
  if (result.state === "not evaluated") return "not run";
  return result.level === "fail" ? "problem" : "note";
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

// One line for the Code badge, for example "11 checks: 10 passed, 1 note.".
// A count of zero is left out, except the count of the checks that passed.
export function checkSummary(results: readonly CheckResult[]): string {
  const count = (state: PlainState) => results.filter((result) => plainState(result) === state).length;
  const parts = [`${count("passed")} passed`];
  if (count("problem") > 0) parts.push(plural(count("problem"), "problem"));
  if (count("note") > 0) parts.push(plural(count("note"), "note"));
  if (count("not run") > 0) parts.push(`${count("not run")} not run`);
  return `${plural(results.length, "check")}: ${parts.join(", ")}.`;
}

// One check in part 2. The source, the check id, and the finding targets show only in Debug.
function CheckRow({ result }: { result: CheckResult }) {
  const { debug } = useDebug();
  const state = plainState(result);
  return (
    <li className={`check-row ${STATE_CLASS[state]}`}>
      <div className="check-row__head">
        <span className="check-row__state">{STATE_LABEL[state]}</span>
        <span className="check-row__title">{result.title}</span>
        {state === "problem" && <span className="issue-row__label">Blocks sign-off</span>}
      </div>
      {debug && (
        <div className="check-row__debug">
          <code className="check-row__source mono">{result.id}</code>
          <code className="check-row__source mono">{result.source}</code>
        </div>
      )}
      {result.state === "not evaluated" && <p className="check-row__reason">{result.reason}</p>}
      {result.state === "failed" && result.findings.length > 0 && (
        <ul className="check-row__findings" aria-label={`Findings of ${result.title}`}>
          {result.findings.map((finding, index) => (
            <li key={index} className="check-row__finding">
              {debug && <code className="mono">{finding.target}</code>}
              <span>{finding.message}</span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

// The check list in part 2: the notes, the checks to read, and a closed list of the checks that passed.
export function CheckList({ results, notes = [] }: { results: readonly CheckResult[]; notes?: readonly string[] }) {
  const toRead = results.filter((result) => result.state !== "passed");
  const passed = results.filter((result) => result.state === "passed");
  return (
    <div className="check-list-part">
      {notes.map((note, index) => (
        <p key={index} className="proposal-part__text">
          {note}
        </p>
      ))}
      {toRead.length > 0 && (
        <ul className="check-list" aria-label="Checks to read">
          {toRead.map((result) => (
            <CheckRow key={result.id} result={result} />
          ))}
        </ul>
      )}
      {passed.length > 0 && (
        <details className="check-list__all">
          <summary className="check-list__toggle">Show all checks</summary>
          <ul className="check-list" aria-label="Checks that passed">
            {passed.map((result) => (
              <CheckRow key={result.id} result={result} />
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
