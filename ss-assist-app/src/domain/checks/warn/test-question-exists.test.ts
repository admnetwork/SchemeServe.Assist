import { describe, expect, it } from "vitest";
import { question, validSet } from "../../../../test/question-set-builder";
import { buildNameIndex } from "../../question-set/names";
import type { QuestionSet } from "../../question-set/types";
import type { CheckInput, CheckOutcome } from "../types";
import { testQuestionExists } from "./test-question-exists";

// The name index comes from the set unless a test gives another set, because buildNameIndex does not guard a missing list.
function input(set: QuestionSet, indexSet: QuestionSet = set): CheckInput {
  return { set, nameIndex: buildNameIndex(indexSet), version: "saved", savedNames: new Set<string>(), riskGroupsRead: true };
}

const PASSED = { state: "passed", findings: [] };

const EFFECT =
  "SchemeServe does not add that name either. SchemeServe saves the rule and shows no error, and a new quote has no answer with that name.";

const PAGE = 'on the page "Shop details" (Page1)';

// The message for a rule that tests a missing name.
function missing(owner: string, name: string): string {
  return `${owner} tests "${name}", but no question or column in the scheme has that name. ${EFFECT}`;
}

// The valid set with the test question of the rule of its question trigger on page 1 changed.
function withTriggerTest(testQuestionName: string | null): QuestionSet {
  const set = validSet();
  const trigger = set.questionPages[0].questionTriggers[0];
  trigger.rules = [{ ...trigger.rules[0], testQuestionName }];
  return set;
}

// Run the check on the valid set with the test question of the question trigger rule changed.
function runTrigger(testQuestionName: string | null): CheckOutcome {
  return testQuestionExists.run(input(withTriggerTest(testQuestionName)));
}

