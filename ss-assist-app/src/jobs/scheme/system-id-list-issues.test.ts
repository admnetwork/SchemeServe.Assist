import { describe, expect, it } from "vitest";
import type { SystemIdList } from "../../domain/change/system-id-list";
import type { ApplyProblem } from "../../domain/change/apply";
import type { SystemIdItem } from "../../domain/change/one-change";
import { applyIssues, listIssues } from "./system-id-list-issues";

// The issue texts of the list reader. Plan: docs/specs/doing/slice-15-system-id-change-plan.md, Task 4.
// All names are synthetic.

function list(part: Partial<SystemIdList>): SystemIdList {
  return { items: [], changes: [], problems: [], notes: [], rest: "", ...part };
}

describe("listIssues", () => {
  it("names the item in the title of a blocking issue", () => {
    const [issue] = listIssues(list({ problems: [{ kind: "system-id-list-not-found", item: 3, systemId: "Alpha" }] }));
    expect(issue).toEqual({
      id: "system-id-list:3:system-id-list-not-found",
      title: "Item 3 of the list cannot change the system id",
      reason: "The question set has no system id Alpha.",
      blocking: true,
    });
  });

  it("says that upper and lower case must match for old text that is not in the system id", () => {
    const [issue] = listIssues(list({ problems: [{ kind: "system-id-list-old-missing", item: 1, systemId: "Alpha", old: "alp" }] }));
    expect(issue?.reason).toBe("The system id Alpha does not contain alp. Upper and lower case must match.");
  });

  it("names the new text and the item for new text with a character that is not allowed", () => {
    const [issue] = listIssues(list({ problems: [{ kind: "system-id-list-bad-new-text", item: 2, systemId: "Alpha", replacement: "Be-ta" }] }));
    expect(issue?.reason).toBe("The new text Be-ta of item 2 has a character that is not a letter, a digit, or an underscore. Check the item.");
    expect(issue?.blocking).toBe(true);
  });

  it("says that the new text is empty", () => {
    const [issue] = listIssues(list({ problems: [{ kind: "system-id-list-empty-new-text", item: 1, systemId: "Alpha" }] }));
    expect(issue?.reason).toBe("Item 1 has no new text for the system id Alpha. Check the item.");
    expect(issue?.blocking).toBe(true);
  });

  it("names the system id that a part name comes from", () => {
    const [issue] = listIssues(list({ problems: [{ kind: "system-id-list-generated", item: 1, systemId: "Car_Make", owner: "Car" }] }));
    expect(issue?.reason).toBe("SchemeServe makes the system id Car_Make from the system id Car. Change the system id of Car.");
  });

  it("gives the issues in the order of the items", () => {
    const issues = listIssues(
      list({
        problems: [{ kind: "system-id-list-not-found", item: 2, systemId: "Bravo" }],
        notes: [{ kind: "system-id-list-same", item: 1, systemId: "Alpha", old: "A" }],
      }),
    );
    expect(issues.map((issue) => issue.id)).toEqual(["system-id-list:1:system-id-list-same", "system-id-list:2:system-id-list-not-found"]);
  });
});

// Slice 15 Task 5: the issues of a group with changes from the model. A change from the model has no list, so its
// issue says "Change n", where n is its place in the reply of the model.
describe("applyIssues, the names of the items", () => {
  const rename = (formName: string, newName: string) => ({ op: "change-system-id" as const, formName, newName });
  // Item 1 comes from the list. Items 2 and 3 are changes 1 and 3 of the reply of the model.
  const ITEMS: SystemIdItem[] = [
    { item: 1, change: rename("Alpha", "Charlie") },
    { item: 2, change: rename("Bravo", "Charlie"), modelChange: 1 },
    { item: 3, change: rename("Delta", "Echo Name"), modelChange: 3 },
  ];
  const other = () => ({ id: "other", title: "Other", reason: "Other", blocking: true });
  const titles = (problems: ApplyProblem[], items?: SystemIdItem[]) => applyIssues(problems, other, items).map((issue) => issue.title);

  it("says Change n for one change from the model", () => {
    const problem: ApplyProblem = { kind: "system-id-item", item: 3, problem: { kind: "system-id-has-whitespace", systemId: "Delta", newName: "Echo Name" } };
    expect(titles([problem], ITEMS)).toEqual(["Change 3 cannot change the system id"]);
  });

  it("names an item of the list and a change from the model together", () => {
    const problem: ApplyProblem = { kind: "system-id-items-same-new-name", items: [1, 2], newName: "Charlie" };
    const [issue] = applyIssues([problem], other, ITEMS);
    expect(issue?.title).toBe("Item 1 of the list and change 1 cannot change the system id");
    expect(issue?.reason).toBe("Item 1 of the list and change 1 give the same new system id Charlie. Each new system id must be different.");
  });

  it("names two changes from the model", () => {
    const problem: ApplyProblem = { kind: "system-id-items-same-system-id", items: [2, 3], systemId: "Bravo" };
    const [issue] = applyIssues([problem], other, ITEMS);
    expect(issue?.title).toBe("Changes 1 and 3 cannot change the system id");
    expect(issue?.reason).toBe("Changes 1 and 3 change the same system id Bravo. Each system id can have one change only.");
  });

  it("keeps the words of the list for items of the list only", () => {
    const problem: ApplyProblem = { kind: "system-id-items-same-system-id", items: [1, 4], systemId: "Alpha" };
    const [issue] = applyIssues([problem], other, [...ITEMS, { item: 4, change: rename("Alpha", "Foxtrot") }]);
    expect(issue?.title).toBe("Items 1 and 4 of the list cannot change the system id");
    expect(issue?.reason).toBe("Items 1 and 4 change the same system id Alpha. Each system id can have one item only.");
  });
});
