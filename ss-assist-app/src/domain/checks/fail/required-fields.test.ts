import { describe, expect, it } from "vitest";
import { validSet } from "../../../../test/question-set-builder";
import { buildNameIndex } from "../../question-set/names";
import type { Question, QuestionSet, Rule } from "../../question-set/types";
import type { CheckInput, CheckOutcome } from "../types";
import { requiredFields } from "./required-fields";

// The check does not read the name index. The index comes from the valid set, because buildNameIndex needs each list.
function input(set: QuestionSet): CheckInput {
  return { set, nameIndex: buildNameIndex(validSet()), version: "saved", savedNames: new Set<string>(), riskGroupsRead: true };
}

// Run the check on the valid set after the change.
function runOn(change: (set: QuestionSet) => void): CheckOutcome {
  const set = validSet();
  change(set);
  return requiredFields.run(input(set));
}

function failedWith(target: string, message: string): CheckOutcome {
  return { state: "failed", findings: [{ target, message }] };
}

// The types do not allow null for these values, but a proposed set from outside the parser can hold null.
const NO_RULES = null as unknown as Rule[];
const NO_QUESTIONS = null as unknown as Question[];
const NO_TYPE = null as unknown as string;
// A list that a proposed set may hold as null. The check must not throw on it.
const NO_LIST = null as unknown as never[];

const STOCK = "questionPages[0].questions[2]";
const STOCK_OWNER = "the question StockItems";
const SAVE_FAILS = "The next save of the scheme fails.";

