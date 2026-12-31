import type { SessionIdentity } from "../../client/session";
import { ADD_INSURER_AVAILABLE } from "../../domain/change/add-insurer-available";
import { applyChange } from "../../domain/change/apply";
import type { CuratedContext } from "../../domain/change/context";
import { kindLabel, type CoverageEntry, type CoverageStatement } from "../../domain/change/coverage";
import { diffRename, diffSets, type DiffEntry } from "../../domain/change/diff";
import { addedInsurer, type InsurerList, type SchemeInsurer } from "../../domain/change/insurers";
import { lookupIds, type DataLookup } from "../../domain/change/lookups";
import { type AddInsurer, type OneChange } from "../../domain/change/one-change";
import type { RuleTestValueEdit } from "../../domain/change/rule-test-values";
import { keyText } from "../../domain/notes/table";
import { planNoteMoves, type NoteMoves, type NotesRead } from "../../domain/notes/move";
import type { OutsideReads } from "../../domain/change/system-id-references";
import { buildWritePlan, ruleTestValueKey, textTokenKey, type PublishPlace, type WritePlan, type WriteStep } from "../../domain/change/write-steps";
import { tokenContexts, type TextPlace, type TextRecordEdit } from "../../domain/change/text-tokens";
import { pageLabel } from "../../domain/checks/plain-words";
import { ALL_CHECKS, checkIssues, runChecks } from "../../domain/checks/run-checks";
import type { CheckResult } from "../../domain/checks/types";
import { ENVIRONMENTS } from "../../domain/environments";
import type { Coverage, Destination, Evidence, Issue, Proposal, RecordValues, Source, Step } from "../../domain/proposal";
import { isRulePatchUnsafe } from "../../domain/change/live-rule-patch";
import type { InsurerCheck } from "./save-step";
import { buildNameIndex, formNames } from "../../domain/question-set/names";
import type { QuestionSet } from "../../domain/question-set/types";
import { DUPLICATE_ISSUE_ID } from "../../domain/validate-proposal";
import { removeEffects } from "../../domain/change/remove-effects";
import { orderNote } from "./change-order";
import { problemText } from "./change-problems";
import { outsideIssues, ratingNamePlan, ruleTestValuePlan, systemIdRenames, textTokenPlan } from "./system-id-outside-issues";
import { ratingChangeKey, type RatingEdit } from "../../domain/change/rating-names";
import { systemIdWarnings } from "./system-id-warnings";
import { changeName } from "./planned-changes";
import { changeTitle, describeChange, NO_CHANGE, REMOVE_TEXT, type PlainChange } from "./plain-change";
import { NO_INSURER, pageName, questionName } from "./plain-values";
import { applyIssues } from "./system-id-list-issues";
import { PUBLISH_KIND_TEXT, publishKindIssue, publishPlace } from "./system-id-publish";
import type { OpenSchemeRef } from "../loop";

// The proposal of a scheme edit. Spec: docs/specs/done/slice-2-scheme-edit.md, "The loop" and "Contracts".
// The Worker returns the change of the model only. The browser applies it to a copy of the base set, runs every
// check on the new set, and diffs the two sets. Each before and after value comes from a set, never from model text.

const MAX_TITLE_CHARS = 80;

// What Publish does (QSA/DAL/QuestionSetsData.cs, as the spec "Contracts" lists it). The slice reads no published
// set before the change, so the Publish step has no before values.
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
  // Slice 13 Task 2, on live only (isRulePatchUnsafe).
  unsafeRulesTitle: "Assist cannot make this change on live",
  unsafeRulesReason: (ruleIds: readonly number[]) =>
    `The change needs an update of these rules: ${ruleIds.map((id) => `Rule ${id}`).join(", ")}. ` +
    "Their actions have parameters, or Assist cannot tell if they have. " +
    "SchemeServe has an error: an update of such a rule can change an unrelated rule. So Assist gives no steps for this change.",
  noDifferenceTitle: "The change makes no difference",
  noDifferenceReason: "The question set after the change is the same as before. Assist has nothing to save.",
} as const;

export const DATA_LOOKUPS_SOURCE_ID = "data-lookups";
export const INSURERS_SOURCE_ID = "insurers";

// Why the Publish step cannot be left out for a risk group insurer change. The save writes defaultInsurer in the saved file only.
// Publish patches the risk group record (QSA/DAL/QuestionSetsData.cs:478-485), and the quote reads the record.
// Publish publishes the whole saved file (QSD:68-71), so it also publishes each earlier save that was not published.
export const PUBLISH_REQUIRED =
  "This change needs Publish. SchemeServe changes the risk group record, and so the quote, only when it publishes the set. " +
  "Publish publishes the whole saved set, with each earlier change that was saved and not published. You cannot leave out this step.";

const INSURERS_NOT_READ_LINE = "Insurers: Assist could not read all the insurers of this scheme, so no change can set an insurer";

