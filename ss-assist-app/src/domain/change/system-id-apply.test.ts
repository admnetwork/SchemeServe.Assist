import { describe, expect, it } from "vitest";
import { column, question, setWithPages } from "../../../test/question-set-builder";
import type { Question, QuestionSet, Rule, TableCharge, TableDiscount } from "../question-set/types";
import { applyChange } from "./apply";
import { diffSets } from "./diff";
import type { ChangeSystemId } from "./one-change";
import { compareReadBack } from "./read-back";
import { applySystemIdChange } from "./system-id-apply";

// The apply of change-system-id and the references inside the set. Spec: docs/specs/doing/slice-15-system-id-change.md,
// "References". Plan: docs/specs/doing/slice-15-system-id-change-plan.md, Task 2. All names are synthetic.

function rule(testQuestionName: string): Rule {
  return {
    testQuestionName,
    warningText: null,
    testValue: "Yes",
    testParameter: null,
    testParameterColumnIndex: 1,
    testType: "EQUAL",
    testValueType: "String",
    actionType: "DisplayTrigger",
  };
}

function charge(coverSourceColumnName: string): TableCharge {
  return { coverSourceColumnName, rateOrFixedAmount: "Rate", defaultValue: 0, cancellationAction: "ProRata", riskGroup: "Main", name: "Fee", formName: "Fee" };
}

function discount(coverSourceColumnName: string): TableDiscount {
  return { discountOrLoad: "Load", rateOrFixedAmount: "Rate", defaultValue: 0, cancellationAction: "ProRata", coverSourceColumnName, riskGroup: "Main", name: "Uplift", formName: "Uplift" };
}

function withPercentageOf(item: Question, percentageOf: string): Question {
  return { ...item, percentageOf };
}

// Page 1: a Text question Alpha, a MultiPage Premises with the columns Address and Floor, a Text question Bravo that is
// a percentage of Premises_Address, a DvlaLookup Vehicle, and a Text question Share that is a percentage of Alpha.
// The fixture gives the risk groups Main and Contents.
function referenceSet(): QuestionSet {
  const premises: Question = {
    ...question("Premises", "MultiPage", [column("Address", "Text"), column("Floor", "Text")]),
    charges: [charge("Address")],
    modifiers: [discount("floor")],
  };
  const set = setWithPages([
    question("Alpha", "Text"),
    premises,
    withPercentageOf(question("Bravo", "Text"), "Premises_Address"),
    question("Vehicle", "DvlaLookup"),
    withPercentageOf(question("Share", "Text"), "Alpha"),
  ]);
  const page = set.questionPages[0];
  page.questionTriggers = [
    { action: "Show", targetQuestion: "Alpha", rules: [rule("Bravo")] },
    // Core resolves the test question of a trigger with no case (RuleEvaluationService.cs:141).
    { action: "Show", targetQuestion: "Premises_Address", rules: [rule("alpha")] },
    { action: "Show", targetQuestion: "Bravo", rules: [rule("Premises_Floor_Row#2")] },
    { action: "Hide", targetQuestion: "Share", rules: [rule("Vehicle_Make")] },
  ];
  page.validators = [
    { rules: [{ ...rule("Alpha"), actionType: "Validation" }] },
    { rules: [{ ...rule("Premises_RowCount"), actionType: "Validation" }] },
    // A validator can name a column by its own form name (SER:329-368).
    { rules: [{ ...rule("Address"), actionType: "Validation" }] },
    // Core matches the test question of a validator with case, so "alpha" names no question.
    { rules: [{ ...rule("alpha"), actionType: "Validation" }] },
  ];
  set.pageTriggers = [{ action: "Show", pageName: "Page1", rules: [rule("Premises_DeletedRowCount"), rule("Alpha_Main")] }];
  return set;
}

function change(formName: string, newName: string, columnName?: string): ChangeSystemId {
  return { op: "change-system-id", formName, ...(columnName === undefined ? {} : { column: columnName }), newName };
}