describe("required-fields", () => {
  it("cites each Core annotation that it checks", () => {
    expect(requiredFields.id).toBe("required-fields");
    expect(requiredFields.level).toBe("fail");
    for (const part of [
      "Question.cs:76-77, :107-108",
      "TableColumn.cs:24-25, :46-47",
      "QuestionPage.cs:17-18, :31-32",
      "QuestionSetInput.cs:17-18",
      "RiskGroup.cs:17, :19",
      "RiskGroupModifier.cs:32-33, :44-47",
      "TableDiscount.cs:23-24",
      "TableCharge.cs:20-21",
      "PageTrigger.cs:10-11, :16-17",
      "QuestionTrigger.cs:10-11, :16-17",
      "Rule.cs:77-78, :82-83",
      "RequiredCollectionAttribute.cs:25-53",
      "HexValueAttribute.cs:9-14",
    ]) {
      expect(requiredFields.source).toContain(part);
    }
  });

  it("passes for the valid set", () => {
    expect(requiredFields.run(input(validSet()))).toEqual({ state: "passed", findings: [] });
  });

  it("fails when the set has no pages", () => {
    expect(runOn((set) => (set.questionPages = []))).toEqual(failedWith("questionPages", `The scheme has no pages. ${SAVE_FAILS}`));
  });

  it("fails for a page with no page id", () => {
    expect(runOn((set) => (set.questionPages[0].questionPageId = null))).toEqual(
      failedWith("questionPages[0].questionPageId", `The page "Shop details" has no page id. ${SAVE_FAILS}`),
    );
  });

  it("fails for an empty or a blank page id, because [Required] refuses an empty string", () => {
    for (const blank of ["", "  "]) {
      expect(runOn((set) => (set.questionPages[1].questionPageId = blank))).toEqual(
        failedWith("questionPages[1].questionPageId", `The page "Cover Details" has no page id. ${SAVE_FAILS}`),
      );
    }
  });

  it("fails for a page with no question list", () => {
    expect(runOn((set) => (set.questionPages[2].questions = NO_QUESTIONS))).toEqual(
      failedWith("questionPages[2].questions", `The page "Endorsements" (PageUnderwriting, a page that SchemeServe generates) has no list of questions. ${SAVE_FAILS}`),
    );
  });

  it("fails for a question with no form name", () => {
    expect(runOn((set) => (set.questionPages[0].questions[1].formName = null))).toEqual(
      failedWith("questionPages[0].questions[1].formName", `Question 2 on the page "Shop details" (Page1) has no form name. ${SAVE_FAILS}`),
    );
  });

  it("fails for a question with no control type", () => {
    expect(runOn((set) => (set.questionPages[0].questions[1].controlType = NO_TYPE))).toEqual(
      failedWith("questionPages[0].questions[1].controlType", `The question ShopType has no type. ${SAVE_FAILS}`),
    );
  });

  it("fails for a column with no form name", () => {
    expect(runOn((set) => (set.questionPages[0].questions[2].columns[1].formName = ""))).toEqual(
      failedWith(`${STOCK}.columns[1].formName`, `Column 2 of the question StockItems has no form name. ${SAVE_FAILS}`),
    );
  });

  it("fails for a column with no control type", () => {
    expect(runOn((set) => (set.questionPages[0].questions[2].columns[0].controlType = null))).toEqual(
      failedWith(`${STOCK}.columns[0].controlType`, `The column StockItems_Description has no type. ${SAVE_FAILS}`),
    );
  });

  it("fails for a discount with no risk group", () => {
    expect(runOn((set) => (set.questionPages[0].questions[2].modifiers[0].riskGroup = null))).toEqual(
      failedWith(`${STOCK}.modifiers[0].riskGroup`, `Discount 1 of ${STOCK_OWNER} has no risk group. ${SAVE_FAILS}`),
    );
  });

  it("fails for a charge with no risk group", () => {
    expect(runOn((set) => (set.questionPages[0].questions[2].charges[0].riskGroup = " "))).toEqual(
      failedWith(`${STOCK}.charges[0].riskGroup`, `Charge 1 of ${STOCK_OWNER} has no risk group. ${SAVE_FAILS}`),
    );
  });

  it("does not check the discount and charge fields that Core declares as public fields", () => {
    const outcome = runOn((set) => {
      const stock = set.questionPages[0].questions[2];
      stock.modifiers[0].discountOrLoad = null;
      stock.modifiers[0].cancellationAction = null;
      stock.charges[0].cancellationAction = null;
    });
    expect(outcome).toEqual({ state: "passed", findings: [] });
  });

  it("fails for a question trigger with no rule list", () => {
    expect(runOn((set) => (set.questionPages[0].questionTriggers[0].rules = NO_RULES))).toEqual(
      failedWith("questionPages[0].questionTriggers[0].rules", `Question trigger 1 on the page "Shop details" (Page1) has no list of rules. ${SAVE_FAILS}`),
    );
  });

  it("passes for a question trigger with an empty rule list, because [Required] refuses only null for a list", () => {
    expect(runOn((set) => (set.questionPages[0].questionTriggers[0].rules = []))).toEqual({ state: "passed", findings: [] });
  });

  it("fails for a question trigger with no target question", () => {
    expect(runOn((set) => (set.questionPages[0].questionTriggers[0].targetQuestion = null))).toEqual(
      failedWith("questionPages[0].questionTriggers[0].targetQuestion", `Question trigger 1 on the page "Shop details" (Page1) has no target question. ${SAVE_FAILS}`),
    );
  });

  it("fails for a page trigger with no rule list", () => {
    expect(runOn((set) => (set.pageTriggers[0].rules = NO_RULES))).toEqual(failedWith("pageTriggers[0].rules", `Page trigger 1 has no list of rules. ${SAVE_FAILS}`));
  });

  it("fails for a page trigger with no page name", () => {
    expect(runOn((set) => (set.pageTriggers[0].pageName = ""))).toEqual(failedWith("pageTriggers[0].pageName", `Page trigger 1 has no target page. ${SAVE_FAILS}`));
  });

  it("fails for a validator rule with no test question name", () => {
    expect(runOn((set) => (set.questionPages[0].validators[0].rules[0].testQuestionName = null))).toEqual(
      failedWith("questionPages[0].validators[0].rules[0].testQuestionName", `Rule 1 of validator 1 on the page "Shop details" (Page1) has no test question. ${SAVE_FAILS}`),
    );
  });

  it("fails for a question trigger rule with no test question name", () => {
    expect(runOn((set) => (set.questionPages[0].questionTriggers[0].rules[0].testQuestionName = ""))).toEqual(
      failedWith(
        "questionPages[0].questionTriggers[0].rules[0].testQuestionName",
        `Rule 1 of question trigger 1 on the page "Shop details" (Page1) has no test question. ${SAVE_FAILS}`,
      ),
    );
  });

  it("fails for a page trigger rule with no test question name", () => {
    expect(runOn((set) => (set.pageTriggers[0].rules[0].testQuestionName = null))).toEqual(
      failedWith("pageTriggers[0].rules[0].testQuestionName", `Rule 1 of page trigger 1 has no test question. ${SAVE_FAILS}`),
    );
  });

  it("fails for a rule with a null test value", () => {
    expect(runOn((set) => (set.pageTriggers[0].rules[0].testValue = null))).toEqual(
      failedWith("pageTriggers[0].rules[0].testValue", `Rule 1 of page trigger 1 has no test value. ${SAVE_FAILS}`),
    );
  });

  it("passes for a rule with an empty test value, because [NotNull] refuses only null", () => {
    expect(runOn((set) => (set.pageTriggers[0].rules[0].testValue = ""))).toEqual({ state: "passed", findings: [] });
  });

  it("fails for a risk group with no name", () => {
    expect(runOn((set) => (set.riskGroups[0].name = null))).toEqual(failedWith("riskGroups[0].name", `Risk group 1 has no name. ${SAVE_FAILS}`));
  });

  it("fails for a risk group colour that is not an RGB hex value", () => {
    for (const colour of ["336699", "#33669", "#33669G", "#3366990", "red"]) {
      expect(runOn((set) => (set.riskGroups[1].colour = colour))).toEqual(
        failedWith("riskGroups[1].colour", `The risk group "Contents" has a colour that is not a hex colour code, such as #336699. ${SAVE_FAILS}`),
      );
    }
  });

  it("passes for a risk group colour that is empty, null, or an RGB hex value", () => {
    for (const colour of [null, "", "#fff", "#ABCDEF", "#abc\n"]) {
      expect(runOn((set) => (set.riskGroups[1].colour = colour))).toEqual({ state: "passed", findings: [] });
    }
  });

  it("fails for a modifier with no text", () => {
    expect(runOn((set) => (set.riskGroups[1].modifiers[0].text = null))).toEqual(
      failedWith("riskGroups[1].modifiers[0].text", `Modifier 1 of the risk group "Contents" has no text. ${SAVE_FAILS}`),
    );
  });

  it("fails for a modifier with no form name", () => {
    expect(runOn((set) => (set.riskGroups[0].modifiers[0].formName = ""))).toEqual(
      failedWith("riskGroups[0].modifiers[0].formName", `Modifier 1 of the risk group "Main" has no form name. ${SAVE_FAILS}`),
    );
  });

  it("fails for an insurer value with a negative insurer id", () => {
    expect(runOn((set) => (set.riskGroups[0].modifiers[0].insurerValues = [{ insurerId: -1, value: 1 }]))).toEqual(
      failedWith("riskGroups[0].modifiers[0].insurerValues[0].insurerId", `Insurer value 1 of modifier 1 of the risk group "Main" has a negative insurer id. ${SAVE_FAILS}`),
    );
  });

  it("fails for an insurer value with a negative value", () => {
    expect(runOn((set) => (set.riskGroups[0].modifiers[0].insurerValues = [{ insurerId: 0, value: 0 }, { insurerId: 2, value: -0.5 }]))).toEqual(
      failedWith("riskGroups[0].modifiers[0].insurerValues[1].value", `Insurer value 2 of modifier 1 of the risk group "Main" has a negative value. ${SAVE_FAILS}`),
    );
  });

  it("fails for a form name of .NET white space only, such as U+0085, as String.IsNullOrWhiteSpace does", () => {
    expect(runOn((set) => (set.questionPages[0].questions[1].formName = "\u0085"))).toEqual(
      failedWith("questionPages[0].questions[1].formName", `Question 2 on the page "Shop details" (Page1) has no form name. ${SAVE_FAILS}`),
    );
  });

  it("passes for a question with a null column list, because Columns has no annotation", () => {
    expect(runOn((set) => (set.questionPages[0].questions[2].columns = NO_LIST))).toEqual({ state: "passed", findings: [] });
  });

  it("passes for a null modifier list on a question and on a risk group, because neither has an annotation", () => {
    expect(
      runOn((set) => {
        set.questionPages[0].questions[2].modifiers = NO_LIST;
        set.riskGroups[0].modifiers = NO_LIST;
      }),
    ).toEqual({ state: "passed", findings: [] });
  });

  it("passes for null charge, validator, question trigger, and page trigger lists", () => {
    expect(
      runOn((set) => {
        set.questionPages[0].questions[2].charges = NO_LIST;
        set.questionPages[0].validators = NO_LIST;
        set.questionPages[0].questionTriggers = NO_LIST;
        set.pageTriggers = NO_LIST;
      }),
    ).toEqual({ state: "passed", findings: [] });
  });

  it("still reports the other fields of a question with a null column list", () => {
    expect(
      runOn((set) => {
        set.questionPages[0].questions[2].columns = NO_LIST;
        set.questionPages[0].questions[2].formName = null;
      }),
    ).toEqual(failedWith(`${STOCK}.formName`, `Question 3 on the page "Shop details" (Page1) has no form name. ${SAVE_FAILS}`));
  });

  it("gives the findings in the order of the set", () => {
    const outcome = runOn((set) => {
      set.riskGroups[0].name = null;
      set.pageTriggers[0].pageName = null;
      set.questionPages[1].questions[0].formName = null;
      set.questionPages[0].questionPageId = null;
    });
    expect(outcome.findings.map((finding) => finding.target)).toEqual([
      "questionPages[0].questionPageId",
      "questionPages[1].questions[0].formName",
      "pageTriggers[0].pageName",
      "riskGroups[0].name",
    ]);
  });
});
