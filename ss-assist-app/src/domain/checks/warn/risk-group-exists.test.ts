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

  it("passes when each question, discount, and charge names a risk group of the set", () => {
    expect(riskGroupExists.run(input(validSet()))).toEqual(PASSED);
  });

  it("passes when the name equals the report name of a risk group", () => {
    expect(riskGroupExists.run(input(setWithRiskGroup("Contents cover")))).toEqual(PASSED);
  });

  it("skips a null or empty risk group, because Core treats it as no group", () => {
    expect(riskGroupExists.run(input(setWithRiskGroup(null)))).toEqual(PASSED);
    expect(riskGroupExists.run(input(setWithRiskGroup("")))).toEqual(PASSED);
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

  it("fails for a risk group of white space only, because Core skips only null and empty", () => {
    expect(riskGroupExists.run(input(setWithRiskGroup(" "))).state).toBe("failed");
  });

  it("fails for a discount and a charge that name a missing risk group, and gives their paths", () => {
    const set = validSet();
    const stock = set.questionPages[0].questions[2];
    stock.modifiers = [{ ...stock.modifiers[0], riskGroup: "Buildings" }];
    stock.charges = [{ ...stock.charges[0], riskGroup: "Stock" }];
    expect(riskGroupExists.run(input(set))).toEqual({
      state: "failed",
      findings: [
        {
          target: "questionPages[0].questions[2].modifiers[0].riskGroup",
          message:
            'Discount 1 of the question at page 1, question 3 names the risk group "Buildings". No risk group has that name or report name. Core saves and publishes it without an error.',
        },
        {
          target: "questionPages[0].questions[2].charges[0].riskGroup",
          message:
            'Charge 1 of the question at page 1, question 3 names the risk group "Stock". No risk group has that name or report name. Core saves and publishes it without an error.',
        },
      ],
    });
  });

  it("gives the path as the target when the question has no form name", () => {
    const set = setWithPages([{ ...question(null), riskGroup: "Buildings" }]);
    expect(riskGroupExists.run(input(set)).findings.map((finding) => finding.target)).toEqual(["questionPages[0].questions[0].riskGroup"]);
  });

  it("guards a missing discount or charge list", () => {
    const set = validSet();
    const raw: unknown = { ...question("Extra"), modifiers: null, charges: undefined };
    set.questionPages[0].questions.push(raw as QuestionSet["questionPages"][number]["questions"][number]);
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
