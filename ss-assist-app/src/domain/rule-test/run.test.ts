import { describe, expect, it } from "vitest";
import { column, question, setWithPages } from "../../../test/question-set-builder";
import {
  ALL_CONDITIONS,
  COMBINED_RESULT,
  NOT_EVALUATED_ACTIONS,
  READINGS,
  REFERRED_EMAIL,
  MATRIX_AFTER_ACTIONS,
  RULES_THAT_APPLY,
  SET_ANSWER_VALUE,
  TEST_NEEDS_INSURER,
  TEST_WITHOUT_RECORD_TYPE,
} from "../rules/readings";
import type { Rule, RuleAction, RuleCondition, RuleOperator } from "../rules/types";
import type { CaseRead } from "./case";
import type { RecordValues } from "./record-fields";
import type { ConditionOutcome } from "./conditions";
import { columnsOf, ruleFires, runRuleTest, type RuleTestInputs, type RuleTestResult } from "./run";

// Synthetic rules and a synthetic case. No value comes from inputs/.
let nextId = 1;

function condition(type: string, parameters: Record<string, string>, testValue = "", operator: RuleOperator = "Equal_To"): RuleCondition {
  return {
    conditionId: nextId++,
    conditionTypeId: 1,
    conditionTypeName: type,
    operator: { known: true, name: operator },
    testValue,
    parameters: Object.entries(parameters).map(([name, value], index) => ({ parameterValueId: index + 1, name, value })),
  };
}

const always = () => condition("Always Run", {});
const getAnswer = (name: string, value: string) => condition("Get Answer", { QuestionName: name }, value);
const formula = (text: string, test = "true") => condition("Formula", { FormulaOne: text }, test);
const unsupported = () => condition("Sales Type", {});

function action(type: string, parameters: Record<string, string> = {}): RuleAction {
  return {
    actionId: nextId++,
    actionTypeId: 1,
    actionTypeName: type,
    parameters: Object.entries(parameters).map(([name, value], index) => ({ parameterValueId: index + 1, name, value })),
  };
}

const setAnswer = (name: string, value: string) => action("Set Answer", { QuestionName: name, AnswerValue: value });
const refer = (reason: string) => action("Refer", { Reason: reason, AuthLevel: "1" });

function rule(ruleId: number, fields: Partial<Rule> = {}): Rule {
  return {
    ruleId,
    schemeId: 55,
    insurerId: 0,
    enabled: true,
    priority: 10,
    caseRecordType: "All",
    caseRecordStatus: "Quotation",
    masterAccountId: 1,
    conditions: [always()],
    actions: [],
    ...fields,
  };
}

// values replaces the named fields of the record. An undefined value leaves the field out.
function read(values: RecordValues = {}): CaseRead {
  return {
    record: {
      caseRecordId: 1,
      schemeId: 55,
      riskGroupIds: [1721],
      values: {
        CaseRecordId: 1,
        SchemeId: 55,
        Status: "Quotation",
        Type: "First Premium",
        InceptionDate: "2026-01-01T00:00:00",
        ExpiryDate: "2026-12-31T00:00:00",
        Referred: false,
        ...values,
      },
    },
    answers: [
      { questionName: "ShopType", value: "Bakery" },
      { questionName: "Stock_Kind_Row#0", value: "Flour" },
      { questionName: "Stock_RowCount", value: "1" },
    ],
    matrix: {
      riskGroups: [
        {
          riskGroupId: 1721,
          insurerId: 41,
          questions: [
            { name: "BuildingSI", insurerId: 0, cover: 10000, result: 50, rate: 0.5, rows: [] },
            { name: "Contents", insurerId: 0, cover: 2000, result: 20, rate: 1, rows: [] },
            { name: "TotalPremium", insurerId: 0, cover: 0, result: 500, rate: null, rows: [] },
            { name: "CommissionFromInsurer_1721", insurerId: 0, cover: 1, result: 0, rate: 10, rows: [] },
            { name: "Commission_1721_IndexLevel0", insurerId: 0, cover: 1, result: 0, rate: 5, rows: [] },
            { name: "CommissionFromInsurer_1800", insurerId: 0, cover: 1, result: 0, rate: 7, rows: [] },
            {
              name: "Stock",
              insurerId: 0,
              cover: 0,
              result: 0,
              rate: null,
              rows: [{ rowIndex: 0, questions: [{ name: "Value", insurerId: 0, cover: 100, result: 1, rate: 0.01, rows: [] }] }],
            },
          ],
        },
      ],
    },
    endorsements: [{ endorsementId: 1, identifier: "084A", deleted: false }],
  };
}

const NOW = new Date("2026-11-26T10:00:00Z");

function inputs(fields: Partial<RuleTestInputs> = {}): RuleTestInputs {
  return { status: "Quotation", insurerId: 41, insurerName: "Synthetic Re", now: NOW, ...fields };
}

function run(rules: Rule[], fields: Partial<RuleTestInputs> = {}, record: RecordValues = {}): RuleTestResult {
  return runRuleTest(rules, read(record), inputs(fields));
}

function entry(result: RuleTestResult, ruleId: number) {
  const found = result.trace.find((item) => item.rule.ruleId === ruleId);
  if (!found) throw new Error(`rule ${ruleId} is not in the trace`);
  return found;
}

const T: ConditionOutcome = { kind: "true" };
const F: ConditionOutcome = { kind: "false" };
const NE: ConditionOutcome = { kind: "not evaluated", reason: "Synthetic reason." };
const Q: ConditionOutcome = { kind: "question", fields: ["Group"] };

