import { describe, expect, it } from "vitest";
import { answerIs, DECLINE, REFER, schemeRule } from "../../../test/outcome-scheme";
import { makeScenario } from "../../../test/synthetic";
import { blockerGroups, nextStep, reasonTitle } from "./blocker-groups";
import type { Blocker } from "./outcome";

// All rules, names, and values are made up.

const TEXTS = new Map([["ListedYN", "Listed building?"]]);
const LISTED = schemeRule(1, [answerIs("ListedYN", "Yes")], [DECLINE]);
const SUMS = schemeRule(2, [answerIs("SumOne", "5", "Less_Than"), answerIs("SumTwo", "5", "Greater_Than")], [REFER]);
const OTHER = schemeRule(3, [answerIs("SumOne", "9", "Greater_Than"), { type: "Site Url", test: "made-up" }], [REFER]);
const RULES = [LISTED, SUMS, OTHER];

const orderOf = (operator: string) => `The operator ${operator} cannot order a text that is not a number with a text that reads as a number.`;
const open = (rule: typeof LISTED, index: number, reason: string): Blocker => ({ kind: "condition", ruleId: rule.ruleId, conditionId: rule.conditions[index]!.conditionId, state: "not evaluated", reason });
const OPEN = [open(SUMS, 0, orderOf("<")), open(SUMS, 1, orderOf(">")), open(OTHER, 0, orderOf(">")), open(OTHER, 1, "Assist does not evaluate the condition type Site Url.")];

const stepOf = (blockers: Blocker[], over: { fixed?: Record<string, string>; steered?: string[] } = {}) => nextStep({ blockers, scenario: makeScenario({ fixed: over.fixed ?? {} }), steered: over.steered ?? [] }, RULES, TEXTS);

describe("blockerGroups", () => {
  it("puts each rule in one group, the largest group first, with its words and its reason", () => {
    const groups = blockerGroups([{ kind: "fired", ruleId: 1 }, ...OPEN], RULES, TEXTS);
    expect(groups.map(({ title, rules }) => [title, rules.map(({ key }) => key)])).toEqual([
      ["The rule compares an answer that is not a number with a number", ["2", "3"]],
      ["The rule fires, and Assist found no answer that stops it", ["1"]],
    ]);
    expect(groups[1]!.rules[0]).toEqual({ key: "1", words: "Declines when the answer to “Listed building?” is Yes (rule 1)", reason: "Made-up reason", details: [] });
    expect(groups[0]!.rules.map(({ details }) => details.length)).toEqual([2, 2]);
  });

  it("keeps a reason that has no title of its own", () => {
    expect(reasonTitle("A made-up reason.")).toBe("A made-up reason");
  });
});

describe("nextStep", () => {
  it("names the answer of the person that makes a rule fire", () => {
    expect(stepOf([...OPEN, { kind: "fired", ruleId: 1 }], { fixed: { ListedYN: "Yes" } })).toBe("Change your answer to “Listed building?” in “Answers to keep”. It makes rule 1 fire.");
  });

  it("does not call an answer of the search the answer of the person", () => {
    expect(stepOf([{ kind: "fired", ruleId: 1 }], { fixed: { ListedYN: "Yes" }, steered: ["ListedYN"] })).toBe("Give “Listed building?” an answer in “Answers to keep” that does not match rule 1. Then make the sets again.");
  });

  it("asks the person to read the rules that Assist cannot evaluate, and counts each rule one time", () => {
    expect(stepOf(OPEN)).toBe("Read these 2 rules yourself. Assist cannot tell if they fire with these answers.");
    expect(stepOf(OPEN.slice(0, 2))).toBe("Read this rule yourself. Assist cannot tell if it fires with these answers.");
  });

  it("names the question of a condition that is false", () => {
    expect(stepOf([{ kind: "condition", ruleId: 1, conditionId: LISTED.conditions[0]!.conditionId, state: "false" }])).toBe("Give “Listed building?” the answer that rule 1 needs in “Answers to keep”. Then make the sets again.");
  });

  it("says nothing when nothing stopped the search", () => {
    expect(stepOf([])).toBeNull();
  });
});
