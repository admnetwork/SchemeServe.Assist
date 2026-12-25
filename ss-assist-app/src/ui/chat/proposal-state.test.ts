import { expect, it } from "vitest";
import type { Operation, StepState } from "../../domain/proposal";
import { stateAfterRun } from "./proposal-state";

// What the chat hears of a proposal after its Confirm (slice 13 Task 22).
const after = (...steps: [Operation, StepState][]) => stateAfterRun(steps.map(([operation]) => ({ operation })), steps.map(([, state]) => ({ state })));

it.each<[ReturnType<typeof after>, [Operation, StepState][]]>([
  ["saved", [["case.set-status", "done"]]],
  // SchemeServe accepted the write, and the record then had another status. So it is no failed save.
  ["held", [["case.set-status", "held"]]],
  ["not-saved", [["case.set-status", "failed"]]],
  ["not-saved", [["case.set-status", "outcome unknown"]]],
  ["saved", [["question-set.save", "done"], ["question-set.publish", "failed"]]],
  ["not-saved", [["question-set.save", "failed"], ["question-set.publish", "not run"]]],
  ["not-saved", [["case.set-status", "held"], ["rules.update", "failed"]]],
])("gives %s for %j", (state, steps) => expect(after(...steps)).toBe(state));
