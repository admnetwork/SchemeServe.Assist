import type { RuleOutcome, TraceEntry } from "../../domain/rule-test/run";

// The trace of the rule test: the filter by outcome, and the later rules that read a value.

export type OutcomeKind = RuleOutcome["kind"];
export type TraceFilter = "all" | OutcomeKind | "included";

export type LaterReads = {
  // The rules that read the value of an answer that this rule set, by the name of the answer.
  answers: ReadonlyMap<string, number[]>;
  // The rules that read an endorsement that this rule added or removed.
  endorsements: readonly number[];
};

// For each rule, the later rules of the trace that read a value that it set or changed. A rule reads the change of the last
// rule that set the answer. After a rule that Assist did not decide, the value can be another one, so no rule has the reader.
export function laterReaders(trace: readonly TraceEntry[]): Map<number, LaterReads> {
  const readers = new Map<number, { answers: Map<string, number[]>; endorsements: number[] }>();
  const of = (ruleId: number) => {
    const found = readers.get(ruleId) ?? { answers: new Map<string, number[]>(), endorsements: [] };
    readers.set(ruleId, found);
    return found;
  };
  // The rule whose value each answer has at this point of the run.
  const setBy = new Map<string, number>();
  for (const { rule, answersRead, setAnswers, setUnknown, madeUnknown, usedEndorsementChanges } of trace) {
    for (const name of answersRead) {
      const setter = setBy.get(name);
      if (setter === undefined) continue;
      const { answers } = of(setter);
      answers.set(name, [...(answers.get(name) ?? []), rule.ruleId]);
    }
    for (const ruleId of new Set(usedEndorsementChanges.flatMap((item) => item.changedBy))) of(ruleId).endorsements.push(rule.ruleId);
    for (const name of [...setAnswers.map(({ questionName }) => questionName), ...setUnknown]) setBy.set(name, rule.ruleId);
    for (const name of madeUnknown.answers) setBy.delete(name);
  }
  return readers;
}

export function outcomeCount(trace: readonly TraceEntry[], kind: OutcomeKind): number {
  return trace.filter((entry) => entry.outcome.kind === kind).length;
}

// The entries that the filter shows, in run order.
export function traceMatches(trace: readonly TraceEntry[], filter: TraceFilter): readonly TraceEntry[] {
  return filter === "all" ? trace : trace.filter((entry) => (filter === "included" ? entry.includedByYou : entry.outcome.kind === filter));
}
