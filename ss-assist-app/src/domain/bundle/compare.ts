import { fieldNames, sameJson } from "../change/diff";
import { isBlank } from "../question-set/blank";
import { parseControlType } from "../question-set/control-types";
import { folded } from "./mapping";
import { remapRecord } from "./remap";
import { valueAt } from "./slots";
import type { BundleRecord, IdKind } from "./types";

// The compare of a built bundle with a reference bundle, slice 11 Task 16. Spec: docs/specs/doing/
// slice-11-build-from-specification.md, "The compare". The compare view and E4 use this one function.
// It reads the question-set unit and the page units only. It makes no request and needs no environment.
//
// What counts as a question:
// - Each question counts as one, and each column of a question counts as one. The 76 questions of E4 hold the columns
//   of a MultiPage and of a TableControl. A column on a question of another type also counts, so that none is lost.
// - A question never matches a column.
//
// The match. Each question is in at most one match. Each rule below applies to all the questions that the rules before
// it left over. When several questions have the same name or the same text, the first matches the first.
// - A question: the same form name on the same page, then the same form name on any page, then the same text on the
//   same page.
// - A column: the same form name in the matched question, then the same text in the matched question on the same page,
//   then the same text on the same page. The last rule applies only when the question of each of the two columns has no
//   match, so a column never matches a column of an unrelated table.
// - Each text rule first tries the same text with the same control type, then the same text with any type.
// - A form name matches with case, as in Core (question-set/names.ts). A text matches with no case and no extra spaces.
//   A blank name or a blank text never matches.
// - Two pages are the same page when they have the same id and title, then the same title, then the same id. The id
//   alone counts only when at least one of the two titles is blank. A build and a finished scheme both number their
//   pages, such as "Page2", so an equal id with two different titles proves nothing.
//
// "Exact" means equal field for field, as the E4 runs of the experiment measured it. The spec does not define it.
// - The form name and each other field of the question are equal. For a column, the form name of its question is also
//   equal. For a question with columns, its columns and their order are also equal.
// - An absent field and an empty field are equal (isEmpty), because Core leaves an empty field out of its JSON.
// - The page and the position do not count.
// - SERVER_FIELDS do not count. The value of a source id does not count, because it means nothing in another
//   environment. `idsNotCompared` names the kinds of those ids, so that the person can check them. An id on one side
//   only is a difference.

// The records of one side. A batch file and the records of a loaded bundle both fit.
export type CompareSide = { records: readonly BundleRecord[] };

export type SideName = "reference" | "built";

export type CompareItem = {
  kind: "question" | "column";
  pageId: string | null;
  pageTitle: string | null;
  // The form name of the question that holds the column. Null for a question.
  parent: string | null;
  formName: string | null;
  text: string | null;
  controlType: string | null;
};

export type MatchedBy = "form-name" | "text";

// `differs` holds the name of each field that is not equal, as Core's JSON names it. "parent" is the question of a column.
// It is empty for an exact match only.
export type ComparedQuestion =
  | { found: true; reference: CompareItem; built: CompareItem; matchedBy: MatchedBy; sameType: boolean; exact: boolean; differs: string[]; idsNotCompared: IdKind[] }
  | { found: false; reference: CompareItem; sameType: false; exact: false };

// `questions` does not count the columns. The two together are the total of the side.
export type SideCounts = { pages: number; questions: number; columns: number; riskGroups: number; questionTriggers: number; pageTriggers: number };

export type CompareTotals = { questions: number; found: number; byFormName: number; byText: number; sameType: number; exact: number };

// - no-question-set: the bundle has no question-set unit, such as a bundle of rules only.
// - slot-mismatch: an id slot does not fit its body. checkBundle refuses such a bundle, so this is a second guard.
export type CompareProblem = { side: SideName; reason: "no-question-set" | "slot-mismatch" };