describe("ruleFires", () => {
  it("fires when every condition is true", () => {
    expect(ruleFires([T, T])).toEqual({ kind: "fired" });
  });

  it("does not fire when one condition is false, even when another is not evaluated or needs an answer", () => {
    expect(ruleFires([NE, F])).toEqual({ kind: "did not fire" });
    expect(ruleFires([Q, F, T])).toEqual({ kind: "did not fire" });
  });

  it("asks a question when no condition is false and an answer can decide the rule", () => {
    expect(ruleFires([T, NE, Q, { kind: "question", fields: ["Group", "Ref"] }])).toEqual({ kind: "question", fields: ["Group", "Ref"] });
  });

  it("is not evaluated when no condition is false and one is not evaluated", () => {
    expect(ruleFires([T, NE])).toEqual({ kind: "not evaluated", reason: "Synthetic reason." });
  });

  it("is not evaluated for a rule with no condition", () => {
    expect(ruleFires([])).toEqual({ kind: "not evaluated", reason: expect.stringMatching(/no condition/) });
  });

  it("records the reading with the rules for each outcome", () => {
    expect(READINGS).toContain(ALL_CONDITIONS);
    expect(ALL_CONDITIONS.reading).toMatch(/every condition is true/);
    expect(ALL_CONDITIONS.reading).toMatch(/A false condition decides the rule/);
    expect(ALL_CONDITIONS.reading).toMatch(/no condition/);
  });
});

describe("runRuleTest: the rules that apply and the run order", () => {
  it("selects the rules of the status, record type, insurer, and switch, and walks them in run order", () => {
    const result = run([
      rule(1, { priority: 20 }),
      rule(2, { priority: 5, caseRecordType: "First Premium" }),
      rule(3, { priority: 1, insurerId: 41 }),
      rule(4, { priority: 1, insurerId: 41, caseRecordType: "First Premium" }),
      rule(5, { insurerId: 99 }),
      rule(6, { caseRecordType: "Renewal" }),
      rule(7, { caseRecordStatus: "Pending" }),
      rule(8, { enabled: false }),
      rule(9, { priority: 20 }),
    ]);
    expect(result.trace.map((item) => item.rule.ruleId)).toEqual([1, 9, 2, 3, 4]);
    expect(result.trace.map((item) => item.position)).toEqual([1, 2, 3, 4, 5]);
    expect(result.trace.map((item) => item.group)).toEqual([1, 1, 2, 3, 4]);
  });

  it("shows no tie mark in the trace", () => {
    const result = run([rule(1, { priority: 20 }), rule(9, { priority: 20 })]);
    for (const item of result.trace) expect(item).not.toHaveProperty("tieWith");
  });

  it("refuses the test with no insurer when a rule at the status is under a named insurer", () => {
    const result = run([rule(1), rule(2, { insurerId: 41 })], { insurerId: null });
    expect(result.refused).toMatch(/Choose the insurer/);
    expect(result.trace).toEqual([]);
    expect(result.combined).toEqual([]);
    expect(result.coverage).toEqual({ rules: 0, fired: 0, didNotFire: 0, notEvaluated: 0, questions: 0, notReached: 0 });
    expect(READINGS).toContain(TEST_NEEDS_INSURER);
  });

  it("runs with no insurer when every rule at the status is under any insurer", () => {
    const result = run([rule(1), rule(2, { insurerId: 41, caseRecordStatus: "Pending" }), rule(3, { insurerId: 41, enabled: false })], {
      insurerId: null,
    });
    expect(result.refused).toBeNull();
    expect(result.trace.map((item) => item.rule.ruleId)).toEqual([1]);
    expect(run([rule(1)]).refused).toBeNull();
  });

  it("does not evaluate a rule under a named record type when the case has no record type", () => {
    const result = run([rule(1), rule(2, { caseRecordType: "First Premium" })], {}, { Type: undefined });
    expect(entry(result, 1).outcome).toEqual({ kind: "fired" });
    expect(entry(result, 2).outcome).toEqual({ kind: "not evaluated", reason: expect.stringMatching(/record type/) });
    expect(READINGS).toContain(TEST_WITHOUT_RECORD_TYPE);
    expect(TEST_WITHOUT_RECORD_TYPE.basis).toBe("assumption");
  });

  it("records the reading of the rules that apply, with a source", () => {
    expect(READINGS).toContain(RULES_THAT_APPLY);
    expect(RULES_THAT_APPLY.basis).toBe("source");
    expect(RULES_THAT_APPLY.reading).toMatch(/enabled|switched on/);
    expect(RULES_THAT_APPLY.reading).not.toMatch(/no record type|no insurer/);
  });
});

