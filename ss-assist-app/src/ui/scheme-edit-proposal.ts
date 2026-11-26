import type { SessionIdentity } from "../client/session";
import { applyChange } from "../domain/change/apply";
import type { CuratedContext } from "../domain/change/context";
import { diffSets, type DiffEntry } from "../domain/change/diff";
import { lookupIds, type DataLookup } from "../domain/change/lookups";
import type { OneChange } from "../domain/change/one-change";
import { pageLabel } from "../domain/checks/plain-words";
import { ALL_CHECKS, checkIssues, runChecks } from "../domain/checks/run-checks";
import type { CheckResult } from "../domain/checks/types";
import { ENVIRONMENTS } from "../domain/environments";
import type { Destination, Evidence, Issue, Proposal, RecordValues, Source, Step } from "../domain/proposal";
import { buildNameIndex, formNames } from "../domain/question-set/names";
import type { QuestionSet } from "../domain/question-set/types";
import { DUPLICATE_ISSUE_ID } from "../domain/validate-proposal";
import { problemText } from "./change-problems";
import type { OpenSchemeRef } from "./useLoop";

// The proposal of a scheme edit. Spec: docs/specs/doing/slice-2-scheme-edit.md, "The loop" and "Contracts".
// The Worker returns the change of the model only. The browser applies it to a copy of the base set, runs every
// check on the new set, and diffs the two sets. Each before and after value comes from a set, never from model text.

const MAX_TITLE_CHARS = 80;

// What Publish does (QSA/DAL/QuestionSetsData.cs, as the spec "Contracts" lists it). The slice reads no published
// set before the change, so step 2 has no before values.
export const PUBLISH_COMMENT =
  "Publish creates a template row, writes the pages, and deletes each risk group, except Main, that the set does not hold. " +
  "Assist did not read the published set, so it shows no risk groups before.";

const TEXT = {
  unreadableTitle: "The model did not give a change that Assist can read",
  unreadableReason: "Nothing changes. Send the request again, or say it in other words.",
  applyTitle: "Assist cannot apply the change",
  duplicateReason: "The request asks for a question that the set has. Assist makes no change. The model gives its reason in its reply above.",
  riskGroupsTitle: "Step 1 cannot save: Assist did not read the risk groups",
  // Core refuses a save with no risk group named Main (QSA/BLL/QuestionSetsService.cs:346-350).
  // Publish deletes each risk group, except Main, that the set does not hold (QSA/DAL/QuestionSetsData.cs:525-532).
  riskGroupsReason:
    "SchemeServe sent no risk groups for this scheme. A save needs the risk group Main, and Publish deletes each risk group that the set does not hold.",
  unknownFieldTitle: "Step 1 cannot save: SchemeServe sent a field that Assist does not know",
  unknownFieldReason: "SchemeServe sent a field that Assist does not know, so Assist does not save, to keep that field.",
  repeatedTitle: "Assist cannot show the change",
  repeatedReason: "Two changed items have the same path, so Assist cannot show each value before and after.",
  lookupsNotRead: "Data lookups: Assist could not read the list, so no change can set a lookup",
  noDifferenceTitle: "The change makes no difference",
  noDifferenceReason: "The question set after the change is the same as before. Assist has nothing to save.",
  removed: "SchemeServe removes the trigger when it next loads the scheme.",
  removedValidator: "SchemeServe removes the validator when it next loads the scheme.",
  stays: "The trigger stays, and its rule tests a question that does not exist.",
} as const;

export const DATA_LOOKUPS_SOURCE_ID = "data-lookups";

// The result of the lookup read of an open. The list holds ids and names only.
export type LookupsRead = { ok: true; list: readonly DataLookup[]; readAt: string } | { ok: false };

// The open Saved set. The open shows before the lookups finish, so the lookups are a promise. A scheme edit waits
// for it. It never builds a context without the lookups. scheme is the open scheme for the scheme row of part 1.
export type OpenBase = Omit<EditBase, "lookups"> & { lookups: Promise<LookupsRead>; scheme: OpenSchemeRef };

// The base of a scheme edit with the lookup read: a source with the count, or a not read line and no list.
export function withLookups(open: OpenBase, read: LookupsRead, environment: Source["environment"]): EditBase {
  const { lookups: _promise, scheme: _scheme, ...rest } = open;
  if (!read.ok) return { ...rest, notRead: [...open.notRead, TEXT.lookupsNotRead] };
  const source: Source = {
    id: DATA_LOOKUPS_SOURCE_ID,
    name: "Data lookups",
    environment,
    path: "/datalookups",
    readAt: read.readAt,
    size: { lookups: read.list.length },
    fields: ["dataLookupId", "displayName"],
  };
  return { ...rest, sources: [...open.sources, source], lookups: read.list };
}

