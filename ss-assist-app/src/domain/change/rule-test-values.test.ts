import { describe, expect, it } from "vitest";
import { column, question, setWithPages } from "../../../test/question-set-builder";
import type { QuestionSet } from "../question-set/types";
import type { Rule } from "../rules/types";
import { applyChange } from "./apply";
import type { ChangeSystemId, OneChange } from "./one-change";
import { planRuleTestValues } from "./rule-test-values";
import { findSystemIdReferences, type OutsideReads } from "./system-id-references";

// The rule test values of a system id change, slice 15 Task 6. Plan: docs/specs/doing/slice-15-system-id-change-plan.md,
// Task 6. Core can patch the condition testValue only (Core issue R2). All names are synthetic.

// Page 1: a Text question Shop, a MultiPage Premises with the columns Address and Floor, and a Text question Bravo.
function ruleSet(): QuestionSet {
  return setWithPages([
    question("Shop", "Text"),
    question("Premises", "MultiPage", [column("Address", "Text"), column("Floor", "Text")]),
    question("Bravo", "Text"),
  ]);
}

// One rule with one condition for each test value. Condition n of rule r has the id r * 10 + n.
function rule(ruleId: number, testValues: (string | null)[], questionName = "Bravo"): Rule {
  return {
    ruleId,
    schemeId: 1,
    insurerId: 0,
    enabled: true,
    priority: 1,
    caseRecordType: null,
    caseRecordStatus: null,
    masterAccountId: 7,
    conditions: testValues.map((testValue, index) => ({
      conditionId: ruleId * 10 + index,
      conditionTypeId: 1,
      conditionTypeName: "Get Answer",
      operator: { known: true, name: "Equal_To" },
      testValue,
      parameters: [{ parameterValueId: ruleId * 100 + index, name: "QuestionName", value: questionName }],
    })),
    actions: [],
  };
}

function change(formName: string, newName: string, columnName?: string): ChangeSystemId {
  return { op: "change-system-id", formName, newName, ...(columnName === undefined ? {} : { column: columnName }) };
}

function oldId(item: ChangeSystemId): string {
  return item.column === undefined ? item.formName : `${item.formName}_${item.column}`;
}

// Apply the changes as one group, find the references in the rules, and plan the test values.
function plan(changes: ChangeSystemId[], rules: Rule[], set = ruleSet()) {
  const group: OneChange = { op: "change-system-ids", items: changes.map((item, index) => ({ item: index + 1, change: item })) };
  const applied = applyChange(set, group);
  if (!applied.ok) throw new Error(`The group does not apply: ${JSON.stringify(applied.problems)}`);
  const reads: OutsideReads = {
    rules: { status: "read", records: rules },
    ratings: { status: "read", records: [] },
    endorsements: { status: "read", records: [] },
    emailTemplates: { status: "read", records: [] },
    documentTemplates: { status: "read", records: [] },
  };
  const found = findSystemIdReferences(set, changes.map(oldId), reads);
  return planRuleTestValues(set, applied.set, rules, found.references);
}

describe("planRuleTestValues", () => {
  it("changes a test value that is the old system id, with the value from the record as before", () => {
    const result = plan([change("Shop", "Trading")], [rule(12, ["Shop"])]);
    expect(result).toEqual({ edits: [{ ruleId: 12, conditionId: 120, before: "Shop", after: "Trading" }], problems: [] });
  });

  it("matches the old system id with no case, as the finder does", () => {
    const result = plan([change("Shop", "Trading")], [rule(12, ["shop"])]);
    expect(result.edits).toEqual([{ ruleId: 12, conditionId: 120, before: "shop", after: "Trading" }]);
  });

  it("changes each token of a test value and keeps the other text and a fill-in token", () => {
    const result = plan([change("Shop", "Trading")], [rule(13, ["##[Shop_Value]## [Amount] [Shop]"])]);
    expect(result.edits).toEqual([{ ruleId: 13, conditionId: 130, before: "##[Shop_Value]## [Amount] [Shop]", after: "##[Trading_Value]## [Amount] [Trading]" }]);
  });

  it("gives the final names when the group changes a question and one of its columns", () => {
    const result = plan(
      [change("Premises", "Site"), change("Premises", "Level", "Floor")],
      [rule(14, ["[Premises_Row#2_Floor]", "[Premises_Floor_Row#1]", "[Premises_RowCount]", "Premises_Address"])],
    );
    expect(result.problems).toEqual([]);
    expect(result.edits.map(({ conditionId, after }) => [conditionId, after])).toEqual([
      [140, "[Site_Row#2_Level]"],
      [141, "[Site_Level_Row#1]"],
      [142, "[Site_RowCount]"],
      [143, "Site_Address"],
    ]);
  });

  it("gives each old name its own new name for a swap of two system ids", () => {
    const result = plan([change("Shop", "Bravo"), change("Bravo", "Shop")], [rule(15, ["Shop", "[Bravo_Value]"], "Premises")]);
    expect(result.edits).toEqual([
      { ruleId: 15, conditionId: 150, before: "Shop", after: "Bravo" },
      { ruleId: 15, conditionId: 151, before: "[Bravo_Value]", after: "[Shop_Value]" },
    ]);
  });

  it("gives no change for a test value with no reference", () => {
    const result = plan([change("Shop", "Trading")], [rule(16, ["Yes", null, "[Amount]"])]);
    expect(result).toEqual({ edits: [], problems: [] });
  });

  it("gives no test value change for a reference in a rule parameter", () => {
    const result = plan([change("Shop", "Trading")], [rule(17, ["Yes"], "Shop")]);
    expect(result).toEqual({ edits: [], problems: [] });
  });

  it("gives a problem when a name can have two new names", () => {
    const set = setWithPages([question("Shop", "Text"), question("SHOP", "Text"), question("Bravo", "Text")]);
    const result = plan([change("Shop", "Trading"), change("SHOP", "Market")], [rule(18, ["shop"])], set);
    expect(result).toEqual({ edits: [], problems: [{ ruleId: 18, conditionId: 180, text: "shop" }] });
  });
});
