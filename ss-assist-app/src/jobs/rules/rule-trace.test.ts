import { describe, expect, it } from "vitest";
import type { RuleOutcome, TraceEntry } from "../../domain/rule-test/run";
import { laterReaders } from "./rule-trace";

// Synthetic entries. Each one holds only what the later readers need.
const entry = (ruleId: number, fields: Partial<TraceEntry> = {}, kind: RuleOutcome["kind"] = "fired"): TraceEntry =>
  ({ rule: { ruleId }, outcome: { kind }, setAnswers: [], setUnknown: [], answersRead: [], usedSetAnswers: [], usedEndorsementChanges: [], madeUnknown: { answers: [], endorsements: [] }, ...fields }) as unknown as TraceEntry;
const sets = (ruleId: number, after: string) => entry(ruleId, { setAnswers: [{ questionName: "Q", before: null, after }] });
const reads = (ruleId: number) => entry(ruleId, { answersRead: ["Q"] });
const readersOf = (trace: TraceEntry[]) => (ruleId: number) => laterReaders(trace).get(ruleId)?.answers.get("Q") ?? [];

describe("laterReaders", () => {
  it("gives the readers to the last rule that set the answer", () => {
    const of = readersOf([sets(1, "A"), reads(2), sets(3, "B"), reads(4), reads(5)]);
    expect([of(1), of(3)]).toEqual([[2], [4, 5]]);
  });

  it("leaves out the readers after a rule that is not evaluated can change the answer", () => {
    const undecided = entry(2, { madeUnknown: { answers: ["Q"], endorsements: [] } }, "not evaluated");
    const of = readersOf([sets(1, "B"), undecided, reads(3), sets(4, "C"), reads(5)]);
    expect([of(1), of(2), of(4)]).toEqual([[], [], [5]]);
  });

  it("gives the readers to a rule that changed the answer to a value that Assist does not know", () => {
    const of = readersOf([sets(1, "B"), entry(2, { setUnknown: ["Q"] }), reads(3)]);
    expect([of(1), of(2)]).toEqual([[], [3]]);
  });

  it("does not make a rule the reader of its own change", () => {
    const of = readersOf([entry(1, { answersRead: ["Q"], setAnswers: [{ questionName: "Q", before: "A", after: "B" }] })]);
    expect(of(1)).toEqual([]);
  });
});