export const ACCOUNT_INSURERS_SOURCE_ID = "account-insurers";
const ACCOUNT_INSURERS_NOT_READ_LINE = "Account insurers: Assist could not read all the insurers of this account, so no change can add an insurer";

// Each add proposal with steps holds this blocking issue while the switch in domain/change/add-insurer-available.ts is off, so Confirm
// stays blocked. When R12 ships, part B removes the issue and the switch.
export const ADD_INSURER_NOT_AVAILABLE: Issue = {
  id: "scheme-edit:add-insurer-not-available",
  title: "Assist cannot add an insurer yet",
  reason:
    "SchemeServe's API cannot add an insurer to a scheme yet. Add the insurer in SchemeServe, then ask again.",
  blocking: true,
};

// The result of the lookup read of an open. The list holds ids and names only.
export type LookupsRead = { ok: true; list: readonly DataLookup[]; readAt: string } | { ok: false };

// The result of the insurer read of an open. "loaded" holds every insurer of the scheme, with ids and names only.
// "incomplete" means that the pages did not join to one whole list, so Assist keeps none of it. "failed" means that
// the read failed. Only the operation that sets an insurer needs the list. Other changes do not wait for it.
export type InsurersRead = { status: "loaded"; list: readonly SchemeInsurer[]; readAt: string } | { status: "incomplete" } | { status: "failed" };

// The open Saved set. The open shows before the lookups finish, so the lookups are a promise. A scheme edit waits
// for it. It never builds a context without the lookups. scheme is the open scheme for the scheme row of part 1.
// The insurers of the scheme and of the account are also promises. They stay in memory only, as the rest of the base
// does.
export type OpenBase = Omit<EditBase, "lookups" | "insurers" | "accountInsurers"> & {
  lookups: Promise<LookupsRead>;
  insurers: Promise<InsurersRead>;
  accountInsurers: Promise<InsurersRead>;
  scheme: OpenSchemeRef;
};

// The base of a scheme edit with the lookup read: a source with the count, or a not read line and no list.
// insurers is the insurer read of the open, when it finished: a source with the count, or a not read line. Undefined
// when it did not finish yet. Only a risk group insurer change and an add of an insurer wait for it. accountInsurers is
// the read of the account's insurers, with the same rules. Only an add of an insurer waits for it.
export function withLookups(open: OpenBase, read: LookupsRead, environment: Source["environment"], insurers?: InsurersRead, accountInsurers?: InsurersRead): EditBase {
  const { lookups: _promise, insurers: _insurers, accountInsurers: _account, scheme: _scheme, ...rest } = open;
  const sources = [...open.sources];
  const notRead = [...open.notRead];
  if (read.ok) {
    sources.push({
      id: DATA_LOOKUPS_SOURCE_ID,
      name: "Data lookups",
      environment,
      path: "/datalookups",
      readAt: read.readAt,
      size: { lookups: read.list.length },
      fields: ["dataLookupId", "displayName"],
    });
  } else notRead.push(TEXT.lookupsNotRead);
  if (insurers?.status === "loaded") {
    sources.push({
      id: INSURERS_SOURCE_ID,
      name: "Scheme insurers",
      environment,
      // The read is listSchemeInsurers, so the path names the scheme filter. The card shows the list from it.
      path: `/insurers?schemes=${open.scheme.schemeId}`,
      readAt: insurers.readAt,
      size: { insurers: insurers.list.length },
      fields: ["insurerId", "name"],
    });
  } else if (insurers !== undefined) notRead.push(INSURERS_NOT_READ_LINE);
  if (accountInsurers?.status === "loaded") {
    sources.push({
      id: ACCOUNT_INSURERS_SOURCE_ID,
      name: "Account insurers",
      environment,
      path: "/insurers",
      readAt: accountInsurers.readAt,
      size: { insurers: accountInsurers.list.length },
      fields: ["insurerId", "name"],
    });
  } else if (accountInsurers !== undefined) notRead.push(ACCOUNT_INSURERS_NOT_READ_LINE);
  return {
    ...rest,
    sources,
    notRead,
    schemeHidden: open.scheme.hidden ?? null,
    ...(read.ok ? { lookups: read.list } : {}),
    ...(insurers === undefined ? {} : { insurers }),
    ...(accountInsurers === undefined ? {} : { accountInsurers }),
  };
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
  // The insurer read of the open. Undefined when it did not finish. A risk group insurer change is refused unless the
  // list is loaded.
  insurers?: InsurersRead;
  // The read of the account's insurers. Undefined when it did not finish. An add of an insurer is refused unless the
  // list is loaded.
  accountInsurers?: InsurersRead;
  // The Disabled flag of the scheme record: true for a hidden scheme. Null or undefined when Assist did not read it.
  schemeHidden?: boolean | null;
};

