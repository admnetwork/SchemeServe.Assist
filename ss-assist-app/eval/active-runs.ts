// The guard against another test run. Two runs at the same time change the time of each model call and share the rate
// limit of the account, so an evaluation runs alone (docs/specs/doing/slice-11-build-from-specification-plan.md, Tasks
// 18 and 23). The dev server and the eval Worker are not test runs.

const VITEST = /(?:^|\/)vitest(?:\.mjs)?$|\/vitest\/dist\//;
const PLAYWRIGHT = /(?:^|\/)playwright$|\/playwright(?:-core)?\/(?:.*\/)?cli\.js$|\/@playwright\/test\/cli\.js$/;
const EVALUATION = /(?:^|\/)(?:run-e1|run-e4-rules|run-e4-ratings|run-e4-opposites|run-e7|run-vision|run-chat-probe|run-personal|run-options|run-submission|run-summary|run-round-trip|run-transcribe-probe|run-dictation-probe)\.mjs$/;

// The kind of test run of one command line, or null. Only a node process counts, so that an editor, a search, or a
// shell that names a test file is not a test run.
function runName(args: string): string | null {
  // A vitest process can set its title to "node (vitest)" or "node (vitest 3)".
  if (/^node \(vitest\b/.test(args)) return "vitest";
  const [command = "", ...words] = args.split(/\s+/);
  if (!/(?:^|\/)node(?:js)?$/.test(command)) return null;
  if (words.some((word) => VITEST.test(word))) return "vitest";
  if (words.some((word) => PLAYWRIGHT.test(word)) && words.includes("test")) return "playwright";
  if (words.some((word) => EVALUATION.test(word))) return "another evaluation";
  return null;
}

// Throw when the process list holds a test run other than the process ownPid. list is the output of
// ps -eo pid=,args=: one process on each line. The message holds the kind and the process id only.
export function refuseOtherRuns(list: string, ownPid: number): void {
  // vitest starts many worker processes, so the message names the first process of each kind and the count of the others.
  const runs = new Map<string, string[]>();
  for (const line of list.split("\n")) {
    const match = /^\s*(\d+)\s+(.+?)\s*$/.exec(line);
    if (match === null || Number(match[1]) === ownPid) continue;
    const name = runName(match[2]!);
    if (name !== null) runs.set(name, [...(runs.get(name) ?? []), match[1]!]);
  }
  if (runs.size === 0) return;
  const names = [...runs].map(([name, [first, ...others]]) => `${name} (process ${first}${others.length === 0 ? "" : ` and ${others.length} more`})`).join(", ");
  throw new Error(`Another test run is active: ${names}. Wait until it stops, then start the run again.`);
}
