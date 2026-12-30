import { ALL_CHECKS, runChecks } from "../checks/run-checks";
import type { Check, CheckResult } from "../checks/types";
import { buildNameIndex } from "../question-set/names";
import type { QuestionSet, RiskGroup } from "../question-set/types";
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
  // handOver() in hand-over.ts adds the reasons outside the build, and gives the answer of the view (Task 15).
  importState: { canImport: boolean; reasons: ImportReason[] };
};

// The base of a build with no reference scheme. Core refuses a save with no risk group and a save with no "Main"
// (SchemeServe.QuestionSetsApi/Models/QuestionSets/QuestionSetInput.cs:22-23, BLL/QuestionSetsService.cs:346-350). So
// the base holds "Main", as Core's own default set does (Models/QuestionSets/RiskGroup.cs:28). It holds no page, so it
// keeps no name. Core adds its calculation page to a set that has none (BLL/QuestionSetSerializerService.cs:924-936).
const MAIN: RiskGroup = { name: "Main", position: 0, colour: null, defaultInsurer: 0, reportName: null, isAddOn: false, reportName_Active: false, reportName_AsTotal: false, modifiers: [] };
const NO_REFERENCE: QuestionSet = { schemeId: 0, masterAccountId: 0, questionPages: [], pageTriggers: [], riskGroups: [MAIN] };

// The fail checks that did not pass on a built set, and the reason of each one that blocks the import.
export function failReasons(set: QuestionSet): { failedChecks: CheckResult[]; reasons: ImportReason[] } {
  const failedChecks = checksOf(set, FAIL_CHECKS).filter((result) => result.state !== "passed");
  return { failedChecks, reasons: failedChecks.map((check) => ({ from: "check", text: checkText(check) })) };
}

const FAIL_CHECKS = ALL_CHECKS.filter((check) => check.level === "fail");

export function acturisResult({ source, choices, reference }: { source: ActurisSource; choices: BuildChoices; reference?: ActurisReference }): ActurisResult {
  const { units } = source;
  const build: ActurisResult["build"] = reference === undefined ? buildFromUnits({ units, base: NO_REFERENCE, choices }) : buildWithFixedPages({ units, reference, choices });
  const coverage = acturisCoverage(source, build, choices);
  const { failedChecks, reasons: checkReasons } = failReasons(build.set);
  const problems = [...build.problems, ...resolveRefusedRows(source.failed, choices).problems];
  const reasons: ImportReason[] = [
    ...coverage.importBlock.reasons.map((text) => ({ from: "coverage" as const, text })),
    ...problems.filter((problem) => problem.blocks).map(({ message }) => ({ from: "choice" as const, text: message })),
    ...checkReasons,
  ];
  return { build, coverage, failedChecks, problems, importState: { canImport: reasons.length === 0, reasons } };
}

// The checks of slice 1 on a built set. The built set is new, so it has no saved name. The build view shows all of them on
// request (Task 15).
export function checksOf(set: QuestionSet, checks: readonly Check[] = ALL_CHECKS): CheckResult[] {
  return runChecks({ set, nameIndex: buildNameIndex(set), version: "saved", savedNames: new Set<string>(), riskGroupsRead: true }, checks);
}

function checkText(check: CheckResult): string {
  if (check.state === "not evaluated") return `A check did not run: ${check.title}. ${check.reason}`;
  const [first] = check.findings;
  const more = check.findings.length - 1;
  return `A check failed: ${check.title}. ${first?.message ?? ""}${more > 0 ? ` The check found ${more} more.` : ""}`;
}
