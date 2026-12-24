import type { CheckResult } from "./types";

// The state of a check result in plain words, for the check list and the chat tools.
// A failed fail check is a problem. A failed warn check is a note.
export type PlainState = "passed" | "problem" | "note" | "not run";

export const STATE_LABEL: Readonly<Record<PlainState, string>> = {
  passed: "Passed",
  problem: "Problem",
  note: "Note",
  "not run": "Not run",
};

export function plainState(result: CheckResult): PlainState {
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
