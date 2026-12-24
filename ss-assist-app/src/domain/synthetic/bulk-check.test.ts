import { describe, expect, it } from "vitest";
import { madeSet } from "../../../test/bulk-check";
import { smallSet } from "../../../test/outcome-scheme";
import type { InvalidQuestion } from "../quote/dry-run";
import type { Verdict } from "./answers";
import { compareVerdicts, coreReasons, failureGroups, notCheckedGroups, rateText, type SetCheck } from "./bulk-check";

// All names, values, and messages are made up.

const valid = (number: number, verdict?: Verdict, over = {}): SetCheck => ({ set: madeSet(number, verdict, over), kind: "checked", result: { status: "Valid" } });
const invalid = (number: number, questions: InvalidQuestion[], verdict?: Verdict, pages: string[] = []): SetCheck => ({ set: madeSet(number, verdict), kind: "checked", result: { status: "Invalid", questions, pages } });
const open = (number: number, reason = "No answer in time."): SetCheck => ({ set: madeSet(number), kind: "not-checked", reason });
const required = (name: string): InvalidQuestion => ({ name, message: `This question is required for ${name}` });
const names = { set: smallSet(), texts: new Map([["ClaimCount", "How many claims?"]]) };

describe("the pass rate", () => {
  it("counts only the sets that SchemeServe checked", () => {
    const checks = [...Array.from({ length: 12 }, (_, i) => valid(i + 1)), ...Array.from({ length: 6 }, (_, i) => invalid(i + 13, [required("ClaimCount")])), open(19), open(20)];
    expect(rateText(checks)).toBe("12 of 18 valid, 2 not checked");
    expect(rateText([valid(1)])).toBe("1 of 1 valid");
    expect(rateText([open(1)])).toBe("No set checked, 1 not checked");
  });
});

describe("the failures by question", () => {
  it("groups the same question and reason, with the numbers of the sets", () => {
    const groups = failureGroups([invalid(1, [required("ClaimCount")]), valid(2), invalid(3, [required("claimcount"), { name: "BuildingSum", message: "Too high for BuildingSum" }]), open(4)], names);
    expect(groups).toEqual([
      { name: "ClaimCount", text: "How many claims?", isKnown: true, reason: "This question is required", sets: [1, 3] },
      { name: "BuildingSum", text: null, isKnown: true, reason: "Too high", sets: [3] },
    ]);
  });

  it("puts the rows of a table in one group, and counts a set one time", () => {
    const groups = failureGroups([invalid(1, [required("Stock_Kind_Row#1"), required("Stock_Kind_Row#2")]), invalid(2, [required("Stock_Kind_Row#1")])], names);
    expect(groups).toEqual([{ name: "Stock_Kind", text: null, isKnown: true, reason: "This question is required", sets: [1, 2] }]);
  });

  it("does not split a group because Core puts the time of the check in its message", () => {
    const late = (time: string) => [{ name: "Start_Date", message: `Must be before 24/12/2026 ${time} for Start_Date` }];
    const groups = failureGroups([invalid(1, late("10:11:12")), invalid(2, late("10:11:15"))], names);
    expect(groups).toMatchObject([{ reason: "Must be before 24/12/2026", sets: [1, 2] }]);
  });

  it("shows an answer that no question matches, and one that names no question", () => {
    const groups = failureGroups([invalid(1, [{ name: "Gone_Question", message: "" }]), invalid(2, [], "valid", ["Page7"])], names);
    expect(groups).toEqual([
      { name: "Gone_Question", text: null, isKnown: false, reason: "SchemeServe gave no reason.", sets: [1] },
      { name: null, text: null, isKnown: false, reason: "SchemeServe named no question. Pages: Page7.", sets: [2] },
    ]);
  });

  it("gives the reasons of one set", () => {
    expect(coreReasons(invalid(3, [required("ClaimCount")]), names)).toEqual([{ name: "ClaimCount", text: "This question is required" }]);
    expect(coreReasons(valid(1), names)).toEqual([]);
  });
});

describe("the comparison with the verdict of Assist", () => {
  it("finds each set where the two disagree, and keeps unknown apart", () => {
    const checks = [valid(1), invalid(2, [required("ClaimCount")]), valid(3, "invalid"), invalid(4, [], "invalid"), valid(5, "unknown"), open(6)];
    const { disagree, open: noVerdict, agreed } = compareVerdicts(checks);
    expect(disagree.map(({ set }) => set.number)).toEqual([2, 3]);
    expect(noVerdict.map(({ set }) => set.number)).toEqual([5]);
    expect(agreed).toBe(2);
  });

  it("does not call it a disagreement when only a kept answer did not go in", () => {
    const check = valid(1, "invalid", { failures: [], fixedIssues: [{ name: "ClaimCount", problem: "not-in-play", detail: null }] });
    expect(compareVerdicts([check])).toMatchObject({ disagree: [], open: [check], agreed: 0 });
  });
});

it("groups the sets that were not checked by reason", () => {
  expect(notCheckedGroups([open(1, "A"), valid(2), open(3, "B"), open(4, "A")])).toEqual([
    { reason: "A", sets: [1, 4] },
    { reason: "B", sets: [3] },
  ]);
});
