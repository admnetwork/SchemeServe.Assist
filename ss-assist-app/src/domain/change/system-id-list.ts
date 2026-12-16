import { buildNameIndex } from "../question-set/names";
import type { QuestionSet } from "../question-set/types";
import type { ChangeSystemId } from "./one-change";

// The list reader of slice 15. Spec: docs/specs/doing/slice-15-system-id-change.md, "The list reader".
// Code reads each item "<SystemId> - <old> => <new>" of a request, with no model call. The items can be on separate
// lines, or on one line with spaces between them. For each item:
// 1. <SystemId> must be a question system id or a column system id "<Q>_<C>" of the set. A part name that SchemeServe
//    makes, such as "<Name>_<Part>", is not such a system id.
// 2. <old> must occur exactly one time in <SystemId>, with case.
// 3. When <old> equals <new>, the item changes nothing. The reader gives a note and no change.
// 4. Code replaces <old> with <new>. For a column, <old> must be in the column part, and the change holds the new name
//    of the column only.
// 5. <new> can contain only letters, digits, and underscores. This is a guard of the list reader, not a Core rule.
// An item that breaks a rule gives a problem. The UI shows a problem as a blocking issue.
// The checks of the op (checkOneChange) then check each change, as for a change from the model.

// One item as the request writes it. n is the place of the item in the request, from 1.
export type SystemIdListItem = { n: number; systemId: string; old: string; replacement: string };

// item is the place of the item in the request, from 1. question is the question system id of a column item.
export type SystemIdListProblem =
  | { kind: "system-id-list-not-found"; item: number; systemId: string }
  // A part name that SchemeServe makes from the system id owner, such as "<owner>_<Part>".
  | { kind: "system-id-list-generated"; item: number; systemId: string; owner: string }
  // The new text of the item has a character that is not a letter, a digit, or an underscore. See NEW_TEXT_CHARACTERS.
  | { kind: "system-id-list-bad-new-text"; item: number; systemId: string; replacement: string }
  // The new text of the item is empty, for example after the reader removes a full stop.
  | { kind: "system-id-list-empty-new-text"; item: number; systemId: string }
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

// One item: a system id, a dash, the old text, an arrow, and the new text. A system id has no white space, because Core
// refuses a name with white space (QSS:377-381, QSS is QSA/BLL/QuestionSetsService.cs). So each part is one word.
// The dash can be "-", "–", or "—". The arrow can be "=>", "->", or "→".
// A comma or a semicolon before or after an item separates the items, so it is not part of a name.
const ITEM = /([^\s,;]+)\s+[-–—]\s+(\S+?)\s*(?:=>|->|→)\s*([^\s,;]+)/g;

// A word that can stay between items of a list: a list mark such as "-", "*", "1." or "2)", or a separator.
const SEPARATOR_WORD = /^(?:\d+[.)]|[,;\-–—*•]+)$/;

// The characters of the new text of an item. This is a guard of the list reader, not a Core rule: Core has no character
// rule for names. The parse lets punctuation through, such as a full stop inside a word. The guard stops it before it
// becomes part of a name. It checks the new text only, so an existing system id with another character can change.
const NEW_TEXT_CHARACTERS = /^[A-Za-z0-9_]+$/;

// The name without the backticks around it.
function withoutBackticks(text: string): string {
  return text.replace(/^`+|`+$/g, "");
}

// The new text without backticks and without a full stop at its end, as at the end of a sentence.
function newText(text: string): string {
  return withoutBackticks(withoutBackticks(text).replace(/\.$/, ""));
}

// The places where old occurs in text, with case. Two places can overlap, as "aa" in "aaa".
function places(text: string, old: string): number[] {
  const found: number[] = [];
  for (let at = text.indexOf(old); at !== -1; at = text.indexOf(old, at + 1)) found.push(at);
  return found;
}

// The other words of the request: each line with its items removed, with no line that holds only list marks and
// separators.
function otherWords(request: string): string {
  return request
    .replace(ITEM, " ")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => !line.split(/\s+/).every((word) => word === "" || SEPARATOR_WORD.test(word)))
    .join("\n");
}

// Read the items of a request against the set. It never calls the network or the model.
export function readSystemIdList(request: string, set: QuestionSet): SystemIdList {
  const index = buildNameIndex(set);
  const list: SystemIdList = { items: [], changes: [], problems: [], notes: [], rest: otherWords(request) };
  for (const match of request.matchAll(ITEM)) {
    const systemId = withoutBackticks(match[1] ?? "");
    const old = withoutBackticks(match[2] ?? "");
    const replacement = newText(match[3] ?? "");
    const n = list.items.length + 1;
    list.items.push({ n, systemId, old, replacement });
    const entries = index.byName.get(systemId) ?? [];
    const entry = entries.find((item) => item.kind === "question" || item.kind === "column");
    if (entry === undefined) {
      const owner = entries.find((item) => item.kind === "composite")?.owner;
      list.problems.push(owner ? { kind: "system-id-list-generated", item: n, systemId, owner } : { kind: "system-id-list-not-found", item: n, systemId });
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
    if (old === replacement) {
      list.notes.push({ kind: "system-id-list-same", item: n, systemId, old });
      continue;
    }
    const newSystemId = systemId.slice(0, at) + replacement + systemId.slice(at + old.length);
    const question = set.questionPages[entry.pageIndex]?.questions[entry.questionIndex];
    const questionName = question?.formName ?? "";
    const columnName = entry.columnIndex === null ? null : (question?.columns[entry.columnIndex]?.formName ?? null);
    // A column item changes the column part only. A change of the question part is a change of the question, so the
    // item must name the question system id.
    const prefix = `${questionName}_`;
    if (entry.kind === "column" && (columnName === null || at < prefix.length)) {
      list.problems.push({ kind: "system-id-list-old-in-question", item: n, systemId, old, question: questionName });
      continue;
    }
    if (replacement === "") {
      list.problems.push({ kind: "system-id-list-empty-new-text", item: n, systemId });
      continue;
    }
    if (!NEW_TEXT_CHARACTERS.test(replacement)) {
      list.problems.push({ kind: "system-id-list-bad-new-text", item: n, systemId, replacement });
      continue;
    }
    if (entry.kind === "question" || columnName === null) list.changes.push({ op: "change-system-id", formName: questionName, newName: newSystemId });
    else list.changes.push({ op: "change-system-id", formName: questionName, column: columnName, newName: newSystemId.slice(prefix.length) });
  }
  return list;
}

// True when the request has items and no other words. Such a request makes no model call.
export function isListOnly(list: SystemIdList): boolean {
  return list.items.length > 0 && list.rest === "";
}

// The item number of each change of the list, in the order of changes. An item with a problem or a note gives no change.
export function changeItems(list: SystemIdList): number[] {
  const without = new Set([...list.problems, ...list.notes].map((entry) => entry.item));
  return list.items.filter((item) => !without.has(item.n)).map((item) => item.n);
}

// The part of a request that goes to the model (slice 15 Task 5). A request with no item goes whole. A mixed request
// sends its other words, with the changes of its items as listChanges, so that the model does not give them again.
// A request with only items makes no model call. The browser and E1 (eval/prompt.ts) both use this function.
export function modelRequest(request: string, list: SystemIdList): { request: string; listChanges?: ChangeSystemId[] } {
  if (list.items.length === 0) return { request };
  return list.changes.length === 0 ? { request: list.rest } : { request: list.rest, listChanges: list.changes };
}