export type BundleCompare =
  | {
      ok: true;
      // One row for each question and column of the reference, in the order of the set.
      questions: ComparedQuestion[];
      extra: Record<SideName, CompareItem[]>;
      counts: Record<SideName, SideCounts>;
      totals: CompareTotals;
    }
  | { ok: false; problems: CompareProblem[] };

type Json = Record<string, unknown>;

// A page, or a question or a column with its place. `body` holds each source id as the same number.
type Page = { id: string | null; title: string | null };
type Entry = { item: CompareItem; page: Page; parent: Entry | null; body: unknown; idKinds: IdKind[] };
type Side = { pages: Page[]; questions: Entry[]; columns: Entry[]; all: Entry[]; counts: SideCounts };

// The fields that only an older export holds and no build writes: the id of a charge or a modifier, and a flag that Core
// computed from the triggers. The batch already leaves out the question id (question-set.ts).
const SERVER_FIELDS: ReadonlySet<string> = new Set(["id", "hasHiddenTrigger"]);

// TimeSpan.Zero, as Core writes it.
const ZERO_TIME = "00:00:00";

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function listOf(value: unknown, field: string): unknown[] {
  const list = isObject(value) ? value[field] : undefined;
  return Array.isArray(list) ? list : [];
}

function textOf(value: unknown, field: string): string | null {
  const text = isObject(value) ? value[field] : undefined;
  return typeof text === "string" ? text : null;
}

// Read one side. The read is tolerant, because an older export leaves out empty lists, such as `terms`.
function readSide({ records }: CompareSide): Side | CompareProblem["reason"] {
  const settings = records.find(({ unit }) => unit.kind === "question-set");
  if (!settings) return "no-question-set";
  const pages: Page[] = [];
  const questions: Entry[] = [];
  const columns: Entry[] = [];
  const all: Entry[] = [];
  let questionTriggers = 0;
  for (const record of records) {
    if (record.unit.kind !== "page") continue;
    // Put the same number in place of each source id, so that only the presence of an id counts.
    const masked = remapRecord(record, () => 1);
    if (!masked.ok) return "slot-mismatch";
    const page: Page = { id: textOf(record.body, "questionPageId"), title: textOf(record.body, "pageTitle") };
    pages.push(page);
    questionTriggers += listOf(record.body, "questionTriggers").length;

    const held = record.sourceIds.filter(({ path }) => valueAt(record.body, path) !== undefined);
    // The names and the text come from the record, not from the masked body.
    const entryOf = (path: string, value: unknown, parent: Entry | null): Entry => ({
      item: {
        kind: parent ? "column" : "question",
        pageId: page.id,
        pageTitle: page.title,
        parent: parent ? parent.item.formName : null,
        formName: textOf(value, "formName"),
        text: textOf(value, "text"),
        controlType: textOf(value, "controlType"),
      },
      page,
      parent,
      body: valueAt(masked.body, path),
      idKinds: held.filter((slot) => slot.path.startsWith(`${path}.`)).map(({ idKind }) => idKind),
    });
    listOf(record.body, "questions").forEach((question, index) => {
      const path = `questions.${index}`;
      const entry = entryOf(path, question, null);
      questions.push(entry);
      all.push(entry);
      listOf(question, "columns").forEach((column, at) => {
        const child = entryOf(`${path}.columns.${at}`, column, entry);
        columns.push(child);
        all.push(child);
      });
    });
  }
  const counts: SideCounts = {
    pages: pages.length,
    questions: questions.length,
    columns: columns.length,
    riskGroups: listOf(settings.body, "riskGroups").length,
    questionTriggers,
    pageTriggers: listOf(settings.body, "pageTriggers").length,
  };
  return { pages, questions, columns, all, counts };
}

// The key of an item for one rule, or null when the rule does not apply to the item.
type KeyOf<T> = (item: T) => string | null;

