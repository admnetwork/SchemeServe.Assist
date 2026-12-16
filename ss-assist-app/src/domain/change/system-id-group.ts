import type { ChangeSystemId, OneChange, SystemIdItem } from "./one-change";
import { changeItems, type SystemIdList } from "./system-id-list";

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

// The changes of one request, in order, and the quote of each change. quotes[n] holds the changes of the model that
// change n comes from, as the model gave them: the evidence of its proposal. It is empty for a group of list items only.
// given holds the changes of the list, then the changes of the model, with the names of the set that the request read,
// and with no exact repeat of a list change. The coverage and the record of the previous proposal use it.
export type RequestChanges = { changes: OneChange[]; quotes: OneChange[][]; given: OneChange[] };

function sameSystemIdChange(a: ChangeSystemId, b: ChangeSystemId): boolean {
  return a.formName === b.formName && a.column === b.column && a.newName === b.newName;
}

// The key of a column in the map of the column names.
function columnKey(formName: string, column: string): string {
  return JSON.stringify([formName, column]);
}

// A change of the model with each old system id of the request changed to its new name. The system id changes apply
// first, so a later change that names an old system id would not apply. questions maps an old question formName to its
// new formName. columns maps an old question formName and an old column formName to the new column formName. A new
// name of a question or a page that the change adds stays as it is.
function withNewNames(change: OneChange, questions: ReadonlyMap<string, string>, columns: ReadonlyMap<string, string>): OneChange {
  const name = (formName: string) => questions.get(formName) ?? formName;
  switch (change.op) {
    case "update-question":
    case "remove-question":
    case "add-option":
    case "update-option":
    case "duplicate":
      return questions.has(change.formName) ? { ...change, formName: name(change.formName) } : change;
    case "update-column": {
      const column = columns.get(columnKey(change.formName, change.column));
      if (!questions.has(change.formName) && column === undefined) return change;
      return { ...change, formName: name(change.formName), column: column ?? change.column };
    }
    case "add-question":
      return change.after !== null && questions.has(change.after) ? { ...change, after: name(change.after) } : change;
    default:
      return change;
  }
}

// The changes of a request (slice 15 Task 5). list is the read of the list reader. modelChanges are the changes of the
// model as they came, or none for a request with only list items.
// 1. The system id changes form one group, first: the changes of the list items, then the system id changes of the
//    model. A list item keeps its number. A change of the model gets the next free number, and modelChange holds its
//    place in the reply. A change of the model that equals a change of the list is the same change, so the group
//    holds it one time (prompt rule 34).
// 2. The other changes of the model follow in their order, each with the new names of the request (withNewNames).
export function requestChanges(list: SystemIdList, modelChanges: readonly OneChange[]): RequestChanges {
  const numbers = changeItems(list);
  const items: SystemIdItem[] = list.changes.map((change, index) => ({ item: numbers[index] ?? index + 1, change }));
  const modelSystemIds: ChangeSystemId[] = [];
  const others: OneChange[] = [];
  const given: OneChange[] = [...list.changes];
  modelChanges.forEach((change, index) => {
    if (change.op !== "change-system-id") {
      others.push(change);
      given.push(change);
      return;
    }
    modelSystemIds.push(change);
    if (list.changes.some((listed) => sameSystemIdChange(listed, change))) return;
    given.push(change);
    items.push({ item: list.items.length + modelSystemIds.length, change, modelChange: index + 1 });
  });
  const questions = new Map<string, string>();
  const columns = new Map<string, string>();
  for (const { change } of items) {
    if (change.column === undefined) questions.set(change.formName, change.newName);
    else columns.set(columnKey(change.formName, change.column), change.newName);
  }
  const mapped = others.map((change) => withNewNames(change, questions, columns));
  if (items.length === 0) return { changes: mapped, quotes: others.map((change) => [change]), given };
  return {
    changes: [{ op: "change-system-ids", items }, ...mapped],
    quotes: [modelSystemIds, ...others.map((change) => [change])],
    given,
  };
}