// The reply of the act route for the scheme-edit task: the changes in the order that they must apply. See
// SchemeEditReply in src/worker/routes/act.ts.
export type SchemeEditReply = { changes: OneChange[]; model: string; durationMs: number; issues: Issue[] };

// The part of the reply for one proposal: one change of the list, or null when the reply has no change that Assist can
// read. model and durationMs are those of the one model call.
export type ChangeReply = { change: OneChange | null; model: string; durationMs: number; issues: Issue[] };

export type SchemeEditInput = {
  id: string;
  identity: Pick<SessionIdentity, "environment" | "accountId" | "readOnly">;
  request: string;
  base: EditBase;
  // The curated context that went to the Worker. Part 1 shows its lookup counts.
  context: CuratedContext;
  reply: ChangeReply;
  // The place of the change in the list of the reply: change n of `of`. Part 2 then has a note that more changes
  // follow, or that this is the last one. A later proposal also names its place in its title. afterSave is false when
  // the change before it needed no save. Absent for a reply with one change.
  order?: { n: number; of: number; afterSave?: boolean };
  // The coverage of the request kind, built once by requestCoverage from the set that the request read and every change of the
  // reply. Absent when the request names no kind. Each proposal of one request gets the same statement.
  coverage?: RequestCoverage;
  // True when code read the change from the request with no model call, as the list reader of slice 15 does. The
  // proposal then has the method "code", no model time, and no note about the context that went to the model.
  byCode?: boolean;
  // The issues of the list reader for the items of the request (system-id-list-issues.ts). Only the first proposal of
  // the request holds them.
  listIssues?: Issue[];
  // The reads of the places outside the set, for a system id change (system-id-outside-read.ts). Undefined when Assist
  // did not read them. Each place is then not checked, and the save is blocked.
  outside?: OutsideReads;
  // The read of the notes, for a system id change (slice 13 Task 29). Undefined counts as a failed read.
  notes?: NotesRead;
  // The changes of the model that the change comes from, as the model gave them (requestChanges, slice 15 Task 5). The
  // evidence quotes them, not the group or the mapped change that code made. Absent: the evidence quotes the change.
  modelQuotes?: readonly OneChange[];
};

// The plain words of the proposal for the view with Debug off. The proposal contract has no field for them.
// change describes step 1 from the diff and the sets. modelReason is the reason of a duplicate, in the words of the
// model. The view labels it as the words of the model.
// publishRequired is the reason why Publish cannot be left out, for a risk group insurer change and for a system id
// change on a visible scheme. publishOrder says when Publish runs, when it is not the step after the set save. insurers
// is the scheme's insurer list, so that the read-back rows can name an insurer.
export type PlainEdit = { change: PlainChange; modelReason?: string; publishRequired?: string; publishOrder?: string; insurers?: InsurerList; pageIds?: readonly string[] };

// The proposal, the plain lines for part 1, and the plain words for parts 2 and 3. The proposal contract has no field
// for them. newSet is the set that step 1 saves. It is present only when the proposal has steps. It stays in memory only.
// insurerCheck is the record check after Publish, for a risk group insurer change with steps.
// coverage is the coverage of the request kind in plain words, present only when the request names a kind.
// writePlan is the write as a list of steps (write-steps.ts), present only when the proposal has steps.
export type SchemeEdit = {
  proposal: Proposal;
  contextNotes: string[];
  plain?: PlainEdit;
  newSet?: QuestionSet;
  insurerCheck?: InsurerCheck;
  coverage?: PlainCoverage;
  writePlan?: WritePlan;
  // The moves of the notes, for a system id change with steps. When they need a decision, Confirm waits for the person.
  noteMoves?: NoteMoves;
};

// One match of the coverage in plain words. reason is present only for a match that is not covered.
export type PlainCoverageItem = { text: string; reason?: string };
export type PlainCoverageGroup = { page: string; items: PlainCoverageItem[] };
// The coverage of the request kind for the view: a summary line, then the covered matches and the matches that are
// not covered, each by page, in the order of the set.
export type PlainCoverage = { summary: string; covered: PlainCoverageGroup[]; notCovered: PlainCoverageGroup[] };

// The coverage of one request: the statement of names, its plain view, and the units of the proposal coverage. The
// page names and the texts come from the set that the request read, so each proposal of the request shows the same.
export type RequestCoverage = { statement: CoverageStatement; plain: PlainCoverage; units: Coverage[] };

// True when the step runs at Confirm: it is included, and the person did not leave it out. A publish step that the
// change requires stays included, whatever the include control holds.
export function isStepIncluded(step: Step, leftOut: ReadonlySet<number> | undefined, plain: PlainEdit | undefined): boolean {
  if (!step.included) return false;
  if (step.operation === "question-set.publish" && plain?.publishRequired !== undefined) return true;
  return !(leftOut?.has(step.n) ?? false);
}

function blocking(id: string, title: string, reason: string): Issue {
  return { id, title, reason, blocking: true };
}

