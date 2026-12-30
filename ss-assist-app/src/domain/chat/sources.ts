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
// byTool is true while a tool of the chat opens a scheme. A tool never turns a source on, so a scheme that is off stays off.
export function forSubjects(state: SourceState, subjects: Subjects, byTool = false): SourceState {
  const before = state.subjects;
  const newSubmission = before.submissionId !== subjects.submissionId;
  if (before.schemeId !== subjects.schemeId || before.caseId !== subjects.caseId) {
    if (state.shares.scheme !== 0 || byTool) return { ...state, subjects, shares: { ...state.shares, case: 0, submission: 0 } };
    const last = state.last + 1;
    return { subjects, last, shares: { scheme: last, case: 0, submission: 0 } };
  }
  return newSubmission ? { ...state, subjects, shares: { ...state.shares, submission: 0 } } : state;
}

// Where the data of a tool result came from: the share of each source that the tool needs. canHide is false when code cannot
// hide all of its personal data.
export type Stamp = Readonly<{ shares: Readonly<Partial<Record<SourceName, number>>>; canHide: boolean }>;

// Each source that a tool needs. Its first source comes first. A tool about Assist itself has none.
export const sourcesOf = ({ source, alsoNeeds = [] }: Readonly<{ source?: SourceName; alsoNeeds?: readonly SourceName[] }>): readonly SourceName[] => (source === undefined ? alsoNeeds : [source, ...alsoNeeds]);

// True when the person still shares each source of a result, with no change since the tool ran.
const stillShared = ({ shares }: Stamp, now: Shares): boolean => SOURCE_NAMES.every((name) => shares[name] === undefined || shares[name] === now[name]);

// What the model could see when it made the calls of a reply: the shares of the request, and if the request had labels. The
// arguments of a call can hold a value of each source of that time, whatever its tool is and whatever its result is.
// sawRows is true when a request of the conversation had a result that must go with "Hide personal data", such as the rows of a lookup.
export type CallStamp = Readonly<{ shares: Shares; hidden: boolean; sawRows?: boolean }>;

type Of<Value> = Readonly<Pick<WeakMap<ChatTurnMessage, Value>, "get">>;
export type Stamps = Readonly<{ results: Of<Stamp>; calls: Of<CallStamp> }>;

const REMOVED = {
  source: "Assist removed this result, because its source is off now, or another one is open. Do not use an earlier text about it as a fact.",
  hide: "Assist removed this result, because it cannot hide all the personal data in it. Do not use an earlier text about it as a fact.",
} as const;

// True when the model made the calls with the real data of a case or a submission, or after it saw the rows of a lookup. Code finds a personal value of a case by
// the parts of the case that it knows, so it cannot check the arguments of these calls.
const sawRealData = ({ shares, hidden, sawRows }: CallStamp): boolean => !hidden && (sawRows === true || shares.case !== 0 || shares.submission !== 0);

// True when the arguments can hold a value that must not go out now.
function mustGo(stamp: CallStamp, now: Shares, hide: boolean): boolean {
  const then = stamp.shares;
  return SOURCE_NAMES.some((name) => then[name] !== 0 && then[name] !== now[name]) || (hide && sawRealData(stamp));
}

// The history with only the results that the person shares now, and only the arguments of calls that can hold no value of a
// source that went off. The texts of the person and the replies of the model stay.
// A changed message is a new object, because hide-request.ts keeps the hidden form of each message.
export function keepShared(history: ChatTurnMessage[], stamps: Stamps, shares: Shares, hide: boolean, isTool: (name: string) => boolean = () => true): ChatTurnMessage[] {
  const kept = history.map((message): ChatTurnMessage => {
    if (message.role === "tool") {
      const stamp = stamps.results.get(message);
      if (!stamp) return message;
      if (!stillShared(stamp, shares)) return { ...message, content: REMOVED.source };
      return hide && !stamp.canHide ? { ...message, content: REMOVED.hide } : message;
    }
    const stamp = stamps.calls.get(message);
    if (message.role !== "assistant" || !message.calls || !stamp || !mustGo(stamp, shares, hide)) return message;
    // The model can make up a name of a tool that holds a value.
    return { ...message, calls: message.calls.map((call) => ({ ...call, name: isTool(call.name) ? call.name : "unknown_tool", arguments: "{}" })) };
  });
  return kept.some((message, index) => message !== history[index]) ? kept : history;
}
