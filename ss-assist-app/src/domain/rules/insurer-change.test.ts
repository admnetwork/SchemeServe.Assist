import { describe, expect, it } from "vitest";
import { insurerChange } from "./insurer-change";
import type { Rule } from "./types";

// Synthetic rules. No value comes from inputs/.
function rule(ruleId: number, fields: Partial<Rule> = {}): Rule {
  return {
    ruleId,
    schemeId: 55,
    insurerId: 41,
    enabled: true,
    priority: 10,
    caseRecordType: "All",
    caseRecordStatus: "Quotation",
    masterAccountId: 7,
    conditions: [
      {
        conditionId: ruleId * 10,
        conditionTypeId: 3,
        conditionTypeName: "Get Answer",
        operator: { known: true, name: "Equal_To" },
        testValue: "Yes",
        parameters: [{ parameterValueId: ruleId * 100, name: "QuestionName", value: "SynthFlatRoof" }],
      },
    ],
    actions: [],
    ...fields,
  };
}

const names = new Map([
  [41, "Synth Insurer A"],
  [42, "Synth Insurer B"],
]);

const rules: Rule[] = [
  rule(1, { insurerId: 41, caseRecordStatus: "Pending" }),
  rule(2, { insurerId: 41, caseRecordStatus: "Quotation" }),
  rule(3, { insurerId: 41, caseRecordStatus: "On Cover", caseRecordType: "Renewal" }),
  rule(4, { insurerId: 41, caseRecordStatus: "Quotation", enabled: false }),
  rule(5, { insurerId: 42, caseRecordStatus: "Quotation" }),
  rule(6, { insurerId: 0, caseRecordStatus: "Quotation" }),
  rule(7, { insurerId: 42, caseRecordStatus: "Pending", enabled: false }),
];

describe("insurerChange run-off", () => {
  it("lists the switched-on rules under the insurer, by status in run order, with no fixed reason on each line", () => {
    const { lines, switchedOffLeftOut } = insurerChange(rules, { mode: "run-off", from: 41 }, names);
    expect(switchedOffLeftOut).toBe(1);
    expect(lines.map((line) => line.ruleId)).toEqual([2, 1, 3]);
    for (const line of lines) expect(line.reason).toBeNull();
  });

  it("gives an empty list for an insurer with no switched-on rule", () => {
    expect(insurerChange(rules, { mode: "run-off", from: 99 }, names)).toEqual({ lines: [], switchedOffLeftOut: 0 });
  });
});

describe("insurerChange add", () => {
  it("lists the switched-on rules under from with no equal rule under to, with a reason only when it is not a fixed text", () => {
    const { lines, switchedOffLeftOut } = insurerChange(rules, { mode: "add", from: 41, to: 42 }, names);
    expect(switchedOffLeftOut).toBe(1);
    // Rule 2 matches rule 5. Rule 1 has a switched-off twin (rule 7) under 42 only, so it stays on the list.
    expect(lines.map((line) => line.ruleId)).toEqual([1, 3]);
    for (const line of lines) expect(line.reason).toBeNull();
  });

  it("names the rule under the new insurer that differs in a value", () => {
    const set = [
      rule(1, { insurerId: 41 }),
      rule(2, { insurerId: 42, conditions: [{ ...rule(0).conditions[0], conditionId: 20, testValue: "No" }] }),
    ];
    const [line] = insurerChange(set, { mode: "add", from: 41, to: 42 }, names).lines;
    expect(line.ruleId).toBe(1);
    expect(line.reason).toBe("Rule 2 under Synth Insurer B has the same conditions and actions, with another value.");
  });

  it("gives the status, the record type, and the rule on each line", () => {
    const [line] = insurerChange(rules, { mode: "add", from: 41, to: 42 }, names).lines.filter((l) => l.ruleId === 3);
    expect(line).toMatchObject({ ruleId: 3, status: "On Cover", recordType: "Renewal" });
    expect(line.rule.ruleId).toBe(3);
  });

  it("treats an equal switched-on rule under any insurer as already there for the new insurer", () => {
    const set = [
      rule(1, { insurerId: 41, caseRecordStatus: "NTU" }),
      rule(2, { insurerId: 0, caseRecordStatus: "NTU" }),
      rule(3, { insurerId: 41, caseRecordStatus: "Lapsed" }),
      rule(4, { insurerId: 0, caseRecordStatus: "Lapsed", enabled: false }),
    ];
    expect(insurerChange(set, { mode: "add", from: 41, to: 42 }, names).lines.map((l) => l.ruleId)).toEqual([3]);
  });

  it("does not let a rule that an any-insurer rule covers take the pair of a missing rule", () => {
    const cond = (id: number, testValue: string) => [{ ...rule(0).conditions[0], conditionId: id, testValue }];
    const set = [
      rule(1, { insurerId: 41 }),
      rule(2, { insurerId: 41, conditions: cond(20, "Maybe") }),
      rule(3, { insurerId: 0 }),
      rule(4, { insurerId: 42, conditions: cond(40, "No") }),
    ];
    const { lines } = insurerChange(set, { mode: "add", from: 41, to: 42 }, names);
    expect(lines.map((line) => [line.ruleId, line.reason])).toEqual([[2, "Rule 4 under Synth Insurer B has the same conditions and actions, with another value."]]);
  });

  it("keeps the case of an insurer name and names an insurer with no name by its id", () => {
    const set = [rule(1, { insurerId: 41 }), rule(2, { insurerId: 77, conditions: [{ ...rule(0).conditions[0], conditionId: 20, testValue: "No" }] })];
    const lower = new Map([[77, "synth lower insurer"]]);
    expect(insurerChange(set, { mode: "add", from: 41, to: 77 }, lower).lines[0].reason).toBe(
      "Rule 2 under synth lower insurer has the same conditions and actions, with another value.",
    );
    expect(insurerChange(set, { mode: "add", from: 41, to: 77 }, new Map()).lines[0].reason).toBe(
      "Rule 2 under insurer 77 has the same conditions and actions, with another value.",
    );
  });
});
