import { isTargetStatus } from "./case/statuses";
import { ENVIRONMENTS, isEnvironmentName, NO_STEPS_WITHOUT_SESSION } from "./environments";
import { isDestination } from "./ingest/facts";
import type { CheckLevel, CheckState } from "./checks/types";
import type { Issue, Operation, Proposal, RecordValues } from "./proposal";

const OPERATIONS: ReadonlySet<string> = new Set<Operation>([
  "create",
  "update",
  "delete",
  "question-set.save",
  "question-set.publish",
  "scheme.add-insurer",
  "case.set-status",
  "quote.create",
  "quote.adjust",
  "quote.renew",
  "case.attach-file",
  "rules.update",
  "ratings.replace",
  "endorsements.update",
  "email-templates.update",
]);

// "create, update, ..., or case.attach-file", for the reason of an unknown operation.
const OPERATION_NAMES = [...OPERATIONS];
const OPERATION_WORDS = `${OPERATION_NAMES.slice(0, -1).join(", ")}, or ${OPERATION_NAMES[OPERATION_NAMES.length - 1]}`;

// The id of the issue that a scheme-edit proposal holds for a duplicate change: the request asks for a question that
// exists. A proposal with this issue must have no steps. Spec: docs/specs/done/slice-2-scheme-edit.md, "Contracts".
export const DUPLICATE_ISSUE_ID = "scheme-edit:duplicate";

// These operations change an existing record, so the step must hold the record's values before the change.
// A create makes a new record, so it has no before values. scheme.add-insurer changes the scheme's insurer list.
// case.set-status changes the status of a case record. quote.adjust and quote.renew change answers of a case, so each
// step holds the record's values of the answers that change. rules.update changes the test values of existing rules.
// ratings.replace replaces existing ratings. endorsements.update and email-templates.update change the tokens of existing
// records.
const CHANGES_EXISTING: ReadonlySet<string> = new Set<Operation>([
  "update",
  "delete",
  "scheme.add-insurer",
  "case.set-status",
  "quote.adjust",
  "quote.renew",
  "rules.update",
  "ratings.replace",
  "endorsements.update",
  "email-templates.update",
]);

function blocking(id: string, title: string, reason: string): Issue {
  return { id, title, reason, blocking: true };
}