describe("runRuleTest: included rules", () => {
  it("runs one switched-off rule that the person includes at its own run position, marked as included", () => {
    const rules = [rule(51, { priority: 10 }), rule(50, { priority: 15, enabled: false }), rule(52, { priority: 20 })];
    expect(run(rules).trace.map((item) => item.rule.ruleId)).toEqual([51, 52]);
    const result = run(rules, { includeRuleIds: [50] });
    expect(result.trace.map((item) => item.rule.ruleId)).toEqual([51, 50, 52]);
    expect(entry(result, 50).position).toBe(2);
    expect(entry(result, 50).includedByYou).toBe(true);
    expect(entry(result, 51).includedByYou).toBe(false);
  });

  it("runs every switched-off rule of the status when the person includes them", () => {
    const rules = [rule(51), rule(50, { enabled: false }), rule(53, { enabled: false, insurerId: 99 })];
    const result = run(rules, { includeSwitchedOff: true });
    expect(result.trace.map((item) => item.rule.ruleId)).toEqual([50, 51]);
    expect(entry(result, 50).includedByYou).toBe(true);
  });

  it("lists the included rules that apply to the test, also when the run stops before them", () => {
    const rules = [
      rule(51, { priority: 10, conditions: [formula('[Agent.Group] = "A"')] }),
      rule(50, { priority: 15, enabled: false }),
      rule(53, { priority: 20, enabled: false, caseRecordStatus: "Pending" }),
    ];
    const result = run(rules, { includeSwitchedOff: true });
    expect(result.stoppedAt).toBe(51);
    expect(result.includedRuleIds).toEqual([50]);
    expect(run(rules).includedRuleIds).toEqual([]);
  });

  it("lists an included rule that does not apply to the test, with the reason", () => {
    const result = run([rule(60, { enabled: false, caseRecordStatus: "Pending" })], { includeRuleIds: [60, 999] });
    expect(result.trace).toEqual([]);
    expect(result.notApplied).toEqual([
      { ruleId: 60, reason: expect.stringMatching(/Pending/) },
      { ruleId: 999, reason: expect.stringMatching(/no rule/i) },
    ]);
  });
});

describe("runRuleTest: Set Answer and the working state", () => {
  it("applies a Set Answer that makes a later rule fire, and the trace names the rule that set the value", () => {
    const rules = [
      rule(10, { priority: 1, actions: [setAnswer("ShopType", "Butcher")] }),
      rule(11, { priority: 2, conditions: [getAnswer("ShopType", "Butcher")], actions: [refer("Synthetic butcher")] }),
    ];
    expect(entry(run([rules[1]]), 11).outcome).toEqual({ kind: "did not fire" });
    const result = run(rules);
    expect(entry(result, 11).outcome).toEqual({ kind: "fired" });
    expect(entry(result, 11).usedSetAnswers).toEqual([{ questionName: "ShopType", setBy: [10] }]);
    expect(entry(result, 10).usedSetAnswers).toEqual([]);
    expect(result.combined.map((line) => [line.ruleId, line.kind])).toEqual([
      [10, "answer"],
      [11, "refer"],
    ]);
    expect(result.combined[0].parameters).toEqual([
      { name: "QuestionName", value: "ShopType" },
      { name: "AnswerValue", value: "Butcher" },
    ]);
  });

  // Slice 19, row RT5.
  it("gives the value before and after each Set Answer of a rule that fired", () => {
    const result = run([
      rule(10, { priority: 1, actions: [setAnswer("ShopType", "Butcher"), setAnswer("SynthNew", "Yes")] }),
      rule(11, { priority: 2, actions: [setAnswer("ShopType", "Grocer"), setAnswer("ShopType", "Baker")] }),
      rule(12, { priority: 3, actions: [setAnswer("ShopType", "Grocer")] }),
    ]);
    expect(entry(result, 10).setAnswers).toEqual([
      { questionName: "ShopType", before: "Bakery", after: "Butcher" },
      { questionName: "SynthNew", before: null, after: "Yes" },
    ]);
    // Rule 11 sets two values, so Assist does not know which one stays.
    expect(entry(result, 11).setAnswers).toEqual([]);
    expect(entry(result, 12).setAnswers).toEqual([{ questionName: "ShopType", before: undefined, after: "Grocer" }]);
  });

  it("names the answers that a rule read, and the answers that it changed to a value that Assist does not know", () => {
    const result = run([
      rule(10, { priority: 1, actions: [setAnswer("ShopType", "Butcher"), setAnswer("ShopType", "Grocer"), action("Set Answer from Lookup Next and Delete", { QuestionName: "Other" })] }),
      rule(11, { priority: 2, conditions: [getAnswer("ShopType", "Butcher")] }),
    ]);
    expect(entry(result, 10)).toMatchObject({ setAnswers: [], setUnknown: ["ShopType", "Other"], answersRead: [] });
    expect(entry(result, 11)).toMatchObject({ setUnknown: [], answersRead: ["ShopType"] });
  });

  // Slice 19, row RT9.
  it("gives the answers of the case that the conditions read, with the value on the case", () => {
    const result = run([
      rule(10, { priority: 1, actions: [setAnswer("ShopType", "Butcher"), setAnswer("Unread", "Yes")] }),
      rule(11, { priority: 2, conditions: [getAnswer("ShopType", "Butcher"), formula("[Unread_Value]=\"Yes\"")] }),
    ]);
    expect(entry(result, 11).outcome).toEqual({ kind: "fired" });
    // The case has no answer to Unread.
    expect(result.answersRead).toEqual([{ questionName: "ShopType", value: "Bakery" }]);
  });

  it("lets the last Set Answer win, and marks the earlier line as replaced", () => {
    const result = run([
      rule(70, { priority: 1, actions: [setAnswer("ShopType", "Butcher")] }),
      rule(71, { priority: 2, actions: [setAnswer("ShopType", "Grocer")] }),
      rule(72, { priority: 3, conditions: [getAnswer("ShopType", "Grocer")] }),
    ]);
    expect(entry(result, 72).outcome).toEqual({ kind: "fired" });
    expect(entry(result, 72).usedSetAnswers).toEqual([{ questionName: "ShopType", setBy: [70, 71] }]);
    const lines = result.combined.filter((line) => line.kind === "answer");
    expect(lines.map((line) => [line.ruleId, line.replacedBy])).toEqual([
      [70, 71],
      [71, undefined],
    ]);
  });

  it("makes the answer unknown when one rule sets two values for it, because Core stores no order of actions", () => {
    const result = run([
      rule(73, { priority: 1, actions: [setAnswer("ShopType", "Butcher"), setAnswer("ShopType", "Grocer")] }),
      rule(74, { priority: 2, conditions: [getAnswer("ShopType", "Grocer")] }),
    ]);
    expect(entry(result, 74).outcome).toEqual({ kind: "not evaluated", reason: expect.stringMatching(/73/) });
    expect(result.combined.filter((line) => line.ruleId === 73).every((line) => line.note !== undefined)).toBe(true);
  });

  it("makes the answer unknown when the Set Answer value holds a reference", () => {
    const result = run([
      rule(75, { priority: 1, actions: [setAnswer("ShopType", "##[OtherQuestion]##")] }),
      rule(76, { priority: 2, conditions: [getAnswer("ShopType", "Bakery")] }),
    ]);
    expect(entry(result, 76).outcome).toEqual({ kind: "not evaluated", reason: expect.stringMatching(/75/) });
    expect(result.combined[0]).toMatchObject({ ruleId: 75, kind: "answer", note: expect.stringMatching(/reference/) });
    expect(READINGS).toContain(SET_ANSWER_VALUE);
  });
});