// `by` names what the rule compares. `allows` refuses a pair of items that have the same key.
type Rule<T, By> = { by: By; keyOf: KeyOf<T>; allows?: (reference: T, built: T) => boolean };
type Pair<T, By> = { built: T; by: By };

// Pair the items of the two sides by each rule in order. An item pairs with the first built item that has the same key
// and no pair yet, and that the rule allows.
function pairItems<T, By extends string>(reference: readonly T[], built: readonly T[], rules: readonly Rule<T, By>[]): Map<T, Pair<T, By>> {
  const pairs = new Map<T, Pair<T, By>>();
  const used = new Set<T>();
  for (const { by, keyOf, allows = () => true } of rules) {
    const waiting = new Map<string, T[]>();
    for (const item of built) {
      const key = used.has(item) ? null : keyOf(item);
      if (key === null) continue;
      const list = waiting.get(key);
      if (list) list.push(item);
      else waiting.set(key, [item]);
    }
    for (const item of reference) {
      const key = pairs.has(item) ? null : keyOf(item);
      if (key === null) continue;
      const list = waiting.get(key) ?? [];
      const at = list.findIndex((candidate) => allows(item, candidate));
      if (at === -1) continue;
      const [match] = list.splice(at, 1);
      pairs.set(item, { built: match, by });
      used.add(match);
    }
  }
  return pairs;
}

// A number for each item of the two sides. The two items of a pair have the same number, and no other items do.
function pairNumbers<T>(reference: readonly T[], built: readonly T[], pairs: ReadonlyMap<T, Pair<T, string>>): Map<T, number> {
  const numbers = new Map<T, number>();
  reference.forEach((item, index) => {
    numbers.set(item, index);
    const pair = pairs.get(item);
    if (pair) numbers.set(pair.built, index);
  });
  for (const item of built) if (!numbers.has(item)) numbers.set(item, numbers.size + reference.length);
  return numbers;
}

// The key of the parts, or null when a text of the key is blank.
function keyOfText(text: string | null, ...parts: (string | number | null | undefined)[]): string | null {
  return text === null || isBlank(text) ? null : JSON.stringify([text, ...parts]);
}

function foldedText(text: string | null): string | null {
  return text === null ? null : folded(text);
}

function isEmpty(value: unknown): boolean {
  if (typeof value === "string") return isBlank(value) || value === ZERO_TIME;
  return value === undefined || value === null || value === false || value === 0 || (Array.isArray(value) && value.length === 0);
}

// The value with no empty field and no field of SERVER_FIELDS. A list keeps each of its items.
function comparable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(comparable);
  if (!isObject(value)) return value;
  return Object.fromEntries(Object.entries(value).flatMap(([field, inner]) => (SERVER_FIELDS.has(field) || isEmpty(inner) ? [] : [[field, comparable(inner)]])));
}

// The type as Core spells it, because Core reads a type with no case. A type that is not in Core's list stays as it is.
function typeOf({ item }: Entry): string | null {
  return parseControlType(item.controlType) ?? item.controlType;
}

function differencesOf(reference: Entry, built: Entry): string[] {
  const from = comparable(reference.body);
  const to = comparable(built.body);
  // Each entry with a match has a name or a text, so its body is an object.
  const fields = isObject(from) && isObject(to) ? fieldNames(from, to).filter((field) => !sameJson(from[field], to[field])) : [];
  // The body has the same number in place of each source id, so two names such as Commission_<id> look equal there.
  if (reference.item.formName !== built.item.formName && !fields.includes("formName")) fields.unshift("formName");
  return reference.item.parent === built.item.parent ? fields : [...fields, "parent"];
}

// The totals of a list of compared questions. A caller can give a part of the list, such as the questions of one page.
export function totalsOf(questions: readonly ComparedQuestion[]): CompareTotals {
  const count = (test: (row: ComparedQuestion) => boolean) => questions.filter(test).length;
  return {
    questions: questions.length,
    found: count((row) => row.found),
    byFormName: count((row) => row.found && row.matchedBy === "form-name"),
    byText: count((row) => row.found && row.matchedBy === "text"),
    sameType: count((row) => row.sameType),
    exact: count((row) => row.exact),
  };
}

