import { describe, expect, it } from "vitest";
import { runChecks } from "../checks/run-checks";
import { buildNameIndex } from "../question-set/names";
import { newSchemeSet } from "./new-scheme-set";

// The question set that Core gives a new scheme (slice 11 Task 22). It is the base of a specification build with no
// reference scheme.
describe("newSchemeSet", () => {
  it("has the pages of Core's default set, in order, and the risk group Main", () => {
    const set = newSchemeSet();
    expect(set.questionPages.map(({ questionPageId, pageTitle }) => [questionPageId, pageTitle])).toEqual([
      ["Page1", "Client Details"],
      ["Page2", "General Questions"],
      ["PageCalculation", "Cover Details"],
      ["Page3", "Additional Notes"],
      ["PageUnderwriting", "Endorsements"],
    ]);
    expect(set.riskGroups.map(({ name }) => name)).toEqual(["Main"]);
    expect(set.pageTriggers).toEqual([]);
  });

  it("passes each fail check", () => {
    const set = newSchemeSet();
    const results = runChecks({ set, nameIndex: buildNameIndex(set), version: "saved", savedNames: new Set(), riskGroupsRead: true });
    expect(results.filter(({ level, state }) => level === "fail" && state !== "passed")).toEqual([]);
  });
});
