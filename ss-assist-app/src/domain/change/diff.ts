import type { QuestionOption, QuestionPage, QuestionSet, RiskGroup, TableColumn } from "../question-set/types";
import type { OneChange } from "./one-change";

// The differences between two question sets. Spec: docs/specs/done/slice-2-scheme-edit.md, "domain/change".
// diffSets works on any two sets, not only on a set that applyChange made. The read-back compare also uses it.
// Each value in an entry comes from one of the two sets, never from the change. An empty result means that the two
// sets are equal as JSON.

export type DiffKind = "added" | "removed" | "changed";

// "set" is a field of the set. "page" is a page or a field of a page. "question" and "option" are the same for a
// question or an option. "column" is a column of a question or a field of a column. "risk-group" is a risk group or a
// field of a risk group.
export type DiffLevel = "set" | "page" | "question" | "option" | "column" | "risk-group";

export type DiffPath = {
  level: DiffLevel;
  // The questionPageId. Null for a set field.
  page: string | null;
  // Null above the question level.
  formName: string | null;
  // Null above the option level.
  optionKey: string | null;
  // The name of the risk group, and its place among the risk groups with that name, from 0. Present only at the
  // risk-group level. diffList matches the nth risk group with a name to the nth one in the other set.
  riskGroup?: string | null;
  riskGroupOccurrence?: number;
  // The form name of the column, and its place among the columns of the question with that form name, from 0. Present
  // only at the column level. diffList matches the nth column with a form name to the nth one in the other set.
  column?: string | null;
  columnOccurrence?: number;
  // The field that changed. Null for an added or a removed page, question, option, column, or risk group.
  field: string | null;
  // The path as text for the UI, for example "Page1 / ShopType / options[Retail] / value",
  // "Page1 / StockItems / columns[Description] / controlType", or "riskGroups[Main] / defaultInsurer".
  display: string;
};

// before is undefined for an added item and for a field that the before set does not have. after is the same for a
// removed item and for a field that the after set does not have.
export type DiffEntry = { kind: DiffKind; path: DiffPath; before: unknown; after: unknown };

// The field "order" shows a move. A list is the pages of the set, the questions of a page, or the options of a
// question. The columns of a question use the field "columnOrder" (COLUMN_ORDER). When the items that are in both sets have a different order, the list gives one changed entry for
// "order" on its owner: the set, the page, or the question. Its before and after values are the ids of those items
// in the order of each set. An insert or a remove alone does not change the order. The order entry comes before
// the entries of the items. For the set, the order entry of the pages comes before the page entries, and the other
// set fields come last. A question that goes to another page gives a removed entry and an added entry,
// because the diff matches questions on the same page only.
const ORDER = "order";

type Location = Omit<DiffPath, "display" | "field">;

const SET_LOCATION: Location = { level: "set", page: null, formName: null, optionKey: null };

function displayOf(location: Location, field: string | null): string {
  const parts: string[] = [];
  if (location.level === "risk-group") parts.push(`riskGroups[${String(location.riskGroup)}]`);
  else if (location.level !== "set") parts.push(String(location.page));
  if (location.level === "question" || location.level === "option" || location.level === "column") parts.push(String(location.formName));
  if (location.level === "option") parts.push(`options[${String(location.optionKey)}]`);
  if (location.level === "column") parts.push(`columns[${String(location.column)}]`);
  if (field !== null) parts.push(field);
  return parts.join(" / ");
}

function entry(kind: DiffKind, location: Location, field: string | null, before: unknown, after: unknown): DiffEntry {
  return { kind, path: { ...location, field, display: displayOf(location, field) }, before, after };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Equal as JSON: a key with the value undefined is the same as a missing key. The read-back compare also uses it.
export function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, index) => sameJson(item, b[index]));
  if (isRecord(a) && isRecord(b)) return fieldNames(a, b).every((key) => sameJson(a[key], b[key]));
  return false;
}

