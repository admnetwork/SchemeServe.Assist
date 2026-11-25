import { ENVIRONMENTS } from "./environments";
import type { Issue, Operation, Proposal } from "./proposal";

// These operations change an existing record, so the step must hold the record's values before the change.
// A create makes a new record, so it has no before values.
const CHANGES_EXISTING: ReadonlySet<Operation> = new Set<Operation>(["update", "delete"]);

function blocking(id: string, title: string, reason: string): Issue {
  return { id, title, reason, blocking: true };
}

// Return each value that occurs more than once, in the order of its first repeat.
function repeated<T>(values: T[]): T[] {
  const seen = new Set<T>();
  const found = new Set<T>();
  for (const value of values) {
    if (seen.has(value)) found.add(value);
    seen.add(value);
  }
  return [...found];
}

// Check a proposal before the UI shows it as ready. An empty list means the proposal is ready.
export function validateProposal(p: Proposal): Issue[] {
  // Key by issue id, so that two steps with the same number give one issue for each check.
  const issues = new Map<string, Issue>();
  const add = (issue: Issue): void => {
    if (!issues.has(issue.id)) issues.set(issue.id, issue);
  };
  const steps = p.change.steps;
  const expectedBase = ENVIRONMENTS[p.environment].base;

  if (p.environment === "live" && steps.length > 0) {
    add(blocking("validate:live-steps", "Live is read only", "A proposal on live must have no steps."));
  }

  for (const step of steps) {
    const { environment, base } = step.destination;
    if (environment !== p.environment || base !== expectedBase) {
      add(
        blocking(
          `validate:destination:${step.n}`,
          `Step ${step.n} has the wrong destination`,
          `The destination is ${environment} at ${base}. The proposal is on ${p.environment} at ${expectedBase}.`,
        ),
      );
    }
    if (CHANGES_EXISTING.has(step.operation) && step.before === null) {
      add(
        blocking(
          `validate:before:${step.n}`,
          `Step ${step.n} has no before values`,
          `A ${step.operation} step changes an existing record, so it must show the values from the record.`,
        ),
      );
    }
  }

  // Step numbers are unique among the steps.
  for (const n of repeated(steps.map((step) => step.n))) {
    add(blocking(`validate:duplicate-step:${n}`, `Step ${n} occurs more than once`, "Each step number must be unique."));
  }

  // Source, question, and issue ids share one id space, so each must be unique across all three.
  const ids = [
    ...p.context.sources.map((source) => source.id),
    ...p.action.questions.map((question) => question.id),
    ...p.action.issues.map((issue) => issue.id),
  ];
  for (const id of repeated(ids)) {
    add(blocking(`validate:duplicate-id:${id}`, `The id ${id} occurs more than once`, "Each source, question, and issue id must be unique."));
  }

  return [...issues.values()];
}
