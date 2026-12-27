import { expect, it } from "vitest";
import { newSchemeSet } from "../../src/domain/build/new-scheme-set";
import { rows, sectionsOf } from "../../test/spec-kennel";
import { planOf, type TimedLine } from "./build";

// The needs that code adds from the conditions (slice 11 Task 39), on the lines of a run. Synthetic values only.

const input = { sections: sectionsOf(rows("K1 | Does the kennel board dogs? | Yes/No | Yes | "), rows("K2 | Number of walks | Number | Conditional | If K1 is Yes")), base: newSchemeSet(), expected: {} };
const line = (caseId: string, startMs?: number, endMs?: number, value: unknown = {}) => ({ caseId, value, ...(startMs === undefined ? {} : { runAt: 1000, startMs, endMs }) }) as unknown as TimedLine;
const PLAN = line("plan", 0, 5, { pages: [{ title: "Dogs", sections: [{ id: "section-1", needs: [] }, { id: "section-2", needs: [] }] }], notUsed: [] });
const needs = (...lines: TimedLine[]) => {
  const read = planOf([PLAN, ...lines], input);
  return read.ok ? read.plan.needs!["section-2"] : read.error;
};

it("adds the need before the calls of the sections, and keeps it when the call waited", () => {
  expect(needs()).toEqual(["section-1"]);
  expect(needs(line("page-1~section-1", 10, 40))).toEqual(["section-1"]);
  expect(needs(line("page-1~section-2", 40, 60), line("page-1~section-1", 10, 40))).toEqual(["section-1"]);
});

// The build of a saved run must have the names and the conditions that its calls could see.
it("does not add the need to a run whose call did not wait for the other section", () => {
  expect(needs(line("page-1~section-1", 10, 40), line("page-1~section-2", 11, 60))).toEqual([]);
  expect(needs(line("page-1~section-2", 11, 60))).toEqual([]);
  expect(needs(line("page-1~section-1"), line("page-1~section-2"))).toEqual([]);
});