describe("runRuleTest: a rule that is not evaluated", () => {
  it("applies no action, and makes the answers that it may set unknown for later rules", () => {
    const result = run([
      rule(20, { priority: 1, conditions: [unsupported()], actions: [setAnswer("ShopType", "Butcher"), refer("Synthetic")] }),
      rule(21, { priority: 2, conditions: [getAnswer("ShopType", "Bakery")], actions: [refer("Synthetic bakery")] }),
    ]);
    expect(entry(result, 20).outcome.kind).toBe("not evaluated");
    expect(entry(result, 20).madeUnknown).toEqual({ answers: ["ShopType"], endorsements: [] });
    expect(entry(result, 21).outcome).toEqual({ kind: "not evaluated", reason: expect.stringMatching(/Rule 20/) });
    expect(result.combined).toEqual([]);
    expect(READINGS).toContain(NOT_EVALUATED_ACTIONS);
  });

  it("keeps an answer known when the rule would set the value that the answer already has", () => {
    const result = run([
      rule(20, { priority: 1, conditions: [unsupported()], actions: [setAnswer("ShopType", "Bakery")] }),
      rule(21, { priority: 2, conditions: [getAnswer("ShopType", "Bakery")] }),
    ]);
    expect(entry(result, 20).madeUnknown).toEqual({ answers: [], endorsements: [] });
    expect(entry(result, 21).outcome).toEqual({ kind: "fired" });
  });

  it("makes an endorsement that it may add unknown for later rules", () => {
    const result = run([
      rule(22, { priority: 1, conditions: [unsupported()], actions: [action("Include Endorsement", { EndorsementValue: "090A" })] }),
      rule(23, { priority: 2, conditions: [formula('[Record].HasEndorsement("090A")')] }),
    ]);
    expect(entry(result, 22).madeUnknown).toEqual({ answers: [], endorsements: ["090A"] });
    expect(entry(result, 23).outcome).toEqual({ kind: "not evaluated", reason: expect.stringMatching(/Rule 22/) });
  });
});

describe("runRuleTest: a false condition decides the rule", () => {
  it("does not fire a rule with one false condition and one condition that is not evaluated", () => {
    const result = run([rule(12, { conditions: [unsupported(), getAnswer("ShopType", "Butcher")], actions: [refer("Synthetic")] })]);
    expect(entry(result, 12).outcome).toEqual({ kind: "did not fire" });
    expect(entry(result, 12).conditions.map((item) => item.outcome.kind)).toEqual(["not evaluated", "false"]);
    expect(result.combined).toEqual([]);
    expect(result.questions).toEqual([]);
  });

  it("does not ask a question when another condition is false", () => {
    const result = run([rule(13, { conditions: [formula('[Agent.Group] = "A"'), getAnswer("ShopType", "Butcher")] }), rule(14)]);
    expect(entry(result, 13).outcome).toEqual({ kind: "did not fire" });
    expect(result.questions).toEqual([]);
    expect(entry(result, 14).outcome).toEqual({ kind: "fired" });
  });
});

describe("runRuleTest: endorsements", () => {
  it("changes hasEndorsement for later rules with Include Endorsement and Remove Endorsement", () => {
    const result = run([
      rule(30, { priority: 1, actions: [action("Include Endorsement", { EndorsementValue: "090A" })] }),
      rule(31, { priority: 2, conditions: [formula('[Record].HasEndorsement("090A")')] }),
      rule(32, { priority: 3, actions: [action("Remove Endorsement", { EndorsementValue: "084A" })] }),
      rule(33, { priority: 4, conditions: [formula('[Record].HasEndorsement("084A")')] }),
    ]);
    expect(entry(result, 31).outcome).toEqual({ kind: "fired" });
    expect(entry(result, 31).usedEndorsementChanges).toEqual([{ identifier: "090A", changedBy: [30] }]);
    expect(entry(result, 33).outcome).toEqual({ kind: "did not fire" });
    expect(entry(result, 33).usedEndorsementChanges).toEqual([{ identifier: "084A", changedBy: [32] }]);
    expect(result.combined.map((line) => line.kind)).toEqual(["endorsement-add", "endorsement-remove"]);
  });

  it("marks an add that a later remove replaces", () => {
    const result = run([
      rule(34, { priority: 1, actions: [action("Include Endorsement", { EndorsementValue: "090A" })] }),
      rule(35, { priority: 2, actions: [action("Remove Endorsement", { EndorsementValue: "090A" })] }),
    ]);
    expect(result.combined.map((line) => [line.ruleId, line.replacedBy])).toEqual([
      [34, 35],
      [35, undefined],
    ]);
  });
});