function applied(item: ChangeSystemId, set = referenceSet()): QuestionSet {
  const result = applyChange(set, item);
  if (!result.ok) throw new Error(`The apply failed: ${JSON.stringify(result.problems)}`);
  return result.set;
}

// Each name that a reference inside the set holds.
function referenceNames(set: QuestionSet): string[] {
  const names: (string | null | undefined)[] = [];
  for (const page of set.questionPages) {
    for (const trigger of page.questionTriggers) names.push(trigger.targetQuestion, ...trigger.rules.map((item) => item.testQuestionName));
    for (const validator of page.validators) names.push(...validator.rules.map((item) => item.testQuestionName));
    for (const item of page.questions) {
      names.push(item.percentageOf);
      names.push(...item.charges.map((entry) => entry.coverSourceColumnName), ...item.modifiers.map((entry) => entry.coverSourceColumnName));
    }
  }
  for (const trigger of set.pageTriggers) names.push(...trigger.rules.map((item) => item.testQuestionName));
  return names.filter((name): name is string => typeof name === "string");
}

describe("change-system-id, the apply of a question", () => {
  it("changes the system id of the question and keeps its place", () => {
    const after = applied(change("Alpha", "Charlie"));
    expect(after.questionPages[0].questions.map((item) => item.formName)).toEqual(["Charlie", "Premises", "Bravo", "Vehicle", "Share"]);
  });

  it("does not change the input set", () => {
    const before = referenceSet();
    const copy = structuredClone(before);
    applied(change("Alpha", "Charlie"), before);
    expect(before).toEqual(copy);
  });

  it("changes each trigger, validator, and percentage that names the question", () => {
    const after = applied(change("Alpha", "Charlie"));
    const page = after.questionPages[0];
    expect(page.questionTriggers[0].targetQuestion).toBe("Charlie");
    expect(page.questionTriggers[1].rules[0].testQuestionName).toBe("Charlie");
    expect(page.validators[0].rules[0].testQuestionName).toBe("Charlie");
    expect(page.questions[4].percentageOf).toBe("Charlie");
  });

  it("does not change a validator name that differs in case, because Core matches it with case", () => {
    const after = applied(change("Alpha", "Charlie"));
    expect(after.questionPages[0].validators[3].rules[0].testQuestionName).toBe("alpha");
  });

  it("does not change a name of the question and a risk group, because SchemeServe does not make that name", () => {
    const after = applied(change("Alpha", "Charlie"));
    expect(after.pageTriggers[0].rules[1].testQuestionName).toBe("Alpha_Main");
  });

  it("does not change the name of a risk group modifier", () => {
    const set = setWithPages([question("Alpha", "MultiPage", [column("Main", "Text")])]);
    // Core names a risk group modifier <Modifier>_<RiskGroup> (QuestionSetsData.cs:683-685, SER:1352-1357).
    set.riskGroups[0].modifiers[0].formName = "Alpha";
    set.questionPages[0].questionTriggers = [{ action: "Show", targetQuestion: "Alpha", rules: [rule("Alpha_Main")] }];
    set.questionPages[0].validators = [];
    set.pageTriggers = [];
    // The column name Alpha_Main is a rate name, so the checks block this change (slice 15 Task 10). The apply runs
    // without the checks here.
    const after = applySystemIdChange(set, change("Alpha", "Charlie"));
    expect(after.problems).toEqual([]);
    expect(after.set.questionPages[0].questionTriggers[0]).toEqual({ action: "Show", targetQuestion: "Charlie", rules: [rule("Alpha_Main")] });
  });

  it("changes a rule value of the type Field that names the question, and keeps the lookup id", () => {
    const set = referenceSet();
    const field: Rule = { ...rule("Bravo"), testValueType: "Field", testValue: "Alpha", testParameter: "Alpha" };
    const text: Rule = { ...rule("Bravo"), testValueType: "String", testValue: "Alpha" };
    set.questionPages[0].questionTriggers.push({ action: "Show", targetQuestion: "Bravo", rules: [field, text] });
    set.questionPages[0].validators.push({ rules: [{ ...field, actionType: "Validation" }] });
    set.pageTriggers[0].rules.push({ ...field, testValue: "Premises_Address" });
    const after = applied(change("Alpha", "Charlie"), set);
    const [fieldAfter, textAfter] = after.questionPages[0].questionTriggers[4].rules;
    expect(fieldAfter).toMatchObject({ testValue: "Charlie", testParameter: "Alpha" });
    expect(textAfter.testValue).toBe("Alpha");
    expect(after.questionPages[0].validators[4].rules[0].testValue).toBe("Charlie");
    expect(applied(change("Premises", "Site"), set).pageTriggers[0].rules[2].testValue).toBe("Site_Address");
  });

  it("changes the name of each part of a question", () => {
    const after = applied(change("Vehicle", "Car"));
    expect(after.questionPages[0].questionTriggers[3].rules[0].testQuestionName).toBe("Car_Make");
  });

  it("does not change a name of another question that starts with the old system id", () => {
    const set = setWithPages([question("Alpha", "Text"), question("Alpha_Note", "Text"), question("Alpha_Main", "Text")]);
    set.questionPages[0].questionTriggers = [
      { action: "Show", targetQuestion: "Alpha_Note", rules: [rule("Alpha_Main")] },
      { action: "Show", targetQuestion: "Alpha", rules: [rule("Alpha_Note")] },
    ];
    set.questionPages[0].validators = [];
    set.pageTriggers = [];
    const page = applied(change("Alpha", "Charlie"), set).questionPages[0];
    expect(page.questionTriggers).toEqual([
      { action: "Show", targetQuestion: "Alpha_Note", rules: [rule("Alpha_Main")] },
      { action: "Show", targetQuestion: "Charlie", rules: [rule("Alpha_Note")] },
    ]);
  });
});