// The open Saved set that a change applies to, with what the open read. It stays in memory only.
export type EditBase = {
  schemeId: number;
  name: string;
  set: QuestionSet;
  sources: Source[];
  notRead: string[];
  riskGroupsRead: boolean;
  // The set as SchemeServe sent it. Step 1 compares the set that it reads again with it.
  raw: unknown;
  // The path of each field in raw that Assist does not know. A save would lose such a field, so step 1 is blocked.
  unknownFields: readonly string[];
  // Undefined when Assist could not read the list. Every change that sets a lookup is then refused.
  lookups?: readonly DataLookup[];
};

// The reply of the act route for the scheme-edit task. See SchemeEditReply in src/worker/routes/act.ts.
export type SchemeEditReply = { change: OneChange | null; model: string; durationMs: number; issues: Issue[] };

export type SchemeEditInput = {
  id: string;
  identity: Pick<SessionIdentity, "environment" | "accountId">;
  request: string;
  base: EditBase;
  // The curated context that went to the Worker. Part 1 shows its lookup counts.
  context: CuratedContext;
  reply: SchemeEditReply;
};

// The proposal, and the plain lines for part 1 that the proposal contract has no field for.
// newSet is the set that step 1 saves. It is present only when the proposal has steps. It stays in memory only.
export type SchemeEdit = { proposal: Proposal; contextNotes: string[]; newSet?: QuestionSet };

function blocking(id: string, title: string, reason: string): Issue {
  return { id, title, reason, blocking: true };
}

// The first line of the request that has text, cut to the title length.
function titleOf(request: string): string {
  const line = request.split(/\r?\n/).find((part) => part.trim() !== "")?.trim() ?? "";
  return line.length <= MAX_TITLE_CHARS ? line : `${line.slice(0, MAX_TITLE_CHARS - 1).trimEnd()}…`;
}

function count(value: number): string {
  return value.toLocaleString("en-GB");
}

// The values of the diff entries, keyed by the path that the UI shows. An added item has no before value, and a
// removed item has no after value. repeated lists each path that two entries share. The proposal then has a
// blocking issue, because one value would hide the other.
export function diffValues(entries: readonly DiffEntry[]): { before: RecordValues; after: RecordValues; repeated: string[] } {
  const before: RecordValues = {};
  const after: RecordValues = {};
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const entry of entries) {
    const key = entry.path.display;
    if (seen.has(key)) repeated.add(key);
    seen.add(key);
    if (entry.kind !== "added") before[key] = entry.before;
    if (entry.kind !== "removed") after[key] = entry.after;
  }
  return { before, after, repeated: [...repeated] };
}

function riskGroupNames(set: QuestionSet): string[] {
  return set.riskGroups.map((group) => group.name ?? "");
}

// The triggers and validators that name a removed question. Spec: "The operations", remove-question.
// - Core removes a question trigger whose target is the question, on the next read (SER:288-326). The match is exact.
// - Core removes a validator when one of its rules tests the question, on the next read (SER:328-368). Exact match.
// - A question trigger or a page trigger whose rule tests the question stays (SER:1270-1290). Core resolves a test
//   question without case (RuleEvaluationService.cs:141), so this match ignores case.
function removeEffects(set: QuestionSet, formName: string): string[] {
  const lines: string[] = [];
  const tests = (rules: readonly { testQuestionName: string | null }[] | undefined) =>
    (rules ?? []).some((rule) => typeof rule.testQuestionName === "string" && rule.testQuestionName.toLowerCase() === formName.toLowerCase());
  set.questionPages.forEach((page, pageIndex) => {
    const label = pageLabel(page, pageIndex);
    (page.questionTriggers ?? []).forEach((trigger, index) => {
      if (trigger.targetQuestion === formName) {
        lines.push(`Question trigger ${index + 1} on ${label} shows or hides ${formName}. ${TEXT.removed}`);
      } else if (tests(trigger.rules)) {
        lines.push(`Question trigger ${index + 1} on ${label} tests ${formName} in a rule. ${TEXT.stays}`);
      }
    });
    (page.validators ?? []).forEach((validator, index) => {
      if ((validator.rules ?? []).some((rule) => rule.testQuestionName === formName)) {
        lines.push(`Validator ${index + 1} on ${label} tests ${formName}. ${TEXT.removedValidator}`);
      }
    });
  });
  (set.pageTriggers ?? []).forEach((trigger, index) => {
    if (tests(trigger.rules)) lines.push(`Page trigger ${index + 1} tests ${formName} in a rule. ${TEXT.stays}`);
  });
  return lines;
}

function runAllChecks(base: EditBase, set: QuestionSet): CheckResult[] {
  // For the Saved version, the base set is the last saved set. formNames needs it as its input.
  return runChecks(
    { set, nameIndex: buildNameIndex(set), version: "saved", savedNames: formNames(base.set), riskGroupsRead: base.riskGroupsRead },
    ALL_CHECKS,
  );
}

