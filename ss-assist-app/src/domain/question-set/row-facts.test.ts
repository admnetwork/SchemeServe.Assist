import { describe, expect, it } from "vitest";
import { column, question, setWithPages, validSet } from "../../../test/question-set-builder";
import { buildNameIndex } from "./names";
import { buildRowFacts, factsOf, HIDDEN_TRIGGER_VALUE, type RowFacts } from "./row-facts";
import type { QuestionSet, Rule } from "./types";

function facts(set: QuestionSet) {
  return buildRowFacts(set, buildNameIndex(set));
}

function rule(testQuestionName: string | null): Rule {
  return {
    testQuestionName,
    warningText: null,
    testValue: "x",
    testParameter: null,
    testParameterColumnIndex: 1,
    testType: "EQUAL",
    testValueType: "String",
    actionType: "DisplayTrigger",
  };
}

const NONE: RowFacts = { required: false, hasTriggers: false, usedInTrigger: false, hasValidators: false };

// One page with a text question A, a table T with columns C1 and C2, and a text question B. Nothing is required.
function tableSet(): QuestionSet {
  const set = setWithPages([question("A"), question("T", "TableControl", [column("C1"), column("C2")]), question("B")]);
  for (const page of set.questionPages) {
    page.questionTriggers = [];
    page.validators = [];
    for (const item of page.questions) {
      item.required = false;
      for (const col of item.columns) col.required = false;
    }
  }
  set.pageTriggers = [];
  return set;
}