describe("change-system-id, a question with columns", () => {
  it("changes the derived names of each column", () => {
    const after = applied(change("Premises", "Site"));
    const page = after.questionPages[0];
    expect(page.questions[1].formName).toBe("Site");
    expect(page.questions[1].columns.map((item) => item.formName)).toEqual(["Address", "Floor"]);
    expect(page.questionTriggers[1].targetQuestion).toBe("Site_Address");
    expect(page.questionTriggers[2].rules[0].testQuestionName).toBe("Site_Floor_Row#2");
    expect(page.questions[2].percentageOf).toBe("Site_Address");
  });

  it("changes the row count names of the question", () => {
    const after = applied(change("Premises", "Site"));
    expect(after.questionPages[0].validators[1].rules[0].testQuestionName).toBe("Site_RowCount");
    expect(after.pageTriggers[0].rules[0].testQuestionName).toBe("Site_DeletedRowCount");
  });

  it("keeps the names that hold only the column system id", () => {
    const after = applied(change("Premises", "Site"));
    const page = after.questionPages[0];
    expect(page.validators[2].rules[0].testQuestionName).toBe("Address");
    expect(page.questions[1].charges[0].coverSourceColumnName).toBe("Address");
  });
});

describe("change-system-id, the apply of a column", () => {
  it("changes the system id of the column and keeps its place", () => {
    const after = applied(change("Premises", "Location", "Address"));
    expect(after.questionPages[0].questions[1].columns.map((item) => item.formName)).toEqual(["Location", "Floor"]);
  });

  it("changes each reference to the column", () => {
    const after = applied(change("Premises", "Location", "Address"));
    const page = after.questionPages[0];
    expect(page.questionTriggers[1].targetQuestion).toBe("Premises_Location");
    expect(page.questions[2].percentageOf).toBe("Premises_Location");
    expect(page.validators[2].rules[0].testQuestionName).toBe("Location");
    expect(page.questions[1].charges[0].coverSourceColumnName).toBe("Location");
    expect(page.questionTriggers[2].rules[0].testQuestionName).toBe("Premises_Floor_Row#2");
  });

  it("changes the row names of the column and a cover source column in another case", () => {
    const after = applied(change("Premises", "Level", "Floor"));
    const page = after.questionPages[0];
    expect(page.questionTriggers[2].rules[0].testQuestionName).toBe("Premises_Level_Row#2");
    expect(page.questions[1].modifiers[0].coverSourceColumnName).toBe("Level");
  });
});

