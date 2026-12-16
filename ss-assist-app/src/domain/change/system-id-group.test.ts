import { describe, expect, it } from "vitest";
import { column, question, setWithPages } from "../../../test/question-set-builder";
import type { QuestionSet, Rule } from "../question-set/types";
import { applyChange, type ApplyResult } from "./apply";
import { diffRename, diffSets } from "./diff";
import type { ChangeSystemId, OneChange } from "./one-change";
import { compareReadBack } from "./read-back";
import { groupSystemIdChanges, requestChanges } from "./system-id-group";
import { readSystemIdList } from "./system-id-list";

// One proposal for the system id changes of a request. Plan: docs/specs/doing/slice-15-system-id-change-plan.md,
// Task 15. Code applies all the items together to one copy of the set, and the checks run on the set after all the
// changes. All names are synthetic.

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

function rename(formName: string, newName: string, columnName?: string): ChangeSystemId {
  return { op: "change-system-id", formName, ...(columnName === undefined ? {} : { column: columnName }), newName };
}

// The group of the changes, with the item numbers 1, 2, 3, and so on.
function group(...changes: ChangeSystemId[]): OneChange {
  return { op: "change-system-ids", items: changes.map((change, index) => ({ item: index + 1, change })) };
}

// Page 1: the Text questions Alpha and Bravo, and a MultiPage Premises with the columns Address and Floor.
// Each trigger and validator names a question or a column.
function swapSet(): QuestionSet {
  const set = setWithPages([question("Alpha", "Text"), question("Bravo", "Text"), question("Premises", "MultiPage", [column("Address", "Text"), column("Floor", "Text")])]);
  const page = set.questionPages[0];
  page.questionTriggers = [
    { action: "Show", targetQuestion: "Alpha", rules: [rule("Bravo")] },
    { action: "Show", targetQuestion: "Premises_Address", rules: [rule("Premises_Floor_Row#2")] },
  ];
  page.validators = [{ rules: [{ ...rule("Alpha"), actionType: "Validation" }] }, { rules: [{ ...rule("Premises_RowCount"), actionType: "Validation" }] }];
  set.pageTriggers = [];
  return set;
}

// Ten Text questions Q01 to Q10. Validator n tests question n.
function tenSet(): QuestionSet {
  const names = Array.from({ length: 10 }, (_, index) => `Q${String(index + 1).padStart(2, "0")}`);
  const set = setWithPages(names.map((name) => question(name, "Text")));
  set.questionPages[0].questionTriggers = [];
  set.questionPages[0].validators = names.map((name) => ({ rules: [{ ...rule(name), actionType: "Validation" }] }));
  set.pageTriggers = [];
  return set;
}

function tenRenames(): ChangeSystemId[] {
  return Array.from({ length: 10 }, (_, index) => {
    const n = String(index + 1).padStart(2, "0");
    return rename(`Q${n}`, `Item${n}`);
  });
}

function applied(change: OneChange, set: QuestionSet): QuestionSet {
  const result = applyChange(set, change);
  if (!result.ok) throw new Error(`The apply failed: ${JSON.stringify(result.problems)}`);
  return result.set;
}

function problemsOf(result: ApplyResult): unknown[] {
  if (result.ok) throw new Error("The apply passed.");
  return result.problems;
}

function names(set: QuestionSet): (string | null)[] {
  return set.questionPages[0].questions.map((item) => item.formName);
}

describe("groupSystemIdChanges", () => {
  const UPDATE_ALPHA: OneChange = { op: "update-question", formName: "Alpha", field: "required", value: false };
  const UPDATE_BRAVO: OneChange = { op: "update-question", formName: "Bravo", field: "required", value: false };

  it("puts all the system id changes in one group before the other changes", () => {
    const grouped = groupSystemIdChanges([UPDATE_ALPHA, rename("Alpha", "Charlie"), UPDATE_BRAVO, rename("Bravo", "Delta")]);
    expect(grouped).toEqual([
      {
        op: "change-system-ids",
        items: [
          { item: 1, change: rename("Alpha", "Charlie") },
          { item: 2, change: rename("Bravo", "Delta") },
        ],
      },
      UPDATE_ALPHA,
      UPDATE_BRAVO,
    ]);
  });

  it("gives each change the item number of the list", () => {
    const grouped = groupSystemIdChanges([rename("Alpha", "Charlie"), rename("Bravo", "Delta")], [2, 5]);
    expect(grouped).toEqual([
      {
        op: "change-system-ids",
        items: [
          { item: 2, change: rename("Alpha", "Charlie") },
          { item: 5, change: rename("Bravo", "Delta") },
        ],
      },
    ]);
  });

  it("keeps the changes as they are when no change is a system id change", () => {
    expect(groupSystemIdChanges([UPDATE_ALPHA, UPDATE_BRAVO])).toEqual([UPDATE_ALPHA, UPDATE_BRAVO]);
  });
});