describe("test-question-exists", () => {
  it("cites the save that writes the test question and the quote that reads it", () => {
    expect(testQuestionExists.id).toBe("test-question-exists");
    expect(testQuestionExists.level).toBe("warn");
    expect(testQuestionExists.source).toBe(
      "SchemeServe.QuestionSetsApi/BLL/QuestionSetSerializerService.cs:1270-1290, :1300-1310, :1425-1435; " +
        "SchemeServe.QuoteApi/BLL/RuleEvaluationService.cs:141; SchemeServe.QuoteApi/Models/Answers.cs:62, :70-81",
    );
  });

  it("passes on the valid set", () => {
    expect(testQuestionExists.run(input(validSet()))).toEqual(PASSED);
  });

  it("accepts a question name, a <question>_<column> name, and a bare column name", () => {
    expect(runTrigger("ShopName")).toEqual(PASSED);
    expect(runTrigger("StockItems_Value")).toEqual(PASSED);
    expect(runTrigger("Value")).toEqual(PASSED);
  });

  it("accepts a question on another page, because the quote reads the answers of every page", () => {
    expect(runTrigger("BasicPremiumTotal")).toEqual(PASSED);
  });

  it("accepts a composite name that Core generates", () => {
    const set = withTriggerTest("Home_Postcode");
    set.questionPages[0].questions.push(question("Home", "Address"));
    expect(testQuestionExists.run(input(set))).toEqual(PASSED);
  });

  it("accepts the row count name of a multi-row question, in any case", () => {
    expect(runTrigger("StockItems_RowCount")).toEqual(PASSED);
    expect(runTrigger("stockitems_rowcount")).toEqual(PASSED);
  });

  it("accepts the deleted row count name of a multi-row question, in any case", () => {
    expect(runTrigger("StockItems_DeletedRowCount")).toEqual(PASSED);
    expect(runTrigger("STOCKITEMS_DELETEDROWCOUNT")).toEqual(PASSED);
  });

  it("fails for a row count name of a question that is not multi-row", () => {
    expect(runTrigger("ShopName_RowCount").state).toBe("failed");
    expect(runTrigger("ShopName_DeletedRowCount").state).toBe("failed");
  });

  it("accepts a calculation page name that Core adds when the set has no calculation page", () => {
    const set = withTriggerTest("IPT");
    set.questionPages[1] = { ...set.questionPages[1], questionPageId: "PageTotals" };
    expect(testQuestionExists.run(input(set))).toEqual(PASSED);
  });

  it("fails for a calculation page name when the set has a calculation page without it, because Core then adds no page", () => {
    expect(runTrigger("IPT").state).toBe("failed");
  });

  it("accepts a name in another case, because the quote reads an answer with a case-insensitive match", () => {
    expect(runTrigger("shopname")).toEqual(PASSED);
    expect(runTrigger("STOCKITEMS_VALUE")).toEqual(PASSED);
  });

  it("gives no finding for a blank test question name, because required-fields reports it", () => {
    expect(runTrigger(null)).toEqual(PASSED);
    expect(runTrigger("")).toEqual(PASSED);
    expect(runTrigger(" ")).toEqual(PASSED);
  });

  it("fails for a question trigger rule that tests a missing name, and gives the path of the rule", () => {
    expect(runTrigger("NoSuchQuestion")).toEqual({
      state: "failed",
      findings: [
        {
          target: "questionPages[0].questionTriggers[0].rules[0].testQuestionName",
          message: missing(`Rule 1 of question trigger 1 ${PAGE}`, "NoSuchQuestion"),
        },
      ],
    });
  });

  it("fails for a validator rule that tests a missing name", () => {
    const set = validSet();
    const validator = set.questionPages[0].validators[0];
    validator.rules = [validator.rules[0], { ...validator.rules[0], testQuestionName: "NoSuchAnswer" }];
    expect(testQuestionExists.run(input(set))).toEqual({
      state: "failed",
      findings: [
        {
          target: "questionPages[0].validators[0].rules[1].testQuestionName",
          message: missing(`Rule 2 of validator 1 ${PAGE}`, "NoSuchAnswer"),
        },
      ],
    });
  });

  it("passes for a validator rule that tests a name on another page", () => {
    const set = validSet();
    const validator = set.questionPages[0].validators[0];
    validator.rules = [{ ...validator.rules[0], testQuestionName: "BasicPremiumTotal" }];
    expect(testQuestionExists.run(input(set))).toEqual(PASSED);
  });

  it("fails for a page trigger rule that tests a missing name", () => {
    const set = validSet();
    set.pageTriggers[0] = { ...set.pageTriggers[0], rules: [{ ...set.pageTriggers[0].rules[0], testQuestionName: "Gone" }] };
    expect(testQuestionExists.run(input(set))).toEqual({
      state: "failed",
      findings: [
        {
          target: "pageTriggers[0].rules[0].testQuestionName",
          message: missing("Rule 1 of page trigger 1", "Gone"),
        },
      ],
    });
  });

  it("passes for a page trigger rule that tests a question in the scheme", () => {
    const set = validSet();
    set.pageTriggers[0] = { ...set.pageTriggers[0], rules: [{ ...set.pageTriggers[0].rules[0], testQuestionName: "CoverTerm" }] };
    expect(testQuestionExists.run(input(set))).toEqual(PASSED);
  });

  it("guards a missing page, question, column, trigger, validator, or rule list", () => {
    const set = validSet();
    const page: unknown = { ...set.questionPages[2], questions: null, questionTriggers: null, validators: undefined };
    set.questionPages[2] = page as QuestionSet["questionPages"][number];
    const stock: unknown = { ...set.questionPages[0].questions[2], columns: undefined };
    set.questionPages[0].questions[2] = stock as QuestionSet["questionPages"][number]["questions"][number];
    const trigger: unknown = { ...set.pageTriggers[0], rules: null };
    set.pageTriggers[0] = trigger as QuestionSet["pageTriggers"][number];
    expect(testQuestionExists.run(input(set, validSet()))).toEqual(PASSED);
    const noPages: unknown = { ...validSet(), questionPages: null, pageTriggers: null };
    expect(testQuestionExists.run(input(noPages as QuestionSet, validSet()))).toEqual(PASSED);
  });
});
