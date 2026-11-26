import type { QuestionOption, QuestionPage, QuestionSet } from "../question-set/types";

// The differences between two question sets. Spec: docs/specs/doing/slice-2-scheme-edit.md, "domain/change".
// diffSets works on any two sets, not only on a set that applyChange made. The read-back compare also uses it.
// Each value in an entry comes from one of the two sets, never from the change. An empty result means that the two
// sets are equal as JSON.

export type DiffKind = "added" | "removed" | "changed";

// "set" is a field of the set. "page" is a page or a field of a page. "question" and "option" are the same for a
// question or an option.
export type DiffLevel = "set" | "page" | "question" | "option";

export type DiffPath = {
  level: DiffLevel;
  // The questionPageId. Null for a set field.
  page: string | null;
  // Null above the question level.
  formName: string | null;
  // Null above the option level.
  optionKey: string | null;
  // The field that changed. Null for an added or a removed page, question, or option.
  field: string | null;
  // The path as text for the UI, for example "Page1 / ShopType / options[Retail] / value".
  display: string;
};

// before is undefined for an added item and for a field that the before set does not have. after is the same for a
// removed item and for a field that the after set does not have.
export type DiffEntry = { kind: DiffKind; path: DiffPath; before: unknown; after: unknown };

// The field "position" shows a move. A page, a question, or an option moves when the order of the items that are in
// both sets changes. The items in the longest run that keeps its order do not move. Each other item gives one
// changed entry for "position". Its before and after values are the id of the item just before it in each set, or
// null at the start. An insert or a remove alone moves nothing. A question that goes to another page gives a removed
// entry and an added entry, because the diff matches questions on the same page only.
const POSITION = "position";

type Location = Omit<DiffPath, "display" | "field">;

function displayOf(location: Location, field: string | null): string {
  const parts: string[] = [];
  if (location.level !== "set") parts.push(String(location.page));
  if (location.level === "question" || location.level === "option") parts.push(String(location.formName));
  if (location.level === "option") parts.push(`options[${String(location.optionKey)}]`);
  if (field !== null) parts.push(field);
  return parts.join(" / ");
}

function entry(kind: DiffKind, location: Location, field: string | null, before: unknown, after: unknown): DiffEntry {
  return { kind, path: { ...location, field, display: displayOf(location, field) }, before, after };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Equal as JSON: a key with the value undefined is the same as a missing key.
function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, index) => sameJson(item, b[index]));
  if (isRecord(a) && isRecord(b)) return fieldNames(a, b).every((key) => sameJson(a[key], b[key]));
  return false;
}

// The keys of both objects that have a value: the keys of a in order, then the other keys of b.
function fieldNames(a: Record<string, unknown>, b: Record<string, unknown>): string[] {
  const keys = Object.keys(a).filter((key) => a[key] !== undefined);
  for (const key of Object.keys(b)) if (b[key] !== undefined && !keys.includes(key)) keys.push(key);
  return keys;
}

// One changed entry for each field that differs. The child list, such as questions, is left to its own diff.
function fieldEntries(before: object, after: object, location: Location, skip: string | null): DiffEntry[] {
  const a = before as Record<string, unknown>;
  const b = after as Record<string, unknown>;
  return fieldNames(a, b)
    .filter((key) => key !== skip && !sameJson(a[key], b[key]))
    .map((key) => entry("changed", location, key, a[key], b[key]));
}

// The match of two lists by id. The nth item with an id matches the nth item with the same id in the other list.
type Matched<T> = { before: T; after: T; moved: boolean; previousBefore: string | null; previousAfter: string | null };
type Step<T> = { kind: "added"; item: T } | { kind: "removed"; item: T } | ({ kind: "matched" } & Matched<T>);

function occurrenceKeys<T>(items: readonly T[], idOf: (item: T) => string | null): string[] {
  const counts = new Map<string, number>();
  return items.map((item) => {
    const id = JSON.stringify(idOf(item));
    const n = counts.get(id) ?? 0;
    counts.set(id, n + 1);
    return `${id}#${n}`;
  });
}

// The positions in the list that are in a longest increasing run. O(n^2) is enough for the size of a page.
function longestIncreasing(values: readonly number[]): Set<number> {
  const length = values.map(() => 1);
  const previous = values.map(() => -1);
  let best = -1;
  values.forEach((value, i) => {
    for (let j = 0; j < i; j++) {
      if (values[j] < value && length[j] + 1 > length[i]) {
        length[i] = length[j] + 1;
        previous[i] = j;
      }
    }
    if (best === -1 || length[i] > length[best]) best = i;
  });
  const kept = new Set<number>();
  for (let i = best; i !== -1; i = previous[i]) kept.add(i);
  return kept;
}

