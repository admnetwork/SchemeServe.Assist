import { plainState, STATE_LABEL, type PlainState } from "../domain/checks/check-words";
import type { CheckResult, Finding } from "../domain/checks/types";
import { useDebug } from "./debug";
import { BlocksSignOff } from "./parts/BlocksSignOff";

export { checkSummary } from "../domain/checks/check-words";

// A row shows this many findings. The rest sit in a closed list.
const SHOWN_FINDINGS = 5;

const STATE_CLASS: Readonly<Record<PlainState, string>> = {
  passed: "check-row--passed",
  problem: "check-row--failed",
  note: "check-row--note",
  "not run": "check-row--not-evaluated",
};

// With no option, the list shows the source only in Debug. The open rule of the rules view sets showSource.
type CheckListOptions = { showSource?: boolean };

function FindingList({
  findings,
  label,
  debug,
}: {
  findings: readonly Finding[];
  label: string;
  debug: boolean;
}) {
  return (
    <ul className="check-row__findings" aria-label={label}>
      {findings.map((finding, index) => (
        <li key={index} className="check-row__finding">
          {debug && <code className="mono">{finding.target}</code>}
          <span>{debug && finding.debug !== undefined ? finding.debug : finding.message}</span>
        </li>
      ))}
    </ul>
  );
}

// One check in part 2, and one warning in the open rule of the rules view. The check id and the finding targets show only in Debug. The source shows only in Debug,
// unless showSource is true.
// from says in plain words where the check comes from, at the end of its head.
export function CheckRow({ result, from, showSource = false }: { result: CheckResult; from?: string } & CheckListOptions) {
  const { debug } = useDebug();
  const state = plainState(result);
  return (
    <li className={`check-row ${STATE_CLASS[state]}`} data-check-id={result.id}>
      <div className="check-row__head">
        <span className="check-row__state">{STATE_LABEL[state]}</span>
        <span className="check-row__title">{result.title}</span>
        {state === "problem" && <BlocksSignOff />}
        {from !== undefined && <span className="check-row__from">{from}</span>}
      </div>
      {showSource && <p className="check-row__source">{result.source}</p>}
      {debug && (
        <div className="check-row__debug">
          <code className="check-row__source mono">{result.id}</code>
          {!showSource && <code className="check-row__source mono">{result.source}</code>}
        </div>
      )}
      {result.state === "not evaluated" && <p className="check-row__reason">{result.reason}</p>}
      {result.state === "failed" && result.note !== undefined && <p className="check-row__reason">{result.note}</p>}
      {result.state === "failed" && result.findings.length > 0 && (
        <FindingList
          findings={result.findings.slice(0, SHOWN_FINDINGS)}
          label={`Findings of ${result.title}`}
          debug={debug}
        />
      )}
      {result.state === "failed" && result.findings.length > SHOWN_FINDINGS && (
        <details className="check-row__more">
          <summary>Show {result.findings.length - SHOWN_FINDINGS} more</summary>
          <FindingList
            findings={result.findings.slice(SHOWN_FINDINGS)}
            label={`More findings of ${result.title}`}
            debug={debug}
          />
        </details>
      )}
    </li>
  );
}

// The check list in part 2: the notes, the checks to read, and a closed list of the checks that passed.
export function CheckList({
  results,
  notes = [],
  ...options
}: { results: readonly CheckResult[]; notes?: readonly string[] } & CheckListOptions) {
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
            <CheckRow key={result.id} result={result} {...options} />
          ))}
        </ul>
      )}
      {passed.length > 0 && (
        <details className="check-list__all">
          <summary className="check-list__toggle">
            Show the {passed.length} {passed.length === 1 ? "check" : "checks"} that passed
          </summary>
          <ul className="check-list" aria-label="Checks that passed">
            {passed.map((result) => (
              <CheckRow key={result.id} result={result} {...options} />
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
