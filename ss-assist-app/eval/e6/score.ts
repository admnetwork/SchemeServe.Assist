import { checkCaseRequest, parseCaseRequest, type CaseRequest, type CaseRequestContext } from "../../src/domain/case/case-request";
import type { TargetStatus } from "../../src/domain/case/statuses";
import type { ParseIssue } from "../../src/domain/question-set/parse";
import type { ModelErrorKind } from "../../src/worker/model";

// The E6 scorer. README.md in this folder is the one source of the scoring rules.
// It never calls a model. It compares each reply with the expected CaseRequest of its case, and counts the totals.
// It also gives a status-only score, which compares only the target status of the propose-status cases.

// The fixture context of one case: the context of checkCaseRequest, and today's date as YYYY-MM-DD.
// today is for the prompt only. checkCaseRequest does not read it. The relative dates of the expected answers come
// from it.
export type E6Context = CaseRequestContext & { today: string };

// One case of cases.json. note says what the case tests. accept lists other answers of the same kind that are also
// correct. refused is the request that the words mean when checkCaseRequest refuses it on the fixture context. The
// expected answer of such a case is the refusal that the check gives.
export type E6Case = {
  id: string;
  request: string;
  context: E6Context;
  expected: CaseRequest;
  accept?: CaseRequest[];
  refused?: CaseRequest;
  note: string;
};

// The reply of one run for one case: the structured value (ModelReply.value), or the kind of the ModelError.
// For the status-only score, the value can also be a bare status label. The Task 15 runner gives the highest-probability
// answer of Clef as { value: "<label>" }, where the label is one of the 10 TARGET_STATUSES, not the picker text.
export type E6Reply = { value: unknown } | { error: ModelErrorKind };

// The score of one reply. issues hold paths and fixed text only. wrongFields holds field names only.
export type CaseScore = {
  id: string;
  expectedKind: CaseRequest["kind"];
  error?: ModelErrorKind;
  // The reply parses with parseCaseRequest.
  parsed: boolean;
  // The reply parses, and checkCaseRequest refuses it on the fixture context. The checked request is then none.
  refused: boolean;
  // The kind of the checked request equals the expected kind.
  kind: boolean;
  // The kind is correct, and each field of the checked request equals the expected field.
  fields: boolean;
  // When the kind is correct: the fields that differ from the nearest correct answer, by name, in order. Else empty.
  wrongFields: string[];
  // The checked request is not none, and it is not correct. The UI would run a wrong action.
  wrongAction: boolean;
  // The model score: the parsed reply before the check. For a case with refused, the reply is compared with refused,
  // and a none reply is also correct. For another case, the reply is compared with expected and accept.
  model: ModelScore;
  issues: ParseIssue[];
};

export type ModelScore = { kind: boolean; fields: boolean; wrongFields: string[] };

// The status-only score of one reply. status is the label of the reply, or null when the reply gives none.
export type StatusScore = { id: string; expected: TargetStatus; status: string | null; correct: boolean; error?: ModelErrorKind };

// A count of correct cases, of the cases that the measure applies to. rate is in 0..1, or null when `of` is 0.
export type Measure = { count: number; of: number; rate: number | null };

// Fields have two denominators: the cases where the kind is correct, and all cases.
export type FieldDenominators = { whereKindMatches: Measure; overAll: Measure };

export type GroupTotals = { cases: number; kind: Measure; fields: FieldDenominators };

export type E6Totals = {
  cases: number;
  parsed: Measure;
  kind: Measure;
  fields: FieldDenominators;
  wrongAction: Measure;
  // The replies that parse and that checkCaseRequest refuses.
  refused: Measure;
  // The model score before the check.
  model: { kind: Measure; fields: FieldDenominators };
  errors: Partial<Record<ModelErrorKind, number>>;
  // The totals of each group, by the expected kind.
  groups: Record<string, GroupTotals>;
};

export type StatusRunScore = { cases: StatusScore[]; totals: Measure };

export type E6RunScore = { cases: CaseScore[]; totals: E6Totals; status: StatusRunScore };

const GROUPS: Readonly<Record<CaseRequest["kind"], string>> = {
  "list-scheme-cases": "list",
  "search-clients": "search",
  "open-case": "open",
  "propose-status": "status",
  none: "none",
};