describe("change-system-ids, the apply", () => {
  it("applies ten changes to one copy of the set", () => {
    const after = applied(group(...tenRenames()), tenSet());
    expect(names(after)).toEqual(Array.from({ length: 10 }, (_, index) => `Item${String(index + 1).padStart(2, "0")}`));
    expect(after.questionPages[0].validators.map((validator) => validator.rules[0].testQuestionName)).toEqual(names(after));
  });

  it("does not change the input set", () => {
    const set = tenSet();
    const copy = structuredClone(set);
    applied(group(...tenRenames()), set);
    expect(set).toEqual(copy);
  });

  it("swaps two system ids, and each reference follows its own question", () => {
    const after = applied(group(rename("Alpha", "Bravo"), rename("Bravo", "Alpha")), swapSet());
    expect(names(after)).toEqual(["Bravo", "Alpha", "Premises"]);
    const trigger = after.questionPages[0].questionTriggers[0];
    expect(trigger.targetQuestion).toBe("Bravo");
    expect(trigger.rules[0].testQuestionName).toBe("Alpha");
    expect(after.questionPages[0].validators[0].rules[0].testQuestionName).toBe("Bravo");
  });

  it("swaps two column system ids of one question", () => {
    const after = applied(group(rename("Premises", "Floor", "Address"), rename("Premises", "Address", "Floor")), swapSet());
    expect(after.questionPages[0].questions[2].columns.map((item) => item.formName)).toEqual(["Floor", "Address"]);
    const trigger = after.questionPages[0].questionTriggers[1];
    expect(trigger.targetQuestion).toBe("Premises_Floor");
    expect(trigger.rules[0].testQuestionName).toBe("Premises_Address_Row#2");
  });

  it("changes a column and its question together", () => {
    const after = applied(group(rename("Premises", "Site"), rename("Premises", "Location", "Address")), swapSet());
    const premises = after.questionPages[0].questions[2];
    expect(premises.formName).toBe("Site");
    expect(premises.columns.map((item) => item.formName)).toEqual(["Location", "Floor"]);
    const trigger = after.questionPages[0].questionTriggers[1];
    expect(trigger.targetQuestion).toBe("Site_Location");
    expect(trigger.rules[0].testQuestionName).toBe("Site_Floor_Row#2");
    expect(after.questionPages[0].validators[1].rules[0].testQuestionName).toBe("Site_RowCount");
  });

  it("runs the checks on the set after all the changes", () => {
    // Alone, Alpha to Bravo gives a name that is in use. With Bravo to Charlie in the same group, the name is free.
    const after = applied(group(rename("Alpha", "Bravo"), rename("Bravo", "Charlie")), swapSet());
    expect(names(after)).toEqual(["Bravo", "Charlie", "Premises"]);
    expect(after.questionPages[0].questionTriggers[0].rules[0].testQuestionName).toBe("Charlie");
  });
});