export function compareBundles(reference: CompareSide, built: CompareSide): BundleCompare {
  const from = readSide(reference);
  const to = readSide(built);
  if (typeof from === "string" || typeof to === "string") {
    const problems: CompareProblem[] = [];
    if (typeof from === "string") problems.push({ side: "reference", reason: from });
    if (typeof to === "string") problems.push({ side: "built", reason: to });
    return { ok: false, problems };
  }

  const pagePairs = pairItems(from.pages, to.pages, [
    { by: "id-and-title", keyOf: ({ id, title }) => (isBlank(id) ? null : keyOfText(foldedText(title), id)) },
    { by: "title", keyOf: ({ title }) => keyOfText(foldedText(title)) },
    { by: "id", keyOf: ({ id }) => keyOfText(id), allows: (a, b) => isBlank(a.title) || isBlank(b.title) },
  ]);
  const pageNumbers = pairNumbers(from.pages, to.pages, pagePairs);
  const pageOf = ({ page }: Entry) => pageNumbers.get(page);

  const textKey = (entry: Entry, ...parts: (string | number | null | undefined)[]) => keyOfText(foldedText(entry.item.text), pageOf(entry), ...parts);

  const questionPairs = pairItems<Entry, MatchedBy>(from.questions, to.questions, [
    { by: "form-name", keyOf: (entry) => keyOfText(entry.item.formName, pageOf(entry)) },
    { by: "form-name", keyOf: (entry) => keyOfText(entry.item.formName) },
    { by: "text", keyOf: (entry) => textKey(entry, typeOf(entry)) },
    { by: "text", keyOf: (entry) => textKey(entry) },
  ]);
  const questionNumbers = pairNumbers(from.questions, to.questions, questionPairs);
  const parentOf = ({ parent }: Entry) => (parent ? questionNumbers.get(parent) : undefined);

  const matchedQuestions = new Set<Entry>([...questionPairs].flatMap(([question, { built: match }]) => [question, match]));
  const inMatched = ({ parent }: Entry) => parent !== null && matchedQuestions.has(parent);

  const columnPairs = pairItems<Entry, MatchedBy>(from.columns, to.columns, [
    { by: "form-name", keyOf: (entry) => keyOfText(entry.item.formName, parentOf(entry)) },
    { by: "text", keyOf: (entry) => textKey(entry, parentOf(entry), typeOf(entry)) },
    { by: "text", keyOf: (entry) => textKey(entry, parentOf(entry)) },
    { by: "text", keyOf: (entry) => (inMatched(entry) ? null : textKey(entry, typeOf(entry))) },
    { by: "text", keyOf: (entry) => (inMatched(entry) ? null : textKey(entry)) },
  ]);

  const matched = new Set<Entry>();
  const questions = from.all.map((entry): ComparedQuestion => {
    const pair = (entry.parent ? columnPairs : questionPairs).get(entry);
    if (!pair) return { found: false, reference: entry.item, sameType: false, exact: false };
    matched.add(pair.built);
    const differs = differencesOf(entry, pair.built);
    return {
      found: true,
      reference: entry.item,
      built: pair.built.item,
      matchedBy: pair.by,
      sameType: typeOf(entry) === typeOf(pair.built),
      exact: differs.length === 0,
      differs,
      idsNotCompared: [...new Set([...entry.idKinds, ...pair.built.idKinds])],
    };
  });
  return {
    ok: true,
    questions,
    extra: {
      reference: questions.flatMap((row) => (row.found ? [] : [row.reference])),
      built: to.all.filter((entry) => !matched.has(entry)).map(({ item }) => item),
    },
    counts: { reference: from.counts, built: to.counts },
    totals: totalsOf(questions),
  };
}
