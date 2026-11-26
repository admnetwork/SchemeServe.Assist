import type { Issue, StepResult } from "../domain/proposal";
import { RUNNER_TEXT } from "./useConfirm";

// The plain words for changes in order. Spec: docs/specs/doing/slice-2-scheme-edit.md, "Add a page, and changes in
// order". Plan: docs/specs/doing/slice-2-scheme-edit-plan.md, Task 23.
// One request can give more than one change. Each proposal holds one change. Assist shows the next change only after
// the person confirms the proposal before it and its save passes the read-back. When that does not occur, the
// conversation says why, and the later changes do not run.

export const ORDER_NOTE_ID = "scheme-edit:order";

export const ORDER_TEXT = {
  next: "Assist shows the next change after you confirm this one and the save passes.",
  last: "This is the last change of your request.",
  saved: (n: number, of: number) => `SchemeServe saved change ${n} of ${of}, and the read-back matches.`,
  from: (n: number, of: number) => `Assist made this change from the set that the save of change ${n - 1} of ${of} returned.`,
  failed: (n: number, of: number) => `The save of change ${n} of ${of} failed.`,
  notRun: (n: number, of: number) => `The save of change ${n} of ${of} did not run.`,
  leftOut: (n: number, of: number) => `You left out the save of change ${n} of ${of}.`,
  unknown: (n: number, of: number) => `Assist does not know if the save of change ${n} of ${of} landed.`,
  notFinished: (n: number, of: number) => `The save of change ${n} of ${of} did not finish.`,
  unreadable: (n: number, of: number) => `Assist could not read the set that the save of change ${n} of ${of} returned.`,
  otherOpen: "You opened another scheme or version.",
  otherSave: "Another change saved the question set first.",
  retired: "Assist does not know if an earlier save landed.",
  doesNotApply: (n: number, of: number) => `Change ${n} of ${of} does not apply to the question set.`,
  blocked: (n: number, of: number) => `Change ${n} of ${of} has an issue that blocks sign-off.`,
  nothingToSave: (n: number, of: number) => `Change ${n} of ${of} has nothing to save.`,
  live: "Live is read-only.",
  readOnly: "This session is read-only.",
} as const;

// The note of part 2 for change n of a request with `of` changes. It does not block sign-off. A request with one change
// gets no note.
export function orderNote(n: number, of: number): Issue | undefined {
  if (of <= 1) return undefined;
  const parts = [...(n > 1 ? [ORDER_TEXT.from(n, of)] : []), n < of ? ORDER_TEXT.next : ORDER_TEXT.last];
  return { id: ORDER_NOTE_ID, title: `Change ${n} of ${of}`, reason: parts.join(" "), blocking: false };
}

// The message of the conversation when the changes after change n do not run. reason says why.
export function droppedText(reason: string, n: number, of: number): string {
  const rest = n + 1 === of ? `change ${of} of ${of}` : `changes ${n + 1} to ${of} of ${of}`;
  return `${reason} Assist did not make ${rest}.`;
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
