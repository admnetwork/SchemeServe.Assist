import { findColumn, type OneChange } from "../domain/change/one-change";
import type { Issue, StepResult } from "../domain/proposal";
import type { QuestionSet } from "../domain/question-set/types";
import { changeName } from "./planned-changes";
import type { PlainChange, PlainItem, PlainRow } from "./plain-change";
import { questionName } from "./plain-values";
import { RUNNER_TEXT } from "./useConfirm";

// The plain words for changes in order. Spec: docs/specs/done/slice-2-scheme-edit.md, "Add a page, and changes in
// order". Plan: docs/specs/done/slice-2-scheme-edit-plan.md, Task 23.
// One request can give more than one change. Each proposal holds one change. Assist shows the next change only after
// the person confirms the proposal before it and its save passes the read-back. When that does not occur, the
// conversation says why, and the later changes do not run.

export const ORDER_NOTE_ID = "scheme-edit:order";

export const ORDER_TEXT = {
  next: "Assist shows the next change after you confirm this one and the save passes.",
  nextNow: "This change needs no save, so Assist shows the next change now.",
  noneLater: "Assist does not make a proposal for the later changes. The conversation says why.",
  last: "This is the last change of your request.",
  // proposal is the number of the proposal in the "This session" strip. detail is savedDetail of the change. Assist
  // says the line only after the read-back of the save matches.
  saved: (n: number, of: number, proposal: number, detail: string) => `Saved change ${n} of ${of} (proposal ${proposal}): ${detail}.`,
  from: (n: number, of: number) => `Assist made this change from the set that the save of change ${n - 1} of ${of} returned.`,
  fromSame: (n: number, of: number) => `Assist made this change from the same question set as change ${n - 1} of ${of}.`,
  noSave: (n: number, of: number) => `Change ${n} of ${of} needs no save, so Assist made a proposal for change ${n + 1} of ${of} from the same question set.`,
  failed: (n: number, of: number) => `The save of change ${n} of ${of} failed.`,
  notRun: (n: number, of: number) => `The save of change ${n} of ${of} did not run.`,
  leftOut: (n: number, of: number) => `You left out the save of change ${n} of ${of}.`,
  unknown: (n: number, of: number) => `Assist does not know if the save of change ${n} of ${of} landed.`,
  notFinished: (n: number, of: number) => `The save of change ${n} of ${of} did not finish.`,
  publishFailed: (n: number, of: number) => `The publish of change ${n} of ${of} failed.`,
  publishUnknown: (n: number, of: number) => `Assist does not know if the publish of change ${n} of ${of} landed.`,
  publishNotRun: (n: number, of: number) => `The publish of change ${n} of ${of} did not run.`,
  stepNotDone: (n: number, of: number, step: number, name: string) => `Step ${step}, ${name}, of change ${n} of ${of} did not finish, so Assist did not publish.`,
  unreadable: (n: number, of: number) => `Assist could not read the set that the save of change ${n} of ${of} returned.`,
  otherOpen: "You opened the scheme again, or another scheme or version.",
  otherSave: "Another change saved the question set first.",
  retired: "Assist does not know if an earlier save landed.",
  doesNotApply: (n: number, of: number) => `Change ${n} of ${of} does not apply to the question set.`,
  blocked: (n: number, of: number) => `Change ${n} of ${of} has an issue that blocks sign-off.`,
  live: "Live is read-only.",
  readOnly: "This session is read-only.",
} as const;

// The note of part 2 for change n of a request with `of` changes. It does not block sign-off. A request with one change
// gets no note. afterSave is false when the change before it needed no save, so this change uses the same set.
// next is what Assist does with the later changes (holdDecision), so the note says what occurs next.
export function orderNote(n: number, of: number, afterSave = true, next: HoldDecision["kind"] = "hold"): Issue | undefined {
  if (of <= 1) return undefined;
  const from = afterSave ? ORDER_TEXT.from(n, of) : ORDER_TEXT.fromSame(n, of);
  const later = next === "skip" ? ORDER_TEXT.nextNow : next === "drop" ? ORDER_TEXT.noneLater : ORDER_TEXT.next;
  const parts = [...(n > 1 ? [from] : []), n < of ? later : ORDER_TEXT.last];
  return { id: ORDER_NOTE_ID, title: `Change ${n} of ${of}`, reason: parts.join(" "), blocking: false };
}