// Before values are present only as an object with at least one field.
// A missing key, null, and an empty object are all absent.
function hasValues(values: RecordValues | null | undefined): boolean {
  return typeof values === "object" && values !== null && !Array.isArray(values) && Object.keys(values).length > 0;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isObjectList(value: unknown): value is Record<string, unknown>[] {
  return Array.isArray(value) && value.every(isObject);
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

// A status step sets one field: the status, as one of the labels that Core accepts.
function isStatusAfter(after: RecordValues | null): boolean {
  if (!isObject(after)) return false;
  const keys = Object.keys(after);
  return keys.length === 1 && keys[0] === "status" && isString(after.status) && isTargetStatus(after.status);
}

// A status step holds one field before the change: the status text from the record. The text can be a status that
// Assist cannot set, such as Imminent.
function isStatusBefore(before: RecordValues | null): boolean {
  if (!isObject(before)) return false;
  const keys = Object.keys(before);
  return keys.length === 1 && keys[0] === "status" && isString(before.status);
}

function isStringList(value: unknown): boolean {
  return Array.isArray(value) && value.every(isString);
}

// An optional field is absent or has the given type.
function optional(value: unknown, check: (value: unknown) => boolean): boolean {
  return value === undefined || check(value);
}

function isFiniteNumber(value: unknown): boolean {
  return typeof value === "number" && Number.isFinite(value);
}

// Each object in the list passes the check.
function every(value: unknown, check: (item: Record<string, unknown>) => boolean): boolean {
  return isObjectList(value) && value.every(check);
}

function isMethod(method: unknown): boolean {
  if (!isObject(method)) return false;
  if (method.kind === "code") return true;
  return method.kind === "model" && isString(method.model) && isString(method.task) && isFiniteNumber(method.durationMs);
}

function isSource(source: Record<string, unknown>): boolean {
  return (
    isString(source.id) &&
    isString(source.name) &&
    isString(source.environment) &&
    isString(source.path) &&
    isString(source.readAt) &&
    isObject(source.size) &&
    Object.values(source.size).every(isFiniteNumber) &&
    optional(source.fields, isStringList) &&
    optional(source.note, isString) &&
    optional(source.records, isRecordList)
  );
}

// Each record of a source is an id from 1 and a name.
function isRecordList(value: unknown): boolean {
  return Array.isArray(value) && value.every((item) => isObject(item) && Number.isInteger(item.id) && (item.id as number) >= 1 && isString(item.name));
}

function isEvidence(item: Record<string, unknown>): boolean {
  if (item.kind === "model-reply") return isString(item.quote);
  if (item.kind !== undefined && item.kind !== "mapping") return false;
  const texts = [item.locator, item.target, item.value, item.conversion, item.note, item.factId];
  return isString(item.state) && isString(item.quote) && texts.every((text) => optional(text, isString)) && optional(item.destination, isDestination);
}

function isQuestion(question: Record<string, unknown>): boolean {
  return (
    isString(question.id) &&
    isString(question.question) &&
    isStringList(question.answers) &&
    (question.answer === null || isString(question.answer))
  );
}

function isIssue(issue: Record<string, unknown>): boolean {
  return isString(issue.id) && isString(issue.title) && isString(issue.reason) && typeof issue.blocking === "boolean" && optional(issue.debug, isString);
}

const CHECK_LEVELS: ReadonlySet<string> = new Set<CheckLevel>(["fail", "warn"]);
const CHECK_STATES: ReadonlySet<string> = new Set<CheckState>(["passed", "failed", "not evaluated"]);

function isFinding(finding: Record<string, unknown>): boolean {
  return isString(finding.target) && isString(finding.message);
}

function isCheckResult(result: Record<string, unknown>): boolean {
  return (
    isString(result.id) &&
    isString(result.title) &&
    isString(result.source) &&
    isString(result.level) &&
    CHECK_LEVELS.has(result.level) &&
    isString(result.state) &&
    CHECK_STATES.has(result.state) &&
    every(result.findings, isFinding) &&
    (result.state === "not evaluated" ? isString(result.reason) : optional(result.reason, isString))
  );
}

function isStep(step: Record<string, unknown>): boolean {
  return (
    isFiniteNumber(step.n) &&
    isString(step.operation) &&
    isString(step.target) &&
    isObject(step.destination) &&
    optional(step.dependsOn, (value) => Array.isArray(value) && value.every(isFiniteNumber))
  );
}

function isStepResult(result: Record<string, unknown>): boolean {
  return isFiniteNumber(result.n) && isString(result.state) && optional(result.newId, isString) && optional(result.message, isString);
}

function isResult(result: unknown): boolean {
  if (result === null) return true;
  return (
    isObject(result) &&
    every(result.steps, isStepResult) &&
    Array.isArray(result.readBack) &&
    Array.isArray(result.sideEffects)
  );
}

// Check the structure that the other checks and the UI read. The input can be malformed JSON from the Worker.
// Every field that the UI shows as text must be a string, so that the UI never renders an object.
function hasShape(p: unknown): boolean {
  if (!isObject(p)) return false;
  const { context, action, change } = p;
  if (!isString(p.id) || !isString(p.title) || !isString(p.environment) || !isString(p.accountId)) return false;
  if (!isObject(context) || !every(context.sources, isSource) || !isStringList(context.notRead)) return false;
  if (!isObject(action) || !isMethod(action.method)) return false;
  if (!Array.isArray(action.coverage) || !every(action.evidence, isEvidence)) return false;
  if (!every(action.questions, isQuestion) || !every(action.issues, isIssue)) return false;
  if (!optional(action.checks, (checks) => every(checks, isCheckResult))) return false;
  if (!optional(action.checkNotes, isStringList)) return false;
  if (!isObject(change) || !every(change.steps, isStep)) return false;
  return isResult(p.result);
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
// The function never throws. A value outside the contract gives a blocking issue.
// A read-only session gets no steps. A caller that gives no session gets no steps on live (NO_STEPS_WITHOUT_SESSION).
export function validateProposal(p: Proposal, session?: { readOnly: boolean }): Issue[] {
  if (!hasShape(p)) {
    return [blocking("validate:shape", "The proposal is malformed", "A part, a list, or a step destination is missing or has the wrong type.")];
  }

  // A blocking issue from the action also keeps the proposal from ready.
  // Action issues and validator issues are two groups. Remove repeated ids only inside each group.
  const own = new Map<string, Issue>();
  for (const issue of p.action.issues) {
    if (issue.blocking && !own.has(issue.id)) own.set(issue.id, issue);
  }

  // Validator issue ids start with "validate:" or, for a failed fail check, "check:". Key by issue id, so that two steps with the same number give one issue for each check.
  const issues = new Map<string, Issue>();
  const add = (issue: Issue): void => {
    if (!issues.has(issue.id)) issues.set(issue.id, issue);
  };
  const steps = p.change.steps;

  const knownEnvironment = isEnvironmentName(p.environment);
  if (!knownEnvironment) {
    add(blocking("validate:environment", "Unknown environment", `The environment ${String(p.environment)} is not in the table.`));
  }
  const expectedBase = knownEnvironment ? ENVIRONMENTS[p.environment].base : undefined;

  const readOnly = session?.readOnly ?? NO_STEPS_WITHOUT_SESSION.has(p.environment);
  if (readOnly && steps.length > 0) {
    add(blocking("validate:live-steps", "Live is read only", "A proposal on live must have no steps."));
  }

  for (const step of steps) {
    const { environment, base, accountId } = step.destination;
    if (!knownEnvironment || environment !== p.environment || base !== expectedBase) {
      add(
        blocking(
          `validate:destination:${step.n}`,
          `Step ${step.n} has the wrong destination`,
          `The destination is ${environment} at ${base}. The proposal is on ${String(p.environment)} at ${expectedBase ?? "no known base"}.`,
        ),
      );
    }
    if (accountId !== p.accountId) {
      add(
        blocking(
          `validate:account:${step.n}`,
          `Step ${step.n} has the wrong account`,
          `The destination account is ${accountId}. The proposal account is ${p.accountId}.`,
        ),
      );
    }
    if (!OPERATIONS.has(step.operation)) {
      add(
        blocking(
          `validate:operation:${step.n}`,
          `Step ${step.n} has an unknown operation`,
          `The operation ${String(step.operation)} is not ${OPERATION_WORDS}.`,
        ),
      );
    } else if (CHANGES_EXISTING.has(step.operation) && !hasValues(step.before)) {
      add(
        blocking(
          `validate:before:${step.n}`,
          `Step ${step.n} has no before values`,
          `A ${step.operation} step changes an existing record, so it must show the values from the record.`,
        ),
      );
    }
  }

  // A save step shows the values that change. A save that changes nothing is not a change.
  // A publish step publishes the saved set, so it must depend on a save step in the same proposal.
  const saveSteps = new Set(steps.filter((step) => step.operation === "question-set.save").map((step) => step.n));
  for (const step of steps) {
    if (step.operation === "question-set.save" && !hasValues(step.before) && !hasValues(step.after)) {
      add(
        blocking(
          `validate:save-values:${step.n}`,
          `Step ${step.n} saves no change`,
          "A save step must show the values before or after the change, from the question set.",
        ),
      );
    }
    if (step.operation === "question-set.publish" && !(step.dependsOn ?? []).some((n) => n !== step.n && saveSteps.has(n))) {
      add(
        blocking(
          `validate:publish-depends:${step.n}`,
          `Step ${step.n} publishes without a save`,
          "A publish step must depend on a save step in the same proposal.",
        ),
      );
    }
  }

  // An attach step puts a file on the record that a quote step makes, so it must depend on a quote step. An adjustment
  // and a renewal make a new record too.
  const QUOTE_OPERATIONS: ReadonlySet<string> = new Set<Operation>(["quote.create", "quote.adjust", "quote.renew"]);
  const quoteSteps = new Set(steps.filter((step) => QUOTE_OPERATIONS.has(step.operation)).map((step) => step.n));
  for (const step of steps) {
    if (step.operation === "case.attach-file" && !(step.dependsOn ?? []).some((n) => n !== step.n && quoteSteps.has(n))) {
      add(
        blocking(
          `validate:attach-depends:${step.n}`,
          `Step ${step.n} attaches a file without a quote`,
          "An attach step must depend on a quote step in the same proposal, because it takes the record that the quote makes.",
        ),
      );
    }
  }

  // A status step sets one target label. The UI and the write send this label.
  for (const step of steps) {
    if (step.operation === "case.set-status" && hasValues(step.before) && !isStatusBefore(step.before)) {
      add(
        blocking(
          `validate:status-before:${step.n}`,
          `Step ${step.n} has no status before the change`,
          "A status step must show only the status text from the record before the change.",
        ),
      );
    }
    if (step.operation === "case.set-status" && !isStatusAfter(step.after)) {
      add(
        blocking(
          `validate:status-after:${step.n}`,
          `Step ${step.n} sets no known status`,
          "A status step must set the status to one of the labels that Core accepts.",
        ),
      );
    }
  }

  // A duplicate change names a question that exists and changes nothing, so the proposal has no steps.
  if (steps.length > 0 && p.action.issues.some((issue) => issue.id === DUPLICATE_ISSUE_ID)) {
    add(blocking("validate:duplicate-steps", "A proposal for a question that exists has steps", "A duplicate change makes no change, so it must have no steps."));
  }

  // Step numbers are unique among the steps.
  for (const n of repeated(steps.map((step) => step.n))) {
    add(blocking(`validate:duplicate-step:${n}`, `Step ${n} occurs more than once`, "Each step number must be unique."));
  }

  // Each check result names its source in Core or a named convention.
  // A failed fail check blocks Confirm. Use the action's blocking issue when it has one. Otherwise add one here.
  for (const check of p.action.checks ?? []) {
    const issueId = `check:${check.id}`;
    if (check.state === "failed" && check.level === "fail" && !own.has(issueId)) {
      add(blocking(issueId, `A check found a problem: ${check.title}`, "This problem blocks sign-off. See the check above."));
    }
    if (check.source.trim() === "") {
      add(blocking(`validate:check-source:${check.id}`, `Check ${check.id} has no source`, "Each check result must name its source in Core or in a named convention."));
    }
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

  return [...own.values(), ...issues.values()];
}
