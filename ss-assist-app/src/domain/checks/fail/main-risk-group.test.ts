import { describe, expect, it } from "vitest";
import validRaw from "../../../../test/fixtures/question-sets/valid.json?raw";
import { buildNameIndex } from "../../question-set/names";
import { parseQuestionSet } from "../../question-set/parse";
import type { QuestionSet } from "../../question-set/types";
import type { CheckInput } from "../types";
import { mainRiskGroup } from "./main-risk-group";

function validSet(): QuestionSet {
  const parsed = parseQuestionSet(JSON.parse(validRaw));
  if (!parsed.ok) throw new Error("The fixture does not parse.");
  return parsed.set;
}

function input(set: QuestionSet, riskGroupsRead = true): CheckInput {
  return { set, nameIndex: buildNameIndex(set), version: "saved", savedNames: new Set<string>(), riskGroupsRead };
}

describe("main-risk-group", () => {
  it("cites Core's save check", () => {
    expect(mainRiskGroup.id).toBe("main-risk-group");
    expect(mainRiskGroup.level).toBe("fail");
    expect(mainRiskGroup.source).toBe("SchemeServe.QuestionSetsApi/BLL/QuestionSetsService.cs:346-350");
  });

  it("passes when a risk group has the name Main", () => {
    expect(mainRiskGroup.run(input(validSet()))).toEqual({ state: "passed", findings: [] });
  });

  it("fails when no risk group has the name Main", () => {
    const set = validSet();
    set.riskGroups = set.riskGroups.map((group) => ({ ...group, name: group.name === "Main" ? "main" : group.name }));
    expect(mainRiskGroup.run(input(set))).toEqual({
      state: "failed",
      findings: [{ target: "riskGroups", message: 'No risk group has the name "Main". The next save of the scheme fails.' }],
    });
  });

  it("is not evaluated when the risk groups were not read", () => {
    const set = { ...validSet(), riskGroups: [] };
    expect(mainRiskGroup.run(input(set, false))).toEqual({
      state: "not evaluated",
      findings: [],
      reason: "Assist received no risk groups for this scheme. SchemeServe sends them only to a user of the account that owns the scheme.",
    });
  });
});