describe("runRuleTest: email actions", () => {
  const rules = () => [
    rule(80, { actions: [action("Send Email", { EmailTemplateSystemName: "SynthQuote" }), action("Send Email (Even if Referred)")] }),
  ];

  it('shows "may not send" for an email action without (Even if Referred) on a referred case', () => {
    const result = run(rules(), {}, { Referred: true });
    expect(result.combined.map((line) => [line.actionType, line.send])).toEqual([
      ["Send Email", "may not send"],
      ["Send Email (Even if Referred)", "would send"],
    ]);
    expect(result.combined[0].sendReason).toMatch(/referred/);
    expect(READINGS).toContain(REFERRED_EMAIL);
  });

  it('shows "would send" when the case is not referred and no rule refers it', () => {
    expect(run(rules()).combined.map((line) => line.send)).toEqual(["would send", "would send"]);
  });

  it('shows "may not send" when a rule of the test refers the case, and names that rule', () => {
    const result = run([...rules(), rule(81, { priority: 20, actions: [refer("Synthetic")] })]);
    expect(result.combined[0]).toMatchObject({ send: "may not send", sendReason: expect.stringMatching(/81/) });
  });

  it('shows "may not send" when a rule that is not evaluated may refer the case', () => {
    const result = run([...rules(), rule(82, { priority: 20, conditions: [unsupported()], actions: [refer("Synthetic")] })]);
    expect(result.combined[0]).toMatchObject({ send: "may not send", sendReason: expect.stringMatching(/82/) });
  });
});

describe("runRuleTest: the combined result", () => {
  it("lists each action of the rules that fired with its rule and its parameters from the record", () => {
    const result = run([
      rule(90, {
        actions: [
          refer("Synthetic refer"),
          action("Decline", { Reason: "Synthetic decline" }),
          action("Generate Document", { DocumentName: "Synthetic schedule", Visible: "" }),
          action("Set Fee", { QuestionName: "AdminFee", Fee: "25" }),
          action("Set Risk Group Commission", { RiskGroup: "1721", Commission: "15" }),
          action("Add Policy Tag", { Tag: "SYN" }),
        ],
      }),
      rule(91, { priority: 20, actions: [refer("Second refer")] }),
    ]);
    expect(result.combined.map((line) => [line.ruleId, line.kind, line.actionType])).toEqual([
      [90, "refer", "Refer"],
      [90, "decline", "Decline"],
      [90, "document", "Generate Document"],
      [90, "fee", "Set Fee"],
      [90, "commission", "Set Risk Group Commission"],
      [90, "other", "Add Policy Tag"],
      [91, "refer", "Refer"],
    ]);
    expect(result.combined[2].parameters).toEqual([{ name: "DocumentName", value: "Synthetic schedule" }]);
    expect(READINGS).toContain(COMBINED_RESULT);
  });
});

describe("runRuleTest: questions", () => {
  const rules = () => [
    rule(39, { priority: 1 }),
    rule(40, { priority: 2, conditions: [formula('[Agent.Group] = "A"')], actions: [refer("Synthetic agent")] }),
    rule(41, { priority: 3, actions: [action("Decline", { Reason: "Synthetic" })] }),
  ];

  it("stops the run at a rule that needs an answer, and returns the question", () => {
    const result = run(rules());
    expect(result.questions).toEqual(["Group"]);
    expect(result.stoppedAt).toBe(40);
    expect(result.trace.map((item) => item.rule.ruleId)).toEqual([39, 40]);
    expect(entry(result, 40).outcome).toEqual({ kind: "question", fields: ["Group"] });
    expect(result.coverage).toEqual({ rules: 3, fired: 1, didNotFire: 0, notEvaluated: 0, questions: 1, notReached: 1 });
  });

  it("completes the run with the answer of the person", () => {
    const result = run(rules(), { agentAnswers: new Map([["Group", "A"]]) });
    expect(result.questions).toEqual([]);
    expect(result.stoppedAt).toBeNull();
    expect(result.trace.map((item) => item.outcome.kind)).toEqual(["fired", "fired", "fired"]);
    expect(result.coverage).toEqual({ rules: 3, fired: 3, didNotFire: 0, notEvaluated: 0, questions: 0, notReached: 0 });
  });
});

describe("runRuleTest: coverage", () => {
  it("counts the rules that fired, did not fire, and were not evaluated", () => {
    const result = run([
      rule(1, { priority: 1 }),
      rule(2, { priority: 2, conditions: [getAnswer("ShopType", "Butcher")] }),
      rule(3, { priority: 3, conditions: [unsupported()] }),
      rule(4, { priority: 4, conditions: [] }),
    ]);
    expect(result.coverage).toEqual({ rules: 4, fired: 1, didNotFire: 1, notEvaluated: 2, questions: 0, notReached: 0 });
  });
});

