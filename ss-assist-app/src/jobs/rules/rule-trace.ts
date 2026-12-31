import type { RuleOutcome, TraceEntry } from "../../domain/rule-test/run";

// The trace of the rule test: the filter by outcome, and the later rules that read a value.

export type OutcomeKind = RuleOutcome["kind"];
export type TraceFilter = "all" | OutcomeKind | "included";

// For each rule, the later rules of the trace that read a value that it set or changed.
export function laterReaders(trace: readonly TraceEntry[]): Map<number, number[]> {
  const readers = new Map<number, number[]>();
  for (const entry of trace) {
    const sources = new Set([
      ...entry.usedSetAnswers.flatMap((item) => item.setBy),
      ...entry.usedEndorsementChanges.flatMap((item) => item.changedBy),
    ]);
    for (const ruleId of sources) {
      const list = readers.get(ruleId) ?? [];
      if (!list.includes(entry.rule.ruleId)) list.push(entry.rule.ruleId);
      readers.set(ruleId, list);
    }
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
