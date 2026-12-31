import type { FetchLike } from "../../client/auth";
import { parseSummary, sentItem, type ModelSummary, type SummaryUnit } from "../../domain/scheme-doc/summary";
import { callUnits, failureOf, sendAct, UNIT_RETRY_KINDS, type RetryWaits, type UnitFailureKind } from "../../jobs/submission/mapping-run";

// The calls that write the summary of a scheme (slice 13 Task 33): one call for each unit, and at most one more after a failed
// call. A body holds the texts and the ids of one unit only. Nothing here logs or stores a text.

// stopped: the run ended before the unit had an answer. A unit that goes again keeps its old groups, and
// its old sentences until new ones come. failure is that of the last call.
export type UnitProgress = Readonly<{ unit: SummaryUnit; state: "waiting" | "answered" | "failed" | "stopped"; answer: ModelSummary | null; failure: UnitFailureKind | null }>;

export const waitingUnit = (unit: SummaryUnit): UnitProgress => ({ unit, state: "waiting", answer: null, failure: null });

// The units of a run that stopped: each unit that still waits is stopped, or has its old answer.
export const stoppedUnits = (units: readonly UnitProgress[]): UnitProgress[] => units.map((one) => (one.state === "waiting" ? { ...one, state: one.answer === null ? "stopped" : "answered" } : one));

// Send each unit that is not answered.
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
  const units = input.units.map((one): UnitProgress => (one.state === "answered" ? one : { ...one, state: "waiting", failure: null }));
  const open = units.flatMap(({ state }, index) => (state === "answered" ? [] : [index]));
  input.onProgress([...units]);
  await callUnits<number, Pick<UnitProgress, "answer" | "failure">>({
    units: open,
    signal,
    current,
    retryWaits: input.retryWaits,
    call: async (index) => {
      const reply = await sendAct(send, { task: "scheme-summary", items: units[index]!.unit.items.map(sentItem) }, signal);
      const answer = reply?.status === 200 ? parseSummary((reply.body as { summary?: unknown } | null | undefined)?.summary) : null;
      return { answer, failure: answer === null ? failureOf(reply, 0).kind : null };
    },
    again: ({ failure }) => (failure !== null && UNIT_RETRY_KINDS.has(failure) ? "wait" : null),
    onDone: (place, { answer: given, failure }) => {
      if (failure === "session-ended" && current()) input.onSessionEnded?.();
      const { unit, answer: old } = units[open[place]!]!;
      // A call that Stop ended has no failure of its own.
      const isStopped = given === null && signal.aborted;
      // A unit with an old answer goes again only for its sentences.
      const answer = given === null || old === null ? (given ?? old) : { sentences: given.sentences, groups: old.groups };
      units[open[place]!] = { unit, answer, failure: isStopped ? null : failure, state: answer !== null ? "answered" : isStopped ? "stopped" : "failed" };
      if (current()) input.onProgress([...units]);
    },
  });
  return signal.aborted ? stoppedUnits(units) : units;
}