describe("columnsOf and Get Table Column", () => {
  const set = setWithPages([
    question("Stock", "TableControl", [column("Kind"), column("Value")]),
    question("Premises", "MultiPage", [column("Address")]),
    question("Plain", "Text", [column("Inner")]),
  ]);

  it("gives the child form names of a table or multi-page question in question-set order", () => {
    const columns = columnsOf(set);
    expect(columns("Stock")).toEqual(["Kind", "Value"]);
    expect(columns("Premises")).toEqual(["Address"]);
    expect(columns("Plain")).toBeUndefined();
    expect(columns("Missing")).toBeUndefined();
  });

  it("gives no columns for a table with a column that has no form name", () => {
    const broken = setWithPages([question("Stock", "TableControl", [column("Kind"), column(null)])]);
    expect(columnsOf(broken)("Stock")).toBeUndefined();
  });

  it("passes the columns to the conditions", () => {
    const byIndex = condition("Get Table Column", { QuestionName: "Stock", ColumnIndex: "0" }, "Flour");
    expect(entry(run([rule(1, { conditions: [byIndex] })], { columns: columnsOf(set) }), 1).outcome).toEqual({ kind: "fired" });
    expect(entry(run([rule(1, { conditions: [byIndex] })]), 1).outcome.kind).toBe("not evaluated");
  });
});

describe("runRuleTest: a clean state for each run", () => {
  const rules = () => [
    rule(10, { priority: 1, actions: [setAnswer("ShopType", "Butcher"), action("Include Endorsement", { EndorsementValue: "090A" })] }),
    rule(40, { priority: 2, conditions: [formula('[Agent.Group] = "A"')], actions: [action("Remove Endorsement", { EndorsementValue: "090A" })] }),
    rule(11, { priority: 3, conditions: [getAnswer("ShopType", "Butcher"), formula('[Record].HasEndorsement("090A")')] }),
  ];

  it("gives the same result for two runs with the same inputs, and does not change the case read", () => {
    const source = read();
    const before = JSON.stringify(source);
    // One list of rules, because each call of rules() gives new condition and action ids.
    const list = rules();
    const first = runRuleTest(list, source, inputs({ agentAnswers: new Map([["Group", "B"]]) }));
    const second = runRuleTest(list, source, inputs({ agentAnswers: new Map([["Group", "B"]]) }));
    expect(second).toEqual(first);
    expect(JSON.stringify(source)).toBe(before);
    expect(entry(first, 11).outcome).toEqual({ kind: "fired" });
  });

  it("starts a run with a changed Agent answer from the case again", () => {
    const source = read();
    runRuleTest(rules(), source, inputs({ agentAnswers: new Map([["Group", "A"]]) }));
    const result = runRuleTest(rules(), source, inputs({ agentAnswers: new Map([["Group", "B"]]) }));
    expect(entry(result, 40).outcome).toEqual({ kind: "did not fire" });
    expect(entry(result, 11).outcome).toEqual({ kind: "fired" });
    expect(entry(result, 11).usedSetAnswers).toEqual([{ questionName: "ShopType", setBy: [10] }]);
    expect(entry(result, 11).usedEndorsementChanges).toEqual([{ identifier: "090A", changedBy: [10] }]);
  });
});

describe("runRuleTest: matrix values after an action", () => {
  const coverAbove = (name: string) => formula(`[${name}_Cover] > 0`);

  it.each([
    ["Set Cover", { QuestionName: "BuildingSI", Cover: "5000" }],
    ["Set Fee", { QuestionName: "BuildingSI", Fee: "25" }],
    ["Set Rate", { QuestionName: "BuildingSI", Rate: "2" }],
    ["Set Cover", { QuestionName: "Other", Cover: "5000", QuestionName1: "BuildingSI" }],
  ] as const)("makes the matrix values of the question unknown after a fired %s", (type, parameters) => {
    const result = run([
      rule(100, { priority: 1, actions: [action(type, parameters)] }),
      rule(101, { priority: 2, conditions: [coverAbove("BuildingSI")] }),
      rule(102, { priority: 3, conditions: [coverAbove("Contents")] }),
    ]);
    expect(entry(result, 101).outcome).toEqual({ kind: "not evaluated", reason: expect.stringMatching(/Rule 100/) });
    expect(entry(result, 101).usedMatrixChanges).toEqual([{ question: "BuildingSI", field: "cover", changedBy: [100] }]);
    expect(entry(result, 102).outcome).toEqual({ kind: "fired" });
    expect(READINGS).toContain(MATRIX_AFTER_ACTIONS);
  });

  it("makes the matrix values unknown after a Set Cover of a rule that is not evaluated", () => {
    const result = run([
      rule(100, { priority: 1, conditions: [unsupported()], actions: [action("Set Cover", { QuestionName: "BuildingSI", Cover: "1" })] }),
      rule(101, { priority: 2, conditions: [coverAbove("BuildingSI")] }),
    ]);
    expect(entry(result, 101).outcome).toEqual({ kind: "not evaluated", reason: expect.stringMatching(/Rule 100/) });
  });

  it("makes the matrix values of a row cell unknown after a Set Cover of its table", () => {
    const result = run([
      rule(100, { priority: 1, actions: [action("Set Cover", { QuestionName: "Stock", Cover: "1" })] }),
      rule(101, { priority: 2, conditions: [formula("[Stock_Value_Row#0_Cover] > 0")] }),
    ]);
    expect(entry(result, 101).outcome).toEqual({ kind: "not evaluated", reason: expect.stringMatching(/Rule 100/) });
  });

  it("makes the matrix values of a question unknown after a Set Answer of that question", () => {
    const result = run([
      rule(100, { priority: 1, actions: [setAnswer("BuildingSI", "500")] }),
      rule(101, { priority: 2, conditions: [coverAbove("BuildingSI")] }),
      rule(102, { priority: 3, conditions: [coverAbove("Contents")] }),
    ]);
    expect(entry(result, 101).outcome).toEqual({ kind: "not evaluated", reason: expect.stringMatching(/Rule 100/) });
    expect(entry(result, 102).outcome).toEqual({ kind: "fired" });
  });

  it.each([
    ["Set Risk Group Commission", { RiskGroup: "1721", Commission: "15" }],
    ["Set Fee", { QuestionName: "BuildingSI", Fee: "25" }],
  ] as const)("makes every later result unknown after %s, and keeps the cover of another question", (type, parameters) => {
    const result = run([
      rule(100, { priority: 1, actions: [action(type, parameters)] }),
      rule(101, { priority: 2, conditions: [formula("[Contents_Result] > 0")] }),
      rule(102, { priority: 3, conditions: [coverAbove("Contents")] }),
    ]);
    expect(entry(result, 101).outcome).toEqual({ kind: "not evaluated", reason: expect.stringMatching(/Rule 100/) });
    expect(entry(result, 101).usedMatrixChanges).toEqual([{ question: "Contents", field: "result", changedBy: [100] }]);
    expect(entry(result, 102).outcome).toEqual({ kind: "fired" });
  });

  it("makes every later result unknown after a commission action of a rule that is not evaluated", () => {
    const result = run([
      rule(100, { priority: 1, conditions: [unsupported()], actions: [action("Set Risk Group Commission", { RiskGroup: "1721", Commission: "15" })] }),
      rule(101, { priority: 2, conditions: [formula("[Contents_Result] > 0")] }),
    ]);
    expect(entry(result, 101).outcome).toEqual({ kind: "not evaluated", reason: expect.stringMatching(/Rule 100/) });
  });
});

