import { describe, expect, it } from "vitest";
import type { SystemIdList } from "../domain/change/system-id-list";
import { listIssues } from "./system-id-list-issues";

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
