import type { FetchLike } from "../../client/auth";
import type { WrittenSection } from "../../domain/synthetic/document";
import { parseBlocks, type SectionBlock, type WritingStyle } from "../../domain/synthetic/presentation";
import { isProven, proveSection, type AnswerProof, type Extra } from "../../domain/synthetic/proof";
import type { SubmissionPlan, SubmissionSection } from "../../domain/synthetic/submission-items";
import { callUnits, failureOf, sendAct, UNIT_RETRY_KINDS, type RetryWaits, type UnitFailureKind } from "../../jobs/submission/mapping-run";

// The calls of a made-up presentation (slice 13 Task 38): one call for each section, and at most one more. The second call
// goes out after a failed call, or when the proof found a miss. Then the section has a failed mark.
// A body holds the answers and the words of their questions only. An answer that the person typed, and an answer that can
// hold a secret, are not in the sections (submission-items.ts).

// stopped: the run ended before the section had a result.
export type SectionState = "waiting" | "writing" | "again" | "held" | "failed" | "stopped";

export type SectionProgress = WrittenSection & {
  state: SectionState;
  // The answers that the text does not prove, and the texts that no answer gives.
  failed: AnswerProof[];
  extras: Extra[];
  // Why there is no text.
  failure: UnitFailureKind | null;
};

type Result = Pick<SectionProgress, "blocks" | "failed" | "extras" | "failure">;

const misses = ({ blocks, failed, extras }: Result) => (blocks === null ? Number.POSITIVE_INFINITY : failed.length + extras.length);
const isDone = (state: SectionState) => state === "held" || state === "failed";

export const waitingSection = ({ title, items }: SubmissionSection): SectionProgress => ({ title, items, blocks: null, state: "waiting", failed: [], extras: [], failure: null });

// The sections of a run that stopped: each section with no result is stopped.
export const stoppedSections = (sections: readonly SectionProgress[]): SectionProgress[] => sections.map((section) => (isDone(section.state) ? section : { ...section, state: "stopped" }));

export async function writePresentation(input: {
  send: FetchLike;
  signal: AbortSignal;
  current: () => boolean;
  plan: SubmissionPlan;
  style: WritingStyle;
  onProgress: (sections: readonly SectionProgress[]) => void;
  onSessionEnded?: () => void;
  retryWaits?: RetryWaits;
}): Promise<SectionProgress[]> {
  const { send, signal, current, plan, style } = input;
  const all = [...plan.sections.flatMap(({ items }) => items), ...plan.typed];
  const sections = plan.sections.map(waitingSection);
  const show = (index: number, change: Partial<SectionProgress>) => {
    sections[index] = { ...sections[index]!, ...change };
    if (current()) input.onProgress([...sections]);
  };

  const write = async ({ title, items }: SubmissionSection, first: Result | null): Promise<Result> => {
    const again = first?.blocks ? { failed: first.failed, extras: [...new Set(first.extras.map(({ text }) => text))] } : null;
    const body = { task: "write-submission", style, section: title, items: items.map(({ id, label, kind, values, row }) => ({ id, label, kind, values, row })), again };
    const reply = await sendAct(send, body, signal);
    const value = reply?.status === 200 ? (reply.body as { blocks?: unknown } | null | undefined)?.blocks : undefined;
    const blocks: SectionBlock[] | null = parseBlocks(value, items.map(({ id }) => id));
    if (blocks === null) return { blocks, failed: [], extras: [], failure: failureOf(reply, 0).kind };
    const proof = proveSection(blocks, items, all);
    return { blocks, failed: proof.answers.filter(({ state }) => state !== "held"), extras: proof.extras, failure: null };
  };

  input.onProgress([...sections]);
  await callUnits<SubmissionSection, Result>({
    units: plan.sections,
    signal,
    current,
    retryWaits: input.retryWaits,
    call: async (section, index, first) => {
      if (first === null) show(index, { state: "writing" });
      const result = await write(section, first);
      // The second text can be worse than the first one.
      return first !== null && misses(first) <= misses(result) && result.failure !== "session-ended" ? first : result;
    },
    again: (result) => {
      if (result.failure !== null) return UNIT_RETRY_KINDS.has(result.failure) ? "wait" : null;
      return misses(result) > 0 ? "now" : null;
    },
    onAgain: (index, first) => show(index, { ...first, state: "again" }),
    onDone: (index, result) => {
      if (result.failure === "session-ended" && current()) input.onSessionEnded?.();
      const isHeld = result.blocks !== null && isProven({ answers: result.failed, extras: result.extras });
      // A call that Stop ended has no failure of its own.
      show(index, { ...result, state: isHeld ? "held" : signal.aborted && result.blocks === null ? "stopped" : "failed" });
    },
  });
  return signal.aborted ? stoppedSections(sections) : sections;
}