describe("runRuleTest: a line that a later rule may replace", () => {
  it("marks a fired line that a later rule that is not evaluated may replace", () => {
    const result = run([
      rule(110, { priority: 1, actions: [setAnswer("ShopType", "Butcher"), action("Include Endorsement", { EndorsementValue: "090A" })] }),
      rule(111, {
        priority: 2,
        conditions: [unsupported()],
        actions: [setAnswer("ShopType", "Grocer"), action("Remove Endorsement", { EndorsementValue: "090a" })],
      }),
      rule(112, { priority: 3, actions: [action("Remove Endorsement", { EndorsementValue: "084A" })] }),
    ]);
    expect(result.combined.map((line) => [line.ruleId, line.mayBeReplacedBy])).toEqual([
      [110, [111]],
      [110, [111]],
      [112, undefined],
    ]);
  });

  it("does not mark a line for a rule that is not evaluated after the rule that replaces it", () => {
    const result = run([
      rule(120, { priority: 1, actions: [setAnswer("ShopType", "Butcher")] }),
      rule(121, { priority: 2, actions: [setAnswer("ShopType", "Grocer")] }),
      rule(122, { priority: 3, conditions: [unsupported()], actions: [setAnswer("ShopType", "Baker")] }),
    ]);
    expect(result.combined.map((line) => [line.ruleId, line.replacedBy, line.mayBeReplacedBy])).toEqual([
      [120, 121, undefined],
      [121, undefined, [122]],
    ]);
  });
});

describe("runRuleTest: the fact names that a rule reads", () => {
  it("names a Set Answer of a deleted-row flag for a condition on the rows, and not for Table Row Count", () => {
    const rows = condition("Get Multipage Child (by name)", { QuestionName: "Stock", ColumnName: "Kind" }, "Flour");
    const count = condition("Table Row Count", { QuestionName: "Stock" }, "1");
    const result = run([
      rule(130, { priority: 1, actions: [setAnswer("Stock_DeletedTableRow_Row#0", "false"), setAnswer("Stock_DeletedRowCount", "0")] }),
      rule(131, { priority: 2, conditions: [rows] }),
      rule(132, { priority: 3, conditions: [count] }),
    ]);
    expect(entry(result, 131).usedSetAnswers).toEqual([
      { questionName: "Stock_DeletedRowCount", setBy: [130] },
      { questionName: "Stock_DeletedTableRow_Row#0", setBy: [130] },
    ]);
    expect(entry(result, 132).usedSetAnswers).toEqual([]);
  });
});

describe("runRuleTest: a table that the case does not hold", () => {
  it("does not fire a rule with a row condition on the table, and reads its row count as 0", () => {
    const rows = condition("Get Multipage Child (by name)", { QuestionName: "NoTable", ColumnName: "Kind" }, "Flour", "Not_Equal_To");
    const count = condition("Table Row Count", { QuestionName: "NoTable" }, "0");
    const result = run([rule(140, { priority: 1, conditions: [rows] }), rule(141, { priority: 2, conditions: [count] })]);
    expect(entry(result, 140).outcome).toEqual({ kind: "did not fire" });
    expect(entry(result, 141).outcome).toEqual({ kind: "fired" });
  });

  it("names the earlier rule that set an answer of the table, when the table count is then not known", () => {
    const count = condition("Table Row Count", { QuestionName: "NewTable" }, "0");
    const result = run([
      rule(142, { priority: 1, actions: [setAnswer("NewTable_Item_Row#0", "1")] }),
      rule(143, { priority: 2, conditions: [count] }),
    ]);
    expect(entry(result, 143).outcome.kind).toBe("not evaluated");
    expect(entry(result, 143).usedSetAnswers).toEqual([{ questionName: "NewTable_Item_Row#0", setBy: [142] }]);
  });
});

