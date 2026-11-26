import { describe, expect, it } from "vitest";
import { question, validSet } from "../../../test/question-set-builder";
import { buildNameIndex, formNames } from "../question-set/names";
import type { QuestionSet } from "../question-set/types";
import { ALL_CHECKS, runChecks } from "./run-checks";
import { riskGroupExists } from "./warn/risk-group-exists";
import type { CheckInput, Finding } from "./types";

// Spec success criterion 5: one synthetic set with exactly one fault for each check gives exactly the expected findings.
// The set starts from the valid fixture. The saved names come from the unchanged fixture, which stands for an earlier
// saved set, so the reserved-name and whitespace checks read the new names.

// The valid set with one fault for each check. Each comment names the check that the change makes fail.
function oneFaultEachSet(): QuestionSet {
  const set = validSet();
  const page = set.questionPages[0];

  // main-risk-group: no group has the name "Main". The group keeps "Main" as its report name, so the questions that
  // name "Main" still match a group, by Core's publish rule, and risk-group-exists gives no finding for them.
  set.riskGroups[0] = { ...set.riskGroups[0], name: "Primary", reportName: "Main" };
  // required-fields: a colour that is not an RGB hex value.
  set.riskGroups[1] = { ...set.riskGroups[1], colour: "blue" };
  // modifier-insurer-values: a modifier with insurer values.
  set.riskGroups[1].modifiers[0] = { ...set.riskGroups[1].modifiers[0], insurerValues: [{ insurerId: 5, value: 10.5 }] };

  page.questions.push(
    // unique-form-name: a second question with the name of question 1.
    question("ShopName"),
    // composite-suffix-conflict: an Address question generates "Home_Postcode", which the question before it has.
    question("Home_Postcode"),
    question("Home", "Address"),
    // reserved-form-name: a new name in Core's reserved list.
    question("PolicyReference"),
    // form-name-whitespace: a new name with a space.
    question("Shop Notes"),
    // control-type-known: a type that is not in All.
    question("Gadget", "NoSuchType"),
    // no-load-discount-on-page: a load type on a page. TotalLoad is in All, so control-type-known passes for it.
    question("Uplift", "TotalLoad"),
    // risk-group-exists: a risk group that no group has as its name or report name.
    { ...question("Premises"), riskGroup: "Buildings" },
  );

  // trigger-target-exists: a question trigger that targets a missing name.
  page.questionTriggers.push({ ...page.questionTriggers[0], targetQuestion: "NoSuchQuestion" });
  // test-question-exists: the rule of question trigger 1 tests a missing name. The trigger keeps its target.
  page.questionTriggers[0] = { ...page.questionTriggers[0], rules: [{ ...page.questionTriggers[0].rules[0], testQuestionName: "NoSuchTest" }] };
  // validator-target-exists: a validator rule that tests a name of another page. test-question-exists reads the names
  // of every page, so it gives no finding for this rule.
  const rule = page.validators[0].rules[0];
  page.validators.push({ rules: [{ ...rule, testQuestionName: "BasicPremiumTotal" }] });
  // rule-test-type: a page trigger rule with a test type that Core cannot read. trigger-target-exists does not read rules.
  set.pageTriggers[0] = { ...set.pageTriggers[0], rules: [{ ...set.pageTriggers[0].rules[0], testType: "EMAIL" }] };
  return set;
}

function input(set: QuestionSet): CheckInput {
  return { set, nameIndex: buildNameIndex(set), version: "saved", savedNames: formNames(validSet()), riskGroupsRead: true };
}

// The state and the findings of each check, by id.
function summary(set: QuestionSet): Record<string, { state: string; findings: Finding[] }> {
  return Object.fromEntries(runChecks(input(set), ALL_CHECKS).map((result) => [result.id, { state: result.state, findings: result.findings }]));
}

// One failed result with one finding.
function one(target: string, message: string): { state: string; findings: Finding[] } {
  return { state: "failed", findings: [{ target, message }] };
}

describe("ALL_CHECKS on one set with one fault for each check", () => {
  it("passes every check on the valid set", () => {
    const results = runChecks(input(validSet()), ALL_CHECKS);
    expect(results.filter((result) => result.state !== "passed").map((result) => result.id)).toEqual([]);
  });

  it("gives exactly one finding for each check, and no other finding", () => {
    expect(summary(oneFaultEachSet())).toEqual({
      "main-risk-group": one("riskGroups", 'No risk group has the name "Main".'),
      "unique-form-name": one("ShopName", "The question at page 1, question 5 has the same name as the question at page 1, question 1."),
      "composite-suffix-conflict": one(
        "Home",
        'Core generates the name "Home_Postcode" for "Home" at page 1, question 7. The question at page 1, question 6 has the same name.',
      ),
      "reserved-form-name": one("PolicyReference", "The question at page 1, question 8 has a name that Core reserves."),
      "form-name-whitespace": one("Shop Notes", "The question at page 1, question 9 has a name with a whitespace character."),
      "control-type-known": one("Gadget", "The question at page 1, question 10 has a control type that is not in Core's list."),
      "required-fields": one("riskGroups[1].colour", "Risk group 2 has a colour that is not an RGB hex value, such as #336699."),
      "no-load-discount-on-page": one(
        "Uplift",
        "The question at page 1, question 11 has the type TotalLoad. Core refuses this type on a page at publish, with a 500 error, after it writes the template row.",
      ),
      "rule-test-type": one(
        "pageTriggers[0].rules[0].testType",
        "Rule 1 of page trigger 1 has the test type EMAIL. Core writes this test type at save but has no read for it. The save gives a 500 error after it writes the set, and each later read of the saved set fails.",
      ),
      "modifier-insurer-values": one(
        "riskGroups[1].modifiers[0].insurerValues",
        "Modifier 1 of risk group 2 has insurer values. Core cannot read the XML that its save makes for them, so the save gives a 500 error before it writes the set.",
      ),
      "risk-group-exists": one(
        "Premises",
        'The question at page 1, question 12 names the risk group "Buildings". No risk group has that name or report name, so at the next publish Core files the question under risk group 0, without an error.',
      ),
      "trigger-target-exists": one(
        "questionPages[0].questionTriggers[1].targetQuestion",
        'Question trigger 2 of page 1 targets "NoSuchQuestion". No question or column has that name, so Core removes the trigger at the next read, without an error.',
      ),
      "validator-target-exists": one(
        "questionPages[0].validators[1].rules[0].testQuestionName",
        'Rule 1 of validator 2 of page 1 tests "BasicPremiumTotal". Page 1 has no question or column with that name, so Core removes the validator at the next read, without an error.',
      ),
      "test-question-exists": one(
        "questionPages[0].questionTriggers[0].rules[0].testQuestionName",
        'Rule 1 of question trigger 1 of page 1 tests "NoSuchTest". No question or column of the set has that name, and Core does not add it. Core saves the rule without an error, and at quote time the rule tests an empty answer.',
      ),
    });
  });

  it("matches a risk group by its report name, so the questions that name Main pass after the rename", () => {
    const set = validSet();
    set.riskGroups[0] = { ...set.riskGroups[0], name: "Primary", reportName: "Main" };
    expect(riskGroupExists.run(input(set))).toEqual({ state: "passed", findings: [] });
  });

  it("covers every check in ALL_CHECKS", () => {
    expect(Object.keys(summary(oneFaultEachSet())).sort()).toEqual(ALL_CHECKS.map((check) => check.id).sort());
    expect(ALL_CHECKS).toHaveLength(14);
  });
});