// The message of the conversation when the changes after change n do not run. reason says why.
export function droppedText(reason: string, n: number, of: number): string {
  const rest = n + 1 === of ? `change ${of} of ${of}` : `changes ${n + 1} to ${of} of ${of}`;
  return `${reason} Assist did not make a proposal for ${rest}.`;
}

// Why the changes after change n do not run, from the result of its save step. A step that the person left out has the
// message of the runner.
export function saveDropReason(result: Pick<StepResult, "state" | "message"> | undefined, n: number, of: number): string {
  switch (result?.state) {
    case "failed":
      return ORDER_TEXT.failed(n, of);
    case "not run":
      return result.message === RUNNER_TEXT.leftOut ? ORDER_TEXT.leftOut(n, of) : ORDER_TEXT.notRun(n, of);
    case "outcome unknown":
      return ORDER_TEXT.unknown(n, of);
    default:
      return ORDER_TEXT.notFinished(n, of);
  }
}

// Why the changes after change n do not run, from the result of an included publish step that is not "done".
function publishDropReason(state: StepResult["state"], n: number, of: number): string {
  if (state === "failed") return ORDER_TEXT.publishFailed(n, of);
  if (state === "outcome unknown") return ORDER_TEXT.publishUnknown(n, of);
  return ORDER_TEXT.publishNotRun(n, of);
}

// What happens to the later changes after Assist shows the proposal of change n.
// - hold: they wait for the Confirm of this proposal and a save that passes.
// - skip: this change needs no save, such as a duplicate, so the open base is still the saved set. The next change
//   applies to it at once.
// - drop: they do not run, for the reason given.
export type HoldDecision = { kind: "hold" } | { kind: "skip" } | { kind: "drop"; reason: string };

export function holdDecision(input: {
  environment: string;
  readOnly: boolean;
  // False when the change does not apply to the set, or the reply had no change that Assist can read.
  applies: boolean;
  steps: number;
  // True when the proposal has an issue that blocks sign-off.
  blocked: boolean;
  n: number;
  of: number;
}): HoldDecision {
  const { n, of } = input;
  if (input.environment === "live") return { kind: "drop", reason: ORDER_TEXT.live };
  if (input.readOnly) return { kind: "drop", reason: ORDER_TEXT.readOnly };
  if (!input.applies) return { kind: "drop", reason: ORDER_TEXT.doesNotApply(n, of) };
  if (input.blocked) return { kind: "drop", reason: ORDER_TEXT.blocked(n, of) };
  if (input.steps === 0) return { kind: "skip" };
  return { kind: "hold" };
}

// What happens to the later changes after the Confirm run of the proposal of change n.
// - next: step 1 is "done" and the returned set is the open base. The next change applies to it.
// - drop: they do not run. saved is true when the save of change n passed, so the conversation says that first.
export type RunDecision = { kind: "next" } | { kind: "drop"; saved: boolean; reason: string };

export function runDecision(input: {
  save: Pick<StepResult, "state" | "message"> | undefined;
  // The base that the save gave: absent when the save gave none, else whether it is still the open base.
  next: "open" | "replaced" | "none";
  // True while the base of the proposal is still the open base.
  baseOpen: boolean;
  // True when step 1 did not run because the proposal starts from an older base.
  olderBase: boolean;
  // Why the open base changed, read at the time of the call.
  baseReason: () => string;
  n: number;
  of: number;
  // The result of the Publish step: step 2, or the last step on a hidden scheme (slice 15 Task 13). Absent for a
  // proposal with no publish step.
  publish?: Pick<StepResult, "state" | "message">;
  // The first step before Publish that did not finish, with its name. A Publish that did not run then names it.
  stoppedAt?: { step: number; name: string };
}): RunDecision {
  const { save, n, of } = input;
  if (save?.state !== "done") return { kind: "drop", saved: false, reason: input.olderBase ? input.baseReason() : saveDropReason(save, n, of) };
  // An included publish that is not "done" may have written a template row. Core's saved read then gives that row
  // (QSA/DAL/QuestionSetsData.cs:213-217), so the next save would stop at the check of the saved set. A left-out
  // publish changes nothing, so the later changes go on.
  const publish = input.publish;
  if (publish && publish.state !== "done" && !(publish.state === "not run" && publish.message === RUNNER_TEXT.leftOut)) {
    const reason = publish.state === "not run" && input.stoppedAt ? ORDER_TEXT.stepNotDone(n, of, input.stoppedAt.step, input.stoppedAt.name) : publishDropReason(publish.state, n, of);
    return { kind: "drop", saved: true, reason };
  }
  if (input.next === "open") return { kind: "next" };
  if (input.next === "none" && input.baseOpen) return { kind: "drop", saved: true, reason: ORDER_TEXT.unreadable(n, of) };
  return { kind: "drop", saved: true, reason: input.baseReason() };
}