describe("runRuleTest: totals and commission after an action", () => {
  const above = (reference: string) => formula(`[${reference}] > 0`);

  it.each([
    ["that fired", [always()]],
    ["that is not evaluated", [unsupported()]],
  ] as const)("makes the rates and covers of the risk group unknown after a commission action of a rule %s", (_, conditions) => {
    const result = run([
      rule(100, { priority: 1, conditions: [...conditions], actions: [action("Set Risk Group Commission", { RiskGroup: "1721", Commission: "15" })] }),
      rule(101, { priority: 2, conditions: [above("CommissionFromInsurer_1721_Rate")] }),
      rule(102, { priority: 3, conditions: [above("Commission_1721_IndexLevel0_Rate")] }),
      rule(103, { priority: 4, conditions: [above("Commission_1721_IndexLevel0_Cover")] }),
      rule(104, { priority: 5, conditions: [above("CommissionFromInsurer_1800_Rate")] }),
      rule(105, { priority: 6, conditions: [above("Contents_Cover")] }),
    ]);
    for (const id of [101, 102, 103]) {
      expect(entry(result, id).outcome).toEqual({ kind: "not evaluated", reason: expect.stringMatching(/Rule 100/) });
    }
    expect(entry(result, 101).usedMatrixChanges).toEqual([{ question: "CommissionFromInsurer_1721", field: "rate", changedBy: [100] }]);
    expect(entry(result, 104).outcome).toEqual({ kind: "fired" });
    expect(entry(result, 105).outcome).toEqual({ kind: "fired" });
  });

  it("makes every rate and cover unknown after a commission action with no RiskGroup", () => {
    const result = run([
      rule(100, { priority: 1, actions: [action("Set Risk Group Insurer Commission", { Commission: "15" })] }),
      rule(101, { priority: 2, conditions: [above("CommissionFromInsurer_1800_Rate")] }),
      rule(102, { priority: 3, conditions: [above("Contents_Cover")] }),
    ]);
    expect(entry(result, 101).outcome).toEqual({ kind: "not evaluated", reason: expect.stringMatching(/Rule 100/) });
    expect(entry(result, 102).outcome).toEqual({ kind: "not evaluated", reason: expect.stringMatching(/Rule 100/) });
  });

  it.each([
    ["that fired", [always()]],
    ["that is not evaluated", [unsupported()]],
  ] as const)("makes every later result unknown after a Set Answer of a rule %s", (_, conditions) => {
    const result = run([
      rule(100, { priority: 1, conditions: [...conditions], actions: [setAnswer("ShopType", "Butcher")] }),
      rule(101, { priority: 2, conditions: [above("TotalPremium_Result")] }),
    ]);
    expect(entry(result, 101).outcome).toEqual({ kind: "not evaluated", reason: expect.stringMatching(/Rule 100/) });
    expect(entry(result, 101).usedMatrixChanges).toEqual([{ question: "TotalPremium", field: "result", changedBy: [100] }]);
  });

  it("makes every later result unknown after a Set Excess", () => {
    const result = run([
      rule(100, { priority: 1, actions: [action("Set Excess", { QuestionName: "BuildingSI", Excess: "250" })] }),
      rule(101, { priority: 2, conditions: [above("TotalPremium_Result")] }),
    ]);
    expect(entry(result, 101).outcome).toEqual({ kind: "not evaluated", reason: expect.stringMatching(/Rule 100/) });
  });

  it("records the commission, Set Answer, and name rules in the reading", () => {
    expect(MATRIX_AFTER_ACTIONS.reading).toMatch(/RiskGroup/);
    expect(MATRIX_AFTER_ACTIONS.reading).toMatch(/Set Excess/);
    expect(MATRIX_AFTER_ACTIONS.reading).toMatch(/After a Set Answer of a question, the matrix values of that question and every result value are unknown/);
    expect(MATRIX_AFTER_ACTIONS.reading).toMatch(/first underscore/);
  });
});

describe("runRuleTest: two actions of one rule", () => {
  it("does not mark a line as replaced by its own rule", () => {
    const result = run([rule(70, { actions: [setAnswer("ShopType", "Butcher"), setAnswer("ShopType", "Grocer")] })]);
    expect(result.combined.map((line) => [line.ruleId, line.replacedBy])).toEqual([
      [70, undefined],
      [70, undefined],
    ]);
  });
});

describe("runRuleTest: the insurer check and the record type", () => {
  it("runs with no insurer when the only named-insurer rule at the status is for another record type", () => {
    const result = run([rule(1), rule(2, { insurerId: 41, caseRecordType: "Renewal" })], { insurerId: null });
    expect(result.refused).toBeNull();
    expect(result.trace.map((item) => item.rule.ruleId)).toEqual([1]);
  });

  it("refuses with no insurer when the case has no record type and a named-insurer rule is under a named record type", () => {
    const result = run([rule(1), rule(2, { insurerId: 41, caseRecordType: "Renewal" })], { insurerId: null }, { Type: undefined });
    expect(result.refused).toMatch(/Choose the insurer/);
  });

  it("refuses with no insurer when the person includes a switched-off rule under a named insurer", () => {
    const rules = [rule(1), rule(2, { insurerId: 41, enabled: false })];
    expect(run(rules, { insurerId: null }).refused).toBeNull();
    expect(run(rules, { insurerId: null, includeRuleIds: [2] }).refused).toMatch(/Choose the insurer/);
    expect(run(rules, { insurerId: null, includeSwitchedOff: true }).refused).toMatch(/Choose the insurer/);
  });

  it("gives no notApplied reasons for a refused test", () => {
    const result = run([rule(1), rule(2, { insurerId: 41 })], { insurerId: null, includeRuleIds: [999] });
    expect(result.refused).toMatch(/Choose the insurer/);
    expect(result.notApplied).toEqual([]);
  });
});