describe("change-system-ids, the checks", () => {
  it("blocks two items for the same system id, and names the items", () => {
    const problems = problemsOf(applyChange(swapSet(), group(rename("Alpha", "Charlie"), rename("Bravo", "Delta"), rename("Alpha", "Echo"))));
    expect(problems).toContainEqual({ kind: "system-id-items-same-system-id", items: [1, 3], systemId: "Alpha" });
  });

  it("blocks two items to the same new system id, and names the items", () => {
    const problems = problemsOf(applyChange(swapSet(), group(rename("Alpha", "Charlie"), rename("Bravo", "Charlie"))));
    expect(problems).toContainEqual({ kind: "system-id-items-same-new-name", items: [1, 2], newName: "Charlie" });
  });

  it("blocks a column item and a question item that give the same new system id", () => {
    const problems = problemsOf(applyChange(swapSet(), group(rename("Alpha", "Premises_Site"), rename("Premises", "Site", "Address"))));
    expect(problems).toContainEqual({ kind: "system-id-items-same-new-name", items: [1, 2], newName: "Premises_Site" });
  });

  it("names the item of each problem of the change checks", () => {
    const change: OneChange = {
      op: "change-system-ids",
      items: [
        { item: 4, change: rename("Alpha", "Charlie") },
        { item: 7, change: rename("Bravo", "Has Space") },
      ],
    };
    const problems = problemsOf(applyChange(swapSet(), change));
    expect(problems).toEqual([{ kind: "system-id-item", item: 7, problem: { kind: "system-id-has-whitespace", systemId: "Bravo", newName: "Has Space" } }]);
  });

  it("blocks a new system id that is in use after all the changes", () => {
    const problems = problemsOf(applyChange(swapSet(), group(rename("Bravo", "Delta"), rename("Alpha", "Premises"))));
    expect(problems).toContainEqual({ kind: "system-id-item", item: 2, problem: { kind: "system-id-exists", systemId: "Alpha", newName: "Premises" } });
  });

  it("blocks a column item that gets a rate name under the new name of its question", () => {
    const problems = problemsOf(applyChange(swapSet(), group(rename("Premises", "Basic"), rename("Premises", "7", "Floor"))));
    expect(problems).toEqual([
      { kind: "system-id-item", item: 2, problem: { kind: "system-id-rate-name-target", systemId: "Premises_Floor", newName: "Basic_7" } },
    ]);
  });

  it("blocks a new system id that differs only in case from the new system id of another item", () => {
    const problems = problemsOf(applyChange(swapSet(), group(rename("Alpha", "Delta"), rename("Bravo", "DELTA"))));
    expect(problems).toContainEqual(expect.objectContaining({ kind: "system-id-item", problem: expect.objectContaining({ kind: "system-id-case-only" }) }));
  });
});

describe("change-system-ids, the diff", () => {
  it("shows each changed system id of a swap as one changed entry, not as a remove and an add", () => {
    const before = swapSet();
    const change = group(rename("Alpha", "Bravo"), rename("Bravo", "Alpha"));
    const entries = diffSets(before, applied(change, before), diffRename(change));
    expect(entries.filter((entry) => entry.kind !== "changed")).toEqual([]);
    const formNames = entries.filter((entry) => entry.path.field === "formName").map((entry) => [entry.before, entry.after]);
    expect(formNames).toEqual([
      ["Alpha", "Bravo"],
      ["Bravo", "Alpha"],
    ]);
  });

  it("shows ten changed system ids as ten changed entries", () => {
    const before = tenSet();
    const change = group(...tenRenames());
    const entries = diffSets(before, applied(change, before), diffRename(change));
    expect(entries.filter((entry) => entry.kind !== "changed")).toEqual([]);
    expect(entries.filter((entry) => entry.path.field === "formName")).toHaveLength(10);
  });

  it("shows a column of a changed question as a changed entry", () => {
    const before = swapSet();
    const change = group(rename("Premises", "Site"), rename("Premises", "Location", "Address"));
    const entries = diffSets(before, applied(change, before), diffRename(change));
    expect(entries.filter((entry) => entry.kind !== "changed")).toEqual([]);
    expect(entries).toContainEqual(
      expect.objectContaining({ before: "Address", after: "Location", path: expect.objectContaining({ level: "column", formName: "Site", column: "Location", field: "formName" }) }),
    );
  });
});

describe("change-system-ids, the read-back", () => {
  it("passes when the saved set has each new system id and each reference of all the items", () => {
    const after = applied(group(rename("Alpha", "Bravo"), rename("Bravo", "Alpha"), rename("Premises", "Site")), swapSet());
    expect(compareReadBack(after, JSON.parse(JSON.stringify(after)))).toEqual({ matches: true, rows: [], allowed: 0 });
  });

  it("fails when the saved set keeps the old system id of one item", () => {
    const after = applied(group(...tenRenames()), tenSet());
    const saved = structuredClone(after);
    saved.questionPages[0].questions[6].formName = "Q07";
    expect(compareReadBack(after, saved).matches).toBe(false);
  });

  it("fails when the saved set keeps an old reference of one item", () => {
    const after = applied(group(...tenRenames()), tenSet());
    const saved = structuredClone(after);
    saved.questionPages[0].validators[8].rules[0].testQuestionName = "Q09";
    const result = compareReadBack(after, saved);
    expect(result.rows.map((row) => row.field)).toEqual(["Page1 / validators"]);
  });
});

