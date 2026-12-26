import type { Checklist } from "./spec-checklist";
import { conditionRecords, type SpecBuild } from "./spec-build";
import { compareBuild, leftOutConditions, type LeftOutCondition, type NotChecked } from "./spec-compare";
import { conditionWords } from "./spec-fault-words";

// The parts of a build that code cannot check, in an order that helps the person (slice 11 Task 35).
//
// - compare: the specification gives words for a condition, the build has a condition, and code cannot read if they are the same. The person
//   compares two texts.
// - decide: each other part. The build can be wrong there. A question with one such line has all its lines here, and so has each line that
//   code cannot sort for certain.
// - notUsed: the parts that the model read in a text and that code did not use. The person decides on these too. The same words come one time.
// - notSaid: the settings that the specification does not give. unused has the words that the model gave for the setting and code did not use.
//
// No line goes away. A line only joins another one, or it is in the list of the left out conditions already (leftOutConditions).

// lines has the lines of compareBuild. asked has only the words of the specification for the condition. shows is the built condition in words, or null.
// columns has the texts of the columns of the table with the same words and the same condition.
export type DecideRow = { sectionId: string; name: string; text: string; lines: string[]; shows: string | null; columns: string[] };
export type CompareRow = { sectionId: string; name: string; text: string; asked: string[]; shows: string; columns: string[] };
type Dropped = Extract<NonNullable<Checklist["sections"][number]["model"]>, { state: "read" }>["dropped"][number];
export type NotUsed = { part: Dropped["part"]; text: string; questions: string[]; sectionIds: string[] };
export type PartsNotChecked = {
  decide: DecideRow[];
  compare: CompareRow[];
  notUsed: NotUsed[];
  notSaid: { sectionId: string; what: "type" | "required"; questions: { text: string; unused: string | null }[] }[];
  // The numbers for the title and the status. decide has the rows of decide and of notUsed.
  counts: { decide: number; compare: number };
};

function leftOutOf(checklist: Checklist, build: SpecBuild): LeftOutCondition[] {
  try {
    return leftOutConditions(checklist, build);
  } catch {
    // The list of the left out conditions is then empty, so each line stays here.
    return [];
  }
}

export function partsNotChecked(checklist: Checklist, build: SpecBuild): PartsNotChecked {
  const texts = new Map<string, string>();
  const tableOf = new Map<string, string>();
  for (const { formName, text, columns } of build.set.questionPages.flatMap(({ questions }) => questions)) {
    texts.set(formName ?? "", text ?? "");
    for (const column of columns) {
      texts.set(`${formName ?? ""}_${column.formName ?? ""}`, column.text ?? "");
      tableOf.set(`${formName ?? ""}_${column.formName ?? ""}`, formName ?? "");
    }
  }
  const records = conditionRecords(build).filter(({ state }) => state === "built");
  const showsOf = (name: string): string | null => {
    const own = records.filter(({ target }) => target === name);
    return conditionWords(own.length > 0 ? own : records.filter(({ target }) => target === tableOf.get(name)), (question) => texts.get(question) ?? "");
  };
  const leftOut = new Set(leftOutOf(checklist, build).map(({ itemId, words }) => `${itemId}\n${words}`));
  const comparisons = compareBuild(checklist, build);
  const decide: DecideRow[] = [];
  const compare: CompareRow[] = [];
  for (const { sectionId, notChecked } of comparisons) {
    const byName = new Map<string, NotChecked[]>();
    for (const one of notChecked) {
      if (one.what === "condition" && leftOut.has(`${one.itemId}\n${one.text}`)) continue;
      byName.set(one.name, [...(byName.get(one.name) ?? []), one]);
    }
    // The columns that say no more than their table, or than an earlier column of it. A row with a column that is not certain is to decide.
    const columns = new Map<string, string[]>();
    const notCertain = new Set<string>();
    const isConditionOnly = (lines: readonly NotChecked[]) => lines.every(({ what }) => what === "condition");
    for (const [name, lines] of [...byName]) {
      const table = tableOf.get(name);
      if (table === undefined || !isConditionOnly(lines)) continue;
      const others = [table, ...[...byName.keys()].slice(0, [...byName.keys()].indexOf(name)).filter((other) => tableOf.get(other) === table && isConditionOnly(byName.get(other)!))];
      const same = others.find((other) => lines.every(({ text }) => byName.get(other)?.some((one) => one.what === "condition" && one.text === text)) && showsOf(other) === showsOf(name));
      if (same === undefined) continue;
      columns.set(same, [...(columns.get(same) ?? []), texts.get(name) ?? ""]);
      if (!lines.every((one) => one.isOnlyWords === true)) notCertain.add(same);
      byName.delete(name);
    }
    for (const [name, lines] of byName) {
      const shows = showsOf(name);
      const row = { sectionId, name, text: texts.get(name) ?? "", columns: columns.get(name) ?? [] };
      if (shows !== null && !notCertain.has(name) && lines.every((one) => one.isOnlyWords === true)) compare.push({ ...row, asked: lines.map(({ text }) => text), shows });
      else decide.push({ ...row, lines: lines.map(({ text }) => text), shows });
    }
  }
  const used = new Set<Dropped>();
  const droppedOf = new Map(checklist.sections.map(({ sectionId, model }) => [sectionId, model?.state === "read" ? model.dropped : []]));
  const notSaid = comparisons.flatMap(({ sectionId, matches, notSaid: lists }) =>
    lists.map(({ what, names }) => ({
      sectionId,
      what,
      questions: names.map((name) => {
        const ids = matches.filter((match) => match.name === name).map(({ itemId }) => itemId);
        const words = what === "required" ? (droppedOf.get(sectionId) ?? []).filter(({ part, itemId }) => part === "required" && ids.includes(itemId)) : [];
        words.forEach((one) => used.add(one));
        return { text: texts.get(name) ?? "", unused: words.length === 0 ? null : words.map(({ text }) => text).join(" ") };
      }),
    })),
  );
  const notUsed = new Map<string, NotUsed>();
  for (const { sectionId, items } of checklist.sections) {
    for (const one of droppedOf.get(sectionId) ?? []) {
      if (used.has(one)) continue;
      const key = `${one.part}\n${one.text}`;
      const row = notUsed.get(key) ?? { part: one.part, text: one.text, questions: [], sectionIds: [] };
      // A sentence about all questions has only the first question of its section.
      if (one.part !== "general") row.questions.push(items.find(({ id }) => id === one.itemId)?.text ?? "");
      if (!row.sectionIds.includes(sectionId)) row.sectionIds.push(sectionId);
      notUsed.set(key, row);
    }
  }
  return { decide, compare, notUsed: [...notUsed.values()], notSaid, counts: { decide: decide.length + notUsed.size, compare: compare.length } };
}
