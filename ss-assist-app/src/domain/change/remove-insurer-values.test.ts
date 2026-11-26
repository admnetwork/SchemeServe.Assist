import { describe, expect, it } from "vitest";
import { validSet } from "../../../test/question-set-builder";
import { modifierInsurerValues } from "../checks/fail/modifier-insurer-values";
import { buildNameIndex } from "../question-set/names";
import type { QuestionSet } from "../question-set/types";
import { isCodeChange, modifiersWithInsurerValues, needsInsurerValueRemoval, REMOVE_INSURER_VALUES, removeInsurerValues } from "./remove-insurer-values";

// The code-made change that removes the insurer values of the risk group modifiers. Plan:
// docs/specs/doing/slice-2-scheme-edit-plan.md, Task 20. The valid fixture has the risk groups Main and Contents, each
// with one modifier whose insurer values are null. All ids and values are synthetic.

function withValues(): QuestionSet {
  const set = validSet();
  set.riskGroups[0].modifiers[0].insurerValues = [
    { insurerId: 5, value: 1.5 },
    { insurerId: 99, value: 2 },
  ];
  set.riskGroups[1].modifiers[0].insurerValues = [{ insurerId: 7, value: 0.5 }];
  return set;
}

function checkState(set: QuestionSet): string {
  return modifierInsurerValues.run({ set, nameIndex: buildNameIndex(set), version: "saved", savedNames: null, riskGroupsRead: true }).state;
}

describe("removeInsurerValues", () => {
  it("is a code change, not a change of the model", () => {
    expect(isCodeChange(REMOVE_INSURER_VALUES)).toBe(true);
    expect(isCodeChange({ op: "update-question", formName: "ShopName", field: "required", value: false })).toBe(false);
  });

  it("lists each modifier that has insurer values, with its risk group, from the record", () => {
    const found = modifiersWithInsurerValues(withValues());
    expect(found.map((item) => [item.riskGroup, item.groupIndex, item.modifierIndex, item.modifier.formName])).toEqual([
      ["Main", 0, 0, "ClaimsFreeDiscount"],
      ["Contents", 1, 0, "SecurityLoad"],
    ]);
    expect(modifiersWithInsurerValues(validSet())).toEqual([]);
  });

  it("sets the insurer values of each affected modifier to null, which the save skips and the read gives back", () => {
    const before = withValues();
    const after = removeInsurerValues(before);
    expect(after.riskGroups.flatMap((group) => group.modifiers.map((modifier) => modifier.insurerValues))).toEqual([null, null]);
    // Each other field stays as it was.
    const strip = (set: QuestionSet) => ({ ...set, riskGroups: set.riskGroups.map((group) => ({ ...group, modifiers: group.modifiers.map((m) => ({ ...m, insurerValues: null })) })) });
    expect(after).toEqual(strip(before));
    // The input set does not change.
    expect(before.riskGroups[0].modifiers[0].insurerValues).toHaveLength(2);
  });

  it("does not touch a modifier with an empty list or null", () => {
    const set = validSet();
    set.riskGroups[0].modifiers[0].insurerValues = [];
    const after = removeInsurerValues(set);
    expect(after.riskGroups[0].modifiers[0].insurerValues).toEqual([]);
    expect(after.riskGroups[1].modifiers[0].insurerValues).toBeNull();
  });

  it("makes the modifier-insurer-values check pass", () => {
    const set = withValues();
    expect(checkState(set)).toBe("failed");
    expect(checkState(removeInsurerValues(set))).toBe("passed");
  });
});

describe("needsInsurerValueRemoval", () => {
  it("is true only when the modifier-insurer-values check fails on the set", () => {
    expect(needsInsurerValueRemoval(withValues(), true)).toBe(true);
    expect(needsInsurerValueRemoval(validSet(), true)).toBe(false);
  });

  it("is false when Assist did not read the risk groups, because the check is not evaluated", () => {
    expect(needsInsurerValueRemoval(withValues(), false)).toBe(false);
  });
});