// The group of an expected kind. It is also the middle part of a case id, such as e6-status-03.
export function groupOfKind(kind: CaseRequest["kind"]): string {
  return GROUPS[kind];
}

// The CaseRequestContext that checkCaseRequest takes, from the fixture context of a case.
export function caseRequestContext(context: E6Context): CaseRequestContext {
  // E6 measures the model, so the user is an administrator, who can set each status.
  return { environment: context.environment, canWrite: context.canWrite, accessGroup: "Administrators", schemeId: context.schemeId, caseId: context.caseId };
}

// The fields to compare, each as a value that compares with ===. The rules are in README.md.
function fieldsOf(request: CaseRequest, context: E6Context): Record<string, unknown> {
  const fields: Record<string, unknown> = { ...request };
  delete fields.kind;
  // The reason of none is never compared.
  delete fields.reason;
  // The client search sends the text as it is. Only the outer white space and the case have no effect.
  if (typeof fields.text === "string") fields.text = fields.text.trim().toLowerCase();
  for (const key of ["statuses", "types"]) if (Array.isArray(fields[key])) fields[key] = [...(fields[key] as string[])].sort().join("|");
  // With no dateType, Core filters by CreatedDate.
  if (fields.dateType === "CreatedDate") delete fields.dateType;
  // A case id equal to the open case names the same case as no case id.
  if (request.kind === "propose-status" && fields.caseId === context.caseId) delete fields.caseId;
  return fields;
}

// The fields of the reply that differ from one correct answer of the same kind.
function wrongFieldsOf(reply: CaseRequest, expected: CaseRequest, context: E6Context): string[] {
  const replyFields = fieldsOf(reply, context);
  const expectedFields = fieldsOf(expected, context);
  const keys = new Set([...Object.keys(replyFields), ...Object.keys(expectedFields)]);
  return [...keys].filter((key) => replyFields[key] !== expectedFields[key]).sort();
}

// The wrong fields against the nearest correct answer of the same kind.
function nearestWrongFields(reply: CaseRequest, answers: readonly CaseRequest[], context: E6Context): string[] {
  const lists = answers.filter((answer) => answer.kind === reply.kind).map((answer) => wrongFieldsOf(reply, answer, context));
  return lists.reduce((best, list) => (list.length < best.length ? list : best), lists[0] ?? []);
}

// The correct answers of the checked request: the expected answer and the accepted answers.
function checkedAnswers(c: E6Case): CaseRequest[] {
  return [c.expected, ...(c.accept ?? [])];
}

// The correct answers of the parsed reply before the check. A refusal case takes the request that the words mean, and
// a none from the model.
function modelAnswers(c: E6Case): CaseRequest[] {
  return c.refused === undefined ? checkedAnswers(c) : [c.refused, c.expected];
}

function compare(request: CaseRequest, answers: readonly CaseRequest[], context: E6Context): ModelScore {
  const kind = answers.some((answer) => answer.kind === request.kind);
  const wrongFields = kind ? nearestWrongFields(request, answers, context) : [];
  return { kind, fields: kind && wrongFields.length === 0, wrongFields };
}

// Score one reply against its case. The scorer compares the checked request: the action that Assist runs.
// A reply that is an error, or that does not parse, is incorrect on every measure.
export function scoreCase(c: E6Case, reply: E6Reply): CaseScore {
  const expectedKind = c.expected.kind;
  const wrong: ModelScore = { kind: false, fields: false, wrongFields: [] };
  const none = { id: c.id, expectedKind, parsed: false, refused: false, ...wrong, wrongAction: false, model: wrong };
  if ("error" in reply) return { ...none, error: reply.error, issues: [] };
  const result = parseCaseRequest(reply.value);
  if (!result.ok) return { ...none, issues: result.issues };
  const checked = checkCaseRequest(result.request, caseRequestContext(c.context));
  const score = compare(checked.request, checkedAnswers(c), c.context);
  return {
    ...none,
    parsed: true,
    refused: !checked.ok,
    ...score,
    wrongAction: checked.request.kind !== "none" && !score.fields,
    model: compare(result.request, modelAnswers(c), c.context),
    issues: [],
  };
}

