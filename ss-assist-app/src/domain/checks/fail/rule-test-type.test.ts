import { describe, expect, it } from "vitest";
import { validSet } from "../../../../test/question-set-builder";
import { buildNameIndex } from "../../question-set/names";
import type { ComparisonType, QuestionSet, Rule } from "../../question-set/types";
import type { CheckInput, CheckOutcome } from "../types";
import { ruleTestType } from "./rule-test-type";

// The check does not read the name index. The index comes from the valid set, because buildNameIndex needs each list.
function input(set: QuestionSet): CheckInput {
  return { set, nameIndex: buildNameIndex(validSet()), version: "saved", savedNames: new Set<string>(), riskGroupsRead: true };
}

// Run the check on the valid set after the change.
function runOn(change: (set: QuestionSet) => void): CheckOutcome {
  const set = validSet();
  change(set);
  return ruleTestType.run(input(set));
}

// A copy of the rule with the test type changed.
function withType(rule: Rule, testType: ComparisonType): Rule {
  return { ...rule, testType };
}

const EFFECT =
  "SchemeServe saves this test type but cannot read it. The next save of the scheme fails. " +
  "SchemeServe writes the scheme before the error, so each later load of the saved scheme also fails.";

const PAGE = 'on the page "Shop details" (Page1)';

const PASSED = { state: "passed", findings: [] };

// A list that a proposed set may hold as null. The check must not throw on it.
const NO_LIST = null as unknown as never[];

describe("rule-test-type", () => {
  it("cites Core's missing read and the save that writes the type", () => {
    expect(ruleTestType.id).toBe("rule-test-type");
    expect(ruleTestType.level).toBe("fail");
    expect(ruleTestType.source).toBe("SchemeServe.QuestionSetsApi/BLL/QuestionSetSerializerService.cs:455-536, :1285, :1307, :1432");
  });

  it("passes on the valid set", () => {
    expect(ruleTestType.run(input(validSet()))).toEqual(PASSED);
  });

  it("passes for each test type that Core reads", () => {
    const readable: ComparisonType[] = [
      "EQUAL",
      "NOT_EQUAL",
      "GREATER_THAN",
      "LESS_THAN",
      "CONTAINS",
      "REGEX",
      "NOT_REGEX",
      "MULTI_CONTAINS",
      "LOOKUP_EQUAL",
      "LOOKUP_NOT_EQUAL",
      "IN_LOOKUP",
      "NOT_IN_LOOKUP",
    ];
    for (const testType of readable) {
      const outcome = runOn((set) => {
        const page = set.questionPages[0];
        page.questionTriggers[0].rules = [withType(page.questionTriggers[0].rules[0], testType)];
        page.validators[0].rules = [withType(page.validators[0].rules[0], testType)];
        set.pageTriggers[0].rules = [withType(set.pageTriggers[0].rules[0], testType)];
      });
      expect(outcome).toEqual(PASSED);
    }
  });

  it.each<ComparisonType>(["NOT_CONTAINS", "EMAIL", "DATATYPE"])("fails for %s on a question trigger, and names the rule", (testType) => {
    expect(
      runOn((set) => {
        const trigger = set.questionPages[0].questionTriggers[0];
        trigger.rules = [trigger.rules[0], withType(trigger.rules[0], testType)];
      }),
    ).toEqual({
      state: "failed",
      findings: [
        {
          target: "questionPages[0].questionTriggers[0].rules[1].testType",
          message: `Rule 2 of question trigger 1 ${PAGE} has the test type ${testType}. ${EFFECT}`,
        },
      ],
    });
  });

  it.each<ComparisonType>(["NOT_CONTAINS", "EMAIL", "DATATYPE"])("fails for %s on a page trigger, and names the rule", (testType) => {
    expect(runOn((set) => (set.pageTriggers[0].rules = [withType(set.pageTriggers[0].rules[0], testType)]))).toEqual({
      state: "failed",
      findings: [
        {
          target: "pageTriggers[0].rules[0].testType",
          message: `Rule 1 of page trigger 1 has the test type ${testType}. ${EFFECT}`,
        },
      ],
    });
  });

  it.each<ComparisonType>(["NOT_CONTAINS", "EMAIL", "DATATYPE"])("fails for %s on a validator, and names the rule", (testType) => {
    expect(
      runOn((set) => {
        const validators = set.questionPages[0].validators;
        validators.push({ rules: [withType(validators[0].rules[0], testType)] });
      }),
    ).toEqual({
      state: "failed",
      findings: [
        {
          target: "questionPages[0].validators[1].rules[0].testType",
          message: `Rule 1 of validator 2 ${PAGE} has the test type ${testType}. ${EFFECT}`,
        },
      ],
    });
  });

  it("gives one finding for each rule, in the order of question triggers, validators, then page triggers", () => {
    const outcome = runOn((set) => {
      const page = set.questionPages[0];
      page.validators[0].rules = [withType(page.validators[0].rules[0], "EMAIL")];
      page.questionTriggers[0].rules = [withType(page.questionTriggers[0].rules[0], "NOT_CONTAINS")];
      set.pageTriggers[0].rules = [withType(set.pageTriggers[0].rules[0], "DATATYPE")];
    });
    expect(outcome.findings.map((finding) => finding.target)).toEqual([
      "questionPages[0].questionTriggers[0].rules[0].testType",
      "questionPages[0].validators[0].rules[0].testType",
      "pageTriggers[0].rules[0].testType",
    ]);
  });

  it("guards a missing page, trigger, validator, or rule list", () => {
    expect(
      runOn((set) => {
        set.questionPages[0].questionTriggers = NO_LIST;
        set.questionPages[1].validators = NO_LIST;
        set.questionPages[2].questionTriggers = [{ ...validSet().questionPages[0].questionTriggers[0], rules: NO_LIST }];
        set.questionPages[2].validators = [{ rules: NO_LIST }];
        set.pageTriggers = NO_LIST;
      }),
    ).toEqual(PASSED);
    expect(runOn((set) => (set.questionPages = NO_LIST))).toEqual(PASSED);
  });
});
