import type { ChatTurnMessage } from "./request";

// The sources of the chat (slice 13 Task 14). Spec: docs/specs/doing/slice-13-chat-and-generation.md, "Sources".
// The person chooses which open things the chat can read. Only a control of the page changes a choice. No tool and no
// reply of the model does.

export const SOURCE_NAMES = ["scheme", "case", "submission"] as const;

export type SourceName = (typeof SOURCE_NAMES)[number];

// 0 is off. Another number names one time that the source was on, so off and on again gives another number.
export type Shares = Readonly<Record<SourceName, number>>;

// What is open in the page now. A part is absent when nothing of its kind is open.
export type Subjects = Readonly<{ schemeId?: number; caseId?: number; submissionId?: string }>;

export type SourceState = Readonly<{ shares: Shares; subjects: Subjects; last: number }>;

export const START_SHARES: Shares = Object.freeze({ scheme: 1, case: 0, submission: 0 });

export const START: SourceState = Object.freeze({ shares: START_SHARES, subjects: Object.freeze({}), last: 1 });

const isOpen = ({ schemeId, caseId, submissionId }: Subjects): Readonly<Record<SourceName, boolean>> => ({
  scheme: schemeId !== undefined,
  case: caseId !== undefined,
  submission: submissionId !== undefined,
});

// Turn one source on or off. A source that is not open does not turn on. A source that is on keeps its number.
export function setSource(state: SourceState, name: SourceName, on: boolean): SourceState {
  const share = state.shares[name];
  if ((share !== 0) === on || (on && !isOpen(state.subjects)[name])) return state;
  const last = on ? state.last + 1 : state.last;
  return { ...state, last, shares: { ...state.shares, [name]: on ? last : 0 } };
}

// "Share everything open". names has the sources that the page can offer now.
export function shareAll(state: SourceState, names: readonly SourceName[] = SOURCE_NAMES): SourceState {
  return names.reduce((now, name) => setSource(now, name, true), state);
}

// The choices for what is open now. Another scheme or another case sets each choice back to the start. Another
// submission turns off the submission only. A scheme that was on keeps its number, so its earlier results stay.
export function forSubjects(state: SourceState, subjects: Subjects): SourceState {
  const before = state.subjects;
  const newSubmission = before.submissionId !== subjects.submissionId;
  if (before.schemeId !== subjects.schemeId || before.caseId !== subjects.caseId) {
    const last = state.shares.scheme === 0 ? state.last + 1 : state.last;
    return { subjects, last, shares: { scheme: state.shares.scheme || last, case: 0, submission: 0 } };
  }
  return newSubmission ? { ...state, subjects, shares: { ...state.shares, submission: 0 } } : state;
}

// Where a tool result of the history came from. canHide is false when code cannot hide all of its personal data.
export type Stamp = Readonly<{ source: SourceName; share: number; canHide: boolean }>;

const REMOVED = {
  source: "Assist removed this result, because its source is off now, or another one is open. Do not use an earlier text about it as a fact.",
  hide: "Assist removed this result, because it cannot hide all the personal data in it. Do not use an earlier text about it as a fact.",
} as const;

// The history with only the results that the person shares now. The arguments of the call of a removed result go too,
// because they can hold a value of the source. The texts of the person and the replies of the model stay.
// A changed message is a new object, because hide-request.ts keeps the hidden form of each message.
export function keepShared(history: ChatTurnMessage[], stamps: Readonly<Pick<WeakMap<ChatTurnMessage, Stamp>, "get">>, shares: Shares, hide: boolean): ChatTurnMessage[] {
  let kept = history;
  history.forEach((message, index) => {
    const stamp = message.role === "tool" ? stamps.get(message) : undefined;
    if (message.role !== "tool" || !stamp) return;
    const isShared = stamp.share === shares[stamp.source];
    if (isShared && (stamp.canHide || !hide)) return;
    if (kept === history) kept = [...history];
    kept[index] = { ...message, content: isShared ? REMOVED.hide : REMOVED.source };
    // An id can come again in a later reply, so the call is in the nearest reply before the result.
    let at = index - 1;
    while (at >= 0 && history[at].role !== "assistant") at -= 1;
    const asked = kept[at];
    if (asked?.role !== "assistant" || !asked.calls) return;
    kept[at] = { ...asked, calls: asked.calls.map((call) => (call.id === message.callId ? { ...call, arguments: "{}" } : call)) };
  });
  return kept;
}
