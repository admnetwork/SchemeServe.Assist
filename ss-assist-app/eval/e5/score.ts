import { normalizeText } from "../../src/domain/change/one-change";
import type { ParseIssue } from "../../src/domain/question-set/parse";
import { checkViewRequest, parseViewRequest, type ViewRequest, type ViewRequestContext } from "../../src/domain/rules/view-request";
import type { ModelErrorKind } from "../../src/worker/model";

// The E5 scorer. README.md in this folder is the one source of the scoring rules.
// It never calls a model. It compares each reply with the expected ViewRequest of its case, and counts the totals.

// The fields of the curated context that the Worker gets. Spec: "Requests in words".
export const WORKER_CONTEXT_KEYS = ["schemeId", "insurers", "recordTypes", "statuses", "formNames"] as const;

// The fixture context. worker holds only the fields that the Worker gets. browser holds the fields that only the
// browser check uses. Task 19 sends worker alone.
export type E5Context = {
  worker: {
    schemeId: number;
    insurers: { id: number; name: string }[];
    recordTypes: string[];
    statuses: string[];
    formNames: string[];
  };
  browser: { ruleIds: number[]; otherSchemeIds: number[] };
};

// One case of cases.json. seed is the row of seed-requests.md. theme names the need from the underwriter session.
// accept lists other answers of the same kind that are also correct. kindOnly gives the reason that the scorer
// compares the kind alone. A kind-only case is not in the fields and wrong-action totals.
export type E5Case = {
  id: string;
  seed?: number;
  request: string;
  expected: ViewRequest;
  accept?: ViewRequest[];
  kindOnly?: string;
  theme?: string;
};

// The reply of one run for one case: the structured value (ModelReply.value), or the kind of the ModelError.
export type E5Reply = { value: unknown } | { error: ModelErrorKind };

// The score of one reply. issues hold paths and fixed text only. wrongFields holds field names only.
export type CaseScore = {
  id: string;
  expectedKind: ViewRequest["kind"];
  // The scorer compares the kind alone. fields and wrongAction are false, and the totals leave them out.
  kindOnly: boolean;
  error?: ModelErrorKind;
  // The reply parses with parseViewRequest.
  parsed: boolean;
  // The reply parses and passes checkViewRequest on the fixture context.
  valid: boolean;
  // The kind of the parsed reply equals the expected kind. A reply that the check refuses keeps its own kind.
  kind: boolean;
  // The reply is valid, its kind is correct, and each field equals the expected field.
  fields: boolean;
  // When the kind is correct: the fields that differ from the nearest correct answer, by name, in order. Else empty.
  wrongFields: string[];
  // The reply is valid and is not not-understood, but it is not correct. The UI would run a wrong action.
  wrongAction: boolean;
  issues: ParseIssue[];
};

// A count of correct cases, of the cases that the measure applies to. rate is in 0..1, or null when `of` is 0.
export type Measure = { count: number; of: number; rate: number | null };

// Fields have two denominators: the cases where the kind is correct, and all cases.
export type FieldDenominators = { whereKindMatches: Measure; overAll: Measure };

export type GroupTotals = { cases: number; valid: Measure; kind: Measure; fields: FieldDenominators };

export type E5Totals = {
  cases: number;
  parsed: Measure;
  valid: Measure;
  kind: Measure;
  fields: FieldDenominators;
  wrongAction: Measure;
  errors: Partial<Record<ModelErrorKind, number>>;
  // The totals of each group, by the expected kind. The group of not-understood is "refuse".
  groups: Record<string, GroupTotals>;
};

export type E5RunScore = { cases: CaseScore[]; totals: E5Totals };

// The group of an expected kind. It is also the middle part of a case id, such as e5-refuse-03.
export function groupOfKind(kind: ViewRequest["kind"]): string {
  return kind === "not-understood" ? "refuse" : kind;
}

// The ViewRequestContext that checkViewRequest takes, from the fixture.
export function viewRequestContext(fixture: E5Context): ViewRequestContext {
  return {
    schemeId: fixture.worker.schemeId,
    otherSchemeIds: fixture.browser.otherSchemeIds,
    insurerIds: fixture.worker.insurers.map((insurer) => insurer.id),
    ruleIds: fixture.browser.ruleIds,
    recordTypes: fixture.worker.recordTypes,
    statuses: fixture.worker.statuses,
  };
}

// The fields that hold free text. The scorer compares them after normalizeText. It compares each other field exactly.
const TEXT_FIELDS: ReadonlySet<string> = new Set(["text"]);

function sameField(key: string, reply: unknown, expected: unknown): boolean {
  if (TEXT_FIELDS.has(key) && typeof reply === "string" && typeof expected === "string") return normalizeText(reply) === normalizeText(expected);
  return reply === expected;
}

// The fields to compare. includeOff: false has the same effect as no includeOff.
function fieldsOf(request: ViewRequest): Record<string, unknown> {
  const fields: Record<string, unknown> = { ...request };
  if (fields.includeOff === false) delete fields.includeOff;
  return fields;
}

