import { describe, expect, it } from "vitest";
import validRaw from "../../test/fixtures/question-sets/valid.json?raw";
import type { OneChange } from "../domain/change/one-change";
import { parseQuestionSet } from "../domain/question-set/parse";
import type { QuestionSet } from "../domain/question-set/types";
import { NO_CHANGE } from "./plain-change";
import type { InsurersRead } from "./scheme-edit-proposal";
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
const SET_INSURER: OneChange = { op: "risk-group.set-insurer", riskGroup: "Contents", insurerName: "Northgate Insurance" };
const ADD_INSURER: OneChange = { op: "scheme.add-insurer", insurerName: "Fernhill Casualty" };
const COLUMN_OPTIONAL: OneChange = { op: "update-column", formName: "StockItems", column: "Value", field: "required", value: false };
const READ_AT = "2026-12-04T09:00:00Z";
const SCHEME: InsurersRead & { status: "loaded" } = {
  status: "loaded",
  readAt: READ_AT,
  list: [
    { insurerId: 5, name: "Harbour Mutual" },
    { insurerId: 7, name: "Northgate Insurance" },
  ],
};
const ACCOUNT: InsurersRead = { status: "loaded", readAt: READ_AT, list: [...SCHEME.list, { insurerId: 12, name: "Fernhill Casualty" }] };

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

  it("marks a change that does not apply, names it, says why, and does not calculate the changes after it", () => {
    const list = planChanges({ set: validSet() }, [MISSING, OPTIONAL]);
    expect(list?.changes[0]).toMatchObject({
      state: "cannot-apply",
      summary: "Change question NoSuchQuestion: Assist cannot apply this change",
      page: PLANNED_TEXT.other,
      items: [],
    });
    expect(list?.changes[0]?.note).toContain("NoSuchQuestion");
    expect(list?.changes[1]).toMatchObject({
      state: "cannot-apply",
      summary: "Change question ShopName: Assist cannot calculate this change",
      note: PLANNED_TEXT.afterFailed,
      items: [],
    });
  });

  it("keeps a later insurer change when the request did not read the insurers, and calculates the changes after it", () => {
    const list = planChanges({ set: validSet() }, [OPTIONAL, SET_INSURER, HELP]);
    expect(list?.changes[1]).toMatchObject({
      state: "insurers-later",
      summary: "Change risk group Contents",
      note: "Assist reads the insurers when this change is next.",
      items: [],
    });
    expect(list?.changes[2]?.state).toBe("planned");
    expect(list?.changes[2]?.items[0]?.rows[0]).toMatchObject({ label: "Help text", after: "The kind of shop." });
  });

  it("names the insurer of an add from the account insurers", () => {
    const list = planChanges({ set: validSet(), insurers: SCHEME, accountInsurers: ACCOUNT }, [OPTIONAL, ADD_INSURER]);
    expect(list?.changes[1]).toMatchObject({ state: "planned", page: "The scheme", summary: "Add insurer Fernhill Casualty" });
  });

  it("calculates a column change with its values from the set", () => {
    const list = planChanges({ set: validSet() }, [OPTIONAL, COLUMN_OPTIONAL]);
    const row = list?.changes[1];
    expect(row).toMatchObject({ state: "planned", page: "Shop details" });
    expect(row?.items[0]?.rows).toContainEqual(expect.objectContaining({ before: "yes", after: "no" }));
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