// A change of system ids also changes triggers and pages, so its own name says more than its first card.
function nameOf(change: ChangeReply["change"], plain: PlainEdit | undefined): string | undefined {
  const title = plain && changeTitle(plain.change);
  return title !== undefined && (change?.op === "change-system-id" || change?.op === "change-system-ids") ? changeName(change) : title;
}

// The name of the change, or the first line of the request that has text when there is no change to name. It is cut so that the
// title with the suffix fits the title length.
function titleOf(request: string, suffix = ""): string {
  const line = request.split(/\r?\n/).find((part) => part.trim() !== "")?.trim() ?? "";
  const room = MAX_TITLE_CHARS - suffix.length;
  return `${line.length <= room ? line : `${line.slice(0, room - 1).trimEnd()}…`}${suffix}`;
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

// The triggers and validators that name a removed question, with page ids and form names, for the Debug view.
// removeEffects in src/domain/change/remove-effects.ts finds them.
function removeEffectLines(set: QuestionSet, formName: string): string[] {
  return removeEffects(set, formName).map((effect) => {
    if (effect.kind === "page-trigger-test") return `Page trigger ${effect.index + 1} tests ${formName} in a rule. ${REMOVE_TEXT.stays}`;
    const label = pageLabel(effect.page, effect.pageIndex);
    if (effect.kind === "trigger-target") return `Question trigger ${effect.index + 1} on ${label} shows or hides ${formName}. ${REMOVE_TEXT.removed}`;
    if (effect.kind === "trigger-test") return `Question trigger ${effect.index + 1} on ${label} tests ${formName} in a rule. ${REMOVE_TEXT.stays}`;
    return `Validator ${effect.index + 1} on ${label} tests ${formName}. ${REMOVE_TEXT.removedValidator}`;
  });
}

function runAllChecks(base: EditBase, set: QuestionSet): CheckResult[] {
  // For the Saved version, the base set is the last saved set. formNames needs it as its input.
  return runChecks(
    { set, nameIndex: buildNameIndex(set), version: "saved", savedNames: formNames(base.set), riskGroupsRead: base.riskGroupsRead },
    ALL_CHECKS,
  );
}

// The steps, in the order of the write plan: save the new set, publish it, and the steps outside the set (slice 15 Tasks
// 6, 8, and 9). The write plan gives the place of Publish (Task 13). Each step of the proposal has the same number, the
// same operation, and the same dependsOn as the step of the write plan.
function steps(
  input: SchemeEditInput,
  newSet: QuestionSet,
  values: { before: RecordValues; after: RecordValues },
  checks: readonly CheckResult[],
  writePlan: WritePlan,
): Step[] {
  const { identity, base, reply } = input;
  const destination: Destination = {
    environment: identity.environment,
    base: ENVIRONMENTS[identity.environment].base,
    accountId: String(identity.accountId),
  };
  const save = (planned: WriteStep): Step => {
    const step: Step = {
      n: planned.n,
      operation: "question-set.save",
      target: `scheme ${base.schemeId}, saved question set`,
      destination,
      before: values.before,
      after: values.after,
      checks: checks.map((check) => ({ name: check.title, passed: check.state === "passed" })),
      included: true,
    };
    if (reply.change?.op === "remove-question") {
      const effects = removeEffectLines(base.set, reply.change.formName);
      if (effects.length > 0) step.comment = effects.join("\n");
    }
    return step;
  };
  const publish = (planned: WriteStep): Step => ({
    n: planned.n,
    operation: "question-set.publish",
    target: `scheme ${base.schemeId}, published question set`,
    destination,
    before: null,
    after: { riskGroups: riskGroupNames(newSet) },
    checks: [],
    included: true,
    dependsOn: planned.dependsOn,
    comment: reply.change?.op === "risk-group.set-insurer" ? `${PUBLISH_COMMENT}\n${PUBLISH_REQUIRED}` : PUBLISH_COMMENT,
  });
  const rules = (planned: WriteStep): Step => {
    const ruleEdits = planned.records.flatMap((record) => (record.kind === "rule" ? record.conditions.map((condition) => ({ ruleId: record.ruleId, ...condition })) : []));
    return {
      n: planned.n,
      operation: "rules.update",
      target: `scheme ${base.schemeId}, rules ${[...new Set(ruleEdits.map((edit) => edit.ruleId))].join(", ")}`,
      destination,
      before: Object.fromEntries(ruleEdits.map((edit) => [ruleTestValueKey(edit.ruleId, edit.conditionId), edit.before])),
      after: Object.fromEntries(ruleEdits.map((edit) => [ruleTestValueKey(edit.ruleId, edit.conditionId), edit.after])),
      checks: [],
      included: true,
      dependsOn: planned.dependsOn,
    };
  };
  return writePlan.steps.flatMap((planned): Step[] => {
    switch (planned.operation) {
      case "question-set.save":
        return [save(planned)];
      case "question-set.publish":
        return [publish(planned)];
      case "rules.update":
        return [rules(planned)];
      case "ratings.replace":
        return [ratingsStepOf(planned, base.schemeId, destination)];
      case "endorsements.update":
      case "email-templates.update":
        return textStepOf(planned, base.schemeId, destination);
      case "notes.move":
        return [notesStepOf(planned, base.schemeId, destination)];
    }
  });
}

// The notes step of the proposal (slice 13 Task 29): the key of each note that moves, before and after.
function notesStepOf(planned: WriteStep, schemeId: number, destination: Destination): Step {
  const moves = planned.records.flatMap((record) => (record.kind === "note" ? [record] : []));
  return {
    n: planned.n,
    operation: "notes.move",
    target: `scheme ${schemeId}, notes`,
    destination,
    before: Object.fromEntries(moves.map(({ n, from }) => [`Note ${n}`, keyText(from)])),
    after: Object.fromEntries(moves.map(({ n, to }) => [`Note ${n}`, keyText(to)])),
    checks: [],
    included: true,
    dependsOn: planned.dependsOn,
  };
}

// The ratings step of the proposal (slice 15 Task 8): each changed name of each rating, with the value before from the
// record and the value after.
function ratingsStepOf(planned: WriteStep, schemeId: number, destination: Destination): Step {
  const records = planned.records.flatMap((record) => (record.kind === "rating" ? [record] : []));
  const fields = records.flatMap((record) => record.changes.map((change) => [ratingChangeKey(record.ratingId, change), change] as const));
  return {
    n: planned.n,
    operation: "ratings.replace",
    target: `scheme ${schemeId}, ratings ${records.map((record) => record.ratingId).join(", ")}`,
    destination,
    before: Object.fromEntries(fields.map(([key, change]) => [key, change.before])),
    after: Object.fromEntries(fields.map(([key, change]) => [key, change.after])),
    checks: [],
    included: true,
    dependsOn: planned.dependsOn,
  };
}

// The proposal step of an endorsement step or an email template step of the write plan (slice 15 Task 9). Each value
// is a short part of the record around one token, before and after, keyed by the record, the field, and the token.
function textStepOf(planned: WriteStep, schemeId: number, destination: Destination): Step[] {
  if (planned.operation !== "endorsements.update" && planned.operation !== "email-templates.update") return [];
  const place: TextPlace = planned.operation === "endorsements.update" ? "endorsements" : "email-templates";
  const records = planned.records.flatMap((record) => {
    if (record.kind === "endorsement") return [{ recordId: record.endorsementLibId, fields: record.fields }];
    if (record.kind === "email-template") return [{ recordId: record.emailTemplateId, fields: record.fields }];
    return [];
  });
  const before: Record<string, string> = {};
  const after: Record<string, string> = {};
  for (const { recordId, fields } of records) {
    for (const field of fields) {
      tokenContexts(field).forEach((context, index) => {
        const key = textTokenKey(place, recordId, field.field, index + 1);
        before[key] = context.before;
        after[key] = context.after;
      });
    }
  }
  const label = place === "endorsements" ? "endorsements" : "email templates";
  return [
    {
      n: planned.n,
      operation: planned.operation,
      target: `scheme ${schemeId}, ${label} ${records.map((record) => record.recordId).join(", ")}`,
      destination,
      before,
      after,
      checks: [],
      included: true,
      dependsOn: planned.dependsOn,
    },
  ];
}

type Act = {
  evidence: Evidence[];
  issues: Issue[];
  checks?: CheckResult[];
  steps: Step[];
  plain?: PlainEdit;
  newSet?: QuestionSet;
  insurerCheck?: InsurerCheck;
  writePlan?: WritePlan;
  noteMoves?: NoteMoves;
};

// The insurer names of a loaded list, in its order.
function insurerNames(insurers: InsurersRead | undefined): string[] {
  return insurers?.status === "loaded" ? insurers.list.map((insurer) => insurer.name) : [];
}

// Part 2 and part 3 of an add of an account insurer to the scheme. Plan: docs/specs/done/slice-2-scheme-edit-plan.md,
// Task 25. checkOneChange has passed, so both lists are loaded and the name resolves. The names before come from the
// scheme's list, and the added name from the account's list, never from the model. The add writes the scheme, so the
// proposal has one step, no question set save, no Publish, and no check of the set.
function actAddInsurer(input: SchemeEditInput, change: AddInsurer, evidence: Evidence[]): Act {
  const { base, identity } = input;
  const insurer = addedInsurer(change.insurerName, base.accountInsurers);
  // checkOneChange returns a problem for a name that does not resolve, so the act does not get here.
  if (insurer === undefined) return { evidence, issues: [blocking("apply:1:apply-failed", TEXT.applyTitle, problemText({ kind: "apply-failed" }))], steps: [] };
  const before = insurerNames(base.insurers);
  const after = [...before, insurer.name];
  const plain: PlainEdit = {
    change: {
      groups: [
        {
          page: "The scheme",
          items: [
            {
              kind: "add",
              action: "Add insurer",
              subject: insurer.name,
              text: `Add the insurer ${insurer.name} to the scheme.`,
              rows: [{ label: "Insurers", before: before.length === 0 ? NO_INSURER : before.join(", "), after: after.join(", ") }],
              details: [],
            },
          ],
        },
      ],
      pages: 0,
      questions: 0,
    },
  };
  // A read-only session never writes, so its proposal has no steps.
  if (identity.readOnly) return { evidence, issues: [], steps: [], plain };
  const step: Step = {
    n: 1,
    operation: "scheme.add-insurer",
    target: `scheme ${base.schemeId}, insurers`,
    destination: { environment: identity.environment, base: ENVIRONMENTS[identity.environment].base, accountId: String(identity.accountId) },
    before: { insurers: before },
    after: { insurers: after },
    checks: [],
    included: true,
  };
  const issues = ADD_INSURER_AVAILABLE ? [] : [ADD_INSURER_NOT_AVAILABLE];
  return { evidence, issues, steps: [step], plain };
}

// The record check after Publish: the risk group and the insurer id that the new set gives it.
function insurerCheckOf(change: OneChange, set: QuestionSet): InsurerCheck | undefined {
  if (change.op !== "risk-group.set-insurer") return undefined;
  const group = set.riskGroups.find((item) => item.name === change.riskGroup);
  return group ? { riskGroup: change.riskGroup, insurerId: group.defaultInsurer } : undefined;
}

// Part 2 and part 3 from the change. Each before and after value comes from the base set or the new set.
function act(input: SchemeEditInput): Act {
  const { base, reply, identity } = input;
  const change = reply.change;
  if (change === null) {
    // A list whose items give no change has its own issues, so the proposal needs no issue about the model reply.
    if (input.listIssues !== undefined && input.listIssues.length > 0) return { evidence: [], issues: [], steps: [] };
    return { evidence: [], issues: [blocking("act:unreadable-change", TEXT.unreadableTitle, TEXT.unreadableReason)], steps: [] };
  }

  // A change that code read has no model reply to show. Each other change quotes the changes of the model as they came.
  const quoted = input.byCode ? [] : (input.modelQuotes ?? [change]);
  const evidence: Evidence[] = quoted.map((item) => ({ kind: "model-reply", quote: JSON.stringify(item, null, 2) }));
  const applied = applyChange(base.set, change, base.lookups ? lookupIds(base.lookups) : undefined, base.insurers, base.accountInsurers);
  if (!applied.ok) {
    const group = change.op === "change-system-ids" ? change.items : undefined;
    const issues = applyIssues(applied.problems, (problem, index) => blocking(`apply:${index + 1}:${problem.kind}`, TEXT.applyTitle, problemText(problem)), group);
    return { evidence, issues, steps: [] };
  }
  if (change.op === "scheme.add-insurer") return actAddInsurer(input, change, evidence);
  if (change.op === "duplicate") {
    const issue: Issue = { id: DUPLICATE_ISSUE_ID, title: `The question ${change.formName} exists`, reason: TEXT.duplicateReason, blocking: false };
    return { evidence, issues: [issue], steps: [], plain: { change: NO_CHANGE, modelReason: change.reason } };
  }

  const checks = runAllChecks(base, applied.set);
  const issues = checkIssues(checks);
  let ruleEdits: RuleTestValueEdit[] = [];
  let renames: { from: string; to: string }[] = [];
  let ratingEdits: RatingEdit[] = [];
  let textEdits: TextRecordEdit[] = [];
  // Slice 15 Task 13: the place of Publish. A change that is not a system id change keeps the Publish of slice 2.
  let publish: PublishPlace = "separate";
  let unsafeRules: number[] = [];
  let noteMoves: NoteMoves | undefined;
  const systemIdChange = change.op === "change-system-id" || change.op === "change-system-ids";
  if (systemIdChange) {
    const changes = change.op === "change-system-id" ? [change] : change.items.map((item) => item.change);
    // Slice 15 Task 3: the references to the old system ids outside the set. Each one, and each place that Assist could
    // not read, blocks the save until the slice 15 task of its place. A document template gives a warning (Task 11).
    // Task 6: the rules step changes the rule test values. A reference in a rule parameter blocks (Core issue R2).
    const ruleTests = ruleTestValuePlan(base.set, applied.set, changes, input.outside);
    ruleEdits = ruleTests.edits;
    const readRules = input.outside?.rules.status === "read" ? input.outside.rules.records : [];
    unsafeRules = identity.readOnly
      ? []
      : [...new Set(ruleEdits.map((edit) => edit.ruleId))].filter((ruleId) => isRulePatchUnsafe(identity.environment, readRules.find((rule) => rule.ruleId === ruleId)));
    renames = systemIdRenames(changes);
    // Task 8: the ratings step posts each rating again with the new system ids. A rating that Assist cannot rebuild
    // exactly blocks.
    const ratingPlan = ratingNamePlan(base.set, applied.set, changes, input.outside);
    ratingEdits = ratingPlan.edits;
    // Task 9: the endorsement and email template steps change the tokens in place.
    const textTokens = textTokenPlan(base.set, applied.set, changes, input.outside);
    textEdits = textTokens.edits;
    noteMoves = planNoteMoves(input.notes ?? { ok: false, message: "" }, changes, base.set);
    // Task 13: a visible scheme publishes in the write. A hidden scheme keeps Publish as a separate step. When Assist did
    // not read the Disabled flag, the issue blocks the save, and the steps show the order of a visible scheme.
    publish = publishPlace(base.schemeHidden) ?? "in-write";
    // The issues name the steps by their numbers in the write plan. With an unsafe rule, no step runs.
    const planned = unsafeRules.length > 0 ? [] : buildWritePlan({ schemeId: base.schemeId, renames, ruleEdits, ratingEdits, textEdits, noteMoves: noteMoves?.records, publish }).steps;
    const numberOf = (operation: WriteStep["operation"]) => planned.find((item) => item.operation === operation)?.n;
    const rulesStep = numberOf("rules.update");
    const textSteps: Partial<Record<TextPlace, number>> = { endorsements: numberOf("endorsements.update"), "email-templates": numberOf("email-templates.update") };
    issues.unshift(
      ...outsideIssues(base.set, changes, input.outside, ruleTests, rulesStep, { plan: ratingPlan, step: numberOf("ratings.replace") }, { plan: textTokens, steps: textSteps }),
    );
    // Slice 15 Task 14: the warnings of a system id change. They never block sign-off.
    issues.push(...systemIdWarnings({ set: base.set, changes, hidden: base.schemeHidden }));
    const kind = publishKindIssue(base.schemeHidden);
    if (kind.blocking) issues.unshift(kind);
    else issues.push(kind);
    if (unsafeRules.length > 0) issues.unshift(blocking("scheme-edit:live-rule-patch", TEXT.unsafeRulesTitle, TEXT.unsafeRulesReason(unsafeRules)));
  }
  const entries = diffSets(base.set, applied.set, diffRename(change));
  if (entries.length === 0) {
    issues.unshift({ id: "scheme-edit:no-difference", title: TEXT.noDifferenceTitle, reason: TEXT.noDifferenceReason, blocking: false });
    return { evidence, issues, checks, steps: [] };
  }
  // A read-only session never writes, so its proposal has no steps. The unsafe rules block the change on live.
  if (identity.readOnly || unsafeRules.length > 0) return { evidence, issues, checks, steps: [] };
  if (!base.riskGroupsRead) issues.unshift(blocking("scheme-edit:risk-groups-not-read", TEXT.riskGroupsTitle, TEXT.riskGroupsReason));
  // The save sends the parsed set, which leaves out each unknown field. The debug view alone names the fields.
  if (base.unknownFields.length > 0) {
    issues.unshift({
      ...blocking("scheme-edit:unknown-field", TEXT.unknownFieldTitle, TEXT.unknownFieldReason),
      debug: `Unknown fields: ${base.unknownFields.join(", ")}`,
    });
  }
  const writePlan = buildWritePlan({ schemeId: base.schemeId, renames, ruleEdits, ratingEdits, textEdits, noteMoves: noteMoves?.records, publish });
  const publishLast = writePlan.steps.length > 2 && writePlan.steps.at(-1)?.operation === "question-set.publish";
  const plain: PlainEdit = {
    change: describeChange({ entries, before: base.set, after: applied.set, lookups: base.lookups, insurers: base.insurers }),
    ...(change.op === "risk-group.set-insurer" ? { publishRequired: PUBLISH_REQUIRED } : {}),
    ...(systemIdChange && publish === "in-write" ? { publishRequired: PUBLISH_KIND_TEXT.required } : {}),
    ...(publishLast ? { publishOrder: PUBLISH_KIND_TEXT.separateOrder } : {}),
    ...(base.insurers ? { insurers: base.insurers } : {}),
    // The pages where the change lands, for the tree in Context (SE7 of slice 19).
    pageIds: [...new Set(entries.flatMap(({ path }) => (path.page === null ? [] : [path.page])))],
  };
  const values = diffValues(entries);
  if (values.repeated.length > 0) issues.unshift(blocking("scheme-edit:repeated-path", TEXT.repeatedTitle, TEXT.repeatedReason));
  const insurerCheck = insurerCheckOf(change, applied.set);
  return { evidence, issues, checks, steps: steps(input, applied.set, values, checks, writePlan), writePlan, plain, newSet: applied.set, ...(insurerCheck ? { insurerCheck } : {}), ...(noteMoves ? { noteMoves } : {}) };
}

function countOf(value: number, one: string, many: string): string {
  return `${value} ${value === 1 ? one : many}`;
}

// "2 questions and 1 column match", "2 questions match", or "1 column matches". A zero count is left out.
function matchText(questions: number, columns: number): string {
  const parts = [...(questions > 0 ? [countOf(questions, "question", "questions")] : []), ...(columns > 0 ? [countOf(columns, "column", "columns")] : [])];
  return `${parts.join(" and ")} ${questions + columns === 1 ? "matches" : "match"}`;
}

// The view of the coverage. set must be the set that the request read: each entry names its page and its question by
// their positions in that set. The caller builds it once for each request, before any change of the request saves.
export function requestCoverage(statement: CoverageStatement, set: QuestionSet): RequestCoverage {
  const label = statement.kinds.map(kindLabel).join(", ");
  const { entries } = statement;
  const pageOf = (entry: CoverageEntry) => pageName(set.questionPages[entry.pageIndex], set.questionPages);
  const textOf = (entry: CoverageEntry): string => {
    const question = set.questionPages[entry.pageIndex]?.questions[entry.questionIndex];
    if (entry.level === "question") return `Question ${questionName(question, entry.question)}`;
    const column = entry.columnIndex === null ? undefined : question?.columns[entry.columnIndex];
    const shown = column?.text?.trim() ? column.text.trim() : (entry.column ?? "with no text");
    const owner = entry.question ?? questionName(question, null);
    return entry.name === null ? `Column ${shown} of ${owner}` : `Column ${shown} of ${owner} (${entry.name})`;
  };
  const groups = (covered: boolean): PlainCoverageGroup[] => {
    const byPage = new Map<number, PlainCoverageGroup>();
    for (const entry of entries.filter((item) => item.covered === covered)) {
      let group = byPage.get(entry.pageIndex);
      if (!group) {
        group = { page: pageOf(entry), items: [] };
        byPage.set(entry.pageIndex, group);
      }
      group.items.push({ text: textOf(entry), ...(entry.reason === undefined ? {} : { reason: entry.reason }) });
    }
    return [...byPage.values()];
  };
  const questions = entries.filter((entry) => entry.level === "question").length;
  const covered = entries.filter((entry) => entry.covered).length;
  const summary =
    entries.length === 0
      ? `${label}: no question or column in the set matches.`
      : `${label}: ${matchText(questions, entries.length - questions)}. The planned changes cover ${covered} of ${entries.length}.`;
  const units = entries.map(
    (entry): Coverage => ({ unit: `${pageOf(entry)}: ${entry.name ?? textOf(entry)}`, covered: entry.covered, ...(entry.reason === undefined ? {} : { reason: entry.reason }) }),
  );
  return { statement, plain: { summary, covered: groups(true), notCovered: groups(false) }, units };
}

// Build the proposal of one scheme edit. It never calls the network. The caller validates the proposal.
export function buildSchemeEditProposal(input: SchemeEditInput): SchemeEdit {
  const { base, reply, identity, context } = input;
  const result = act(input);
  const { order } = input;
  const note = order ? orderNote(order.n, order.of, order.afterSave) : undefined;
  const suffix = order && order.n > 1 ? ` (change ${order.n} of ${order.of})` : "";
  const issues = [...(input.listIssues ?? []), ...result.issues, ...(note ? [note] : [])];
  // The coverage comes from code only: the set that the request read and the changes of the reply. No model text.
  // It does not use base.set, which is the set after the earlier saves for a later proposal of the request.
  const { coverage } = input;
  const proposal: Proposal = {
    id: input.id,
    title: titleOf(nameOf(reply.change, result.plain) ?? input.request, suffix),
    environment: identity.environment,
    accountId: String(identity.accountId),
    context: { sources: base.sources, notRead: base.notRead },
    action: {
      method: input.byCode ? { kind: "code" } : { kind: "model", model: reply.model, task: "scheme-edit", durationMs: reply.durationMs },
      coverage: coverage?.units ?? [],
      evidence: result.evidence,
      questions: [],
      issues,
      ...(result.checks ? { checks: result.checks } : {}),
    },
    change: { steps: result.steps },
    result: null,
  };
  const { sent, total } = context.lookups;
  const contextNotes = base.lookups && !input.byCode ? [`${count(sent)} of ${count(total)} data lookups sent to the model, matched by words in the request`] : [];
  return {
    proposal,
    contextNotes,
    ...(result.plain ? { plain: result.plain } : {}),
    ...(result.newSet ? { newSet: result.newSet } : {}),
    ...(result.insurerCheck ? { insurerCheck: result.insurerCheck } : {}),
    ...(coverage ? { coverage: coverage.plain } : {}),
    ...(result.writePlan ? { writePlan: result.writePlan } : {}),
    ...(result.noteMoves ? { noteMoves: result.noteMoves } : {}),
  };
}
