import { describe, expect, it } from "vitest";
import validRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import { column, question, setWithPages } from "../../../test/question-set-builder";
import type { OneChange } from "../../domain/change/one-change";
import { parseQuestionSet } from "../../domain/question-set/parse";
import type { QuestionSet } from "../../domain/question-set/types";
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

// Plan: docs/specs/doing/slice-15-system-id-change-plan.md, Task 2. planChanges applies each change to the set of the
// change before it, so the checks of each change see the names of the changes before it. All names are synthetic.
describe("planChanges: change-system-id", () => {
  function systemIdSet(): QuestionSet {
    return setWithPages([question("Alpha", "Text"), question("Premises", "MultiPage", [column("Address", "Text")]), question("Bravo", "Text")]);
  }

  function rename(formName: string, newName: string, columnName?: string): OneChange {
    return { op: "change-system-id", formName, ...(columnName === undefined ? {} : { column: columnName }), newName };
  }

  it("shows each change of a system id with its values from the set", () => {
    const list = planChanges({ set: systemIdSet() }, [rename("Alpha", "Charlie"), rename("Premises", "Location", "Address")]);
    expect(list?.changes.map((row) => row.state)).toEqual(["planned", "planned"]);
    expect(list?.changes[0]?.items[0]?.rows).toContainEqual(expect.objectContaining({ label: "System id", before: "Alpha", after: "Charlie" }));
    expect(list?.changes[1]?.items[0]?.rows).toContainEqual(expect.objectContaining({ label: "Column Location: System id", before: "Address", after: "Location" }));
  });

  it("blocks a second change to the same new system id", () => {
    const list = planChanges({ set: systemIdSet() }, [rename("Alpha", "Charlie"), rename("Bravo", "Charlie")]);
    expect(list?.changes[0]?.state).toBe("planned");
    expect(list?.changes[1]).toMatchObject({ state: "cannot-apply" });
    expect(list?.changes[1]?.note).toContain("Charlie");
  });

  it("blocks a second change of the same system id", () => {
    const list = planChanges({ set: systemIdSet() }, [rename("Alpha", "Charlie"), rename("Alpha", "Delta")]);
    expect(list?.changes[0]?.state).toBe("planned");
    expect(list?.changes[1]).toMatchObject({ state: "cannot-apply" });
    expect(list?.changes[1]?.note).toContain("Alpha");
  });

  it("blocks a change to a name that an earlier change derives", () => {
    const list = planChanges({ set: systemIdSet() }, [rename("Premises", "Site"), rename("Bravo", "Site_Address")]);
    expect(list?.changes[0]?.state).toBe("planned");
    expect(list?.changes[1]).toMatchObject({ state: "cannot-apply" });
    expect(list?.changes[1]?.note).toContain("Site_Address");
  });
});

// Plan: docs/specs/doing/slice-15-system-id-change-plan.md, Task 15. The system id changes of a request are one change
// of the list, with all its items. All names are synthetic.
describe("planChanges: change-system-ids", () => {
  function systemIdSet(): QuestionSet {
    return setWithPages([question("Alpha", "Text"), question("Premises", "MultiPage", [column("Address", "Text")]), question("Bravo", "Text")]);
  }

  const GROUP: OneChange = {
    op: "change-system-ids",
    items: [
      { item: 1, change: { op: "change-system-id", formName: "Alpha", newName: "Bravo" } },
      { item: 2, change: { op: "change-system-id", formName: "Bravo", newName: "Alpha" } },
    ],
  };
  const OPTIONAL_PREMISES: OneChange = { op: "update-question", formName: "Premises", field: "required", value: false };

  it("shows all the items of the group as one change, before the other changes", () => {
    const list = planChanges({ set: systemIdSet() }, [GROUP, OPTIONAL_PREMISES]);
    expect(list?.of).toBe(2);
    expect(list?.changes.map((row) => row.state)).toEqual(["planned", "planned"]);
    const rows = list?.changes[0]?.items.flatMap((item) => item.rows) ?? [];
    expect(rows).toContainEqual(expect.objectContaining({ label: "System id", before: "Alpha", after: "Bravo" }));
    expect(rows).toContainEqual(expect.objectContaining({ label: "System id", before: "Bravo", after: "Alpha" }));
  });
});
