import type { Checklist } from "./spec-checklist";
import { conditionRecords, type SpecBuild } from "./spec-build";
import { compareBuild, leftOutConditions, NO_QUESTION, type LeftOutCondition, type NotChecked, type SectionComparison } from "./spec-compare";
import { answerType } from "./spec-answer-types";
import { isMultiRow, parseControlType } from "../question-set/control-types";
import type { Question, TableColumn } from "../question-set/types";
import type { PlaceDoubt, PlaceStay } from "./spec-place";
import { PLACE_WORDS } from "./spec-checklist-text";
import { plainWords } from "./spec-texts";
import { givenTexts, hasNoSubject, unclearWords } from "./spec-alone";
import { isForItemsOf } from "./spec-place-words";
import { conditionWords } from "./spec-fault-words";

// The parts of a build that code cannot check, in an order that helps the person (slice 11 Task 35).
//
// - compare: the specification gives words for a condition, the build has a condition, and code cannot read if they are the same. The person
//   compares two texts.
// - decide: each other part. The build can be wrong there. A question with one such line has all its lines here, and so has each line that
//   code cannot sort for certain.
// - notUsed: the parts that the model read in a text, that code did not use, and that the build can have wrong. The person decides on these too.
//   The same words come one time.
// - notUsedClosed: the same for words that say nothing about the build: a required setting that no words support, and words for a place that do
//   not say "each" or "policy".
// - notSaid: the settings that the specification does not give. unused has the words that the model gave for the setting and code did not use.
//
// Only a certain match removes a line: the words for the place name the items of the table that has the question. Each other line joins another
// one, is in a closed list, or is in the list of the left out conditions already (leftOutConditions).