// The keys of both objects that have a value: the keys of a in order, then the other keys of b.
// The read-back compare also uses it.
export function fieldNames(a: Record<string, unknown>, b: Record<string, unknown>): string[] {
  const keys = new Set(Object.keys(a).filter((key) => a[key] !== undefined));
  for (const key of Object.keys(b)) if (b[key] !== undefined) keys.add(key);
  return [...keys];
}

// One changed entry for each field that differs. The child list, such as questions, is left to its own diff.
function fieldEntries(before: object, after: object, location: Location, ...skip: string[]): DiffEntry[] {
  const a = before as Record<string, unknown>;
  const b = after as Record<string, unknown>;
  return fieldNames(a, b)
    .filter((key) => !skip.includes(key) && !sameJson(a[key], b[key]))
    .map((key) => entry("changed", location, key, a[key], b[key]));
}

// The match of two lists by id. The nth item with an id matches the nth item with the same id in the other list.
type Step<T> = { kind: "added"; item: T } | { kind: "removed"; item: T } | { kind: "matched"; before: T; after: T };

function occurrenceKeys<T>(items: readonly T[], idOf: (item: T) => string | null): string[] {
  const counts = new Map<string, number>();
  return items.map((item) => {
    const id = JSON.stringify(idOf(item));
    const n = counts.get(id) ?? 0;
    counts.set(id, n + 1);
    return `${id}#${n}`;
  });
}

// The steps of a list diff, and the ids of the matched items in the order of each list. Each step is linear in the
// length of the lists. The order of the steps is the order of the after list. A removed item comes just after the
// matched item that is before it in the before list, or at the start.
function diffList<T>(
  before: readonly T[],
  after: readonly T[],
  idOf: (item: T) => string | null,
): { steps: Step<T>[]; beforeOrder: (string | null)[]; afterOrder: (string | null)[] } {
  const afterKeys = occurrenceKeys(after, idOf);
  const afterIndex = new Map(afterKeys.map((key, index) => [key, index]));
  // For each before item, the index of its match in the after list, or -1.
  const partner = occurrenceKeys(before, idOf).map((key) => afterIndex.get(key) ?? -1);
  // For each after item, the index of its match in the before list, or -1.
  const beforeOf = after.map(() => -1);
  partner.forEach((index, beforeIndex) => {
    if (index !== -1) beforeOf[index] = beforeIndex;
  });

  // The removed items after each matched before item. Key -1 is the start of the list.
  const removedAfter = new Map<number, T[]>();
  let anchor = -1;
  before.forEach((item, beforeIndex) => {
    if (partner[beforeIndex] !== -1) {
      anchor = beforeIndex;
      return;
    }
    const removed = removedAfter.get(anchor);
    if (removed) removed.push(item);
    else removedAfter.set(anchor, [item]);
  });

  const steps: Step<T>[] = (removedAfter.get(-1) ?? []).map((item) => ({ kind: "removed", item }));
  after.forEach((item, index) => {
    const beforeIndex = beforeOf[index];
    if (beforeIndex === -1) {
      steps.push({ kind: "added", item });
      return;
    }
    steps.push({ kind: "matched", before: before[beforeIndex], after: item });
    for (const removed of removedAfter.get(beforeIndex) ?? []) steps.push({ kind: "removed", item: removed });
  });
  const beforeOrder = before.filter((_item, index) => partner[index] !== -1).map(idOf);
  const afterOrder = after.filter((_item, index) => beforeOf[index] !== -1).map(idOf);
  return { steps, beforeOrder, afterOrder };
}

