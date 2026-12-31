import type { FetchLike } from "../../client/auth";
import { parsePersonalItems, type DocumentPart, type ModelItem } from "../../domain/privacy/find";
import { callUnits, failureOf, sendAct, UNIT_RETRY_KINDS, type RetryWaits, type UnitFailureKind } from "../../jobs/submission/mapping-run";

// The calls that list the personal data of a document (slice 13 Task 42): one call for each part, and at most one more after a
// failed call. A body holds the original text of the part only. Nothing here logs or stores a value.

// A part is checked only in the state "answered". stopped: the run ended before the part had an answer.
export type PartState = "waiting" | "working" | "again" | "answered" | "failed" | "stopped";
export type PartProgress = DocumentPart & { state: PartState; items: ModelItem[] | null; failure: UnitFailureKind | null };

type Result = Pick<PartProgress, "items" | "failure">;

export const waitingPart = (part: DocumentPart): PartProgress => ({ ...part, state: "waiting", items: null, failure: null });
const isDone = ({ state }: PartProgress) => state === "answered" || state === "failed";

// The parts of a run that stopped: each part with no result is stopped.
export const stoppedParts = (parts: readonly PartProgress[]): PartProgress[] => parts.map((part) => (isDone(part) ? part : { ...part, state: "stopped" }));

// Send each part that has no answer. A part with an answer keeps it.
export async function runParts(input: {
  send: FetchLike;
  signal: AbortSignal;
  current: () => boolean;
  text: string;
  parts: readonly PartProgress[];
  onProgress: (parts: readonly PartProgress[]) => void;
  onSessionEnded?: () => void;
  retryWaits?: RetryWaits;
}): Promise<PartProgress[]> {
  const { send, signal, current, text } = input;
  const parts = input.parts.map((part) => (part.state === "answered" ? part : waitingPart(part)));
  const open = parts.flatMap(({ state }, index) => (state === "answered" ? [] : [index]));
  const show = (index: number, change: Partial<PartProgress>) => {
    parts[index] = { ...parts[index]!, ...change };
    if (current()) input.onProgress([...parts]);
  };

  input.onProgress([...parts]);
  await callUnits<number, Result>({
    units: open,
    signal,
    current,
    retryWaits: input.retryWaits,
    call: async (index, _place, first) => {
      if (first === null) show(index, { state: "working" });
      const { start, end } = parts[index]!;
      const reply = await sendAct(send, { task: "find-personal", text: text.slice(start, end) }, signal);
      const items = reply?.status === 200 ? parsePersonalItems({ items: (reply.body as { items?: unknown } | null | undefined)?.items }) : null;
      return { items, failure: items === null ? failureOf(reply, 0).kind : null };
    },
    again: ({ failure }) => (failure !== null && UNIT_RETRY_KINDS.has(failure) ? "wait" : null),
    onAgain: (place) => show(open[place]!, { state: "again" }),
    onDone: (place, result) => {
      if (result.failure === "session-ended" && current()) input.onSessionEnded?.();
      // A call that Stop ended has no failure of its own.
      const isStopped = result.items === null && signal.aborted;
      show(open[place]!, { items: result.items, failure: isStopped ? null : result.failure, state: result.items !== null ? "answered" : isStopped ? "stopped" : "failed" });
    },
  });
  return signal.aborted ? stoppedParts(parts) : parts;
}
