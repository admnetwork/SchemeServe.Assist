import { buildNameIndex } from "../question-set/names";
import type { QuestionSet } from "../question-set/types";
import type { ChangeSystemId } from "./one-change";

// The list reader of slice 15. Spec: docs/specs/doing/slice-15-system-id-change.md, "The list reader".
// Code reads each item "<SystemId> - <old> => <new>" of a request, with no model call. The items can be on separate
// lines, or on one line with spaces between them. For each item:
// 1. <SystemId> must be a question system id or a column system id "<Q>_<C>" of the set.
// 2. <old> must occur exactly one time in <SystemId>, with case.
// 3. Code replaces <old> with <new>. For a column, the change holds the new name of the column only.
// 4. When <old> equals <new>, the item changes nothing. The reader gives a note and no change.
// An item that breaks rule 1 or rule 2 gives a problem. The UI shows a problem as a blocking issue.
// The checks of the op (checkOneChange) then check each change, as for a change from the model.

// One item as the request writes it. n is the place of the item in the request, from 1.
export type SystemIdListItem = { n: number; systemId: string; old: string; replacement: string };

// item is the place of the item in the request, from 1. question is the question system id of a column item.
export type SystemIdListProblem =
  | { kind: "system-id-list-not-found"; item: number; systemId: string }
  | { kind: "system-id-list-old-missing"; item: number; systemId: string; old: string }
  | { kind: "system-id-list-old-repeated"; item: number; systemId: string; old: string }
  | { kind: "system-id-list-old-in-question"; item: number; systemId: string; old: string; question: string };

export type SystemIdListNote = { kind: "system-id-list-same"; item: number; systemId: string; old: string };

// The result of the reader. changes holds one change for each item that gives a change, in the order of the request.
// rest holds the other words of the request, with no item. It is empty when the request has only items.
export type SystemIdList = {
  items: SystemIdListItem[];
  changes: ChangeSystemId[];
  problems: SystemIdListProblem[];
  notes: SystemIdListNote[];
  rest: string;
};

// One item: a system id, a dash, the old text, "=>", and the new text. A system id has no white space, because Core
// refuses a name with white space (QSS:377-381, QSS is QSA/BLL/QuestionSetsService.cs). So each part is one word.
// A comma or a semicolon before or after an item separates the items, so it is not part of a name.
const ITEM = /([^\s,;]+)\s+[-–]\s+(\S+)\s*=>\s*([^\s,;]+)/g;

// The marks that can stay between items of a list: list marks and separators. Other text is other words.
const SEPARATORS = /^[\s,;\-–*•]*$/;

// The places where old occurs in text, with case. Two places can overlap, as "aa" in "aaa".
function places(text: string, old: string): number[] {
  const found: number[] = [];
  for (let at = text.indexOf(old); at !== -1; at = text.indexOf(old, at + 1)) found.push(at);
  return found;
}

// The other words of the request: each line with its items removed, with no line that holds only separators.
function otherWords(request: string): string {
  return request
    .replace(ITEM, " ")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => !SEPARATORS.test(line))
    .join("\n");
}

// Read the items of a request against the set. It never calls the network or the model.
export function readSystemIdList(request: string, set: QuestionSet): SystemIdList {
  const index = buildNameIndex(set);
  const list: SystemIdList = { items: [], changes: [], problems: [], notes: [], rest: otherWords(request) };
  for (const match of request.matchAll(ITEM)) {
    const [, systemId = "", old = "", replacement = ""] = match;
    const n = list.items.length + 1;
    list.items.push({ n, systemId, old, replacement });
    const entry = index.byName.get(systemId)?.find((item) => item.kind === "question" || item.kind === "column");
    if (entry === undefined) {
      list.problems.push({ kind: "system-id-list-not-found", item: n, systemId });
      continue;
    }
    if (old === replacement) {
      list.notes.push({ kind: "system-id-list-same", item: n, systemId, old });
      continue;
    }
    const found = places(systemId, old);
    const at = found[0];
    if (at === undefined) {
      list.problems.push({ kind: "system-id-list-old-missing", item: n, systemId, old });
      continue;
    }
    if (found.length > 1) {
      list.problems.push({ kind: "system-id-list-old-repeated", item: n, systemId, old });
      continue;
    }
    const newSystemId = systemId.slice(0, at) + replacement + systemId.slice(at + old.length);
    const question = set.questionPages[entry.pageIndex]?.questions[entry.questionIndex];
    const questionName = question?.formName ?? "";
    if (entry.kind === "question") {
      list.changes.push({ op: "change-system-id", formName: questionName, newName: newSystemId });
      continue;
    }
    const columnName = entry.columnIndex === null ? null : (question?.columns[entry.columnIndex]?.formName ?? null);
    // A column item changes the column part only. A change of the question part is a change of the question, so the
    // item must name the question system id.
    const prefix = `${questionName}_`;
    if (columnName === null || at < prefix.length) {
      list.problems.push({ kind: "system-id-list-old-in-question", item: n, systemId, old, question: questionName });
      continue;
    }
    list.changes.push({ op: "change-system-id", formName: questionName, column: columnName, newName: newSystemId.slice(prefix.length) });
  }
  return list;
}

// True when the request has items and no other words. Such a request makes no model call.
export function isListOnly(list: SystemIdList): boolean {
  return list.items.length > 0 && list.rest === "";
}
