import { describe, expect, it } from "vitest";
import { validSet } from "../../../../test/question-set-builder";
import { buildNameIndex } from "../../question-set/names";
import type { QuestionSet } from "../../question-set/types";
import type { CheckInput } from "../types";
import { validatorTargetExists } from "./validator-target-exists";

// The check does not read the name index. A test of a missing list gives the index of the valid set, because
// buildNameIndex does not guard a missing list.
function input(set: QuestionSet, indexSet: QuestionSet = set): CheckInput {
  return { set, nameIndex: buildNameIndex(indexSet), version: "saved", savedNames: new Set<string>(), riskGroupsRead: true };
}

const PASSED = { state: "passed", findings: [] };

// The valid set with the validator on page 1 changed to test the given names, one rule for each name.
function setWithTests(...names: (string | null)[]): QuestionSet {
  const set = validSet();
  const page = set.questionPages[0];
  const rule = page.validators[0].rules[0];
  page.validators = [{ rules: names.map((testQuestionName) => ({ ...rule, testQuestionName })) }];
  return set;
}

function message(rule: number, name: string): string {
  return (
    `Rule ${rule} of validator 1 on the page "Shop details" (Page1) tests "${name}", but that page has no question or column with that form name. ` +
    "SchemeServe removes the validator when it next loads the scheme, and shows no error."
  );
}

describe("validator-target-exists", () => {
  it("cites Core's validator removal on read", () => {
    expect(validatorTargetExists.id).toBe("validator-target-exists");
    expect(validatorTargetExists.level).toBe("warn");
    expect(validatorTargetExists.source).toBe("SchemeServe.QuestionSetsApi/BLL/QuestionSetSerializerService.cs:278-279, :329-368");
  });

  it("passes when each rule tests a question or a bare column name of its page", () => {
    expect(validatorTargetExists.run(input(validSet()))).toEqual(PASSED);
    expect(validatorTargetExists.run(input(setWithTests("ShopName", "Description", "Value")))).toEqual(PASSED);
  });

  it("passes for a validator with no rules, because Core keeps it", () => {
    expect(validatorTargetExists.run(input(setWithTests()))).toEqual(PASSED);
  });

  it("fails for a rule that tests a missing name, and gives the path of the test question name", () => {
    expect(validatorTargetExists.run(input(setWithTests("ShopName", "NoSuchQuestion")))).toEqual({
      state: "failed",
      findings: [{ target: "questionPages[0].validators[0].rules[1].testQuestionName", message: message(2, "NoSuchQuestion") }],
    });
  });

  it("fails for a <question>_<column> name, because Core lists bare column names only", () => {
    expect(validatorTargetExists.run(input(setWithTests("StockItems_Value")))).toEqual({
      state: "failed",
      findings: [{ target: "questionPages[0].validators[0].rules[0].testQuestionName", message: message(1, "StockItems_Value") }],
    });
  });

  it("fails for a question on another page, because Core reads the names of the validator's page only", () => {
    expect(validatorTargetExists.run(input(setWithTests("BasicPremiumTotal"))).state).toBe("failed");
  });

  it("fails when the case differs, because Core's match is case-sensitive", () => {
    expect(validatorTargetExists.run(input(setWithTests("shopname"))).state).toBe("failed");
  });

  it("fails for a null or empty test question name, because Core lists no such name", () => {
    expect(validatorTargetExists.run(input(setWithTests(null))).findings).toEqual([
      { target: "questionPages[0].validators[0].rules[0].testQuestionName", message: message(1, "") },
    ]);
    expect(validatorTargetExists.run(input(setWithTests(""))).state).toBe("failed");
  });

  it("guards a missing question, column, validator, or rule list", () => {
    const set = validSet();
    const raw: unknown = { ...set.questionPages[1], questions: null, validators: null };
    set.questionPages[1] = raw as QuestionSet["questionPages"][number];
    const stock: unknown = { ...set.questionPages[0].questions[2], columns: undefined };
    set.questionPages[0].questions[2] = stock as QuestionSet["questionPages"][number]["questions"][number];
    const validator: unknown = { rules: null };
    set.questionPages[0].validators.push(validator as QuestionSet["questionPages"][number]["validators"][number]);
    expect(validatorTargetExists.run(input(set, validSet()))).toEqual(PASSED);
  });
});