// lines has the lines of compareBuild. asked has only the words of the specification for the condition. shows is the built condition in words, or null.
// words has the lines that are only words of the specification. sentences has the ones that are the sentence of the question and not words for its
// condition.
// columns has the texts of the columns of the table with the same words and the same condition.
export type DecideRow = { sectionId: string; name: string; text: string; lines: string[]; shows: string | null; columns: string[]; words?: string[]; sentences?: string[] };
export type CompareRow = { sectionId: string; name: string; text: string; asked: string[]; shows: string; columns: string[]; sentences?: string[] };
type Dropped = Extract<NonNullable<Checklist["sections"][number]["model"]>, { state: "read" }>["dropped"][number];
// built is the setting that the build has, for words about the required setting that do not agree with it.
export type NotUsed = { part: Dropped["part"]; text: string; questions: string[]; sectionIds: string[]; built?: "required" | "optional" };
// The questions of a section with the same words that have no noun in the question (spec-alone.ts). words is empty for questions that name no subject,
// such as "What happened?".
export type Unclear = { sectionId: string; words: string[]; questions: string[] };
export type PartsNotChecked = {
  decide: DecideRow[];
  compare: CompareRow[];
  // The optional questions of the build that a sentence about all the questions can need, and no other words are about their setting.
  optional: { sentence: string; questions: string[] }[];
  // The questions that such a sentence needs, and for which a rule of SchemeServe decides. text says the rule.
  kept: { text: string; questions: string[] }[];
  notUsed: NotUsed[];
  notUsedClosed: NotUsed[];
  notSaid: { sectionId: string; what: "type" | "required"; questions: { text: string; unused: string | null }[] }[];
  // The covers without an amount for each item. They stay with the policy (Nic, 2026-12-24), and they are one closed line.
  policyCovers: { text: string; dependents: string[] }[];
  // The questions that stay on the page beside a table in which the model put others of their section (PlaceStay.isToCompare). One closed line for each section.
  besideTable: { sectionId: string; tableText: string; questions: string[] }[];
  // The questions that a broker cannot read alone. In unclearGiven, the specification gives the text, so Assist keeps it.
  unclear: Unclear[];
  unclearGiven: Unclear[];
  // The numbers for the title and the status. decide has the rows of decide, of optional, of notUsed, and of unclear. compare has the rows of
  // compare, of besideTable, and of unclearGiven, and one for policyCovers.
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

// For each sentence that says that each answer is needed: the optional questions of the build that no words make optional or conditional. When the sentence is
// certain, a question with a certain match is a fault already (neededBy), so only the other ones are here. A question that is certainly a
// question of a table can stay optional, because SchemeServe can check the first row of an empty table.
function optionalOf(checklist: Checklist, build: SpecBuild, comparisons: readonly SectionComparison[], showsOf: (name: string) => string | null): PartsNotChecked["optional"] {
  if (checklist.needed === undefined) return [];
  const fields = new Map<string, Question | TableColumn>(build.set.questionPages.flatMap(({ questions }) => questions).flatMap((question): [string, Question | TableColumn][] => (question.columns.length > 0 ? question.columns.map((column): [string, TableColumn] => [`${question.formName ?? ""}_${column.formName ?? ""}`, column]) : [[question.formName ?? "", question]])));
  const itemById = new Map(checklist.sections.flatMap(({ items }) => items).map((item) => [item.id, item]));
  // SchemeServe refuses the quote when a table with no row has a required column, so such a column is right as optional.
  const inGrids = new Set(build.set.questionPages.flatMap(({ questions }) => questions).flatMap(({ formName, controlType, columns }) => (parseControlType(controlType) === "TableControl" ? columns.map((column) => `${formName ?? ""}_${column.formName ?? ""}`) : [])));
  // A question that the specification asks in some cases only has a condition in the build, or it is right that it is optional. Each other
  // question with a condition has a line for that condition.
  const isOptional = (name: string, id: string | undefined) => {
    const item = id === undefined ? undefined : itemById.get(id);
    const isForSomeCases = item !== undefined && (item.condition !== null || item.doubt !== undefined);
    return fields.get(name)?.required === false && (showsOf(name) !== null) === isForSomeCases && !(isForSomeCases && inGrids.has(name));
  };
  const canNeed = (id: string | undefined) => {
    const item = id === undefined ? undefined : itemById.get(id);
    return item === undefined || item.canBeNeeded === true || item.neededBy !== undefined;
  };
  return checklist.needed.flatMap(({ text: sentence, isCertain, sectionId }) => {
    const names = comparisons.filter((one) => sectionId === undefined || one.sectionId === sectionId).flatMap(({ matches, unsure }) => {
      const matched = new Set(matches.map(({ name }) => name));
      const certain = matches.filter(({ itemId, name, staysOptional }) => staysOptional !== true && isOptional(name, itemId) && (itemById.get(itemId)?.canBeNeeded === true || (!isCertain && itemById.get(itemId)?.neededBy !== undefined))).map(({ name }) => name);
      return [...certain, ...unsure.filter(({ item, why }) => why !== "two-times" && canNeed(item?.id)).flatMap(({ item, built }) => built.map(({ name }) => name).filter((name) => !matched.has(name) && isOptional(name, item?.id)))];
    });
    const questions = [...new Set(names)].map((name) => fields.get(name)?.text ?? "");
    return questions.length === 0 ? [] : [{ sentence, questions }];
  });
}

// Words that code knows, and that say nothing about the place of a question. All other words go to the person, because code cannot tell.
const ASKING = new Set("a also an and are ask asked asks be broker client customer do for from full get give have here i in is it need needed needs next of on our please proposer tell that the their them then they this to too us want wanted we well what when which will with you your".split(" "));
// "Dog by dog" has only words of the question "Name of the dog".
const isPlaceless = (words: string, question: string) => {
  const own = new Set(plainWords(question).split(" "));
  return !PLACE_WORDS.test(words) && !/\b(\w+) (?:by|per|to|for) \1\b/.test(plainWords(words)) && plainWords(words).split(" ").every((word) => word !== "by" && word !== "per" && (ASKING.has(word) || own.has(word)));
};

// Words that name a list of its own, such as "a schedule of the walks".
const LIST_WORDS = /\b(?:lists?|tables?|schedules?|registers?|logs?|grids?|rows?|history|histories|records?|entries|several|multiple|many|one or more)\b/i;
// "Previous owners" can be a list, and "Number of owners" is one answer.
function namesList(text: string): boolean {
  const lead = plainWords(text.split(/[,;:(]/, 1)[0]!).split(/ (?:of|in|at|for|with|that|which|from|on|to|by|over|during|within) /, 1)[0]!;
  const last = lead.split(" ").at(-1) ?? "";
  return LIST_WORDS.test(text) || (/s$/.test(last) && !/(?:ss|us|is)$/.test(last));
}

// ofInsurer has the names of the questions with a line about "you" already.
function unclearOf(checklist: Checklist, build: SpecBuild, ofInsurer: ReadonlySet<string>): Pick<PartsNotChecked, "unclear" | "unclearGiven"> {
  const given = givenTexts(checklist);
  const fields = new Map<string, Question | TableColumn>(build.set.questionPages.flatMap(({ questions }) => questions).flatMap((question) => [[question.formName ?? "", question] as const, ...question.columns.map((column) => [`${question.formName ?? ""}_${column.formName ?? ""}`, column] as const)]));
  const [unclear, unclearGiven] = [new Map<string, Unclear>(), new Map<string, Unclear>()];
  for (const item of build.pages.flatMap((page) => page.sections).flatMap((state) => (state.state === "built" ? state.items : []))) {
    if (item.kind !== "question" && item.kind !== "table" && item.kind !== "column") continue;
    const name = item.kind === "column" ? `${item.formName}_${item.column}` : item.formName;
    const field = fields.get(name);
    const text = field?.text ?? "";
    if (field === undefined || NO_QUESTION.includes(parseControlType(field.controlType))) continue;
    const words = unclearWords(text).filter((word) => !ofInsurer.has(name) || !/^yours?$|^you$/.test(word));
    if (words.length === 0 && (item.kind === "column" || !hasNoSubject(text))) continue;
    const rows = given.has(plainWords(text)) ? unclearGiven : unclear;
    const key = `${item.sectionId}\n${words.join(" ")}`;
    const row = rows.get(key) ?? { sectionId: item.sectionId, words, questions: [] };
    row.questions.push(text);
    rows.set(key, row);
  }
  return { unclear: [...unclear.values()], unclearGiven: [...unclearGiven.values()] };
}

// The tables that show for two or more questions, when another table shows for only one of these questions, with a line for each. The words of
// the specification can be about one question only, such as "If so", and code cannot tell. A table with a certain condition has no row for
// the person, so its line is not used.
function wideTables(records: readonly { target: string; question: string }[], tables: ReadonlySet<string>, textOf: (name: string) => string): [string, string][] {
  const shownBy = new Map([...tables].map((table) => [table, new Set(records.filter(({ target }) => target === table).map(({ question }) => question))]));
  return [...shownBy].flatMap(([table, questions]): [string, string][] => {
    if (questions.size < 2) return [];
    return [...shownBy].flatMap(([other, own]): [string, string][] => {
      const [question = ""] = own;
      if (own.size !== 1 || !questions.has(question)) return [];
      return [[table, `The build also has the table "${textOf(other)}", which shows only for "${textOf(question)}". If that table has all of these items, the condition of "${textOf(table)}" is too wide.`]];
    });
  });
}

const SAYS_NOTHING = /^(?:and |but |or )?(?:if|when|where)(?: (?:so|yes|no|not|it|they|there|this|that|one|any|is|are|has|have|does|do|was|were))*$/;

// The columns of one table with the same lines and the same condition are one row.
function withOneRow(rows: readonly DecideRow[], tableOf: ReadonlyMap<string, string>): DecideRow[] {
  const found: DecideRow[] = [];
  for (const row of rows) {
    const table = tableOf.get(row.name);
    const same = table === undefined ? undefined : found.find((one) => tableOf.get(one.name) === table && one.sectionId === row.sectionId && one.shows === row.shows && one.lines.join("\n") === row.lines.join("\n"));
    if (same === undefined) found.push({ ...row });
    else same.columns = [...same.columns, row.text, ...row.columns];
  }
  return found;
}

// The questions that code did not move to a table (CorrectionState).
type Places = { notMoved: readonly PlaceDoubt[]; stayed: readonly PlaceStay[] };

export function partsNotChecked(checklist: Checklist, build: SpecBuild, { notMoved, stayed }: Places = { notMoved: [], stayed: [] }): PartsNotChecked {
  const texts = new Map<string, string>();
  const multiRow = new Set<string>();
  const tableOf = new Map<string, string>();
  for (const { formName, text, columns, controlType } of build.set.questionPages.flatMap(({ questions }) => questions)) {
    texts.set(formName ?? "", text ?? "");
    if (isMultiRow(controlType)) multiRow.add(formName ?? "");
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
  const itemById = new Map(checklist.sections.flatMap(({ items }) => items).map((item) => [item.id, item]));
  const kept = new Map<string, string[]>();
  const inTable: { sectionId: string; name: string; type: string }[] = [];
  for (const { sectionId, faults, notChecked: doubts } of comparisons) {
    // Only the person can say what a question about the insurer must ask, when the correction does not change it.
    const ofInsurer = faults.flatMap((fault): NotChecked[] => (fault.kind === "wording" ? [{ itemId: fault.itemId, name: fault.name, what: "text", text: `The specification speaks of the insurer: "${fault.insurer}". The build asks the person: "${fault.person}".` }] : []));
    const notChecked = [...ofInsurer, ...doubts];
    const byName = new Map<string, NotChecked[]>();
    // The type "table" of two or more questions that are columns of one table says only that they are in a table. Their own type is then not given.
    // Each of them can also be a list of its own. Then the person must see it.
    const isOwnList = (itemId: string) => {
      const item = itemById.get(itemId);
      return item === undefined || namesList(item.text) || LIST_WORDS.test(item.from?.quote ?? "");
    };
    const isTableType = ({ itemId, name, what }: NotChecked) => what === "type" && tableOf.has(name) && answerType(itemById.get(itemId)?.type ?? "").kind === "table";
    const isInTable = (one: NotChecked) => isTableType(one) && !isOwnList(one.itemId) && notChecked.some((other) => isTableType(other) && other.itemId !== one.itemId && other.name !== one.name && tableOf.get(other.name) === tableOf.get(one.name));
    for (const one of notChecked) {
      if (one.isKept === true) {
        kept.set(one.text, [...(kept.get(one.text) ?? []), texts.get(one.name) ?? ""]);
        continue;
      }
      if (isInTable(one)) {
        inTable.push({ sectionId, name: one.name, type: itemById.get(one.itemId)?.type ?? "" });
        continue;
      }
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
      // "If it is" says nothing alone, so the person gets its whole sentence.
      const wholeOf = ({ itemId, text, isWords }: NotChecked) => {
        const sentence = itemById.get(itemId)?.from?.sentence;
        return isWords === true && SAYS_NOTHING.test(plainWords(text)) && sentence !== undefined && ` ${plainWords(sentence)} `.includes(` ${plainWords(text)} `) ? sentence : text;
      };
      const sentences = lines.filter(({ isSentence }) => isSentence === true).map(({ text }) => text);
      const row = { sectionId, name, text: texts.get(name) ?? "", columns: columns.get(name) ?? [], ...(sentences.length === 0 ? {} : { sentences }) };
      const words = lines.filter(({ isWords }) => isWords === true).map(wholeOf);
      if (shows !== null && !notCertain.has(name) && lines.every((one) => one.isOnlyWords === true)) compare.push({ ...row, asked: [...new Set(lines.map(wholeOf))], shows });
      else decide.push({ ...row, lines: [...new Set(lines.map(wholeOf))], shows, ...(words.length === 0 ? {} : { words }) });
    }
  }
  for (const [name, line] of wideTables(records, multiRow, (question) => texts.get(question) ?? "")) {
    const at = compare.findIndex((row) => row.name === name);
    const row = decide.find((other) => other.name === name);
    if (row !== undefined) row.lines.push(line);
    else if (at !== -1) {
      const [{ asked, ...rest }] = compare.splice(at, 1) as [CompareRow];
      decide.push({ ...rest, lines: [...asked, line], words: asked });
    }
  }
  // The required setting of each question of the build, also of a column.
  const requiredOf = new Map(build.set.questionPages.flatMap(({ questions }) => questions).flatMap((question) => [[question.formName ?? "", question.required] as const, ...question.columns.map((column) => [`${question.formName ?? ""}_${column.formName ?? ""}`, column.required] as const)]));
  // True when each question has the setting that the model read in the words. Then the build cannot be wrong because of them.
  const agrees = ({ setting = "required" }: Dropped, names: readonly string[]) => names.length > 0 && names.every((name) => requiredOf.get(name) === (setting === "required"));
  const used = new Set<Dropped>();
  const droppedOf = new Map(checklist.sections.map(({ sectionId, model }) => [sectionId, model?.state === "read" ? model.dropped : []]));
  const notSaid = comparisons.flatMap(({ sectionId, matches, notSaid: lists }) =>
    (["type", "required"] as const).flatMap((what) => {
      const questions = (lists.find((list) => list.what === what)?.names ?? []).map((name) => {
        const ids = matches.filter((match) => match.name === name).map(({ itemId }) => itemId);
        const words = what === "required" ? (droppedOf.get(sectionId) ?? []).filter((one) => one.part === "required" && ids.includes(one.itemId) && agrees(one, [name])) : [];
        words.forEach((one) => used.add(one));
        return { text: texts.get(name) ?? "", unused: words.length === 0 ? null : words.map(({ text }) => text).join(" ") };
      });
      const ofTable = what === "required" ? [] : inTable.filter((one) => one.sectionId === sectionId).map(({ name, type }) => ({ text: texts.get(name) ?? "", unused: type }));
      return questions.length + ofTable.length === 0 ? [] : [{ sectionId, what, questions: [...questions, ...ofTable] }];
    }),
  );
  const [notUsed, closed] = [new Map<string, NotUsed>(), new Map<string, NotUsed>()];
  for (const { sectionId, items } of checklist.sections) {
    const { matches = [], unsure = [] } = comparisons.find((one) => one.sectionId === sectionId) ?? {};
    for (const one of droppedOf.get(sectionId) ?? []) {
      // A sentence about all the questions has its own check (optionalOf).
      if (used.has(one) || (one.part === "general" && checklist.needed?.some(({ text }) => text === one.text) === true)) continue;
      const item = items.find(({ id }) => id === one.itemId);
      const names = matches.filter(({ itemId }) => itemId === one.itemId).map(({ name }) => name);
      const table = names.length === 1 ? tableOf.get(names[0]!) : undefined;
      if (one.part === "place" && table !== undefined && multiRow.has(table) && isForItemsOf(one.text, texts.get(table) ?? "")) continue;
      if ((one.part === "options" || one.part === "condition") && names.length === 1) {
        const [name = ""] = names;
        const line = `Assist did not use these words of the specification for the ${one.part === "options" ? "answers" : "condition"}: "${one.text}".`;
        const row = decide.find((other) => other.name === name && other.sectionId === sectionId);
        const shows = showsOf(name);
        if (row !== undefined) {
          row.lines.push(line);
          continue;
        }
        if (one.part === "condition" && shows !== null) {
          const other = compare.find((other) => other.name === name && other.sectionId === sectionId);
          if (other === undefined) compare.push({ sectionId, name, text: texts.get(name) ?? "", asked: [one.text], shows, columns: [] });
          else other.asked.push(one.text);
          continue;
        }
      }
      // A question with other words in the build has no certain match. Then each question that it can be must agree.
      const canBe = names.length > 0 ? names : unsure.filter((other) => other.item?.id === one.itemId).flatMap(({ built }) => built.map(({ name }) => name));
      const saysNothing = (one.part === "required" && agrees(one, canBe)) || (one.part === "place" && isPlaceless(one.text, item?.text ?? ""));
      const rows = saysNothing ? closed : notUsed;
      const settings = new Set(saysNothing || one.part !== "required" ? [] : canBe.map((name) => requiredOf.get(name)));
      const built = settings.size !== 1 ? undefined : settings.has(true) ? ("required" as const) : settings.has(false) ? ("optional" as const) : undefined;
      const key = `${one.part}\n${one.text}\n${built ?? ""}`;
      const row = rows.get(key) ?? { part: one.part, text: one.text, questions: [], sectionIds: [], ...(built === undefined ? {} : { built }) };
      // A sentence about all questions has only the first question of its section.
      if (one.part !== "general") row.questions.push(item?.text ?? "");
      if (!row.sectionIds.includes(sectionId)) row.sectionIds.push(sectionId);
      rows.set(key, row);
    }
  }
  const optional = optionalOf(checklist, build, comparisons, showsOf);
  const policyCovers = [...notMoved, ...stayed].filter((one) => one.isPolicyCover).map((one) => ({ text: one.text, dependents: "dependents" in one ? (one.dependents ?? []) : [] }));
  const toCompare = stayed.filter((one) => one.isToCompare);
  const besideTable = [...new Set(toCompare.map(({ sectionId }) => sectionId))].map((sectionId) => {
    const own = toCompare.filter((one) => one.sectionId === sectionId);
    return { sectionId, tableText: own[0]!.tableText, questions: own.map(({ text }) => text) };
  });
  const { unclear, unclearGiven } = unclearOf(checklist, build, new Set(comparisons.flatMap(({ faults }) => faults.flatMap((fault) => (fault.kind === "wording" ? [fault.name] : [])))));
  const toDecide = withOneRow(decide, tableOf);
  return { decide: toDecide, compare, optional, policyCovers, besideTable, unclear, unclearGiven, kept: [...kept].map(([text, questions]) => ({ text, questions })), notUsed: [...notUsed.values()], notUsedClosed: [...closed.values()], notSaid, counts: { decide: toDecide.length + optional.length + notUsed.size + unclear.length, compare: compare.length + besideTable.length + unclearGiven.length + (policyCovers.length === 0 ? 0 : 1) } };
}