describe("change-system-id, no old name after the apply", () => {
  const cases: { label: string; item: ChangeSystemId; old: string[] }[] = [
    { label: "Alpha", item: change("Alpha", "Charlie"), old: ["Alpha"] },
    { label: "Premises", item: change("Premises", "Site"), old: ["Premises_Address", "Premises_Floor_Row#2", "Premises_RowCount", "Premises_DeletedRowCount"] },
    { label: "Vehicle", item: change("Vehicle", "Car"), old: ["Vehicle_Make"] },
    { label: "Premises_Address", item: change("Premises", "Location", "Address"), old: ["Address", "Premises_Address"] },
    { label: "Premises_Floor", item: change("Premises", "Level", "Floor"), old: ["floor", "Premises_Floor_Row#2"] },
  ];

  it.each(cases)("leaves no reference to an old name after a change of $label", ({ item, old }) => {
    const before = referenceNames(referenceSet());
    for (const name of old) expect(before).toContain(name);
    const after = referenceNames(applied(item));
    for (const name of old) expect(after).not.toContain(name);
  });
});

describe("change-system-id, the diff", () => {
  it("shows a question change as a change of its system id, not as a remove and an add", () => {
    const before = referenceSet();
    const after = applied(change("Alpha", "Charlie"), before);
    const entries = diffSets(before, after, { formName: "Alpha", newName: "Charlie" });
    expect(entries.filter((entry) => entry.path.level === "question" && entry.path.field === null)).toEqual([]);
    expect(entries).toContainEqual(
      expect.objectContaining({ kind: "changed", before: "Alpha", after: "Charlie", path: expect.objectContaining({ level: "question", formName: "Charlie", field: "formName" }) }),
    );
  });

  it("shows each reference that changes", () => {
    const before = referenceSet();
    const after = applied(change("Alpha", "Charlie"), before);
    const fields = diffSets(before, after, { formName: "Alpha", newName: "Charlie" }).map((entry) => entry.path.display);
    expect(fields).toEqual(expect.arrayContaining(["Page1 / validators", "Page1 / questionTriggers", "Page1 / Share / percentageOf"]));
    const site = applied(change("Premises", "Site"), before);
    expect(diffSets(before, site, { formName: "Premises", newName: "Site" }).map((entry) => entry.path.display)).toContain("pageTriggers");
  });

  it("shows a column change as a change of the column system id", () => {
    const before = referenceSet();
    const after = applied(change("Premises", "Location", "Address"), before);
    const entries = diffSets(before, after, { formName: "Premises", column: "Address", newName: "Location" });
    expect(entries.filter((entry) => entry.path.level === "column" && entry.path.field === null)).toEqual([]);
    expect(entries).toContainEqual(
      expect.objectContaining({ kind: "changed", before: "Address", after: "Location", path: expect.objectContaining({ level: "column", column: "Location", field: "formName" }) }),
    );
  });
});

describe("change-system-id, the read-back", () => {
  it("passes when the saved set has each new system id and each reference", () => {
    const after = applied(change("Premises", "Site"));
    expect(compareReadBack(after, JSON.parse(JSON.stringify(after)))).toEqual({ matches: true, rows: [], allowed: 0 });
  });

  it("fails when the saved set keeps the old system id", () => {
    const after = applied(change("Alpha", "Charlie"));
    const saved = structuredClone(after);
    saved.questionPages[0].questions[0].formName = "Alpha";
    const result = compareReadBack(after, saved);
    expect(result.matches).toBe(false);
    expect(result.rows.map((row) => row.field)).toEqual(expect.arrayContaining(["Page1 / Charlie", "Page1 / Alpha"]));
  });

  it("fails when the saved set keeps an old reference", () => {
    const after = applied(change("Premises", "Site"));
    const saved = structuredClone(after);
    saved.questionPages[0].questions[2].percentageOf = "Premises_Address";
    const result = compareReadBack(after, saved);
    expect(result.rows).toEqual([{ field: "Page1 / Bravo / percentageOf", intended: "Site_Address", readBack: "Premises_Address", matches: false }]);
  });

  it("fails when the saved set keeps an old trigger target", () => {
    const after = applied(change("Alpha", "Charlie"));
    const saved = structuredClone(after);
    saved.questionPages[0].questionTriggers[0].targetQuestion = "Alpha";
    const result = compareReadBack(after, saved);
    expect(result.rows.map((row) => row.field)).toEqual(["Page1 / questionTriggers"]);
  });
});

