import { describe, expect, it } from "vitest";
import validRaw from "../../test/fixtures/question-sets/valid.json?raw";
import type { OneChange } from "../domain/change/one-change";
import { parseQuestionSet } from "../domain/question-set/parse";
import type { QuestionSet } from "../domain/question-set/types";
import { NO_CHANGE } from "./plain-change";
import { markChange, planChanges, plannedGroups, PLANNED_TEXT } from "./planned-changes";

// Plan: docs/specs/doing/slice-2a-feedback-from-user-plan.md, Task 6. All names and values are synthetic.

function validSet(): QuestionSet {
  const parsed = parseQuestionSet(JSON.parse(validRaw));
  if (!parsed.ok) throw new Error("The valid fixture does not parse.");
  return parsed.set;
}

const OPTIONAL: OneChange = { op: "update-question", formName: "ShopName", field: "required", value: false };
const HELP: OneChange = { op: "update-question", formName: "ShopType", field: "helpText", value: "The kind of shop." };
const MISSING: OneChange = { op: "update-question", formName: "NoSuchQuestion", field: "required", value: false };

describe("planChanges", () => {
  it("gives no list for one change", () => {
    expect(planChanges({ set: validSet() }, [OPTIONAL])).toBeUndefined();
  });

  it("works out each change from the set with the changes before it applied", () => {
    const twice: OneChange = { ...OPTIONAL, value: true } as OneChange;
    const list = planChanges({ set: validSet() }, [OPTIONAL, twice]);
    expect(list?.changes.map((row) => row.items[0]?.rows[0])).toEqual([
      { label: "Required", before: "yes", after: "no" },
      { label: "Required", before: "no", after: "yes" },
    ]);
    expect(list?.changes.every((row) => row.state === "planned")).toBe(true);
  });

  it("says why a change does not apply, and does not work out the changes after it", () => {
    const list = planChanges({ set: validSet() }, [MISSING, OPTIONAL]);
    expect(list?.changes[0]).toMatchObject({ summary: PLANNED_TEXT.cannotApply, page: PLANNED_TEXT.other, items: [] });
    expect(list?.changes[0]?.note).toContain("NoSuchQuestion");
    expect(list?.changes[1]).toMatchObject({ summary: PLANNED_TEXT.notWorkedOut, note: PLANNED_TEXT.afterFailed, items: [] });
  });

  it("keeps the changes of one page in one group, in their order", () => {
    const list = planChanges({ set: validSet() }, [OPTIONAL, MISSING, HELP]);
    if (!list) throw new Error("no list");
    expect(plannedGroups(list).map((group) => [group.page, group.changes.map((row) => row.n)])).toEqual([
      ["Shop details", [1]],
      [PLANNED_TEXT.other, [2, 3]],
    ]);
  });
});

describe("markChange", () => {
  it("puts the values of the proposal in place of the planned values for the current change", () => {
    const list = planChanges({ set: validSet() }, [OPTIONAL, HELP]);
    if (!list) throw new Error("no list");
    const marked = markChange(list, 1, "current", NO_CHANGE);
    expect(marked.changes[0]).toMatchObject({ state: "current", summary: PLANNED_TEXT.noChange, items: [] });
    expect(marked.changes[1]).toBe(list.changes[1]);
  });

  it("keeps the values when the proposal has no plain words", () => {
    const list = planChanges({ set: validSet() }, [OPTIONAL, HELP]);
    if (!list) throw new Error("no list");
    const marked = markChange(list, 2, "saved");
    expect(marked.changes[1]).toEqual({ ...list.changes[1], state: "saved" });
  });
});