// The status of a reply: a bare label, or the status of a reply that parses as propose-status. Else null.
function statusOfReply(value: unknown): string | null {
  if (typeof value === "string") return value;
  const result = parseCaseRequest(value);
  return result.ok && result.request.kind === "propose-status" ? result.request.status : null;
}

// Score the target status of one reply. The case must be a status case. The status is compared exactly.
export function scoreStatus(c: E6Case, reply: E6Reply): StatusScore {
  if (c.expected.kind !== "propose-status") throw new Error("The case is not a status case.");
  const expected = c.expected.status;
  if ("error" in reply) return { id: c.id, expected, status: null, correct: false, error: reply.error };
  const status = statusOfReply(reply.value);
  return { id: c.id, expected, status, correct: status === expected };
}

function measure(count: number, of: number): Measure {
  return { count, of, rate: of === 0 ? null : count / of };
}

function countOf<T>(scores: readonly T[], test: (score: T) => boolean): number {
  return scores.filter(test).length;
}

function fieldDenominators(scores: readonly ModelScore[]): FieldDenominators {
  const matched = scores.filter((score) => score.kind);
  return { whereKindMatches: measure(countOf(matched, (s) => s.fields), matched.length), overAll: measure(countOf(scores, (s) => s.fields), scores.length) };
}

function groupTotals(scores: readonly CaseScore[]): Record<string, GroupTotals> {
  const groups = new Map<string, CaseScore[]>();
  for (const score of scores) {
    const group = groupOfKind(score.expectedKind);
    groups.set(group, [...(groups.get(group) ?? []), score]);
  }
  return Object.fromEntries(
    [...groups].map(([group, list]) => [group, { cases: list.length, kind: measure(countOf(list, (s) => s.kind), list.length), fields: fieldDenominators(list) }]),
  );
}

export function totalsOf(scores: readonly CaseScore[]): E6Totals {
  const errors: Partial<Record<ModelErrorKind, number>> = {};
  for (const { error } of scores) if (error !== undefined) errors[error] = (errors[error] ?? 0) + 1;
  const all = (test: (score: CaseScore) => boolean) => measure(countOf(scores, test), scores.length);
  return {
    cases: scores.length,
    parsed: all((s) => s.parsed),
    kind: all((s) => s.kind),
    fields: fieldDenominators(scores),
    wrongAction: all((s) => s.wrongAction),
    refused: all((s) => s.refused),
    model: { kind: all((s) => s.model.kind), fields: fieldDenominators(scores.map((s) => s.model)) },
    errors,
    groups: groupTotals(scores),
  };
}

// Check that the run has exactly one reply for each case id. A broken run is a broken rule, so the function throws.
function checkRunInput(cases: readonly E6Case[], replies: ReadonlyMap<string, E6Reply>): void {
  const ids = new Set(cases.map((c) => c.id));
  if (ids.size !== cases.length) throw new Error("A case id repeats.");
  if (replies.size !== cases.length) throw new Error("The number of replies is not the number of cases.");
  for (const id of replies.keys()) if (!ids.has(id)) throw new Error("A reply id is not a case id.");
}

function replyOf(replies: ReadonlyMap<string, E6Reply>, id: string): E6Reply {
  const reply = replies.get(id);
  if (reply === undefined) throw new Error("A case has no reply.");
  return reply;
}

// Score the status alone: one reply for each status case. A reply for another case is ignored.
export function scoreStatusRun(cases: readonly E6Case[], replies: ReadonlyMap<string, E6Reply>): StatusRunScore {
  const scores = cases.filter((c) => c.expected.kind === "propose-status").map((c) => scoreStatus(c, replyOf(replies, c.id)));
  return { cases: scores, totals: measure(countOf(scores, (s) => s.correct), scores.length) };
}

// Score one run of the whole request: one reply for each case id. The status-only score uses the same replies.
export function scoreRun(cases: readonly E6Case[], replies: ReadonlyMap<string, E6Reply>): E6RunScore {
  checkRunInput(cases, replies);
  const scores = cases.map((c) => scoreCase(c, replyOf(replies, c.id)));
  return { cases: scores, totals: totalsOf(scores), status: scoreStatusRun(cases, replies) };
}