// A rule or a trigger can name a column by its own form name. The quote takes the first column <Q>_<C> whose name ends
// with "_" and the plain name (QuoteApi/DAL/ValidationData.cs:798-808). Core's read accepts a plain column name as a
// trigger target (SER:296-301, :309).
describe("change-system-id, a plain column name", () => {
  function plainSet(...extra: Question[]): QuestionSet {
    const set = setWithPages([question("Premises", "MultiPage", [column("Address", "Text"), column("Floor", "Text")]), question("Bravo", "Text"), ...extra]);
    set.questionPages[0].questionTriggers = [{ action: "Show", targetQuestion: "Address", rules: [rule("Floor")] }];
    set.questionPages[0].validators = [];
    set.pageTriggers = [{ action: "Show", pageName: "Page1", rules: [rule("Address")] }];
    return set;
  }

  it("changes a plain column name in a trigger target and a page trigger test", () => {
    const after = applied(change("Premises", "Location", "Address"), plainSet());
    expect(after.questionPages[0].questionTriggers[0].targetQuestion).toBe("Location");
    expect(after.pageTriggers[0].rules[0].testQuestionName).toBe("Location");
  });

  it("changes a plain column name in a trigger test", () => {
    const after = applied(change("Premises", "Level", "Floor"), plainSet());
    expect(after.questionPages[0].questionTriggers[0].rules[0].testQuestionName).toBe("Level");
  });

  it("blocks the change when another column has the same plain name", () => {
    const set = plainSet(question("Annex", "MultiPage", [column("Address", "Text")]));
    const result = applyChange(set, change("Premises", "Location", "Address"));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.problems).toContainEqual({ kind: "system-id-reference-ambiguous", systemId: "Premises_Address", reference: "Address" });
  });

  it("blocks the change when a trigger target would name more than one column after the change", () => {
    const set = plainSet(question("Annex", "MultiPage", [column("Old_Street", "Text")]));
    const result = applyChange(set, change("Premises", "Street", "Address"));
    expect(result).toEqual({ ok: false, problems: [{ kind: "system-id-reference-ambiguous", systemId: "Premises_Address", reference: "Address" }] });
  });

  it("blocks the change when a trigger test would name more than one column after the change", () => {
    const set = plainSet(question("Annex", "MultiPage", [column("Old_Level", "Text")]));
    const result = applyChange(set, change("Premises", "Level", "Floor"));
    expect(result).toEqual({ ok: false, problems: [{ kind: "system-id-reference-ambiguous", systemId: "Premises_Floor", reference: "Floor" }] });
  });

  it("blocks the change when a question has the new plain name", () => {
    const set = plainSet(question("Level", "Text"));
    const result = applyChange(set, change("Premises", "Level", "Floor"));
    expect(result).toEqual({ ok: false, problems: [{ kind: "system-id-reference-ambiguous", systemId: "Premises_Floor", reference: "Floor" }] });
  });

  it("blocks the change when another column name ends with the plain name", () => {
    const set = plainSet(question("Annex", "MultiPage", [column("Site_Address", "Text")]));
    const result = applyChange(set, change("Premises", "Location", "Address"));
    expect(result).toEqual({ ok: false, problems: [{ kind: "system-id-reference-ambiguous", systemId: "Premises_Address", reference: "Address" }] });
  });
});