// The entries of one list: the order entry on the owner, then whole items for added and removed items, and field
// and child entries for a matched item.
function listEntries<T extends object>(
  owner: Location,
  before: readonly T[],
  after: readonly T[],
  idOf: (item: T) => string | null,
  locate: (item: T) => Location,
  matchedEntries: (before: T, after: T, location: Location) => DiffEntry[],
  orderField: string = ORDER,
): DiffEntry[] {
  const { steps, beforeOrder, afterOrder } = diffList(before, after, idOf);
  // The nth match of an id keeps the order of the ids that are the same, so two equal id lists mean the same order.
  const order = sameJson(beforeOrder, afterOrder) ? [] : [entry("changed", owner, orderField, beforeOrder, afterOrder)];
  return [
    ...order,
    ...steps.flatMap((step): DiffEntry[] => {
      if (step.kind === "added") return [entry("added", locate(step.item), null, undefined, step.item)];
      if (step.kind === "removed") return [entry("removed", locate(step.item), null, step.item, undefined)];
      return matchedEntries(step.before, step.after, locate(step.after));
    }),
  ];
}

function optionEntries(before: unknown, after: unknown, question: Location): DiffEntry[] {
  if (!Array.isArray(before) || !Array.isArray(after)) {
    return sameJson(before, after) ? [] : [entry("changed", question, "options", before, after)];
  }
  return listEntries<QuestionOption>(
    question,
    before,
    after,
    (option) => option.key,
    (option) => ({ ...question, level: "option", optionKey: option.key }),
    (a, b, location) => fieldEntries(a, b, location, "key"),
  );
}

// A change of a system id, so that the diff pairs the item under its old form name with the item under its new form
// name. formName is the question form name before the change. column is the column form name before the change, for a
// column change. newName is the new form name of the question, or of the column. Slice 15 Task 2.
export type DiffRename = { formName: string; column?: string; newName: string };

// One rename, or the renames of a group of system id changes that apply together (slice 15 Task 15).
export type DiffRenames = DiffRename | readonly DiffRename[];

function oneRename(change: { formName: string; column?: string; newName: string }): DiffRename {
  return { formName: change.formName, ...(change.column === undefined ? {} : { column: change.column }), newName: change.newName };
}

// The renames that diffSets needs to pair each old item with its new one, for a change of a system id or a group of
// them. Undefined for each other change.
export function diffRename(change: OneChange): DiffRenames | undefined {
  if (change.op === "change-system-id") return oneRename(change);
  if (change.op === "change-system-ids") return change.items.map((item) => oneRename(item.change));
  return undefined;
}

// The new form names of the renamed items: the questions by their old form name, and the columns by the old form name
// of their question, then by their old form name.
type RenameMaps = { questions: ReadonlyMap<string, string>; columns: ReadonlyMap<string, ReadonlyMap<string, string>> };

function renameMaps(renames: DiffRenames | undefined): RenameMaps {
  const list: readonly DiffRename[] = renames === undefined ? [] : Array.isArray(renames) ? renames : [renames as DiffRename];
  const questions = new Map<string, string>();
  const columns = new Map<string, Map<string, string>>();
  for (const rename of list) {
    if (rename.column === undefined) questions.set(rename.formName, rename.newName);
    else columns.set(rename.formName, new Map([...(columns.get(rename.formName) ?? []), [rename.column, rename.newName]]));
  }
  return { questions, columns };
}

// The id of an item for the match. An item of the before list that a rename names gets its new form name. An item of
// the after list keeps its own form name, so that a swap of two names pairs each item with its own new name.
function renamedIdOf<T extends { formName: string | null }>(before: readonly T[], map: ReadonlyMap<string, string> | undefined): (item: T) => string | null {
  const old = new Set(before);
  return (item) => (item.formName !== null && old.has(item) ? (map?.get(item.formName) ?? item.formName) : item.formName);
}

// The order field of the columns of a question. It differs from "order", the order of the options, so that the two
// never mix.
export const COLUMN_ORDER = "columnOrder";

