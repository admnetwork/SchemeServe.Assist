import { describe, expect, it } from "vitest";
import { question, validSet } from "../../../test/question-set-builder";
import { buildNameIndex, formNames } from "../question-set/names";
import type { Question, QuestionSet } from "../question-set/types";
import { ALL_CHECKS, checkIssues, runChecks } from "./run-checks";
import { riskGroupExists } from "./warn/risk-group-exists";
import type { CheckInput, Finding } from "./types";

const RISK_GROUPS_HIDDEN =
  "Assist received no risk groups for this scheme. SchemeServe sends them only to a user of the account that owns the scheme.";
const SAVED_NOT_READ = "This check needs the saved version of the scheme, and Assist did not read it.";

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

// The finding in the Debug form: the message of the slice 1 rule, with page ids. runChecks keeps it in debug.
function debugForm(finding: Finding): Finding {
  return { target: finding.target, message: finding.debug ?? finding.message };
}

// The state and the findings of each check, by id.
function summary(set: QuestionSet): Record<string, { state: string; findings: Finding[] }> {
  return Object.fromEntries(runChecks(input(set), ALL_CHECKS).map((result) => [result.id, { state: result.state, findings: result.findings.map(debugForm) }]));
}

const SAVE_FAILS = "The next save of the scheme fails.";
const PAGE = 'on the page "Shop details" (Page1)';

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
      "main-risk-group": one("riskGroups", `No risk group has the name "Main". ${SAVE_FAILS}`),
      "unique-form-name": one("ShopName", `The question ShopName ${PAGE} has the same form name as the question ShopName ${PAGE}. ${SAVE_FAILS}`),
      "composite-suffix-conflict": one(
        "Home",
        `SchemeServe adds the name Home_Postcode for the question with parts Home ${PAGE}. The question Home_Postcode ${PAGE} already has this name. ${SAVE_FAILS}`,
      ),
      "reserved-form-name": one("PolicyReference", `The question PolicyReference ${PAGE} has a form name that SchemeServe keeps for its own use. ${SAVE_FAILS}`),
      "form-name-whitespace": one("Shop Notes", `The question Shop Notes ${PAGE} has a space or another blank character in its form name. ${SAVE_FAILS}`),
      "control-type-known": one("Gadget", `The question Gadget has the type "NoSuchType", which SchemeServe does not know. ${SAVE_FAILS}`),
      "required-fields": one("riskGroups[1].colour", `The risk group "Contents" has a colour that is not a hex colour code, such as #336699. ${SAVE_FAILS}`),
      "no-load-discount-on-page": one(
        "Uplift",
        "The question Uplift has the type TotalLoad. This type is not allowed on a page. " +
          "The next publish of the scheme stops with an error, after SchemeServe writes a part of it.",
      ),
      "rule-test-type": one(
        "pageTriggers[0].rules[0].testType",
        `Rule 1 of page trigger 1 has the test type EMAIL. SchemeServe saves this test type but cannot read it. ${SAVE_FAILS} ` +
          "SchemeServe writes the scheme before the error, so each later load of the saved scheme also fails.",
      ),
      "modifier-insurer-values": one(
        "riskGroups[1].modifiers[0].insurerValues",
        `Modifier 1 of the risk group "Contents" has insurer values. SchemeServe cannot read the data that its save makes for them. ${SAVE_FAILS} ` +
          "SchemeServe writes no part of the scheme.",
      ),
      "risk-group-exists": one(
        "Premises",
        'The question Premises names the risk group "Buildings", but the scheme has no risk group with that name or report name. ' +
          "When the scheme is published, the question has no risk group.",
      ),
      "trigger-target-exists": one(
        "questionPages[0].questionTriggers[1].targetQuestion",
        `Question trigger 2 ${PAGE} points to "NoSuchQuestion", but no question or column has that form name. ` +
          "SchemeServe removes the trigger when it next loads the scheme, and shows no error.",
      ),
      "validator-target-exists": one(
        "questionPages[0].validators[1].rules[0].testQuestionName",
        `Rule 1 of validator 2 ${PAGE} tests "BasicPremiumTotal", but that page has no question or column with that form name. ` +
          "SchemeServe removes the validator when it next loads the scheme, and shows no error.",
      ),
      "test-question-exists": one(
        "questionPages[0].questionTriggers[0].rules[0].testQuestionName",
        `Rule 1 of question trigger 1 ${PAGE} tests "NoSuchTest", but no question or column in the scheme has that name. ` +
          "SchemeServe does not add that name either. SchemeServe saves the rule and shows no error, and a new quote has no answer with that name.",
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

// Words and forms that an underwriter does not use, or that name Core's internals.
// "page" and a number name a page by its place. Part 2 names a page by its title and page id.
const NOT_PLAIN: readonly RegExp[] = [
  /\bCore\b/,
  /save-check|serializer|SystemId|template row|\bpass\b/i,
  /risk group 0/,
  /\b500\b/,
  /\bpage \d/,
  /\[\d+\]/,
  /\bcontrol type\b/i,
  /\bthe set\b/i,
  /\bevaluated\b/i,
  /\bwhitespace\b/i,
];

// A set with a fault in each field that required-fields checks.
function missingFieldsSet(): QuestionSet {
  const set = validSet();
  const [shop, cover, endorsements] = set.questionPages;
  cover.questionPageId = null;
  endorsements.questions = null as unknown as Question[];
  shop.questions[1].formName = null;
  shop.questions[0].controlType = null as unknown as string;
  shop.questions[2].columns[0].controlType = null;
  shop.questions[2].columns[1].formName = null;
  shop.questions[2].modifiers[0].riskGroup = null;
  shop.questions[2].charges[0].riskGroup = null;
  shop.validators[0].rules[0].testQuestionName = null;
  shop.questionTriggers[0].targetQuestion = null;
  shop.questionTriggers[0].rules[0].testValue = null;
  set.pageTriggers[0].pageName = null;
  set.riskGroups[0].name = null;
  set.riskGroups[1].modifiers[0].text = null;
  set.riskGroups[1].modifiers[0].formName = null;
  set.riskGroups[1].modifiers[0].insurerValues = [{ insurerId: -1, value: -1 }];
  return set;
}

// The input for missingFieldsSet. buildNameIndex needs each list, so the index comes from the valid set.
function missingFieldsInput(): CheckInput {
  return { ...input(validSet()), set: missingFieldsSet() };
}

function requiredFieldsMessages(given: CheckInput): string[] {
  return runChecks(given, [ALL_CHECKS[6]])[0].findings.map((finding) => finding.message);
}

function stop(): never {
  throw new Error("A synthetic stop.");
}

describe("plain words in part 2", () => {
  // Every title, finding message, not-run reason, and issue text that the checks give for the synthetic sets.
  function texts(): string[] {
    const full = input(oneFaultEachSet());
    const results = [
      ...runChecks(full, ALL_CHECKS),
      ...runChecks(missingFieldsInput(), ALL_CHECKS),
      ...runChecks({ ...full, riskGroupsRead: false, savedNames: null }, ALL_CHECKS),
      ...runChecks(full, [{ ...ALL_CHECKS[0], run: () => stop() }]),
    ];
    return [
      ...ALL_CHECKS.map((check) => check.title),
      ...results.flatMap((result) => result.findings.map((finding) => finding.message)),
      ...results.flatMap((result) => (result.state === "not evaluated" ? [result.reason] : [])),
      ...checkIssues(results).flatMap((issue) => [issue.title, issue.reason]),
    ];
  }

  it("gives each check a plain title", () => {
    expect(ALL_CHECKS.map((check) => check.title)).toEqual([
      "The scheme has a risk group named Main",
      "Each question and column has its own form name",
      "No form name is the same as a name that SchemeServe adds for a question with parts",
      "No new form name is one that SchemeServe keeps for its own use",
      "No new form name has a space or another blank character",
      "Each question and column has a type that SchemeServe knows",
      "Each required field has a value",
      "No question on a page has a load or discount type",
      "Each trigger and validator rule has a test type that SchemeServe can read",
      "No risk group modifier has insurer values",
      "Each risk group that a question names exists",
      "Each trigger points to a question or a page that exists",
      "Each validator rule tests a question on its own page",
      "Each trigger and validator rule tests a question in the scheme",
    ]);
  });

  it("gives each not-run reason in plain words", () => {
    const results = runChecks({ ...input(validSet()), riskGroupsRead: false, savedNames: null }, ALL_CHECKS);
    expect(results.flatMap((result) => (result.state === "not evaluated" ? [[result.id, result.reason]] : []))).toEqual([
      ["main-risk-group", RISK_GROUPS_HIDDEN],
      ["reserved-form-name", SAVED_NOT_READ],
      ["form-name-whitespace", SAVED_NOT_READ],
      ["modifier-insurer-values", RISK_GROUPS_HIDDEN],
      ["risk-group-exists", RISK_GROUPS_HIDDEN],
    ]);
  });

  it("lists every required-field message in plain words", () => {
    const shop = 'on the page "Shop details" (Page1)';
    expect(runChecks(missingFieldsInput(), [ALL_CHECKS[6]])[0].findings.map((f) => f.debug ?? f.message)).toEqual(
      [
        "The question ShopName has no type.",
        `Question 2 ${shop} has no form name.`,
        "The column StockItems_Description has no type.",
        "Column 2 of the question StockItems has no form name.",
        "Discount 1 of the question StockItems has no risk group.",
        "Charge 1 of the question StockItems has no risk group.",
        `Rule 1 of validator 1 ${shop} has no test question.`,
        `Question trigger 1 ${shop} has no target question.`,
        `Rule 1 of question trigger 1 ${shop} has no test value.`,
        'The page "Cover Details" has no page id.',
        'The page "Endorsements" (PageUnderwriting, a page that SchemeServe generates) has no list of questions.',
        "Page trigger 1 has no target page.",
        "Risk group 1 has no name.",
        'Modifier 1 of the risk group "Contents" has no text.',
        'Modifier 1 of the risk group "Contents" has no form name.',
        'Insurer value 1 of modifier 1 of the risk group "Contents" has a negative insurer id.',
        'Insurer value 1 of modifier 1 of the risk group "Contents" has a negative value.',
      ].map((message) => `${message} ${SAVE_FAILS}`),
    );
  });

  it("uses no Core term and names no page by its place", () => {
    const set = validSet();
    set.questionPages[0] = { ...set.questionPages[0], pageTitle: null, questionPageId: null };
    const nameless = requiredFieldsMessages({ ...input(validSet()), set });
    expect(nameless).toEqual([`A page with no title and no page id, number 1 in the scheme has no page id. ${SAVE_FAILS}`]);
    const all = [...texts(), ...nameless];
    expect(all.length).toBeGreaterThan(40);
    for (const text of all) {
      for (const pattern of NOT_PLAIN) expect(text, text).not.toMatch(pattern);
    }
  });
});
