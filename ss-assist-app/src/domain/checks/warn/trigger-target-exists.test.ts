import { describe, expect, it } from "vitest";
import { validSet } from "../../../../test/question-set-builder";
import { buildNameIndex } from "../../question-set/names";
import type { QuestionSet } from "../../question-set/types";
import type { CheckInput } from "../types";
import { triggerTargetExists } from "./trigger-target-exists";

// The check does not read the name index. A test of a missing list gives the index of the valid set, because
// buildNameIndex does not guard a missing list.
function input(set: QuestionSet, indexSet: QuestionSet = set): CheckInput {
  return { set, nameIndex: buildNameIndex(indexSet), version: "saved", savedNames: new Set<string>(), riskGroupsRead: true };
}

const PASSED = { state: "passed", findings: [] };

// The valid set with the target of its question trigger on page 1 changed.
function setWithTarget(targetQuestion: string | null): QuestionSet {
  const set = validSet();
  const page = set.questionPages[0];
  page.questionTriggers = [{ ...page.questionTriggers[0], targetQuestion }];
  return set;
}

// The valid set with the page name of its page trigger changed.
function setWithPageName(pageName: string | null): QuestionSet {
  const set = validSet();
  set.pageTriggers = [{ ...set.pageTriggers[0], pageName }];
  return set;
}

describe("trigger-target-exists", () => {
  it("cites Core's trigger removal on read", () => {
    expect(triggerTargetExists.id).toBe("trigger-target-exists");
    expect(triggerTargetExists.level).toBe("warn");
    expect(triggerTargetExists.source).toBe("SchemeServe.QuestionSetsApi/BLL/QuestionSetSerializerService.cs:133-140, :289-326");
  });

  it("passes when each trigger targets a question name and a page id of the set", () => {
    expect(triggerTargetExists.run(input(validSet()))).toEqual(PASSED);
  });

  it("accepts the question name, the bare column name, and the <question>_<column> name", () => {
    expect(triggerTargetExists.run(input(setWithTarget("ShopName")))).toEqual(PASSED);
    expect(triggerTargetExists.run(input(setWithTarget("Description")))).toEqual(PASSED);
    expect(triggerTargetExists.run(input(setWithTarget("StockItems_Value")))).toEqual(PASSED);
  });

  it("accepts a question on another page, because Core reads the names of every page", () => {
    expect(triggerTargetExists.run(input(setWithTarget("BasicPremiumTotal")))).toEqual(PASSED);
  });

  it("does not read the rules of a trigger, because Core does not", () => {
    const set = validSet();
    const trigger = set.questionPages[0].questionTriggers[0];
    trigger.rules = [{ ...trigger.rules[0], testQuestionName: "NoSuchQuestion" }];
    set.pageTriggers[0].rules = [{ ...set.pageTriggers[0].rules[0], testQuestionName: "NoSuchQuestion" }];
    expect(triggerTargetExists.run(input(set))).toEqual(PASSED);
  });

  it("fails for a question trigger that targets a missing name, and gives the path of the target", () => {
    expect(triggerTargetExists.run(input(setWithTarget("NoSuchQuestion")))).toEqual({
      state: "failed",
      findings: [
        {
          target: "questionPages[0].questionTriggers[0].targetQuestion",
          message:
            'Question trigger 1 on the page "Shop details" (Page1) points to "NoSuchQuestion", but no question or column has that form name.' +
            ' SchemeServe removes the trigger when it next loads the scheme, and shows no error.',
        },
      ],
    });
  });

  it("fails when the case differs, because Core's match is case-sensitive", () => {
    expect(triggerTargetExists.run(input(setWithTarget("shopname"))).state).toBe("failed");
  });

  it("fails for a generated composite name, because Core does not list it", () => {
    const set = setWithTarget("Home_Postcode");
    set.questionPages[0].questions[0] = { ...set.questionPages[0].questions[0], formName: "Home", controlType: "Address" };
    expect(triggerTargetExists.run(input(set)).state).toBe("failed");
  });

  it("matches a page trigger by page id only", () => {
    expect(triggerTargetExists.run(input(setWithPageName("PageCalculation")))).toEqual(PASSED);
    expect(triggerTargetExists.run(input(setWithPageName("Endorsements")))).toEqual({
      state: "failed",
      findings: [
        {
          target: "pageTriggers[0].pageName",
          message:
            'Page trigger 1 points to the page id "Endorsements", but no page has that id. SchemeServe removes the trigger when it next loads the scheme, and shows no error.',
        },
      ],
    });
  });

  it("guards a missing question, column, or trigger list", () => {
    const set = validSet();
    const raw: unknown = { ...set.questionPages[1], questions: null, questionTriggers: null };
    set.questionPages[1] = raw as QuestionSet["questionPages"][number];
    const stock: unknown = { ...set.questionPages[0].questions[2], columns: undefined };
    set.questionPages[0].questions[2] = stock as QuestionSet["questionPages"][number]["questions"][number];
    expect(triggerTargetExists.run(input(set, validSet()))).toEqual(PASSED);
  });
});
