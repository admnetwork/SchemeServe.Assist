import type { ReactNode } from "react";
import type { CheckResult, Finding } from "../domain/checks/types";
import { useDebug } from "./debug";
import { BlocksSignOff } from "./parts/BlocksSignOff";

// A row shows this many findings. The rest sit in a closed list.
const SHOWN_FINDINGS = 5;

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

// Options of a check list. With no options, the list shows the source only in Debug, and each finding as its message.
type CheckListOptions = {
  // True to show the source of each check outside Debug too. The Warnings tab of the rules view sets it.
  showSource?: boolean;
  // Content to show after the message of a finding, such as a control for each rule that the finding names.
  findingExtra?: (finding: Finding) => ReactNode;
  // The id of a check to expand: its row takes tabIndex -1, so a caller can focus it, and its closed lists open.
  // The Warnings tab sets it for a request in words that names a check.
  openCheckId?: string;
  // A new number for each request for openCheckId. A closed list then opens again.
  openSeq?: number;
};

function FindingList({
  findings,
  label,
  debug,
  findingExtra,
}: {
  findings: readonly Finding[];
  label: string;
  debug: boolean;
  findingExtra?: CheckListOptions["findingExtra"];
}) {
  return (
    <ul className="check-row__findings" aria-label={label}>
      {findings.map((finding, index) => (
        <li key={index} className="check-row__finding">
          {debug && <code className="mono">{finding.target}</code>}
          <span>{debug && finding.debug !== undefined ? finding.debug : finding.message}</span>
          {findingExtra?.(finding)}
        </li>
      ))}
    </ul>
  );
}

// One check in part 2, and one warning in the open rule of the rules view. The check id and the finding targets show only in Debug. The source shows only in Debug,
// unless showSource is true.
export function CheckRow({ result, showSource = false, findingExtra, openCheckId, openSeq }: { result: CheckResult } & CheckListOptions) {
  const { debug } = useDebug();
  const state = plainState(result);
  const expand = openCheckId === result.id;
  return (
    <li className={`check-row ${STATE_CLASS[state]}`} data-check-id={result.id} tabIndex={expand ? -1 : undefined}>
      <div className="check-row__head">
        <span className="check-row__state">{STATE_LABEL[state]}</span>
        <span className="check-row__title">{result.title}</span>
        {state === "problem" && <BlocksSignOff />}
      </div>
      {showSource && <p className="check-row__source">{result.source}</p>}
      {debug && (
        <div className="check-row__debug">
          <code className="check-row__source mono">{result.id}</code>
          {!showSource && <code className="check-row__source mono">{result.source}</code>}
        </div>
      )}
      {result.state === "not evaluated" && <p className="check-row__reason">{result.reason}</p>}
      {result.state === "failed" && result.findings.length > 0 && (
        <FindingList
          findings={result.findings.slice(0, SHOWN_FINDINGS)}
          label={`Findings of ${result.title}`}
          debug={debug}
          findingExtra={findingExtra}
        />
      )}
      {result.state === "failed" && result.findings.length > SHOWN_FINDINGS && (
        <details key={expand ? `open-${openSeq ?? 0}` : "more"} className="check-row__more" open={expand || undefined}>
          <summary>Show {result.findings.length - SHOWN_FINDINGS} more</summary>
          <FindingList
            findings={result.findings.slice(SHOWN_FINDINGS)}
            label={`More findings of ${result.title}`}
            debug={debug}
            findingExtra={findingExtra}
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
        <details
          key={passed.some((result) => result.id === options.openCheckId) ? `open-${options.openSeq ?? 0}` : "all"}
          className="check-list__all"
          open={passed.some((result) => result.id === options.openCheckId) || undefined}
        >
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
