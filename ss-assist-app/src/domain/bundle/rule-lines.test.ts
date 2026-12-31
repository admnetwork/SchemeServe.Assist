import { describe, expect, it } from "vitest";
import { reviewSet } from "../../../test/rules-review";
import { planUnitKey, type ImportPlan } from "./import-plan";
import { mappingKey, type Mapping } from "./mapping";
import { questionSetRecords } from "./question-set";
import { ruleRecord } from "./rules";
import { RULE_LINE_TEXT, ruleLines } from "./rule-lines";
import type { BundleRecord } from "./types";

// The rules of an import step in words (slice 18 Task 9). All values are synthetic.

type Json = Record<string, unknown>;
const parameters = (values: Json) => Object.entries(values).map(([name, value], index) => ({ parameterValueId: 7000 + index, name, value }));
const CONDITION = { conditionId: 1, conditionTypeId: 4, conditionTypeName: "Get Answer", operator: "Greater_Than", testValue: "20", parameters: parameters({ QuestionName: "Dogs" }) };
const REFER = { actionId: 2, actionTypeId: 6, actionTypeName: "Refer", parameters: parameters({ AuthLevel: "9", Reason: "Many dogs" }) };

function record(ruleId: number, fields: Json = {}, riskGroups: readonly number[] = []): BundleRecord {
  const read = ruleRecord({ ruleId, schemeId: 0, masterAccountId: 0, insurerId: 0, enabled: true, priority: 3, caseRecordType: "All", caseRecordStatus: "Quotation", conditions: [CONDITION], actions: [REFER], ...fields }, new Set(riskGroups));
  if (!read.ok) throw new Error(read.reason);
  return read.record;
}

const { records: SET } = questionSetRecords(reviewSet());

function linesOf(rules: readonly BundleRecord[], more: Partial<ImportPlan> = {}, target: Partial<Parameters<typeof ruleLines>[0]> = {}) {
  const plan = { unitSteps: Object.fromEntries(rules.map(({ unit }) => [planUnitKey(unit), [5]])), leftOut: [], insurers: [], ...more } as unknown as ImportPlan;
  return ruleLines({ plan, step: 5, records: [...SET, ...rules], toPlain: (html) => html.replace(/<[^>]*>/g, ""), ...target });
}

describe("ruleLines", () => {
  it("gives the rule, its level, its reason, and when it runs, with the text of the question", () => {
    expect(linesOf([record(1)])).toEqual([
      { key: planUnitKey({ kind: "rule", sourceId: 1 }), text: 'Rule 1: Refers when the answer to “The Dogs” is over 20. Refers the case to an underwriter, at authority level 9. Reason: "Many dogs". Any insurer, record type All, status Quotation, on, priority 3.' },
    ]);
  });

  it("names the insurer, and says when a rule is off", () => {
    const insurers = [{ key: mappingKey("insurer", 5), name: "Synth Insurer", open: false }];
    const [line] = linesOf([record(1, { insurerId: 5, enabled: false })], { insurers });
    expect(line!.text).toContain("Insurer Synth Insurer, record type All, status Quotation, off");
  });

  it("names the column of a total by its text", () => {
    const total = { ...CONDITION, conditionTypeName: "Table Column Total", parameters: parameters({ QuestionName: "Kennels", ColumnIndex: "0" }) };
    expect(linesOf([record(1, { conditions: [total] })])[0]!.text).toMatch(/total of .*The Name/);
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

  // Review R3 of Task 9. The write sends the id of the target, so the line never shows the id of the source as if it were the target.
  it("names a lookup and a risk group, and never shows their source ids", () => {
    const inFile = { ...CONDITION, operator: "In_File", testValue: "3301" };
    // The import maps the number of a commission name, and the risk group of a commission action (rules.ts).
    const token = { ...CONDITION, operator: "Equal_To", testValue: "9501", parameters: parameters({ QuestionName: "Commission_9501" }) };
    const commission = { ...REFER, actionTypeId: 1, actionTypeName: "Set Risk Group Commission", parameters: parameters({ RiskGroup: "9501", Commission: "5" }) };
    const mapping = (idKind: "lookup" | "risk-group", sourceId: number, name: string, target?: string) => ({ key: mappingKey(idKind, sourceId), idKind, sourceId, name, candidates: [], state: "matched", ...(target ? { target: { id: 77, name: target } } : {}) }) as unknown as Mapping;
    const mappings = [mapping("lookup", 3301, "Source Rates", "Target Rates"), mapping("risk-group", 9501, "Buildings")];
    const rules = [record(1, { conditions: [inFile] }), record(2, { conditions: [token], actions: [commission] }, [9501])];
    const [file, group] = linesOf(rules, {}, { mappings });
    expect(file!.text).toContain("is in the file Target Rates");
    expect(file!.text).not.toContain("3301");
    expect(group!.text).toContain('Commission_"Buildings" is 9501');
    expect(group!.text).toMatch(/risk group Buildings/);
    const [full, inside] = linesOf([record(3, { conditions: [{ ...inFile, testValue: "DATALOOKUP_ID_3301" }] }), record(4, { conditions: [{ ...CONDITION, testValue: "x DATALOOKUP_ID_3301 y" }] })], {}, { mappings });
    expect(full!.text).toContain("is in the file Target Rates");
    expect(inside!.text).toContain('x DATALOOKUP_ID_"Target Rates" y');
    // With no name, the line says that the id is the one of the source.
    expect(linesOf([rules[0]!])[0]!.text).toContain("lookup 3301 of the source");
  });

  it("names the target insurer that the person mapped (review O2)", () => {
    const mappings = [{ key: mappingKey("insurer", 5), idKind: "insurer", sourceId: 5, name: "Source Insurer", candidates: [], state: "matched", target: { id: 9, name: "Target Insurer" } }] as unknown as Mapping[];
    expect(linesOf([record(1, { insurerId: 5 })], {}, { mappings })[0]!.text).toContain("Insurer Target Insurer,");
  });

  it("uses the question texts of the target in an import to an existing scheme (review O1)", () => {
    const set = reviewSet();
    const targetSet = { ...set, questionPages: set.questionPages.map((one) => ({ ...one, questions: one.questions.map((item) => (item.formName === "Dogs" ? { ...item, text: "Target dogs" } : item)) })) };
    expect(linesOf([record(1)], {}, { targetSet })[0]!.text).toContain("“Target dogs”");
    // The target has no such question, and the import does not add its page. The words then have the form name.
    const none = { ...targetSet, questionPages: targetSet.questionPages.slice(1) };
    expect(linesOf([record(1)], {}, { targetSet: none })[0]!.text).toContain("the answer to Dogs");
    const page = SET.find(({ unit }) => unit.kind === "page")!;
    const addedPages = { pages: [{ key: planUnitKey(page.unit), sourceId: page.unit.sourceId, label: "" }] } as unknown as ImportPlan["addedPages"];
    expect(linesOf([record(1)], { addedPages }, { targetSet: none })[0]!.text).toContain("“The Dogs”");
  });
});
