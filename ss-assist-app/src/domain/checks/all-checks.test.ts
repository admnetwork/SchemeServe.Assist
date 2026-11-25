import { describe, expect, it } from "vitest";
import { question, validSet } from "../../../test/question-set-builder";
import { buildNameIndex, formNames } from "../question-set/names";
import type { QuestionSet } from "../question-set/types";
import { ALL_CHECKS, runChecks } from "./run-checks";
import type { CheckInput } from "./types";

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
  // validator-target-exists: a validator rule that tests a missing name.
  const rule = page.validators[0].rules[0];
  page.validators.push({ rules: [{ ...rule, testQuestionName: "NoSuchAnswer" }] });
  return set;
}

function input(set: QuestionSet): CheckInput {
  return { set, nameIndex: buildNameIndex(set), version: "saved", savedNames: formNames(validSet()), riskGroupsRead: true };
}

// The state and the finding targets of each check, by id.
function summary(set: QuestionSet): Record<string, { state: string; targets: string[] }> {
  return Object.fromEntries(
    runChecks(input(set), ALL_CHECKS).map((result) => [result.id, { state: result.state, targets: result.findings.map((f) => f.target) }]),
  );
}

describe("ALL_CHECKS on one set with one fault for each check", () => {
  it("passes every check on the valid set", () => {
    const results = runChecks(input(validSet()), ALL_CHECKS);
    expect(results.filter((result) => result.state !== "passed").map((result) => result.id)).toEqual([]);
  });

  it("gives exactly one finding for each check, and no other finding", () => {
    expect(summary(oneFaultEachSet())).toEqual({
      "main-risk-group": { state: "failed", targets: ["riskGroups"] },
      "unique-form-name": { state: "failed", targets: ["ShopName"] },
      "composite-suffix-conflict": { state: "failed", targets: ["Home"] },
      "reserved-form-name": { state: "failed", targets: ["PolicyReference"] },
      "form-name-whitespace": { state: "failed", targets: ["Shop Notes"] },
      "control-type-known": { state: "failed", targets: ["Gadget"] },
      "required-fields": { state: "failed", targets: ["riskGroups[1].colour"] },
      "no-load-discount-on-page": { state: "failed", targets: ["Uplift"] },
      "risk-group-exists": { state: "failed", targets: ["Premises"] },
      "trigger-target-exists": { state: "failed", targets: ["questionPages[0].questionTriggers[1].targetQuestion"] },
      "validator-target-exists": { state: "failed", targets: ["questionPages[0].validators[1].rules[0].testQuestionName"] },
    });
  });

  it("covers every check in ALL_CHECKS", () => {
    expect(Object.keys(summary(oneFaultEachSet())).sort()).toEqual(ALL_CHECKS.map((check) => check.id).sort());
    expect(ALL_CHECKS).toHaveLength(11);
  });
});
