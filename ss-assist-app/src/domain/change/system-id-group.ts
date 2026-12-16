import type { ChangeSystemId, OneChange } from "./one-change";

// The group of the system id changes of a request. Plan: docs/specs/doing/slice-15-system-id-change-plan.md, Task 15.
// All the change-system-id changes of one request form one change-system-ids change, so that they make one proposal
// with one Confirm. The group comes first. The other changes follow in their order, in the queue of slice 2.

// The changes with all the system id changes in one group, first. items holds the item number of each system id change,
// in order, such as the numbers of the list reader. Without it, the numbers are 1, 2, 3, and so on. A list with no
// system id change stays as it is.
export function groupSystemIdChanges(changes: readonly OneChange[], items?: readonly number[]): OneChange[] {
  const systemIds = changes.filter((change): change is ChangeSystemId => change.op === "change-system-id");
  if (systemIds.length === 0) return [...changes];
  const others = changes.filter((change) => change.op !== "change-system-id");
  const group: OneChange = { op: "change-system-ids", items: systemIds.map((change, index) => ({ item: items?.[index] ?? index + 1, change })) };
  return [group, ...others];
}