// The two steps: save the new set, then publish it. Step 2 depends on step 1, and the person can leave it out.
function steps(input: SchemeEditInput, newSet: QuestionSet, values: { before: RecordValues; after: RecordValues }, checks: readonly CheckResult[]): Step[] {
  const { identity, base, reply } = input;
  const destination: Destination = {
    environment: identity.environment,
    base: ENVIRONMENTS[identity.environment].base,
    accountId: String(identity.accountId),
  };
  const save: Step = {
    n: 1,
    operation: "question-set.save",
    target: `scheme ${base.schemeId}, saved question set`,
    destination,
    before: values.before,
    after: values.after,
    checks: checks.map((check) => ({ name: check.title, passed: check.state === "passed" })),
    included: true,
  };
  if (reply.change?.op === "remove-question") {
    const effects = removeEffects(base.set, reply.change.formName);
    if (effects.length > 0) save.comment = effects.join("\n");
  }
  const publish: Step = {
    n: 2,
    operation: "question-set.publish",
    target: `scheme ${base.schemeId}, published question set`,
    destination,
    before: null,
    after: { riskGroups: riskGroupNames(newSet) },
    checks: [],
    included: true,
    dependsOn: [1],
    comment: PUBLISH_COMMENT,
  };
  return [save, publish];
}

type Act = { evidence: Evidence[]; issues: Issue[]; checks?: CheckResult[]; steps: Step[]; newSet?: QuestionSet };

// Part 2 and part 3 from the change. Each before and after value comes from the base set or the new set.
function act(input: SchemeEditInput): Act {
  const { base, reply, identity } = input;
  const change = reply.change;
  if (change === null) return { evidence: [], issues: [blocking("act:unreadable-change", TEXT.unreadableTitle, TEXT.unreadableReason)], steps: [] };

  const evidence: Evidence[] = [{ kind: "model-reply", quote: JSON.stringify(change, null, 2) }];
  const applied = applyChange(base.set, change, base.lookups ? lookupIds(base.lookups) : undefined);
  if (!applied.ok) {
    const issues = applied.problems.map((problem, index) => blocking(`apply:${index + 1}:${problem.kind}`, TEXT.applyTitle, problemText(problem)));
    return { evidence, issues, steps: [] };
  }
  if (change.op === "duplicate") {
    const issue: Issue = { id: DUPLICATE_ISSUE_ID, title: `The question ${change.formName} exists`, reason: TEXT.duplicateReason, blocking: false };
    return { evidence, issues: [issue], steps: [] };
  }

  const checks = runAllChecks(base, applied.set);
  const issues = checkIssues(checks);
  const entries = diffSets(base.set, applied.set);
  if (entries.length === 0) {
    issues.unshift({ id: "scheme-edit:no-difference", title: TEXT.noDifferenceTitle, reason: TEXT.noDifferenceReason, blocking: false });
    return { evidence, issues, checks, steps: [] };
  }
  // Live is read-only, so a proposal on live has no steps.
  if (identity.environment === "live") return { evidence, issues, checks, steps: [] };
  if (!base.riskGroupsRead) issues.unshift(blocking("scheme-edit:risk-groups-not-read", TEXT.riskGroupsTitle, TEXT.riskGroupsReason));
  // The save sends the parsed set, which leaves out each unknown field. The debug view alone names the fields.
  if (base.unknownFields.length > 0) {
    issues.unshift({
      ...blocking("scheme-edit:unknown-field", TEXT.unknownFieldTitle, TEXT.unknownFieldReason),
      debug: `Unknown fields: ${base.unknownFields.join(", ")}`,
    });
  }
  const values = diffValues(entries);
  if (values.repeated.length > 0) issues.unshift(blocking("scheme-edit:repeated-path", TEXT.repeatedTitle, TEXT.repeatedReason));
  return { evidence, issues, checks, steps: steps(input, applied.set, values, checks), newSet: applied.set };
}

// Build the proposal of one scheme edit. It never calls the network. The caller validates the proposal.
export function buildSchemeEditProposal(input: SchemeEditInput): SchemeEdit {
  const { base, reply, identity, context } = input;
  const result = act(input);
  const proposal: Proposal = {
    id: input.id,
    title: titleOf(input.request),
    environment: identity.environment,
    accountId: String(identity.accountId),
    context: { sources: base.sources, notRead: base.notRead },
    action: {
      method: { kind: "model", model: reply.model, task: "scheme-edit", durationMs: reply.durationMs },
      coverage: [],
      evidence: result.evidence,
      questions: [],
      issues: result.issues,
      ...(result.checks ? { checks: result.checks } : {}),
    },
    change: { steps: result.steps },
    result: null,
  };
  const { sent, total } = context.lookups;
  const contextNotes = base.lookups ? [`Lookups: ${count(sent)} of ${count(total)} sent, matched by words in the request`] : [];
  return result.newSet ? { proposal, contextNotes, newSet: result.newSet } : { proposal, contextNotes };
}
