import type { ApplyProblem } from "../domain/change/apply";
import type { SystemIdList, SystemIdListNote, SystemIdListProblem } from "../domain/change/system-id-list";
import type { Issue } from "../domain/proposal";
import { itemList, problemText } from "./change-problems";

// The issues of the list reader for the proposal. Plan: docs/specs/doing/slice-15-system-id-change-plan.md, Task 4.
// A problem of an item blocks sign-off. A note does not block. The words say "system id", as the SchemeServe UI does.

function problemReason(problem: SystemIdListProblem): string {
  switch (problem.kind) {
    case "system-id-list-not-found":
      return `The question set has no system id ${problem.systemId}.`;
    case "system-id-list-generated":
      return `SchemeServe makes the system id ${problem.systemId} from the system id ${problem.owner}. Change the system id of ${problem.owner}.`;
    case "system-id-list-bad-new-text":
      return `The new text ${problem.replacement} of item ${problem.item} has a character that is not a letter, a digit, or an underscore. Check the item.`;
    case "system-id-list-empty-new-text":
      return `Item ${problem.item} has no new text for the system id ${problem.systemId}. Check the item.`;
    case "system-id-list-old-missing":
      return `The system id ${problem.systemId} does not contain ${problem.old}. Upper and lower case must match.`;
    case "system-id-list-old-repeated":
      return `The system id ${problem.systemId} contains ${problem.old} more than one time. Assist does not know which one to change.`;
    case "system-id-list-old-in-question":
      return `In the system id ${problem.systemId}, ${problem.old} is in the system id of the question. To change the question, write an item for the system id ${problem.question}.`;
  }
}

function noteReason(note: SystemIdListNote): string {
  return `In the system id ${note.systemId}, the item changes ${note.old} to ${note.old}. Assist leaves out this item.`;
}

// The issues of the list, in the order of the items.
export function listIssues(list: SystemIdList): Issue[] {
  const issues: { item: number; issue: Issue }[] = [
    ...list.problems.map((problem) => ({
      item: problem.item,
      issue: { id: `system-id-list:${problem.item}:${problem.kind}`, title: `Item ${problem.item} of the list cannot change the system id`, reason: problemReason(problem), blocking: true },
    })),
    ...list.notes.map((note) => ({
      item: note.item,
      issue: { id: `system-id-list:${note.item}:${note.kind}`, title: `Item ${note.item} of the list changes nothing`, reason: noteReason(note), blocking: false },
    })),
  ];
  return issues.sort((a, b) => a.item - b.item).map((entry) => entry.issue);
}

// The issue of a problem of a group of system id changes (plan Task 15), with the item numbers in its title. Undefined
// for each other problem.
function itemIssue(problem: ApplyProblem): Issue | undefined {
  if (problem.kind === "system-id-item") {
    const { item } = problem;
    return { id: `apply:item-${item}:${problem.problem.kind}`, title: `Item ${item} of the list cannot change the system id`, reason: problemText(problem), blocking: true };
  }
  if (problem.kind === "system-id-items-same-system-id" || problem.kind === "system-id-items-same-new-name") {
    const { items } = problem;
    return { id: `apply:items-${items.join("-")}:${problem.kind}`, title: `Items ${itemList(items)} of the list cannot change the system id`, reason: problemText(problem), blocking: true };
  }
  return undefined;
}

// The issues of the problems of an apply. A problem of a system id item names the item. other gives the issue of each
// other problem. A second issue with the same id gets a number at its end, so each id is unique.
export function applyIssues(problems: readonly ApplyProblem[], other: (problem: ApplyProblem, index: number) => Issue): Issue[] {
  const seen = new Map<string, number>();
  return problems.map((problem, index) => {
    const issue = itemIssue(problem) ?? other(problem, index);
    const count = (seen.get(issue.id) ?? 0) + 1;
    seen.set(issue.id, count);
    return count === 1 ? issue : { ...issue, id: `${issue.id}:${count}` };
  });
}