// The fields of the reply that differ from one correct answer. The kind is the same. The reason of not-understood
// is never compared.
function wrongFieldsOf(reply: ViewRequest, expected: ViewRequest): string[] {
  // compareRuleSets lists the rules with no match on either side, so left and right are a pair with no order.
  if (reply.kind === "compare-insurers" && expected.kind === "compare-insurers" && reply.left === expected.right && reply.right === expected.left) return [];
  const replyFields = fieldsOf(reply);
  const expectedFields = fieldsOf(expected);
  const keys = new Set([...Object.keys(replyFields), ...Object.keys(expectedFields)]);
  keys.delete("kind");
  keys.delete("reason");
  return [...keys].filter((key) => !sameField(key, replyFields[key], expectedFields[key])).sort();
}

// Score one reply against its case. A reply that is an error, or that does not parse, is incorrect on every measure.
// The wrong fields against the nearest correct answer: the expected answer or an accepted answer.
function nearestWrongFields(reply: ViewRequest, c: E5Case): string[] {
  const lists = [c.expected, ...(c.accept ?? [])].filter((answer) => answer.kind === reply.kind).map((answer) => wrongFieldsOf(reply, answer));
  return lists.reduce((best, list) => (list.length < best.length ? list : best), lists[0] ?? []);
}

export function scoreCase(c: E5Case, reply: E5Reply, context: ViewRequestContext): CaseScore {
  const expected = c.expected;
  const kindOnly = c.kindOnly !== undefined;
  const none = { id: c.id, expectedKind: expected.kind, kindOnly, parsed: false, valid: false, kind: false, fields: false, wrongFields: [], wrongAction: false };
  if ("error" in reply) return { ...none, error: reply.error, issues: [] };
  const result = parseViewRequest(reply.value);
  if (!result.ok) return { ...none, issues: result.issues };
  const request = result.request;
  const valid = checkViewRequest(request, context).ok;
  const kind = request.kind === expected.kind;
  if (kindOnly) return { ...none, parsed: true, valid, kind, issues: [] };
  const wrongFields = kind ? nearestWrongFields(request, c) : [];
  const fields = valid && kind && wrongFields.length === 0;
  return {
    id: c.id,
    expectedKind: expected.kind,
    kindOnly,
    parsed: true,
    valid,
    kind,
    fields,
    wrongFields,
    wrongAction: valid && request.kind !== "not-understood" && !fields,
    issues: [],
  };
}

function measure(count: number, of: number): Measure {
  return { count, of, rate: of === 0 ? null : count / of };
}

function countOf(scores: readonly CaseScore[], test: (score: CaseScore) => boolean): number {
  return scores.filter(test).length;
}

// The fields leave out the kind-only cases.
function fieldDenominators(all: readonly CaseScore[]): FieldDenominators {
  const scores = all.filter((score) => !score.kindOnly);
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
    [...groups].map(([group, list]) => [
      group,
      { cases: list.length, valid: measure(countOf(list, (s) => s.valid), list.length), kind: measure(countOf(list, (s) => s.kind), list.length), fields: fieldDenominators(list) },
    ]),
  );
}

export function totalsOf(scores: readonly CaseScore[]): E5Totals {
  const errors: Partial<Record<ModelErrorKind, number>> = {};
  for (const { error } of scores) if (error !== undefined) errors[error] = (errors[error] ?? 0) + 1;
  const all = (test: (score: CaseScore) => boolean) => measure(countOf(scores, test), scores.length);
  return {
    cases: scores.length,
    parsed: all((s) => s.parsed),
    valid: all((s) => s.valid),
    kind: all((s) => s.kind),
    fields: fieldDenominators(scores),
    // The wrong action leaves out the kind-only cases.
    wrongAction: measure(countOf(scores, (s) => s.wrongAction), countOf(scores, (s) => !s.kindOnly)),
    errors,
    groups: groupTotals(scores),
  };
}

// Check that the run has exactly one reply for each case id. A broken run is a broken rule, so the function throws.
function checkRunInput(cases: readonly E5Case[], replies: ReadonlyMap<string, E5Reply>): void {
  const ids = new Set(cases.map((c) => c.id));
  if (ids.size !== cases.length) throw new Error("A case id repeats.");
  if (replies.size !== cases.length) throw new Error("The number of replies is not the number of cases.");
  for (const id of replies.keys()) if (!ids.has(id)) throw new Error("A reply id is not a case id.");
}

// Score one run: one reply for each case id.
export function scoreRun(cases: readonly E5Case[], replies: ReadonlyMap<string, E5Reply>, context: ViewRequestContext): E5RunScore {
  checkRunInput(cases, replies);
  const scores = cases.map((c) => {
    const reply = replies.get(c.id);
    // checkRunInput makes sure that each case has a reply.
    if (reply === undefined) throw new Error("A case has no reply.");
    return scoreCase(c, reply, context);
  });
  return { cases: scores, totals: totalsOf(scores) };
}