// The steps of a list diff. The order is the order of the after list. A removed item comes just after the matched
// item that is before it in the before list, or at the start.
function diffList<T>(before: readonly T[], after: readonly T[], idOf: (item: T) => string | null): Step<T>[] {
  const beforeKeys = occurrenceKeys(before, idOf);
  const afterKeys = occurrenceKeys(after, idOf);
  const afterIndex = new Map(afterKeys.map((key, index) => [key, index]));
  // For each before item, the index of its match in the after list, or -1.
  const partner = beforeKeys.map((key) => afterIndex.get(key) ?? -1);
  const matchedBefore = partner.flatMap((index, beforeIndex) => (index === -1 ? [] : [beforeIndex]));
  const kept = longestIncreasing(matchedBefore.map((beforeIndex) => partner[beforeIndex]));
  const moved = new Set(matchedBefore.filter((_beforeIndex, i) => !kept.has(i)));
  const beforeOf = new Map(matchedBefore.map((beforeIndex) => [partner[beforeIndex], beforeIndex]));

  const previousId = (items: readonly T[], index: number): string | null => (index === 0 ? null : idOf(items[index - 1]));

  // The removed items after each matched before item. Key -1 is the start of the list.
  const removedAfter = new Map<number, T[]>();
  let anchor = -1;
  before.forEach((item, beforeIndex) => {
    if (partner[beforeIndex] !== -1) anchor = beforeIndex;
    else removedAfter.set(anchor, [...(removedAfter.get(anchor) ?? []), item]);
  });

  const steps: Step<T>[] = (removedAfter.get(-1) ?? []).map((item) => ({ kind: "removed", item }));
  after.forEach((item, index) => {
    const beforeIndex = beforeOf.get(index);
    if (beforeIndex === undefined) {
      steps.push({ kind: "added", item });
      return;
    }
    steps.push({
      kind: "matched",
      before: before[beforeIndex],
      after: item,
      moved: moved.has(beforeIndex),
      previousBefore: previousId(before, beforeIndex),
      previousAfter: previousId(after, index),
    });
    for (const removed of removedAfter.get(beforeIndex) ?? []) steps.push({ kind: "removed", item: removed });
  });
  return steps;
}

// The entries of one list: whole items for added and removed items, and position, field, and child entries for a
// matched item.
function listEntries<T extends object>(
  before: readonly T[],
  after: readonly T[],
  idOf: (item: T) => string | null,
  locate: (item: T) => Location,
  matchedEntries: (before: T, after: T, location: Location) => DiffEntry[],
): DiffEntry[] {
  return diffList(before, after, idOf).flatMap((step): DiffEntry[] => {
    if (step.kind === "added") return [entry("added", locate(step.item), null, undefined, step.item)];
    if (step.kind === "removed") return [entry("removed", locate(step.item), null, step.item, undefined)];
    const location = locate(step.after);
    const position = step.moved ? [entry("changed", location, POSITION, step.previousBefore, step.previousAfter)] : [];
    return [...position, ...matchedEntries(step.before, step.after, location)];
  });
}

function optionEntries(before: unknown, after: unknown, question: Location): DiffEntry[] {
  if (!Array.isArray(before) || !Array.isArray(after)) {
    return sameJson(before, after) ? [] : [entry("changed", question, "options", before, after)];
  }
  return listEntries<QuestionOption>(
    before,
    after,
    (option) => option.key,
    (option) => ({ ...question, level: "option", optionKey: option.key }),
    (a, b, location) => fieldEntries(a, b, location, "key"),
  );
}

function pageEntries(before: readonly QuestionPage[], after: readonly QuestionPage[]): DiffEntry[] {
  return listEntries(
    before,
    after,
    (page) => page.questionPageId,
    (page) => ({ level: "page", page: page.questionPageId, formName: null, optionKey: null }),
    (a, b, pageLocation) => [
      ...fieldEntries(a, b, pageLocation, "questions"),
      ...listEntries(
        a.questions,
        b.questions,
        (question) => question.formName,
        (question) => ({ ...pageLocation, level: "question", formName: question.formName }),
        (qa, qb, location) => [...fieldEntries(qa, qb, location, "options"), ...optionEntries(qa.options, qb.options, location)],
      ),
    ],
  );
}

// The differences from before to after. The order is page order, then question order, then the set fields.
export function diffSets(before: QuestionSet, after: QuestionSet): DiffEntry[] {
  const setLocation: Location = { level: "set", page: null, formName: null, optionKey: null };
  return [...pageEntries(before.questionPages, after.questionPages), ...fieldEntries(before, after, setLocation, "questionPages")];
}