describe("buildRowFacts", () => {
  // The fixture: ShopName has a validator. A question trigger on StockItems and a page trigger test ShopType.
  it("gives the facts of each question and column of the fixture", () => {
    const index = facts(validSet());
    expect(factsOf(index, 0, 0)).toEqual({ required: true, hasTriggers: false, usedInTrigger: false, hasValidators: true });
    expect(factsOf(index, 0, 1)).toEqual({ required: true, hasTriggers: false, usedInTrigger: true, hasValidators: false });
    expect(factsOf(index, 0, 2)).toEqual({ required: false, hasTriggers: true, usedInTrigger: false, hasValidators: false });
    expect(factsOf(index, 0, 2, 0)).toEqual({ ...NONE, required: true });
    expect(factsOf(index, 0, 2, 1)).toEqual({ ...NONE, required: true });
    expect(factsOf(index, 0, 3)).toEqual({ ...NONE, required: true });
    expect(factsOf(index, 1, 0)).toEqual(NONE);
  });

  it("gives no facts for a row that the set does not have", () => {
    expect(factsOf(facts(validSet()), 9, 9, 9)).toEqual(NONE);
  });

  it("marks a question as used when a page trigger rule tests it", () => {
    const set = tableSet();
    set.pageTriggers = [{ rules: [rule("B")], action: "Hide", pageName: "Page1" }];
    const index = facts(set);
    expect(factsOf(index, 0, 2).usedInTrigger).toBe(true);
    expect(factsOf(index, 0, 0).usedInTrigger).toBe(false);
  });

  it("matches the test question of a rule without case, as the quote does", () => {
    const set = tableSet();
    set.questionPages[0].questionTriggers = [{ rules: [rule("a")], action: "Show", targetQuestion: "B" }];
    expect(factsOf(facts(set), 0, 0).usedInTrigger).toBe(true);
  });

  it("marks the column, not the question, when a rule tests a <question>_<column> name", () => {
    const set = tableSet();
    set.questionPages[0].questionTriggers = [{ rules: [rule("T_C2")], action: "Show", targetQuestion: "A" }];
    const index = facts(set);
    expect(factsOf(index, 0, 1, 1).usedInTrigger).toBe(true);
    expect(factsOf(index, 0, 1).usedInTrigger).toBe(false);
    expect(factsOf(index, 0, 1, 0).usedInTrigger).toBe(false);
  });

  it("marks the question when a rule tests a name that Core generates for it", () => {
    const set = tableSet();
    set.questionPages[0].questions.push(question("Contact", "client.email"));
    set.questionPages[0].questionTriggers = [{ rules: [rule("Contact_Email")], action: "Show", targetQuestion: "A" }];
    expect(factsOf(facts(set), 0, 3).usedInTrigger).toBe(true);
  });

  it("marks the target of a question trigger only on an exact name", () => {
    const set = tableSet();
    set.questionPages[0].questionTriggers = [
      { rules: [rule("A")], action: "Show", targetQuestion: "T_C1" },
      { rules: [rule("A")], action: "Show", targetQuestion: "b" },
    ];
    const index = facts(set);
    expect(factsOf(index, 0, 1, 0).hasTriggers).toBe(true);
    expect(factsOf(index, 0, 1).hasTriggers).toBe(false);
    expect(factsOf(index, 0, 2).hasTriggers).toBe(false);
  });

  it("gives a question a validator when each rule of the validator on its page tests it", () => {
    const set = tableSet();
    set.questionPages[0].validators = [{ rules: [rule("B"), rule("B")] }];
    const index = facts(set);
    expect(factsOf(index, 0, 2).hasValidators).toBe(true);
    expect(factsOf(index, 0, 2).usedInTrigger).toBe(false);
  });

  it("gives a column a validator when the rules test its column name on its page", () => {
    const set = tableSet();
    set.questionPages[0].validators = [{ rules: [rule("C1")] }];
    const index = facts(set);
    expect(factsOf(index, 0, 1, 0).hasValidators).toBe(true);
    expect(factsOf(index, 0, 1).hasValidators).toBe(false);
  });

  it("marks each tested question as used when one validator tests more than one question", () => {
    const set = tableSet();
    set.questionPages[0].validators = [{ rules: [rule("A"), rule("B")] }];
    const index = facts(set);
    expect(factsOf(index, 0, 0)).toEqual({ ...NONE, usedInTrigger: true });
    expect(factsOf(index, 0, 2)).toEqual({ ...NONE, usedInTrigger: true });
  });

  it("does not give a validator to a question of another page", () => {
    const set = setWithPages([question("A")], [question("B")]);
    set.questionPages[0].validators = [{ rules: [rule("B")] }];
    set.questionPages[1].validators = [];
    const index = facts(set);
    expect(factsOf(index, 1, 0).hasValidators).toBe(false);
    expect(factsOf(index, 1, 0).usedInTrigger).toBe(true);
  });

  it("resolves each bare column name of a validator on its page, and marks each column as used", () => {
    const set = tableSet();
    set.questionPages[0].validators = [{ rules: [rule("C1"), rule("C2")] }];
    const index = facts(set);
    expect(factsOf(index, 0, 1, 0)).toEqual({ ...NONE, usedInTrigger: true });
    expect(factsOf(index, 0, 1, 1)).toEqual({ ...NONE, usedInTrigger: true });
    expect(factsOf(index, 0, 1).usedInTrigger).toBe(false);
  });

  // The Mono editor writes a hidden trigger: one rule that tests the row itself with a marker value.
  it("keeps the trigger fact of a question with a hidden trigger, but does not mark it as used", () => {
    const set = tableSet();
    set.questionPages[0].questionTriggers = [
      { rules: [{ ...rule("A"), testValue: HIDDEN_TRIGGER_VALUE }], action: "Show", targetQuestion: "A" },
    ];
    expect(factsOf(facts(set), 0, 0)).toEqual({ ...NONE, hasTriggers: true });
  });

  it("keeps the trigger fact of a column with a hidden trigger, but does not mark it as used", () => {
    const set = tableSet();
    set.questionPages[0].questionTriggers = [
      { rules: [{ ...rule("C1"), testValue: HIDDEN_TRIGGER_VALUE }], action: "Show", targetQuestion: "T_C1" },
      { rules: [{ ...rule("T_C2"), testValue: HIDDEN_TRIGGER_VALUE }], action: "Show", targetQuestion: "T_C2" },
    ];
    const index = facts(set);
    expect(factsOf(index, 0, 1, 0)).toEqual({ ...NONE, hasTriggers: true });
    expect(factsOf(index, 0, 1, 1)).toEqual({ ...NONE, hasTriggers: true });
  });

  it("gives a question with no form name only its required flag", () => {
    const set = tableSet();
    set.questionPages[0].questions.push({ ...question(null), required: true });
    set.questionPages[0].questionTriggers = [{ rules: [rule(null)], action: "Show", targetQuestion: null }];
    set.questionPages[0].validators = [{ rules: [rule(null)] }];
    expect(factsOf(facts(set), 0, 3)).toEqual({ ...NONE, required: true });
  });
});
