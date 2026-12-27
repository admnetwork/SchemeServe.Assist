import type { FetchLike } from "../../client/auth";
import { parseSentences, sentItem, type ModelSentence, type SummaryUnit } from "../../domain/scheme-doc/summary";
import { callUnits, failureOf, sendAct, UNIT_RETRY_KINDS, type RetryWaits, type UnitFailureKind } from "../ingest/mapping-run";

// The calls that write the summary of a scheme (slice 13 Task 33): one call for each unit, and at most one more after a failed
// call. A body holds the texts and the ids of one unit only. Nothing here logs or stores a text.

// stopped: the run ended before the unit had an answer.
export type UnitProgress = Readonly<{ unit: SummaryUnit; state: "waiting" | "answered" | "failed" | "stopped"; sentences: readonly ModelSentence[] | null; failure: UnitFailureKind | null }>;

export const waitingUnit = (unit: SummaryUnit): UnitProgress => ({ unit, state: "waiting", sentences: null, failure: null });

// The units of a run that stopped: each unit with no result is stopped.
export const stoppedUnits = (units: readonly UnitProgress[]): UnitProgress[] => units.map((one) => (one.state === "waiting" ? { ...one, state: "stopped" } : one));

// Send each unit that has no answer. A unit with an answer keeps it.
export async function runSummaryUnits(input: {
  send: FetchLike;
  signal: AbortSignal;
  current: () => boolean;
  units: readonly UnitProgress[];
  onProgress: (units: readonly UnitProgress[]) => void;
  onSessionEnded?: () => void;
  retryWaits?: RetryWaits;
}): Promise<UnitProgress[]> {
  const { send, signal, current } = input;
  const units = input.units.map((one) => (one.state === "answered" ? one : waitingUnit(one.unit)));
  const open = units.flatMap(({ state }, index) => (state === "answered" ? [] : [index]));
  input.onProgress([...units]);
  await callUnits<number, Pick<UnitProgress, "sentences" | "failure">>({
    units: open,
    signal,
    current,
    retryWaits: input.retryWaits,
    call: async (index) => {
      const reply = await sendAct(send, { task: "scheme-summary", items: units[index]!.unit.items.map(sentItem) }, signal);
      const sentences = reply?.status === 200 ? parseSentences({ sentences: (reply.body as { sentences?: unknown } | null | undefined)?.sentences }) : null;
      return { sentences, failure: sentences === null ? failureOf(reply, 0).kind : null };
    },
    again: ({ failure }) => (failure !== null && UNIT_RETRY_KINDS.has(failure) ? "wait" : null),
    onDone: (place, { sentences, failure }) => {
      if (failure === "session-ended" && current()) input.onSessionEnded?.();
      const index = open[place]!;
      // A call that Stop ended has no failure of its own.
      const isStopped = sentences === null && signal.aborted;
      units[index] = { unit: units[index]!.unit, sentences, failure: isStopped ? null : failure, state: sentences !== null ? "answered" : isStopped ? "stopped" : "failed" };
      if (current()) input.onProgress([...units]);
    },
  });
  return signal.aborted ? stoppedUnits(units) : units;
}