// The place of the item among the items with its id, in the list that holds it.
function occurrenceIn<T>(item: T, before: readonly T[], after: readonly T[], idOf: (item: T) => string | null): number {
  const list = after.includes(item) ? after : before;
  return list.slice(0, list.indexOf(item)).filter((other) => idOf(other) === idOf(item)).length;
}

// The entries of the columns of a question, matched by form name. Each changed field of a column gives one entry at the
// column level. The options of a column are one field. A move gives the question field columnOrder. Plan:
// docs/specs/doing/slice-2a-feedback-from-user-plan.md, Task 4.
function columnEntries(before: unknown, after: unknown, question: Location, renames?: ReadonlyMap<string, string>): DiffEntry[] {
  if (!Array.isArray(before) || !Array.isArray(after)) {
    return sameJson(before, after) ? [] : [entry("changed", question, "columns", before, after)];
  }
  const a = before as TableColumn[];
  const b = after as TableColumn[];
  const idOf = renamedIdOf(a, renames);
  return listEntries<TableColumn>(
    question,
    a,
    b,
    idOf,
    (column) => ({ ...question, level: "column", column: column.formName, columnOccurrence: occurrenceIn(column, a, b, idOf) }),
    (x, y, location) => fieldEntries(x, y, location),
    COLUMN_ORDER,
  );
}

function pageEntries(before: readonly QuestionPage[], after: readonly QuestionPage[], maps: RenameMaps): DiffEntry[] {
  return listEntries(
    SET_LOCATION,
    before,
    after,
    (page) => page.questionPageId,
    (page) => ({ level: "page", page: page.questionPageId, formName: null, optionKey: null }),
    (a, b, pageLocation) => [
      ...fieldEntries(a, b, pageLocation, "questions"),
      ...listEntries(
        pageLocation,
        a.questions,
        b.questions,
        renamedIdOf(a.questions, maps.questions),
        (question) => ({ ...pageLocation, level: "question", formName: question.formName }),
        (qa, qb, location) => [
          ...fieldEntries(qa, qb, location, "options", "columns"),
          ...optionEntries(qa.options, qb.options, location),
          ...columnEntries(qa.columns, qb.columns, location, qa.formName === null ? undefined : maps.columns.get(qa.formName)),
        ],
      ),
    ],
  );
}

// The order field of the risk groups. It differs from "order", the order of the pages, so that the two never mix.
export const RISK_GROUP_ORDER = "riskGroupOrder";

// The entries of the risk groups, matched by name. A changed field of a risk group, such as defaultInsurer, gives one
// entry at the risk-group level. The modifiers of a risk group are one field. A move gives the set field
// riskGroupOrder. Publish also matches a risk group to its record by name (QSA/DAL/QuestionSetsData.cs:478).
function riskGroupEntries(before: readonly RiskGroup[], after: readonly RiskGroup[]): DiffEntry[] {
  const occurrence = (group: RiskGroup): number => occurrenceIn(group, before, after, (item) => item.name);
  return listEntries(
    SET_LOCATION,
    before,
    after,
    (group) => group.name,
    (group) => ({ level: "risk-group", page: null, formName: null, optionKey: null, riskGroup: group.name, riskGroupOccurrence: occurrence(group) }),
    (a, b, location) => fieldEntries(a, b, location),
    RISK_GROUP_ORDER,
  );
}

// The differences from before to after. The order entry of the pages, if any, comes first. Then come the page
// entries in page order, each with its question entries in question order. The risk group entries follow, in the
// order of the risk groups. The other set fields come last. With a rename, the renamed question or column gives a
// changed entry for formName in place of a removed entry and an added entry.
export function diffSets(before: QuestionSet, after: QuestionSet, rename?: DiffRenames): DiffEntry[] {
  return [
    ...pageEntries(before.questionPages, after.questionPages, renameMaps(rename)),
    ...riskGroupEntries(before.riskGroups, after.riskGroups),
    ...fieldEntries(before, after, SET_LOCATION, "questionPages", "riskGroups"),
  ];
}
