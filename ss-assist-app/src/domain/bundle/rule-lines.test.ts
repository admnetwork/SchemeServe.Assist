import { describe, expect, it } from "vitest";
import type { ImportPlan } from "./import-plan";
import { planUnitKey } from "./import-plan";
import { mappingKey } from "./mapping";
import { ruleRecord } from "./rules";
import { RULE_LINE_TEXT, ruleLines } from "./rule-lines";
import type { BundleRecord } from "./types";

// The rules of an import step in words (slice 18 Task 9). All values are synthetic.

type Json = Record<string, unknown>;
const parameters = (values: Json) => Object.entries(values).map(([name, value], index) => ({ parameterValueId: 7000 + index, name, value }));
const CONDITION = { conditionId: 1, conditionTypeId: 4, conditionTypeName: "Get Answer", operator: "Greater_Than", testValue: "20", parameters: parameters({ QuestionName: "Dogs" }) };
const REFER = { actionId: 2, actionTypeId: 6, actionTypeName: "Refer", parameters: parameters({ AuthLevel: "9", Reason: "Many dogs" }) };

function record(ruleId: number, fields: Json = {}): BundleRecord {
  const read = ruleRecord({ ruleId, schemeId: 0, masterAccountId: 0, insurerId: 0, enabled: true, priority: 3, caseRecordType: "All", caseRecordStatus: "Quotation", conditions: [CONDITION], actions: [REFER], ...fields });
  if (!read.ok) throw new Error(read.reason);
  return read.record;
}

const column = { formName: "Total", text: "Sum insured", controlType: "Money" };
const page: BundleRecord = { unit: { kind: "page", sourceId: "p-1" }, sourceIds: [], body: { questionPageId: "p-1", pageTitle: "Risk", questions: [{ name: "Dogs", formName: "Dogs", text: "<b>How many dogs?</b>", controlType: "Number" }, { name: "Homes", formName: "Homes", text: "Homes", controlType: "MultiPage", columns: [column] }] } };
const settings: BundleRecord = { unit: { kind: "question-set", sourceId: 1 }, sourceIds: [], body: { riskGroups: [], pageTriggers: [] } };

function linesOf(rules: readonly BundleRecord[], more: Partial<ImportPlan> = {}) {
  const plan = { unitSteps: Object.fromEntries(rules.map(({ unit }) => [planUnitKey(unit), [5]])), leftOut: [], insurers: [], ...more } as unknown as ImportPlan;
  return ruleLines({ plan, step: 5, records: [settings, page, ...rules], toPlain: (html) => html.replace(/<[^>]*>/g, "") });
}

describe("ruleLines", () => {
  it("gives the rule, its level, its reason, and when it runs, with the text of the question", () => {
    expect(linesOf([record(1)])).toEqual([
      { key: planUnitKey({ kind: "rule", sourceId: 1 }), text: 'Rule 1: Refers when the answer to “How many dogs?” is over 20. Refers the case to an underwriter with authority level 9. Reason: "Many dogs". Any insurer, record type All, status Quotation, on, priority 3.' },
    ]);
  });

  it("names the insurer, and says when a rule is off", () => {
    const insurers = [{ key: mappingKey("insurer", 5), name: "Synth Insurer", open: false }];
    const [line] = linesOf([record(1, { insurerId: 5, enabled: false })], { insurers });
    expect(line!.text).toContain("Insurer Synth Insurer, record type All, status Quotation, off");
  });

  it("names the column of a total by its text", () => {
    const total = { ...CONDITION, conditionTypeName: "Table Column Total", parameters: parameters({ QuestionName: "Homes", ColumnIndex: "0" }) };
    expect(linesOf([record(1, { conditions: [total] })])[0]!.text).toContain("Sum insured");
  });

  it("gives the raw form of a rule that has no words, and leaves no rule out", () => {
    const odd = { ...REFER, actionTypeName: "Synth Action", parameters: parameters({ Thing: "Kettle" }) };
    const lines = linesOf([record(1, { actions: [odd] }), record(2)]);
    expect(lines).toHaveLength(2);
    expect(lines[0]!.text).toContain(RULE_LINE_TEXT.raw);
    expect(lines[0]!.text).toMatch(/Dogs.*20.*Synth Action.*Kettle/);
    const broken: BundleRecord = { ...record(3), body: { conditions: "none" } };
    expect(linesOf([broken])[0]!.text).toContain(RULE_LINE_TEXT.unreadable);
  });

  it("leaves out a rule of another step and a rule that is left out, and shows the priority and the question name of the write", () => {
    const [first, second, third] = [record(1), record(2), record(3)];
    const key = (one: BundleRecord) => planUnitKey(one.unit);
    const lines = linesOf([first, second, third], {
      unitSteps: { [key(first)]: [5], [key(second)]: [6], [key(third)]: [5] },
      leftOut: [{ key: key(third), label: "Rule 3", by: "you", reason: "" }],
      ruleMatch: { rows: [], unverified: [], targetRuleIds: [], priorities: { [key(first)]: 44 }, setByYou: [] },
      questions: { rows: [], map: { Dogs: "Hounds" }, cleared: [] },
    } as unknown as Partial<ImportPlan>);
    expect(lines).toHaveLength(1);
    expect(lines[0]!.text).toMatch(/Hounds.*priority 44/);
  });
});
