import type { ApplyProblem } from "../../domain/change/apply";
import type { SystemIdItem } from "../../domain/change/one-change";
import type { SystemIdList, SystemIdListNote, SystemIdListProblem } from "../../domain/change/system-id-list";
import type { Issue } from "../../domain/proposal";
import { itemList, problemText, shown } from "./change-problems";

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

// The name of each item of a group in plain words. An item of the list is "item n of the list". A change from the model
// has no list, so it is "change n", where n is its place in the reply of the model (slice 15 Task 5).
// names gives the words for the item numbers, with a capital letter at the start, and fromModel is true when one item
// is a change from the model.
type ItemNames = { names: (items: readonly number[]) => string; fromModel: (items: readonly number[]) => boolean };

function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function itemNames(group: readonly SystemIdItem[] | undefined): ItemNames {
  const model = new Map((group ?? []).flatMap((entry) => (entry.modelChange === undefined ? [] : [[entry.item, entry.modelChange] as const])));
  const fromModel = (items: readonly number[]) => items.some((item) => model.has(item));
  const names = (items: readonly number[]): string => {
    const listed = items.filter((item) => !model.has(item));
    const changes = items.flatMap((item) => {
      const place = model.get(item);
      return place === undefined ? [] : [place];
    });
    const parts = [
      ...(listed.length === 0 ? [] : [`${listed.length === 1 ? "item" : "items"} ${itemList(listed)} of the list`]),
      ...(changes.length === 0 ? [] : [`${changes.length === 1 ? "change" : "changes"} ${itemList(changes)}`]),
    ];
    return capital(parts.join(" and "));
  };
  return { names, fromModel };
}

// The reason of a problem of two or more items that names a change from the model. The words of the list say "item".
function modelItemsReason(problem: Extract<ApplyProblem, { items: number[] }>, names: string): string {
  if (problem.kind === "system-id-items-same-system-id") return `${names} change the same system id ${shown(problem.systemId)}. Each system id can have one change only.`;
  return `${names} give the same new system id ${shown(problem.newName)}. Each new system id must be different.`;
}

// The issue of a mixed request whose model reply holds no change that Assist can use for the other words (slice 15
// Task 5). The proposal keeps the item changes of the list. The issue does not block, because the item changes are
// complete without the other words. The person sends the other words again.
export const OTHER_WORDS_ISSUE: Issue = {
  id: "system-id-list:other-words",
  title: "Assist made no change for the other words of the request",
  reason: "The model gave no change that Assist can use for the words of the request outside the list. This proposal holds the changes of the list only. Send the other words again as a new request.",
  blocking: false,
};

// The issue of a mixed request whose model reply Assist cannot read (the Worker gives no change and the issue
// act:unreadable-change). The proposal keeps the item changes of the list, and this issue takes the place of the
// unreadable issue. It does not block, for the reason of OTHER_WORDS_ISSUE.
export const OTHER_WORDS_UNREADABLE_ISSUE: Issue = {
  id: "system-id-list:other-words-unreadable",
  title: "Assist could not read the model reply for the other words of the request",
  reason: "The reply of the model for the words of the request outside the list is not in the expected form. This proposal holds the changes of the list only. Send the other words again as a new request.",
  blocking: false,
};

// The issue of a problem of a group of system id changes (plan Task 15), with the names of the items in its title.
// Undefined for each other problem.
function itemIssue(problem: ApplyProblem, names: ItemNames): Issue | undefined {
  if (problem.kind === "system-id-item") {
    const { item } = problem;
    return { id: `apply:item-${item}:${problem.problem.kind}`, title: `${names.names([item])} cannot change the system id`, reason: problemText(problem), blocking: true };
  }
  if (problem.kind === "system-id-items-same-system-id" || problem.kind === "system-id-items-same-new-name") {
    const { items } = problem;
    const reason = names.fromModel(items) ? modelItemsReason(problem, names.names(items)) : problemText(problem);
    return { id: `apply:items-${items.join("-")}:${problem.kind}`, title: `${names.names(items)} cannot change the system id`, reason, blocking: true };
  }
  return undefined;
}

// The issues of the problems of an apply. A problem of a system id item names the item. other gives the issue of each
// other problem. group holds the items of a change-system-ids change, so that each issue names a change from the model
// as "Change n". A second issue with the same id gets a number at its end, so each id is unique.
export function applyIssues(problems: readonly ApplyProblem[], other: (problem: ApplyProblem, index: number) => Issue, group?: readonly SystemIdItem[]): Issue[] {
  const seen = new Map<string, number>();
  const names = itemNames(group);
  return problems.map((problem, index) => {
    const issue = itemIssue(problem, names) ?? other(problem, index);
    const count = (seen.get(issue.id) ?? 0) + 1;
    seen.set(issue.id, count);
    return count === 1 ? issue : { ...issue, id: `${issue.id}:${count}` };
  });
}
