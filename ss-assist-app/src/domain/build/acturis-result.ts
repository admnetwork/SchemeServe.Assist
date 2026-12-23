import { ALL_CHECKS, runChecks } from "../checks/run-checks";
import type { CheckResult } from "../checks/types";
import { buildNameIndex } from "../question-set/names";
import type { QuestionSet } from "../question-set/types";
import { buildFromUnits, type ActurisBuild } from "./acturis-build";
import { acturisCoverage, type ActurisCoverage } from "./acturis-coverage";
import { resolveRefusedRows, type BuildChoices, type ChoiceProblem } from "./choices";
import { buildWithFixedPages, type FixedPagesRecord, type ReferenceSource } from "./fixed-pages";
import type { ActurisSource } from "./units";

// One result for each change of the person (slice 11 Task 25): the build, its coverage, the checks of SchemeServe, and the
// answer to "can the import go on". The choices view and the import hand-over (Task 15) read it.

export type ActurisReference = { source: ReferenceSource; set: QuestionSet };

// Why the import cannot go on:
// - coverage: a failed row, or a fault of Assist (ActurisCoverage.importBlock).
// - choice: a choice that the build cannot use, when the result differs from what the person asked for.
// - check: a fail check of slice 1 that did not pass, so SchemeServe refuses the save.
export type ImportReason = { from: "coverage" | "choice" | "check"; text: string };

export type ActurisResult = {
  // fixedPages is absent when no reference is loaded.
  build: ActurisBuild & { fixedPages?: FixedPagesRecord };
  coverage: ActurisCoverage;
  // The fail checks that did not pass.
  failedChecks: CheckResult[];
  // Each choice that the build could not use, also when it does not block.
  problems: ChoiceProblem[];
  // It does not cover the reference scheme, the scheme name, and the insurers. The import needs them too (Task 15).
  importState: { canImport: boolean; reasons: ImportReason[] };
};

// The base of a build with no reference scheme. It holds nothing, so it keeps no name.
const NO_REFERENCE: QuestionSet = { schemeId: 0, masterAccountId: 0, questionPages: [], pageTriggers: [], riskGroups: [] };

const FAIL_CHECKS = ALL_CHECKS.filter((check) => check.level === "fail");

export function acturisResult({ source, choices, reference }: { source: ActurisSource; choices: BuildChoices; reference?: ActurisReference }): ActurisResult {
  const { units } = source;
  const build: ActurisResult["build"] = reference === undefined ? buildFromUnits({ units, base: NO_REFERENCE, choices }) : buildWithFixedPages({ units, reference, choices });
  const coverage = acturisCoverage(source, build, choices);
  const failedChecks = checksOf(build.set, reference !== undefined);
  const problems = [...build.problems, ...resolveRefusedRows(source.failed, choices).problems];
  const reasons: ImportReason[] = [
    ...coverage.importBlock.reasons.map((text) => ({ from: "coverage" as const, text })),
    ...problems.filter((problem) => problem.blocks).map(({ message }) => ({ from: "choice" as const, text: message })),
    ...failedChecks.map((check) => ({ from: "check" as const, text: checkText(check) })),
  ];
  return { build, coverage, failedChecks, problems, importState: { canImport: reasons.length === 0, reasons } };
}

// The risk groups come from the reference scheme. So a build without one has no "Main" risk group, and that is no fault of
// a choice. The built set is new, so it has no saved name.
function checksOf(set: QuestionSet, hasReference: boolean): CheckResult[] {
  const input = { set, nameIndex: buildNameIndex(set), version: "saved" as const, savedNames: new Set<string>(), riskGroupsRead: true };
  const checks = hasReference ? FAIL_CHECKS : FAIL_CHECKS.filter((check) => check.id !== "main-risk-group");
  return runChecks(input, checks).filter((result) => result.state !== "passed");
}

function checkText(check: CheckResult): string {
  if (check.state === "not evaluated") return `A check did not run: ${check.title}. ${check.reason}`;
  const [first] = check.findings;
  const more = check.findings.length - 1;
  return `A check failed: ${check.title}. ${first?.message ?? ""}${more > 0 ? ` The check found ${more} more.` : ""}`;
}