// Slice 15 Task 5: the changes of a request from the list reader and from the model. The changes of the list items come
// first, then the system id changes of the model, in one group. The other changes of the model follow. Code maps a
// later change that names an old system id of the request to the new name. All names are synthetic.
describe("requestChanges", () => {
  // swapSet: Alpha, Bravo, and the MultiPage Premises with the columns Address and Floor.
  const NO_LIST = readSystemIdList("Make Alpha optional.", swapSet());

  it("groups the system id changes of the model first, and names each one by its place in the reply", () => {
    const update: OneChange = { op: "update-question", formName: "Bravo", field: "required", value: false };
    const { changes } = requestChanges(NO_LIST, [update, rename("Alpha", "Charlie")]);
    expect(changes).toEqual([{ op: "change-system-ids", items: [{ item: 1, change: rename("Alpha", "Charlie"), modelChange: 2 }] }, update]);
  });

  it("puts the item changes of a mixed request first, then the system id changes of the model, in one group", () => {
    const list = readSystemIdList("Alpha - Alpha => Charlie and change the system id of Bravo to Delta.", swapSet());
    const { changes } = requestChanges(list, [rename("Bravo", "Delta")]);
    expect(changes).toEqual([
      {
        op: "change-system-ids",
        items: [
          { item: 1, change: rename("Alpha", "Charlie") },
          { item: 2, change: rename("Bravo", "Delta"), modelChange: 1 },
        ],
      },
    ]);
  });

  it("maps a later change that names an old system id of the request to the new name", () => {
    const list = readSystemIdList("Alpha - Alpha => Charlie Premises_Floor - Floor => Storey and make Alpha and the floor optional.", swapSet());
    const model: OneChange[] = [
      { op: "update-question", formName: "Alpha", field: "required", value: false },
      { op: "update-column", formName: "Premises", column: "Floor", field: "required", value: false },
      { op: "add-question", page: "Page1", after: "Alpha", question: { formName: "Echo", controlType: "Text", text: "Echo", required: false } },
      { op: "remove-question", formName: "Bravo" },
    ];
    const { changes } = requestChanges(list, model);
    expect(changes.slice(1)).toEqual([
      { op: "update-question", formName: "Charlie", field: "required", value: false },
      { op: "update-column", formName: "Premises", column: "Storey", field: "required", value: false },
      { op: "add-question", page: "Page1", after: "Charlie", question: { formName: "Echo", controlType: "Text", text: "Echo", required: false } },
      { op: "remove-question", formName: "Bravo" },
    ]);
  });

  it("maps the question and the column of a later column change when both change", () => {
    const list = readSystemIdList("Premises - Premises => Site Premises_Address - Address => Location and make the address optional.", swapSet());
    const { changes } = requestChanges(list, [{ op: "update-column", formName: "Premises", column: "Address", field: "required", value: false }]);
    expect(changes[1]).toEqual({ op: "update-column", formName: "Site", column: "Location", field: "required", value: false });
  });

  it("keeps one copy of a list change that the model gives again", () => {
    const list = readSystemIdList("Alpha - Alpha => Charlie, please.", swapSet());
    const { changes } = requestChanges(list, [rename("Alpha", "Charlie")]);
    expect(changes).toEqual([{ op: "change-system-ids", items: [{ item: 1, change: rename("Alpha", "Charlie") }] }]);
  });

  it("gives the changes as the list and the model gave them, with no exact repeat of a list change", () => {
    const list = readSystemIdList("Alpha - Alpha => Charlie and make Bravo optional.", swapSet());
    const update: OneChange = { op: "update-question", formName: "Bravo", field: "required", value: false };
    const { given } = requestChanges(list, [rename("Alpha", "Charlie"), update, rename("Bravo", "Delta")]);
    expect(given).toEqual([rename("Alpha", "Charlie"), update, rename("Bravo", "Delta")]);
  });

  it("quotes the changes of the model as they came, not the group or the mapped change", () => {
    const list = readSystemIdList("Alpha - Alpha => Charlie and change Bravo to Delta and make Alpha optional.", swapSet());
    const update: OneChange = { op: "update-question", formName: "Alpha", field: "required", value: false };
    const { quotes } = requestChanges(list, [rename("Bravo", "Delta"), update]);
    expect(quotes).toEqual([[rename("Bravo", "Delta")], [update]]);
  });

  it("quotes no model change for a group of list items only", () => {
    const list = readSystemIdList("Alpha - Alpha => Charlie", swapSet());
    expect(requestChanges(list, [])).toEqual({
      changes: [{ op: "change-system-ids", items: [{ item: 1, change: rename("Alpha", "Charlie") }] }],
      quotes: [[]],
      given: [rename("Alpha", "Charlie")],
    });
  });

  it("keeps the changes of a reply with no system id change as they are", () => {
    const update: OneChange = { op: "update-question", formName: "Alpha", field: "required", value: false };
    expect(requestChanges(NO_LIST, [update])).toEqual({ changes: [update], quotes: [[update]], given: [update] });
  });
});
