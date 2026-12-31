import type { Issue, Proposal, Step, StepResult } from "../../domain/proposal";
import { runBanner } from "../run-result";
import type { ConfirmProgress } from "../useConfirm";
import { isStepIncluded, type PlainEdit } from "./scheme-edit-proposal";

// What a view shows of a proposal and of its run: the issues, the steps that run, how the run ended, and what the person can
// check after it. The view has the words and the layout.

// How a finished run ended, for the strip. A result alone does not mean that each step is done.
// steps holds the results of the included steps only, because a step that the person left out does not run. landed is the status
// of the record read again after a status change, so the strip names where the case is held.
function stoppedText(steps: readonly Pick<StepResult, "n" | "state">[], landed: string | undefined): string | undefined {
  const step = steps.find(({ state }) => state !== "done");
  if (step === undefined) return undefined;
  return step.state === "held" && landed !== undefined ? `held at ${landed}` : `${step.state} at step ${step.n}`;
}

// A step that is done but whose read-back differs is not a plain success, so the strip agrees with the banner.
function differsText(steps: readonly Pick<StepResult, "n" | "check">[]): string | undefined {
  const ns = steps.filter(({ check }) => check === "differs").map(({ n }) => n);
  return ns.length === 0 ? undefined : `done, but the read-back of ${ns.length === 1 ? "step" : "steps"} ${ns.join(" and ")} ${ns.length === 1 ? "differs" : "differ"}`;
}

type ViewInput = {
  proposal: Proposal;
  // The issues of validateProposal. The proposal has the shape of the contract.
  issues: readonly Issue[];
  // The step numbers that the person left out.
  leftOut: ReadonlySet<number>;
  plain?: PlainEdit | undefined;
  progress?: ConfirmProgress | undefined;
  landed?: string | undefined;
};

export function proposalView({ proposal, issues, leftOut, plain, progress, landed }: ViewInput) {
  // A note with the id of a blocking issue is left out, so one id shows one state.
  const blockingIds = new Set(issues.map((issue) => issue.id));
  const notes = proposal.action.issues.filter((issue) => !issue.blocking && !blockingIds.has(issue.id));
  // A check result shows once, in its check row. Its issue keeps the Confirm rule but does not show as a second row.
  const checkIssueIds = new Set((proposal.action.checks ?? []).filter((check) => check.state !== "passed").map((check) => `check:${check.id}`));
  const shownIssues = [...issues, ...notes].filter((issue) => !checkIssueIds.has(issue.id));
  const steps = proposal.change.steps;
  const stepByN = new Map(steps.map((step) => [step.n, step]));
  // A publish step that the change requires stays included, whatever the include control holds.
  const isIncluded = (step: Step) => isStepIncluded(step, leftOut, plain);
  const result = progress?.kind === "finished" ? progress.run.result : proposal.result;
  // An included step with no result did not run.
  const ended = result ? steps.filter(isIncluded).map(({ n }): StepResult => result.steps.find((item) => item.n === n) ?? { n, state: "not run" }) : [];
  const stopped = stoppedText(ended, landed);
  const differs = stopped === undefined ? differsText(ended) : undefined;
  const banner = result
    ? runBanner({
        steps,
        results: result.steps,
        isIncluded: (n) => steps.some((step) => step.n === n && isIncluded(step)),
        environment: proposal.environment,
        unit: plain ? "step" : "change",
      })
    : undefined;
  // A publish step with an unknown outcome may have published part of the set, and a failed one published a set that
  // does not match. So part 4 offers to read the Published set for both.
  const publishToCheck =
    progress?.kind === "finished" &&
    progress.run.result.steps.some(
      (item) => (item.state === "outcome unknown" || item.state === "failed") && stepByN.get(item.n)?.operation === "question-set.publish",
    );
  const publishPassed =
    progress?.kind === "finished" &&
    progress.run.result.steps.some((item) => item.state === "done" && item.check === "matches" && stepByN.get(item.n)?.operation === "question-set.publish");
  const dependsOnLeftOut = (step: Step) =>
    (step.dependsOn ?? []).some((n) => {
      const other = stepByN.get(n);
      return other !== undefined && !isIncluded(other);
    });
  return { shownIssues, blocked: issues.some((issue) => issue.blocking), isIncluded, included: steps.filter(isIncluded).length, result, stopped, differs, banner, publishToCheck, publishPassed, dependsOnLeftOut };
}
