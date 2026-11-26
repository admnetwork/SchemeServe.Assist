import { describe, expect, it } from "vitest";
import { question, setWithPages, validSet } from "../../../../test/question-set-builder";
import { buildNameIndex } from "../../question-set/names";
import type { QuestionSet } from "../../question-set/types";
import type { CheckInput } from "../types";
import { riskGroupExists } from "./risk-group-exists";

function input(set: QuestionSet, riskGroupsRead = true): CheckInput {
  return { set, nameIndex: buildNameIndex(set), version: "saved", savedNames: new Set<string>(), riskGroupsRead };
}

const PASSED = { state: "passed", findings: [] };

// The valid set with one more question on page 1 that names the given risk group.
function setWithRiskGroup(riskGroup: string | null): QuestionSet {
  const set = validSet();
  set.questionPages[0].questions.push({ ...question("Extra"), riskGroup });
  return set;
}

describe("risk-group-exists", () => {
  it("cites Core's publish lookup", () => {
    expect(riskGroupExists.id).toBe("risk-group-exists");
    expect(riskGroupExists.level).toBe("warn");
    expect(riskGroupExists.source).toBe("SchemeServe.QuestionSetsApi/DAL/QuestionSetsData.cs:557-576");
  });

  it("passes when each page question names a risk group of the set", () => {
    expect(riskGroupExists.run(input(validSet()))).toEqual(PASSED);
  });

  it("passes when the name equals the report name of a risk group", () => {
    expect(riskGroupExists.run(input(setWithRiskGroup("Contents cover")))).toEqual(PASSED);
  });

  it("skips a blank risk group, because a rule or a rating file formula fills it", () => {
    for (const riskGroup of [null, "", " ", "   ", "\t", "\u00a0"]) {
      expect(riskGroupExists.run(input(setWithRiskGroup(riskGroup)))).toEqual(PASSED);
    }
    const set = validSet();
    set.questionPages[0].questions.push({ ...question("Extra"), riskGroup: undefined });
    expect(riskGroupExists.run(input(set))).toEqual(PASSED);
  });

  it("fails for a question that names a missing risk group, and names the question", () => {
    expect(riskGroupExists.run(input(setWithRiskGroup("Buildings")))).toEqual({
      state: "failed",
      findings: [
        {
          target: "Extra",
          message:
            'The question at page 1, question 5 names the risk group "Buildings". No risk group has that name or report name, so at the next publish Core files the question under risk group 0, without an error.',
        },
      ],
    });
  });

  it("fails when the case differs, because Core's match is case-sensitive", () => {
    expect(riskGroupExists.run(input(setWithRiskGroup("main"))).state).toBe("failed");
    expect(riskGroupExists.run(input(setWithRiskGroup("contents cover"))).state).toBe("failed");
  });

  it("fails for a name with text around white space that matches no group", () => {
    expect(riskGroupExists.run(input(setWithRiskGroup(" Buildings "))).state).toBe("failed");
  });

  it("does not check a discount or a charge, because Core resolves their risk group at quote time", () => {
    const set = validSet();
    const stock = set.questionPages[0].questions[2];
    stock.modifiers = [{ ...stock.modifiers[0], riskGroup: "Buildings" }];
    stock.charges = [{ ...stock.charges[0], riskGroup: "Stock" }];
    expect(riskGroupExists.run(input(set))).toEqual(PASSED);
  });

  it("gives no finding for a question with no form name, because required-fields reports it", () => {
    const set = setWithPages([{ ...question(null), riskGroup: "Buildings" }, { ...question(" "), riskGroup: "Buildings" }]);
    expect(riskGroupExists.run(input(set))).toEqual(PASSED);
  });

  it("is not evaluated when the risk groups were not read", () => {
    expect(riskGroupExists.run(input({ ...setWithRiskGroup("Buildings"), riskGroups: [] }, false))).toEqual({
      state: "not evaluated",
      findings: [],
      reason: "The risk groups were not read.",
    });
  });
});