// The saved line of a change. Plan: docs/specs/doing/slice-2a-feedback-from-user-plan.md, Task 7.
// Each part comes from the plain words of the proposal. They come from the diff of the set that the save wrote, never
// from model text. The change gives only the names that the apply found in the record.

// "Add page" gives "added page".
function pastAction(action: string): string {
  return action.replace(/^Add\b/, "added").replace(/^Remove\b/, "removed").replace(/^Change\b/, "changed");
}

function rowText(row: PlainRow, prefix: string): string {
  const label = prefix !== "" && row.label.startsWith(prefix) ? row.label.slice(prefix.length) : row.label;
  return `${label}: ${row.before} to ${row.after}`;
}

// The column of an update-column change, as `<question>_<column>` with the column text, from the saved set.
function columnName(change: Extract<OneChange, { op: "update-column" }>, set: QuestionSet | undefined): string {
  const name = `${change.formName}_${change.column}`;
  const question = set?.questionPages.flatMap((page) => page.questions).find((item) => item.formName === change.formName);
  const column = question ? findColumn(question, change.column) : undefined;
  return questionName({ text: column?.text ?? null, formName: name }, name);
}

function itemDetail(page: string, item: PlainItem, change: OneChange | null, set: QuestionSet | undefined): string {
  const column = change?.op === "update-column" ? change : undefined;
  const question = item.action.endsWith("question");
  if (item.kind !== "change") {
    const head = `${pastAction(item.action)} ${item.subject}`;
    return question ? `${head} on ${page}` : head;
  }
  const subject = column ? columnName(column, set) : item.subject;
  // "Change the question set" holds its subject "The question set", so the subject does not show twice.
  const named = item.action.toLowerCase().endsWith(item.subject.toLowerCase());
  const head = question ? `${subject} on ${page}` : named ? pastAction(item.action) : `${pastAction(item.action)} ${item.subject}`;
  const [first, ...more] = item.rows;
  if (first) {
    const prefix = column ? `Column ${column.column}: ` : "";
    const rest = more.length === 0 ? "" : `, and ${more.length} more field ${more.length === 1 ? "change" : "changes"}`;
    return `${head}, ${rowText(first, prefix)}${rest}`;
  }
  const detail = item.details[0];
  if (!detail) return head;
  // A detail line describes a change still to apply, such as "The order of the options changes.". The saved line
  // uses the past tense.
  const past = detail.replace(/\.$/, "").replace(/ changes$/, " changed");
  return `${head}, ${past.charAt(0).toLowerCase()}${past.slice(1)}`;
}

// What the saved line says about the change: the question or column, its label, the page, and the field change.
// A change with more than one card names the first card and counts the others. set is the set that the save wrote. A
// proposal with no plain words gives the name of the change from its op.
export function savedDetail(input: { plain?: PlainChange; change: OneChange | null; set?: QuestionSet }): string {
  const cards = (input.plain?.groups ?? []).flatMap((group) => group.items.map((item) => ({ page: group.page, item })));
  const [first, ...more] = cards;
  if (!first) return input.change ? pastAction(changeName(input.change)) : "no change to the question set";
  const head = itemDetail(first.page, first.item, input.change, input.set);
  return more.length === 0 ? head : `${head}, and ${more.length} more ${more.length === 1 ? "change" : "changes"}`;
}
