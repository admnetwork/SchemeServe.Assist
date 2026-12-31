import { expect, it } from "vitest";
import { ruleList, ruleListAtStart } from "./rule-list";

it("names one, two, and three rules, each one time", () => {
  expect([[1], [1, 2], [1, 2, 3], [1, 1]].map(ruleList)).toEqual(["rule 1", "rules 1 and 2", "rules 1, 2, and 3", "rule 1"]);
  expect(ruleListAtStart([1, 2])).toBe("Rules 1 and 2");
});
