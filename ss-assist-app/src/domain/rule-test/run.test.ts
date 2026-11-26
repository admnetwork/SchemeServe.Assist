import { describe, expect, it } from "vitest";
import { column, question, setWithPages } from "../../../test/question-set-builder";
import {
  ALL_CONDITIONS,
  COMBINED_RESULT,
  NOT_EVALUATED_ACTIONS,
  READINGS,
  REFERRED_EMAIL,
  RULES_THAT_APPLY,
  SET_ANSWER_VALUE,
} from "../rules/readings";
import type { Rule, RuleAction, RuleCondition, RuleOperator } from "../rules/types";
import type { CaseRead } from "./case";
import type { ConditionOutcome } from "./conditions";
import { caseFacts } from "./facts";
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

function read(fields: Partial<CaseRead["record"]> = {}): CaseRead {
  return {
    record: {
      caseRecordId: 1,
      schemeId: 55,
      status: "Quotation",
      type: "First Premium",
      inceptionDate: "2026-01-01T00:00:00",
      expiryDate: "2026-12-31T00:00:00",
      riskGroupIds: [1721],
      referred: false,
      ...fields,
    },
    answers: [
      { questionName: "ShopType", value: "Bakery" },
      { questionName: "Stock_Kind_Row#0", value: "Flour" },
      { questionName: "Stock_RowCount", value: "1" },
    ],
    matrix: { riskGroups: [{ riskGroupId: 1721, insurerId: 41, questions: [] }] },
    endorsements: [{ endorsementId: 1, identifier: "084A", deleted: false }],
  };
}

const NOW = new Date("2026-11-26T10:00:00Z");

function inputs(fields: Partial<RuleTestInputs> = {}): RuleTestInputs {
  return { recordType: "First Premium", status: "Quotation", insurerId: 41, referred: false, ...fields };
}

function run(rules: Rule[], fields: Partial<RuleTestInputs> = {}): RuleTestResult {
  const testInputs = inputs(fields);
  const facts = caseFacts(read({ referred: testInputs.referred }), {
    status: testInputs.status,
    insurerId: testInputs.insurerId,
    insurerName: "Synthetic Re",
    now: NOW,
  });
  return runRuleTest(rules, facts, testInputs);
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

  it("does not evaluate a rule under a named insurer when the test has no insurer", () => {
    const result = run([rule(1), rule(2, { insurerId: 41 })], { insurerId: null });
    expect(entry(result, 1).outcome).toEqual({ kind: "fired" });
    expect(entry(result, 2).outcome).toEqual({ kind: "not evaluated", reason: expect.stringMatching(/insurer/) });
  });

  it("does not evaluate a rule under a named record type when the case has no record type", () => {
    const result = run([rule(1), rule(2, { caseRecordType: "First Premium" })], { recordType: null });
    expect(entry(result, 1).outcome).toEqual({ kind: "fired" });
    expect(entry(result, 2).outcome).toEqual({ kind: "not evaluated", reason: expect.stringMatching(/record type/) });
  });

  it("records the reading of the rules that apply", () => {
    expect(READINGS).toContain(RULES_THAT_APPLY);
    expect(RULES_THAT_APPLY.reading).toMatch(/enabled|switched on/);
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
    const result = run(rules(), { referred: true });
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
