import { isSelect } from "../change/one-change";
import { isMultiRow, parseControlType, type ControlType } from "../question-set/control-types";
import type { Question, QuestionSet, TableColumn } from "../question-set/types";
import { YES_NO_TYPES, answerType } from "./spec-answer-types";
import { ownGivenTexts } from "./spec-alone";
import { takesAway } from "./spec-changes";
import { conditionRecords, type SectionState, type SpecBuild } from "./spec-build";
import { hasConditionWords, isRule, type Checklist, type ChecklistItem, type ChecklistSection, type RequiredSetting } from "./spec-checklist";
import { resolveCondition } from "./spec-condition-text";
import { emptyWords, isSameList, type EmptyWords } from "./spec-empty-table";
import { tableConditions } from "./spec-table-condition";
import { totalOf } from "./spec-totals";
import { testedAnswers, type ConditionRecord } from "./spec-conditions";
import { optionsCell, personFaultWords, typeWords } from "./spec-fault-words";
import { insurerAsPerson, type InsurerAsPerson } from "./spec-insurer";
import { namesCover } from "./spec-place-words";
import { PAGE_LINES } from "./spec-quote";
import { isPromptOption } from "./spec-rule-notes";
import { canBeSame, canComeFrom, contentWords, isTableInRow, optionKey, plainWords, statementFor, withoutNote } from "./spec-texts";

// The compare of a build with the checklist of its specification (slice 11 Task 33). It finds the faults that a second call
// must correct, and it never guesses:
// - A question matches only by its whole text. Case, punctuation, and one note in brackets at the end have no effect. When
//   the match is not certain, unsure gives both texts, and it is not a fault and not right.
// - When code cannot judge a part of a question, notChecked gives the words of the specification.
// - When code is not certain that two questions are the same, notChecked has a line for each difference that they then have. notSaid has
//   the parts that the specification does not give. So no doubt ends in silence.
// - A question that a model read in the text (ChecklistItem.from) is less certain than a row of a table. spec-checklist-text.ts says which
//   faults it can give.

type Of = { itemId: string; name: string };

export type Fault =
  // statement is the sentence of the reply that names the question but does not say that it is not built.
  | { kind: "missing"; itemId: string; text: string; statement?: string; isTableInRow?: true }
  // A table that the specification does not ask for gives one fault, with no fault for its columns.
  | { kind: "invented"; name: string; text: string }
  | (Of & { kind: "type"; asked: string; accepted: readonly ControlType[]; built: string })
  | (Of & { kind: "options"; missing: string[]; added: string[] })
  // A list with no options (isEmptyList). It takes the place of an options fault. itemId is the row of the question, or null
  // for a question on no row of the checklist. given is the text of a row that code did not read, when it names the question.
  | { kind: "no-options"; itemId: string | null; name: string; text: string; given: string | null }
  // The question gives the role of the insurer to the person who answers (spec-insurer.ts). The fault is about the text only.
  | (Of & InsurerAsPerson & { kind: "wording" })
  // expected is what the build must have. It differs from asked when a rule of Core wins (expectedRequired).
  // by is present when a model read the setting in the text. Code then changes nothing, and the fault goes to the correction call.
  // because says which rule of SchemeServe gives the setting, when it is not the words of the specification.
  | (Of & { kind: "required"; asked: RequiredSetting; expected: boolean; built: boolean; by?: "model"; because?: string })
  // - none: the question always shows. reasons is empty.
  // - not-built: the reply gave a condition that Assist cannot build. reasons says why.
  // - different: the condition has another question or other answers.
  // - too-early: the question has two conditions, and one of them is always true when the other one is. SchemeServe joins them with "or", so the
  //   question can show before the person answers the question of the other condition. itemId is the form name when no item matches.
  // - not-asked: the specification asks the question in every case. Code is never certain of this, so it gives notChecked.
  // controller is the item of the question that shows a table, when a sentence beside the table names it (spec-table-condition.ts). itemId is then
  // the form name of the table when no item matches.
  | (Of & { kind: "condition"; why: "none" | "not-built" | "different" | "too-early" | "not-asked"; asked: string | null; reasons: string[]; controller?: string });

// - reworded: the texts have most of their words in common, or the text is a column of a table about something else.
// - repeated: more than one question has the text, so code cannot choose.
// - other-section: another section built a question with the text of the item.
// - same: a correction call says that the question of the build already asks for the item (ChecklistItem.sameAs).
// - unread-text: the checklist has no such question, but the section has text that code did not read, or the control asks
//   nothing. item is then null. For a row that code did not read, item has the text of the row, and built can be empty.
// - total: a total of the policy that the specification does not ask for (spec-totals.ts). item is null, and totalOf has the question of the
//   table that gives it.
// - two-times: two sections built the same question, because the specification asks for it in two places. item is null, and built has both.
export type Unsure = { why: "reworded" | "repeated" | "other-section" | "same" | "unread-text" | "total" | "two-times"; item: { id: string; text: string } | null; built: { name: string; text: string }[]; totalOf?: { text: string; tableText: string } };

// text holds the words of the specification that code cannot judge, or a sentence that says what is not certain. It is never
// empty. what is "text" for a match that lost the note in brackets of the specification. isOnlyWords is true for a question whose condition is
// built, when the specification has words that can limit it and code cannot read them (spec-not-checked.ts). isKept is true when
// a rule of SchemeServe decides about a question that is needed only by a sentence about all the questions.
// isWords is true for a text that has only words of the specification. isSentence is true when they are the sentence of the question, because code has
// no words for its condition.
export type NotChecked = Of & { what: "type" | "options" | "required" | "condition" | "columns" | "text"; text: string; isOnlyWords?: true; isKept?: true; isWords?: true; isSentence?: true };

// - compared: the lists are complete.
// - not-read: code read no question of the section, so it cannot judge what the section built. Its only faults are the lists
//   with no options.
// - no-result: the section did not run, or it failed. It has its own state in the build.
// - not-in-plan: the plan does not use the section. The checklist can still hold questions of it.
export type SectionComparison = {
  sectionId: string;
  state: "compared" | "not-read" | "no-result" | "not-in-plan";
  // staysOptional is true for a question that a sentence can need, and that SchemeServe must keep optional.
  matches: (Of & { staysOptional?: true })[];
  faults: Fault[];
  // The questions that the reply names in notBuilt, with the sentence that names each one.
  leftOut: { itemId: string; text: string; reason: string }[];
  unsure: Unsure[];
  notChecked: NotChecked[];
  // The matched questions for which the specification does not say the type of the answer, or if it is required.
  notSaid: { what: "type" | "required"; names: string[] }[];
};

// A question, a table, or a column that a section built. name is the name that Core uses for it.
// isMoved is true for a question that code moved to the table.
export type BuiltField = { name: string; text: string; field: Question | TableColumn; table: Question | null; isMoved?: true };
// emptyTable has the words of the specification about a repeated table with no item, for a column of that table.
export type Match = { item: ChecklistItem; built: BuiltField; emptyTable?: EmptyWords };

// The options of a list that are answers. A prompt, such as "- Select -", is not an answer.
const realOptions = (options: Question["options"]) => (options ?? []).flatMap(({ value }, index) => (value === null || isPromptOption(value, index) ? [] : [value]));

// True for a list that has no answer and gets none from a lookup. SchemeServe refuses each answer to it, so a person cannot
// complete a case.
//
// Core takes the answers of a TermChoice from its Terms, and not from its options (../SchemeServe.Core,
// SchemeServe.QuestionSetsApi/BLL/QuestionSetSerializerService.cs:708-721, :1029-1042). No operation of a build can set the terms
// (newQuestion in ../change/apply.ts), so a new TermChoice never has an answer. The correction makes it a DropDown.
export function isEmptyList(field: Question | TableColumn): boolean {
  if (isTermChoice(field.controlType)) return !("terms" in field) || field.terms.length === 0;
  return isSelect(field.controlType ?? "") && !field.fileLookup && realOptions(field.options).length === 0;
}

export const isTermChoice = (controlType: string | null | undefined): boolean => parseControlType(controlType ?? null) === "TermChoice";

const isTable = ({ field, table }: BuiltField) => table === null && isMultiRow(field.controlType);
const shown = ({ name, text }: BuiltField) => ({ name, text });

export function builtFields(set: QuestionSet, state: SectionState): BuiltField[] {
  if (state.state !== "built") return [];
  const questions = new Map(set.questionPages.flatMap((page) => page.questions).map((question) => [question.formName, question]));
  return state.items.flatMap((item): BuiltField[] => {
    if (item.kind === "page" || item.kind === "option") return [];
    const question = questions.get(item.formName);
    if (question === undefined) return [];
    if (item.kind !== "column") return [{ name: item.formName, text: question.text ?? "", field: question, table: null }];
    const column = question.columns.find(({ formName }) => formName === item.column);
    return column === undefined ? [] : [{ name: `${item.formName}_${item.column}`, text: column.text ?? "", field: column, table: question, ...(item.isMoved ? { isMoved: true } : {}) }];
  });
}

const whole = plainWords;
const bare = (text: string) => plainWords(withoutNote(text));
// The ways to be certain, in order: the same text, a note that the build adds, and a note that the build leaves out.
const WAYS = [[whole, whole], [whole, bare], [bare, whole]] as const;

// How a text can be a rewording of an item. "near" has most of the words. "word" has one word of the item, such as "Number of
// helpers" and "How many helpers work there?". It is a doubt for the person and never a certain match.
export function rewordingOf(item: Pick<ChecklistItem, "text">, text: string): "near" | "word" | null {
  if (canBeSame(item.text, text)) return "near";
  const words = contentWords(item.text);
  return [...contentWords(text)].some((word) => words.has(word)) ? "word" : null;
}

type Paired = { matches: Match[]; repeated: { item: ChecklistItem; built: BuiltField[] }[]; items: ChecklistItem[]; built: BuiltField[] };

// The text of a question without the reference of the specification before it, such as "K1 - Kennel name".
function withoutRef(text: string, items: readonly ChecklistItem[]): string {
  const lead = items.flatMap(({ ref }) => (ref !== null && /\p{N}/u.test(ref) && text.toLowerCase().startsWith(ref.toLowerCase()) ? [text.slice(ref.length)] : [])).find((rest) => /^\s*[-–—:.)]\s*\S|^\s+\p{Lu}/u.test(rest));
  return lead === undefined ? text : lead.replace(/^\s*[-–—:.)]?\s*/, "");
}

// True when a question with this text is certainly the question of the item.
export function isTextOf(item: ChecklistItem, text: string): boolean {
  const own = withoutRef(text, [item]);
  return WAYS.some(([ofItem, ofBuilt]) => ofItem(item.text) !== "" && ofItem(item.text) === ofBuilt(own));
}

// The certain pairs, and what is left. A text that more than one item or question has gives no pair.
function pairUp(allItems: readonly ChecklistItem[], allBuilt: readonly BuiltField[]): Paired {
  const result: Paired = { matches: [], repeated: [], items: [...allItems], built: [...allBuilt] };
  const textOf = new Map(allBuilt.map((one) => [one, withoutRef(one.text, allItems)]));
  for (const [ofItem, ofBuilt] of WAYS) {
    // The words of each text one time, because a big section has many pairs.
    const itemKeys = new Map(result.items.map((item) => [item, ofItem(item.text)]));
    const builtKeys = new Map(result.built.map((one) => [one, ofBuilt(textOf.get(one)!)]));
    for (const key of new Set(itemKeys.values())) {
      const items = result.items.filter((item) => itemKeys.get(item) === key);
      const built = result.built.filter((one) => builtKeys.get(one) === key);
      if (key === "" || built.length === 0) continue;
      if (items.length === 1 && built.length === 1) result.matches.push({ item: items[0]!, built: built[0]! });
      else result.repeated.push(...items.map((item) => ({ item, built })));
      result.items = result.items.filter((item) => !items.includes(item));
      result.built = result.built.filter((one) => !built.includes(one));
    }
  }
  // The build can have the text that the specification gives, in place of the words of the model that read it. It is certain for one item
  // and one question only.
  const pairs = result.items.flatMap((item) => {
    const given = ownGivenTexts(item);
    return result.built.filter((one) => given.some((text) => WAYS.some(([ofGiven, ofBuilt]) => ofGiven(text) !== "" && ofGiven(text) === ofBuilt(textOf.get(one)!)))).map((built) => ({ item, built }));
  });
  const certain = pairs.filter((pair) => pairs.every((other) => other === pair || (other.item !== pair.item && other.built !== pair.built)));
  result.matches.push(...certain);
  result.items = result.items.filter((item) => !certain.some((pair) => pair.item === item));
  result.built = result.built.filter((one) => !certain.some((pair) => pair.built === one));
  return result;
}

const isTableItem = ({ type }: ChecklistItem) => type !== null && answerType(type).kind === "table";

// The certain pairs of a section. A column matches only when its table is the place of the questions of the section: more
// than half of the columns that the section built match. Else the table can be about something else, such as the date of
// birth of a second driver. A table can also have the name of another one that the section asks for and that the build does not have. The
// rows after the row of that table can be its columns, so they are certain only when all columns match. The rows before it cannot, so they stay
// certain. The other pairs are doubts. A table that the section asks for is not open
// for the table that has it as a column, such as "Claims details" of each property. The build makes such a column a TextArea, and it can have
// other words, such as "Claims details: any claims at this property". So a TextArea that shares a word with the table is enough.
// A question that code moved has its place from the ruling of Nic, so it matches there, and it does not count for the others.
function pairSection(items: readonly ChecklistItem[], built: readonly BuiltField[]): Paired & { doubts: Match[] } {
  const outside = pairUp(items, built.filter(({ table }) => table === null));
  const all = pairUp(outside.items, built.filter(({ table }) => table !== null));
  const isInRow = (asked: ChecklistItem, table: Question | null) =>
    all.matches.some(({ item, built: one }) => item === asked && one.table === table) || all.built.some((one) => one.table === table && parseControlType(one.field.controlType) === "TextArea" && rewordingOf(asked, one.text) !== null);
  const isAfterOpenTable = (item: ChecklistItem, table: Question | null) => outside.items.some((asked) => isTableItem(asked) && !isInRow(asked, table) && items.indexOf(asked) < items.indexOf(item));
  const isPlace = ({ item, built: { table, isMoved } }: Match) => {
    if (isMoved) return true;
    const own = (list: readonly BuiltField[]) => list.filter((one) => one.table === table && !one.isMoved).length;
    const [matched, count] = [own([...all.matches.map((match) => match.built), ...all.repeated.flatMap((one) => one.built)]), own(built)];
    return matched === count || (matched * 2 > count && !isAfterOpenTable(item, table));
  };
  return {
    matches: [...outside.matches, ...all.matches.filter(isPlace)],
    doubts: all.matches.filter((match) => !isPlace(match)),
    repeated: [...outside.repeated, ...all.repeated],
    items: all.items,
    built: [...outside.built, ...all.built],
  };
}

// The CheckBox questions that together are one question with more than one answer (several-answers in
// schemeserve-rules.ts). missing holds the answers with no CheckBox.
type Boxes = { item: ChecklistItem; boxes: BuiltField[]; missing: string[] };

function isBox({ field, table }: BuiltField): boolean {
  const type = parseControlType(field.controlType);
  return type === "CheckBox" || (isInTableControl(table) && (type === "YesNoDropDown" || type === "YesNo"));
}

const isInTableControl = (table: Question | null) => table !== null && parseControlType(table.controlType) === "TableControl";

function isSeveral({ type, options }: ChecklistItem): boolean {
  const kind = type === null ? null : answerType(type).kind;
  return kind === "several" || (kind === "tick" && options !== null);
}

function boxesOf(item: ChecklistItem, built: readonly BuiltField[]): Boxes | null {
  if (!isSeveral(item) || item.options === null) return null;
  const boxes: BuiltField[] = [];
  const missing: string[] = [];
  for (const option of item.options) {
    const words = plainWords(option);
    const free = built.filter((one) => isBox(one) && !boxes.includes(one));
    const box = free.find(({ text }) => plainWords(text) === words) ?? free.find(({ text }) => ` ${plainWords(text)} `.includes(` ${words} `));
    if (box === undefined) missing.push(option);
    else boxes.push(box);
  }
  return boxes.length === 0 ? null : { item, boxes, missing };
}

type SectionPairs = { section: ChecklistSection; state: SectionState | undefined; built: BuiltField[]; paired: Paired & { doubts: Match[] }; several: Boxes[] };

type Context = {
  // The questions that code moved to a table that can be empty.
  movedToEmpty: { sectionId: string; built: BuiltField }[];
  // The words about an empty table, by the form name of the table.
  emptyTables: ReadonlyMap<string, EmptyWords>;
  build: SpecBuild;
  sections: SectionPairs[];
  records: ConditionRecord[];
  items: ChecklistItem[];
  // The question of each item with a certain match, in all sections.
  fieldOf: ReadonlyMap<string, BuiltField>;
};

// What the specification says about a table with no item (spec-empty-table.ts). The words for the table are in the sections that built it or a part of it.
function emptyTables(sections: readonly SectionPairs[], items: readonly ChecklistItem[]): Context["emptyTables"] {
  const homes = new Map<Question, ChecklistSection[]>();
  for (const { section, built } of sections) {
    for (const one of built) {
      const table = isTable(one) ? (one.field as Question) : one.isMoved ? null : one.table;
      if (table === null || isInTableControl(table)) continue;
      homes.set(table, [...new Set([...(homes.get(table) ?? []), section])]);
    }
  }
  return new Map(
    [...homes].flatMap(([table, own]) => {
      const text = table.text ?? "";
      const rows = items.filter((item) => isTableItem(item) && (plainWords(item.text) === plainWords(text) || (canBeSame(item.text, text) && isSameList(item.text, text))));
      const found = own.flatMap((section) => emptyWords({ text, columns: table.columns.map((column) => column.text ?? "") }, section, rows) ?? []);
      const words = found.find(({ isCertain }) => isCertain) ?? found[0];
      return words === undefined ? [] : [[table.formName ?? "", words] as const];
    }),
  );
}

function contextOf(checklist: Checklist, build: SpecBuild): Context {
  const states = new Map(build.pages.flatMap((page) => page.sections).map((state) => [state.sectionId, state]));
  const items = checklist.sections.flatMap((section) => section.items);
  const pairs = checklist.sections.map((section): SectionPairs => {
    const state = states.get(section.sectionId);
    const built = state === undefined ? [] : builtFields(build.set, state);
    const paired = pairSection(section.items, built);
    const several: Boxes[] = [];
    for (const item of paired.items) {
      const found = boxesOf(item, paired.built);
      if (found === null) continue;
      several.push(found);
      paired.items = paired.items.filter((one) => one !== item);
      paired.built = paired.built.filter((one) => !found.boxes.includes(one));
    }
    return { section, state, built, paired, several };
  });
  const empty = emptyTables(pairs, items);
  const wordsOf = ({ table }: BuiltField) => empty.get(table?.formName ?? "");
  const withEmpty = (match: Match): Match => {
    const words = wordsOf(match.built);
    return words === undefined ? match : { ...match, emptyTable: words };
  };
  const sections = pairs.map((one) => ({ ...one, paired: { ...one.paired, matches: one.paired.matches.map(withEmpty), doubts: one.paired.doubts.map(withEmpty) } }));
  const movedToEmpty = sections.flatMap(({ section, built }) => built.filter((one) => one.isMoved && wordsOf(one)?.isCertain).map((one) => ({ sectionId: section.sectionId, built: one })));
  return { build, movedToEmpty, emptyTables: empty, sections, records: conditionRecords(build), items, fieldOf: new Map(sections.flatMap(({ paired }) => paired.matches).map(({ item, built }) => [item.id, built])) };
}

// Controls that show a text and take no answer.
export const NO_QUESTION: readonly (ControlType | null)[] = ["Title", "SmallTitle", "Spacer", "DownloadDocument"];
const isTextOnly = ({ field }: BuiltField) => NO_QUESTION.includes(parseControlType(field.controlType));

// Most words of the two texts are the same. One common word, such as "Name", is not enough.
const isNearText = (a: string, b: string) => canBeSame(a, b) && (Math.min(contentWords(a).size, contentWords(b).size) > 1 || contentWords(a).size === contentWords(b).size);

// "The number of dogs is not asked as a question, because SchemeServe can calculate it from the table." Assist cannot build a calculation, so
// the value would be lost. The correction call then reads the text again. This is for a specification with no heading only, because only its
// calls ask for such a value (dividedBlock in general-sentences.ts).
const IS_CALCULATED = /\b(?:calculat\w*|deriv(?:e|es|ed|ing))\b/i;
const NOT_ASKED = /\b(?:not|never|no)\b.*\b(?:ask(?:ed)?|buil[dt]|add(?:ed)?|includ\w*|creat\w*|questions?)\b/i;
const isLostValue = (given: { text: string; isLeftOut: boolean } | null) => given !== null && IS_CALCULATED.test(given.text) && (given.isLeftOut || NOT_ASKED.test(given.text));

// The questions that share the most words with the item. The others of a doubt are only in the list of the questions to compare.
function nearestOf(item: ChecklistItem, built: readonly BuiltField[]): BuiltField[] {
  const own = contentWords(item.text);
  const shared = ({ text }: BuiltField) => [...contentWords(text)].filter((word) => own.has(word)).length;
  const most = Math.max(0, ...built.map(shared));
  return built.filter((one) => shared(one) === most);
}

type Lists = Pick<SectionComparison, "faults" | "leftOut" | "unsure" | "notChecked"> & { possible: Match[] };

// The faults of the questions that are in one of the two lists only. possible has the pairs of the doubts.
function compareLists({ section, state, paired, several }: SectionPairs, { sections, items }: Context): Lists {
  const result: Lists = { faults: [], leftOut: [], unsure: [], notChecked: [], possible: [...paired.doubts] };
  const doubt = (why: Unsure["why"], item: ChecklistItem, built: readonly BuiltField[]) => {
    result.unsure.push({ why, item: { id: item.id, text: item.text }, built: built.map(shown) });
    result.possible.push(...nearestOf(item, built).map((one) => ({ item, built: one })));
  };
  const all = [...paired.matches.map(({ built }) => built), ...paired.doubts.map(({ built }) => built), ...paired.repeated.flatMap(({ built }) => built), ...several.flatMap(({ boxes }) => boxes)];
  const partOf = (names: ReadonlySet<string | null>) => ({ table }: BuiltField) => table !== null && names.has(table.formName);
  // A table that holds a question of the checklist is the place of that question. The specification does not name it.
  const isPlace = (left: readonly BuiltField[]) => (one: BuiltField) => isTable(one) && all.concat(left).some(partOf(new Set([one.name])));
  const askedTables = new Set(all.filter(isTable).map(({ name }) => name));
  const candidates = paired.built.filter((one) => !isPlace([])(one));
  for (const { item, built } of paired.repeated) doubt("repeated", item, built);
  for (const { item, built } of paired.doubts) result.unsure.push({ why: "reworded", item: { id: item.id, text: item.text }, built: [shown(built)] });

  const reason = state?.state === "built" ? state.notBuilt : state?.state === "not-built" ? state.reason : null;
  // Also the questions that match an item of their own section, because two sections can ask one question.
  const others = sections.filter((other) => other.section !== section).flatMap(({ built }) => built);
  const used: BuiltField[] = [];
  const everywhere = sections.flatMap(({ built }) => built).filter((one) => !isTextOnly(one));
  // Only for a section that a model read. The compare of a table of questions gives such a total as a fault already.
  const totals = new Map(section.model === undefined ? [] : candidates.flatMap((one) => {
    const found = totalOf(one, everywhere, items);
    return found === null ? [] : [[one, found] as const];
  }));
  const possible = candidates.filter((one) => !totals.has(one));
  for (const item of paired.items) {
    // The correction call gave the name before the move. A question that code moved to a table keeps its form name as the column.
    const same = item.sameAs === undefined ? undefined : everywhere.find((one) => one.name === item.sameAs) ?? everywhere.find(({ isMoved, field }) => isMoved && field.formName === item.sameAs);
    if (same !== undefined) {
      used.push(same);
      doubt("same", item, [same]);
      continue;
    }
    const near = possible.filter((one) => rewordingOf(item, one.text) === "near" || (isSeveral(item) && isBox(one)));
    const inWords = near.length > 0 ? near : possible.filter((one) => !used.includes(one) && !isTextOnly(one) && rewordingOf(item, one.text) !== null);
    // The model can give a question in other words than the build, also a question that another item already has.
    const similar = inWords.length > 0 || item.from === undefined ? inWords : everywhere.filter((one) => isNearText(item.text, one.text));
    const elsewhere = pairUp([item], others);
    const found = [...elsewhere.matches.map(({ built }) => built), ...elsewhere.repeated.flatMap(({ built }) => built)];
    const given = reason === null ? null : statementFor(item, reason);
    if (found.length > 0) doubt("other-section", item, found);
    else if (section.isDivided && item.from !== undefined && isLostValue(given)) result.faults.push({ kind: "missing", itemId: item.id, text: item.text, statement: given!.text });
    else if (similar.length > 0) {
      used.push(...similar);
      doubt("reworded", item, similar);
    } else if (given?.isLeftOut && isTableInRow(given.text)) result.faults.push({ kind: "missing", itemId: item.id, text: item.text, statement: given.text, isTableInRow: true });
    else if (given?.isLeftOut) result.leftOut.push({ itemId: item.id, text: item.text, reason: given.text });
    else result.faults.push({ kind: "missing", itemId: item.id, text: item.text, ...(given === null ? {} : { statement: given.text }) });
  }

  const left = candidates.filter((one) => !used.includes(one) && !isPlace(used)(one));
  const named = new Set<BuiltField>();
  for (const [index, { kind, text }] of section.notRead.entries()) {
    // A row with a text in its first cell only is a heading.
    if (kind !== "row" || /^\|?\s*[^|\s][^|]*\|[\s|]*$/.test(text)) continue;
    const built = left.filter((one) => !named.has(one) && canComeFrom(one.text, text));
    for (const one of built) named.add(one);
    result.unsure.push({ why: "unread-text", item: { id: `${section.sectionId}/row:${index + 1}`, text }, built: built.map(shown) });
  }
  const wholeTables = new Set<string | null>([...askedTables, ...used.filter(isTable).map(({ name }) => name), ...left.filter(isTable).map(({ name }) => name)]);
  const missingElsewhere = sections.filter((other) => other.section !== section).flatMap(({ paired: other }) => other.items);
  const takenBack = section.model?.state === "read" ? section.model.refused.filter(({ why }) => why === "taken-back") : [];
  for (const one of left) {
    if (takenBack.some(({ text }) => WAYS.some(([ofText, ofBuilt]) => ofText(text) === ofBuilt(one.text)))) {
      result.faults.push({ kind: "invented", ...shown(one) });
      continue;
    }
    if (totals.has(one)) {
      result.unsure.push({ why: "total", item: null, built: [shown(one)], totalOf: totals.get(one)! });
      continue;
    }
    if (named.has(one) || partOf(wholeTables)(one) || pairUp(missingElsewhere, [one]).built.length === 0) continue;
    // The text that code did not read can ask for the question in other words.
    if (section.notRead.length > 0 || section.model !== undefined || isTextOnly(one)) result.unsure.push({ why: "unread-text", item: null, built: [shown(one)] });
    else result.faults.push({ kind: "invented", ...shown(one) });
  }
  // The columns of a table that the specification asks for. It can list them in words that code does not read.
  const isInvented = (name: string) => result.faults.some((fault) => fault.kind === "invented" && fault.name === name);
  for (const name of [...wholeTables].flatMap((one) => (one == null || isInvented(one) ? [] : [one]))) {
    const columns = left.filter((one) => !named.has(one) && one.table?.formName === name);
    // A table with no question of the specification has its own line.
    const itemId = paired.matches.find(({ built }) => built.name === name)?.item.id ?? result.unsure.find(({ item, built }) => item !== null && built.some((one) => one.name === name))?.item?.id;
    if (columns.length > 0 && itemId !== undefined) result.notChecked.push({ itemId, name, what: "columns", text: `${NOT_LISTED} ${columns.map(({ text }) => `"${text}"`).join(", ")}.` });
  }
  return result;
}

const NOT_LISTED = "Assist did not find these columns of the table in the specification:";

type Judged = { faults: Fault[]; notChecked: NotChecked[] };

const answersOf = ({ field }: BuiltField) => {
  const type = parseControlType(field.controlType);
  if (type === "YesNo" || type === "YesNoDropDown") return ["Yes", "No"];
  return type === "Radio" || type === "DropDown" ? realOptions(field.options) : null;
};

// The options that the build has as one answer, such as "Meat, fish and eggs" for the parts "Meat" and "fish and eggs".
function joinedParts(asked: readonly string[], answers: readonly string[]): { parts: Set<string>; answers: Set<string> } {
  const found = { parts: new Set<string>(), answers: new Set<string>() };
  for (let from = 0; from < asked.length; from += 1) {
    for (let to = from + 2; to <= asked.length; to += 1) {
      const parts = asked.slice(from, to);
      const answer = answers.find((one) => optionKey(one) === optionKey(parts.join(", ")));
      if (answer === undefined) continue;
      found.answers.add(answer);
      for (const part of parts) found.parts.add(part);
    }
  }
  return found;
}

function compareOptions(of: Of, item: ChecklistItem, listed: readonly string[], built: BuiltField): Judged {
  const answers = answersOf(built);
  const words = item.optionsAre?.isFromNote && item.notes !== null ? item.notes : listed.join(", ");
  const doubt = (text: string): NotChecked => ({ ...of, what: "options", text });
  if (answers === null) return { faults: [], notChecked: [{ ...doubt(words), isWords: true }] };
  // The build must have no prompt (no-prompt-option in schemeserve-rules.ts).
  const asked = listed.filter((option, index) => !isPromptOption(option, index));
  const lacks = (list: readonly string[], option: string) => !list.some((other) => optionKey(other) === optionKey(option));
  const joined = joinedParts(asked, answers);
  const missing = asked.filter((option) => lacks(answers, option) && !joined.parts.has(option));
  const added = answers.filter((option) => lacks(asked, option) && !joined.answers.has(option));
  if (missing.length + added.length === 0) return { faults: [], notChecked: [] };
  // A note with no label can be an explanation, and a model can take other words for answers. It is a list only when the build has at
  // least half of it.
  if ((item.optionsAre?.isFromNote || item.from !== undefined) && item.changed === undefined && missing.length * 2 > asked.length) return { faults: [], notChecked: [{ ...doubt(words), isWords: true }] };
  // "Monitored" and "Monitored alarm" can be one answer, so they are not a fault.
  const wordsOf = (option: string) => optionKey(option).split(" ");
  const isPart = (a: string, b: string) => wordsOf(a).every((word) => wordsOf(b).includes(word));
  const pairs = missing.flatMap((one) => added.filter((other) => isPart(one, other) || isPart(other, one)).map((other) => [one, other] as const));
  const isPaired = (option: string) => pairs.some((pair) => pair.includes(option));
  // "Meat, fish and eggs" can be one answer, so the two parts are not certain.
  const isSplit = (option: string) => {
    const at = asked.indexOf(option);
    return [option, asked[at + 1] ?? ""].some((part, index) => /\s(and|or)\s/i.test(part) && at + index > 0);
  };
  const split = missing.filter((option) => !isPaired(option) && isSplit(option));
  const lost = missing.filter((option) => !isPaired(option) && !isSplit(option));
  const extra = added.filter((option) => !isPaired(option));
  const isOpen = item.optionsAre?.isOpen === true;
  // An answer that only the old words have is a fault when a later sentence takes it away. If not, the model can have left it out.
  const isOld = (option: string) => item.changed !== undefined && ` ${plainWords(item.changed.before)} `.includes(` ${plainWords(option)} `);
  const isTaken = (option: string) => takesAway(item.changed?.list ?? [], option);
  const more = extra.filter((option) => (isOld(option) ? isTaken(option) : !isOpen));
  const others = extra.filter((option) => !more.includes(option));
  return {
    faults: lost.length + more.length === 0 ? [] : [{ ...of, kind: "options", missing: lost, added: more }],
    notChecked: [
      ...(pairs.length === 0 ? [] : [doubt(`These answers can be the same: ${pairs.map(([one, other]) => `"${one}" of the specification and "${other}" of the build`).join(", ")}.`)]),
      ...(split.length === 0 ? [] : [doubt(split.join(", "))]),
      // For a list that is not open, the line of the later sentence has the answers of the build (compareType).
      ...(others.length > 0 && isOpen ? [doubt(`The list of the specification is open. The build also has: ${others.join(", ")}.`)] : []),
    ],
  };
}

function askedAnswers({ options, type, text }: ChecklistItem): string[] | null {
  return options ?? (type !== null && answerType(type, text)?.kind === "yes-no" ? ["Yes", "No"] : null);
}

const NO_OPTIONS = "The specification gives no list of answers that code can read.";

// The control types that fit the answer type of the item, and the ones that can also be right. The result is null when the specification gives no
// type that code knows.
function typesOf(item: ChecklistItem, built: BuiltField): { accepted: readonly ControlType[]; possible: readonly ControlType[] } | null {
  const type = item.type === null ? null : answerType(item.type, item.text);
  if (type === null || type.accepted === null) return null;
  const isYesNo = type.kind === "choice" && item.options?.length === 2 && ["yes", "no"].every((answer) => item.options!.some((option) => optionKey(option) === answer));
  const accepted = [
    ...type.accepted,
    ...(isYesNo ? YES_NO_TYPES : []),
    // A table cannot hold a table, so a table in a row becomes one TextArea column (rule 10 in build-page.ts).
    ...(type.kind === "table" && built.table !== null ? (["TextArea"] as const) : []),
    // A TableControl cannot have a CheckBox (several-answers in schemeserve-rules.ts).
    ...((type.kind === "tick" || type.kind === "several") && isInTableControl(built.table) ? (["YesNoDropDown", "YesNo"] as const) : []),
  ];
  // With a list of answers, a text can be a choice. With no list, a choice can be yes or no.
  const possible = [...(type.possible ?? []), ...(type.accepted.includes("Text") && item.options !== null ? (["DropDown", "Radio"] as const) : []), ...(type.kind === "choice" && item.options === null ? YES_NO_TYPES : [])];
  return { accepted, possible };
}

// False when the built question has another type of answer than the item. It is true when code cannot tell.
export function canHaveType(item: ChecklistItem, built: BuiltField): boolean {
  const types = typesOf(item, built);
  const controlType = parseControlType(built.field.controlType);
  return types === null || (controlType !== null && [...types.accepted, ...types.possible].includes(controlType));
}

function compareType(of: Of, item: ChecklistItem, built: BuiltField): Judged {
  const type = item.type === null ? null : answerType(item.type, item.text);
  const controlType = parseControlType(built.field.controlType);
  const doubt = (what: NotChecked["what"], text: string): NotChecked => ({ ...of, what, text });
  const words = (what: NotChecked["what"], text: string): NotChecked => ({ ...doubt(what, text), isWords: true });
  const builtAs = (known: string) => doubt("type", type?.kind === "table" && built.table !== null ? 'The specification gives the type "table" for this column.' : `The specification gives the type "${item.type!}", and the build has ${typeWords(known)}.`);
  const notChecked: NotChecked[] = [];
  // Code cannot prove that the new list is complete, so the person always sees the sentence with the answers of the build.
  const changedList = item.changed?.list ?? [];
  if (changedList.length > 0) {
    const answers = answersOf(built) ?? [];
    notChecked.push(doubt("options", `A later sentence of the specification changes the answers: "${changedList.join(" ")}" ${answers.length === 0 ? "The build has no list of answers." : `The build has: ${answers.join(", ")}.`}`));
  }
  if (type !== null && type.accepted === null) notChecked.push(words("type", item.type!));
  const types = typesOf(item, built);
  if (types !== null) {
    const { accepted, possible } = types;
    if (controlType === null || !accepted.includes(controlType)) {
      const known = built.field.controlType ?? "";
      if (controlType !== null && possible.includes(controlType)) return { faults: [], notChecked: [...notChecked, builtAs(known)] };
      // A type that a later sentence names is certain.
      if (item.from !== undefined && item.changed?.hasType !== true) return { faults: [], notChecked: [...notChecked, builtAs(known)] };
      return { faults: [{ ...of, kind: "type", asked: item.type!, accepted, built: known }], notChecked };
    }
  }
  if (type?.kind === "table") return { faults: [], notChecked: item.notes === null || item.notes === item.condition || item.from !== undefined ? notChecked : [...notChecked, words("columns", item.notes)] };
  const asked = askedAnswers(item);
  const cell = optionsCell(item) ?? item.from?.quote;
  const isList = type?.kind === "choice" || optionsCell(item) !== undefined;
  if (asked === null) return { faults: [], notChecked: isList ? [...notChecked, (cell ?? item.notes) === null ? doubt("options", NO_OPTIONS) : words("options", (cell ?? item.notes)!)] : notChecked };
  const options = compareOptions(of, item, asked, built);
  return { faults: options.faults, notChecked: [...notChecked, ...options.notChecked] };
}

// The words that say only that an answer is the usual one: "12 months as standard" and "Default: London".
const AS_DEFAULT = /^(?:default|standard)(?: is)? | (?:(?:as|by|is)(?: the| a)? )?(?:default|standard)$/g;

// The answers that the specification does not give for certain. item is the row that matches the question. A note with other
// words, such as "Do not offer monthly", does not give an answer. A false alarm does no harm.
export function unlistedAnswers(answers: readonly string[], item: ChecklistItem | undefined): string[] {
  if (item === undefined) return [...answers];
  const cells = [item.notes, optionsCell(item)].map((cell) => plainWords(cell ?? "").trim().replace(AS_DEFAULT, ""));
  const listed = [...(askedAnswers(item) ?? []), ...cells].filter((one) => one !== "");
  const byLength = listed.map((one) => plainWords(one).trim()).sort((a, b) => b.length - a.length);
  // One answer can hold two or more answers of the list, such as "Meat, fish and eggs".
  const restOf = (answer: string) => byLength.reduce((rest, one) => rest.replace(` ${one} `, " "), ` ${plainWords(answer).trim()} `).replace(/ (?:and|or)(?= )/g, "").trim();
  return answers.filter((answer) => !listed.some((one) => optionKey(one) === optionKey(answer)) && restOf(answer) !== "");
}

// The conditions of the question itself, without those of its table.
const ownConditions = ({ name }: BuiltField, records: readonly ConditionRecord[]) => records.filter(({ target }) => target === name);

const isConditional = ({ required, condition }: ChecklistItem) => required === "conditional" || condition !== null;

// - table-column: Core checks a required column of a TableControl one time when the table has no row, and it then refuses
//   the quote. Core gives a first row to a MultiPage only (../SchemeServe.Core at 8274e3ec7,
//   SchemeServe.QuoteApi/BLL/InternalValidationServiceDataProcessor.cs:52-68, :84-93, and DAL/ValidationData.cs:152-155,
//   :738-771). A column that depends only on columns of its table is not checked then, because with no answer its condition
//   is not true (InternalValidationServiceDataProcessor.cs:421).
// - no-condition: the condition is not built, so the question always shows. Core checks each question that shows
//   (InternalValidationServiceDataProcessor.cs:419-424), and the quote would need an answer that does not apply.
// - table-can-be-empty: Core always checks the first row of a MultiPage, so a required column refuses each quote with no
//   item (InternalValidationServiceDataProcessor.cs:84-93). Decision of the coordinator of Task 33.
export type KeptReason = "table-column" | "no-condition" | "table-can-be-empty";

export const KEPT_TEXT: Readonly<Record<KeptReason, string>> = {
  "table-column": "The column stays optional, because SchemeServe refuses the quote when the table has no row.",
  "no-condition": "The question stays optional, because its condition is not built and it always shows.",
  "table-can-be-empty": "The column stays optional, because the table can be empty and SchemeServe always checks its first row.",
};

// Core refuses an empty answer, and it has no exception for a CheckBox (../SchemeServe.Core at 8274e3ec7,
// SchemeServe.QuoteApi/DAL/ValidationData.cs:727-730).
export const TICK_TEXT = "SchemeServe refuses the quote when a required tick box is empty, so the person must tick it.";
export const BOXES_TEXT = "A person can leave each tick box empty, because each answer has its own tick box. SchemeServe does not check that one is ticked.";
const NO_WORDS = "The build has a condition for this question. The specification has no words for it that code can find.";
// The words of another sentence of the section can be about another question, so the person must not take them for the condition of this one.
const NEAR_WORDS = (words: string) => `${NO_WORDS} The nearest words in the specification are: "${words}"`;

// The required setting that the build must have. It follows the specification, with the exceptions of KeptReason. The result
// is null when the specification does not give the setting in words that code knows. withConditions in spec-conditions.ts
// applies the same exceptions to a question with a condition.
export function expectedRequired({ item, built, emptyTable }: Match, records: readonly ConditionRecord[]): { value: boolean; kept: KeptReason | null } | null {
  if (item.required === null) return null;
  if (item.required === "optional") return { value: false, kept: null };
  const conditions = ownConditions(built, records);
  // The words of a model for the condition can be wrong, so code does not make the question optional.
  if (item.from !== undefined && conditions.length === 0 && isConditional(item)) return null;
  if (conditions.some(({ state }) => state === "not-built") || (conditions.length === 0 && isConditional(item))) return { value: false, kept: "no-condition" };
  // With a doubt, code leaves the setting of the build.
  if (conditions.length === 0 && item.doubt?.canHide && !isInTableControl(built.table) && !emptyTable?.isCertain) return built.field.required ? null : { value: false, kept: "no-condition" };
  const { table, name } = built;
  if (table === null || (!isInTableControl(table) && emptyTable === undefined)) return { value: true, kept: null };
  const columns = table.columns.map(({ formName }) => `${table.formName ?? ""}_${formName ?? ""}`);
  // The condition on a column of the row is not true for a row with no answer. One such test of a trigger is sufficient (withConditions).
  const isInRow = conditions.length > 0 && conditions.every((record) => record.target === name && testedAnswers(record).some(({ question }) => columns.includes(question)));
  if (isInRow) return { value: true, kept: null };
  if (isInTableControl(table)) return { value: false, kept: "table-column" };
  // The words can be about something else, so code leaves the setting of the build. The person gets a line for the table (emptyTableLines).
  return emptyTable?.isCertain ? { value: false, kept: "table-can-be-empty" } : null;
}

// The words of the required column that code does not know.
const requiredCell = ({ other }: ChecklistItem) => other.find(({ heading }) => /required|mandatory|compulsory|optional|^m\/o/i.test(heading) && !/answer/i.test(heading))?.text;

// Words that let the person give no answer, such as "if you know it", "if you have it", and "where possible". Such a question can stay optional.
const CAN_BE_UNKNOWN = new RegExp(
  [
    String.raw`\b(?:if|when|where|whenever|wherever|once|unless)\b[^.;]{0,60}?\b(?:known?|knows|knew|unknown|aware|sure|certain|remembers?|recalls?|possible|available|applicable|relevant|to hand)\b`,
    String.raw`\b(?:if|when|where|whenever|wherever|once|unless)\b[^.;]{0,60}?\b(?:has|have|had|got|holds?|finds?|gets?) (?:it|one|them|this|that|these|those|any)\b(?! \w)`,
    String.raw`\b(?:if|when|where)\b[^.;,]{0,60}?\b(?:can|could|(?:is|are) able)\b`,
    String.raw`\bif (?:any|so|there (?:is|are) (?:one|any|some))\b(?! \w)`,
    String.raw`\b(?:as|so) far as\b`,
    String.raw`\bto the (?:best|extent)\b`,
  ].join("|"),
  "i",
);

function compareRequired(of: Of, match: Match, records: readonly ConditionRecord[]): Judged {
  const { item, built } = match;
  const hasOwn = ownConditions(built, records).length > 0;
  const cell = requiredCell(item);
  // The sentence about each answer says nothing about a question with a condition of its own, so the person sees that line.
  const notChecked = (texts: (string | false | undefined)[]) => texts.flatMap((text): NotChecked[] => (text ? [{ ...of, what: "required", text, ...(text === cell ? { isWords: true } : {}), ...(item.neededBy === undefined || hasOwn ? {} : { isKept: true }) }] : []));
  if (item.required === null && item.requiredWords !== undefined && !built.field.required) {
    // Code cannot read in which cases the question is asked. With a condition in the build, the words decide. Without one, the person does.
    const judged = compareRequired(of, { ...match, item: { ...item, required: "required", requiredWords: undefined } }, records);
    // The words are not in the row of a table, so the correction call must get the fault, as for a question that a model read.
    const faults = judged.faults.map((fault) => (fault.kind === "required" ? { ...fault, by: "model" as const } : fault));
    const canBeUnknown = [item.requiredWords, item.doubt?.text, item.from?.sentence].some((words) => words !== undefined && CAN_BE_UNKNOWN.test(words));
    return (hasOwn && !canBeUnknown) || faults.length === 0 ? { ...judged, faults } : { faults: [], notChecked: notChecked([cell, `The build has the question as optional. The specification can need an answer: "${item.requiredWords}"`]) };
  }
  const expected = expectedRequired(match, records);
  if (expected === null || item.required === null) return { faults: [], notChecked: notChecked([cell]) };
  const isTick = expected.value && parseControlType(built.field.controlType) === "CheckBox";
  return {
    faults: expected.value === built.field.required ? [] : [{ ...of, kind: "required", asked: item.required, expected: expected.value, built: built.field.required, ...(item.from === undefined && item.neededBy === undefined ? {} : { by: "model", ...(expected.kept === null ? {} : { because: KEPT_TEXT[expected.kept] }) }) }],
    notChecked: notChecked([cell, expected.kept !== null && !(expected.kept === "no-condition" && isConditional(item) && item.required === "conditional") && KEPT_TEXT[expected.kept], isTick && TICK_TEXT]),
  };
}

// "If so", "If yes, ask these", and "If the answer is yes, more questions follow".
const IF_YES = /^(?:if|when|where) (?:so|yes|(?:the answer|it|this|that) is (?:a )?yes)\b/;

// The sentence that can give the condition of a question that a model read: its own one, or the sentence before it when that one starts with "If so".
// A sentence that asks for another question gives the condition of that question, so it does not count.
function saidFor({ from }: ChecklistItem, { items, notRead }: ChecklistSection): string | null {
  if (from === undefined) return null;
  if (hasConditionWords(from.sentence)) return from.sentence;
  const oneLine = (text: string) => text.replace(PAGE_LINES, " ").replace(/\s+/g, " ").trim();
  const sentences = notRead.filter(({ kind }) => kind === "text").flatMap(({ text }) => oneLine(text).split(/(?<=[.!?])\s+(?=[^\sa-z])/));
  const before = sentences[sentences.findIndex((one) => from.sentence.startsWith(one)) - 1];
  return before !== undefined && IF_YES.test(plainWords(before)) && !items.some((one) => one.from?.sentence.includes(before)) ? before : null;
}

// The words of the specification that can give the condition of a question, when its own row does not.
// isNear is true for words of a sentence that does not belong to the question or to a question of its condition.
function wordsAround({ item }: Match, controllers: readonly ChecklistItem[], { section }: SectionPairs, sections: readonly SectionPairs[]): { words: string; isNear: boolean } {
  const before = sections.slice(0, sections.findIndex((one) => one.section === section) + 1).map((one) => one.section);
  const texts = [item.doubt?.text ?? "", item.notes ?? "", item.text, section.title, ...before.reverse().flatMap(({ notRead }) => notRead.filter(({ kind }) => kind === "text").flatMap(({ text }) => text.split(/(?<=[.;:!?])\s+|\n/)))];
  const ofController = controllers.flatMap(({ notes }) => notes ?? []).filter((text) => !PLACE_ONLY.test(plainWords(text)));
  const own = texts.slice(0, 3).find((text) => hasConditionWords(text)) ?? ofController[0];
  const near = own ?? texts.slice(3).find((text) => hasConditionWords(text) && !isRule(text) && !PLACE_ONLY.test(plainWords(text)));
  const said = own === undefined && near !== undefined ? saidFor(item, section) : null;
  if (said !== null) return { words: said, isNear: false };
  return { words: near ?? NO_WORDS, isNear: own === undefined && near !== undefined && near !== section.title };
}

// A section title such as "For each property" gives a place and no condition.
const PLACE_ONLY = /^(?:(?:for|in|at|on|per|by|once|asked|each|every|all) )*(?:each|every|per|all|once|policy)(?: \w+){0,3}$/;

// The line for a question with words that can give its condition, when these words have no "if" or "where".
function ofDoubt(text: string, item: ChecklistItem, of: Of, canCompare: boolean): Judged {
  if (PLACE_ONLY.test(plainWords(text)) && item.from !== undefined) return ofSentence(item.from.sentence, of);
  return { faults: [], notChecked: [{ ...of, what: "condition", text, isWords: true, ...(canCompare ? { isOnlyWords: true } : {}) }] };
}

// Code has no words for the condition, so the person gets the sentence of the question.
const ofSentence = (text: string, of: Of): Judged => ({ faults: [], notChecked: [{ ...of, what: "condition", text, isWords: true, isSentence: true }] });

// The condition on a tick box has the answer "ticked" (spec-conditions.ts).
const answerKey = (answer: string) => (answer === "ticked" ? "yes" : optionKey(answer));

function compareCondition(of: Of, match: Match, pairs: SectionPairs, { records, items, fieldOf, sections }: Context): Judged {
  const { item, built } = match;
  const own = ownConditions(built, records);
  const reasons = own.flatMap((record) => (record.state === "not-built" ? [record.reason] : []));
  const fault = (why: Extract<Fault, { kind: "condition" }>["why"]): Judged => ({ faults: [{ ...of, kind: "condition", why, asked: item.condition, reasons }], notChecked: [] });
  const notChecked = (text: string, canCompare = false): Judged => ({ faults: [], notChecked: [{ ...of, what: "condition", text, ...(text.startsWith(NO_WORDS) ? {} : { isWords: true as const }), ...(canCompare && (hasConditionWords(text) || /\bwhile\b/i.test(text)) && !isRule(text) ? { isOnlyWords: true as const } : {}) }] });
  const nothing: Judged = { faults: [], notChecked: [] };
  // The columns of a hidden table are hidden too. The condition of the table can be the one that the row asks for.
  const ofTable = built.table === null ? [] : records.filter(({ target, state }) => target === built.table!.formName && state === "built");
  if (!isConditional(item)) {
    // A model would remove a condition that is correct, so a condition that the row does not give is only a doubt.
    if (own.length > 0) {
      const { words, isNear } = wordsAround(match, items.filter(({ id }) => own.some(({ question }) => fieldOf.get(id)?.name === question)), pairs, sections);
      // The words of another sentence can be about another question. They count when they name the question of each built condition.
      const isNamed = own.every(({ question }) => namesCover(words, sections.flatMap(({ built: all }) => all).find(({ name }) => name === question)?.text ?? ""));
      const hasNone = words === NO_WORDS;
      if ((hasNone || (isNear && !isNamed)) && item.doubt !== undefined) return ofDoubt(item.doubt.text, item, of, reasons.length === 0);
      if (hasNone && item.from !== undefined) return ofSentence(item.from.sentence, of);
      if (isNear && !isNamed) return notChecked(NEAR_WORDS(words));
      return notChecked(words, reasons.length === 0 && (item.doubt !== undefined || isNamed));
    }
    return item.doubt === undefined ? nothing : notChecked(item.doubt.text, ofTable.length > 0);
  }
  const conditions = own.length > 0 ? own : ofTable;
  const asked = item.condition === null ? null : resolveCondition(item.condition, item, items);
  if (conditions.length === 0) return item.condition === null && item.doubt !== undefined ? notChecked(item.doubt.text) : fault("none");
  if (reasons.length > 0) return fault("not-built");
  const controller = asked === null ? undefined : fieldOf.get(asked.itemId);
  if (asked === null || controller === undefined) return notChecked(item.condition ?? item.doubt?.text ?? item.notes ?? NO_WORDS, true);
  const answers = new Set(conditions.flatMap((record) => record.answers.map(answerKey)));
  const isSame = conditions.every(({ question, test, and }) => question === controller.name && test === "is" && and === undefined) && answers.size === new Set(asked.answers.map(answerKey)).size && asked.answers.every((answer) => answers.has(answerKey(answer)));
  if (!isSame && item.from !== undefined && item.changed?.hasCondition !== true && own.length > 0) return notChecked(item.condition!);
  return isSame ? nothing : fault(own.length > 0 ? "different" : "none");
}

function isYesNoField({ controlType, options }: BuiltField["field"]): boolean {
  const type = parseControlType(controlType);
  if (type === "YesNo" || type === "YesNoDropDown") return true;
  const answers = realOptions(options).map(optionKey);
  return (type === "Radio" || type === "DropDown") && answers.length === 2 && ["yes", "no"].every((answer) => answers.includes(answer));
}

// The match when the build leaves out the note in brackets of the specification, because the note can limit the question.
// A note that the build has in its text, or that only repeats the answers of a yes/no question, is not lost. Articles have no effect.
function compareText(of: Of, { item, built }: Match): Judged {
  const words = (text: string) => ` ${plainWords(text).replace(/\b(?:an?|the)\b/g, " ").replace(/\s+/g, " ").trim()} `;
  const note = words(item.text.slice(withoutNote(item.text).length));
  const isLost = note.trim() !== "" && !words(built.text).includes(note) && !(/^ yes (?:or )?no $/.test(note) && isYesNoField(built.field));
  return { faults: [], notChecked: isLost ? [{ ...of, what: "text", text: `The specification has "${item.text}", and the build has "${built.text}".` }] : [] };
}

// A question with one CheckBox for each answer. Each one is optional, because a person can choose only some.
function compareBoxes({ item, boxes, missing }: Boxes): Judged {
  const of = { itemId: item.id, name: boxes[0]!.name };
  const asBoxes: NotChecked[] = item.required === "required" ? [{ ...of, what: "required", text: BOXES_TEXT }] : [];
  if (item.from !== undefined && missing.length * 2 > item.options!.length) return { faults: [], notChecked: [{ ...of, what: "options", text: item.options!.join(", ") }, ...asBoxes] };
  const wrong = item.from === undefined && item.options!.length > 1 ? boxes.find(({ field }) => field.required) : undefined;
  return {
    faults: [
      ...(missing.length === 0 ? [] : [{ ...of, kind: "options" as const, missing, added: [] }]),
      ...(wrong === undefined ? [] : [{ itemId: item.id, name: wrong.name, kind: "required" as const, asked: item.required ?? "optional", expected: false, built: true }]),
    ],
    notChecked: asBoxes,
  };
}

// A pair that is not certain, or a tick box of a question with more than one answer. The result is a line for each fault that it then has. A
// missing condition has its own line (leftOutConditions).
function linesFor(match: Match, pairs: SectionPairs, context: Context, isBoxOf = false, isShownOnly = true): NotChecked[] {
  const { item, built } = match;
  const of = { itemId: item.id, name: built.name };
  const judged = [...(isBoxOf ? [] : [compareText(of, match), compareType(of, item, built), compareRequired(of, match, context.records)]), compareCondition(of, match, pairs, context)];
  const lead = isBoxOf ? "" : plainWords(built.text) === plainWords(item.text) ? `If ${built.table === null ? "" : `the column of "${built.table.text ?? ""}" `}"${built.text}" is the question of the specification: ` : `If "${built.text}" is the question "${item.text}" of the specification: `;
  return judged.flatMap(({ faults, notChecked }) => [
    // When more than one question can be the item, each of them must have a condition. If not, the one that always shows can be the wrong one.
    ...notChecked.map(({ isOnlyWords, ...one }): NotChecked => (isOnlyWords === true && isShownOnly ? { ...one, isOnlyWords } : one)),
    ...faults.flatMap((fault): NotChecked[] =>
      fault.kind === "type" || fault.kind === "options" || fault.kind === "required" || (fault.kind === "condition" && fault.why !== "none") ? [{ ...of, what: fault.kind, text: `${lead}${personFaultWords(fault, item, { text: built.text, type: built.field.controlType ?? "" })}` }] : [],
    ),
  ]);
}

// The parts that the specification does not give for the matched questions. A doubt has the words that can give the setting.
function notSaidOf(matches: readonly Match[], several: readonly Boxes[]): SectionComparison["notSaid"] {
  const ofBoxes = several.map(({ item, boxes }): Match => ({ item, built: boxes[0]! }));
  const parts = {
    type: matches.filter(({ item }) => item.type === null),
    required: [...matches, ...ofBoxes].filter(({ item }) => item.required === null && item.doubt === undefined && !isConditional(item) && requiredCell(item) === undefined),
  };
  return (["type", "required"] as const).flatMap((what) => (parts[what].length === 0 ? [] : [{ what, names: parts[what].map(({ built }) => built.name) }]));
}

// One fault for each list with no options that the section built, also for a question with no certain match.
function emptyListFaults({ built, paired }: SectionPairs, unsure: readonly Unsure[]): Extract<Fault, { kind: "no-options" }>[] {
  const ids = new Map([...paired.repeated.flatMap(({ item, built: all }) => all.map((one) => [one.name, item.id] as const)), ...[...paired.matches, ...paired.doubts].map(({ item, built: one }) => [one.name, item.id] as const)]);
  return built.filter(({ field }) => isEmptyList(field)).map(({ name, text }) => {
    const near = unsure.find((one) => one.item !== null && one.built.some((other) => other.name === name));
    const isRow = near?.why === "unread-text";
    return { kind: "no-options", itemId: ids.get(name) ?? (isRow ? null : (near?.item?.id ?? null)), name, text, given: isRow ? near!.item!.text : null };
  });
}

// The lists with no options that the sections built.
export const emptyListsOf = (build: SpecBuild): BuiltField[] => build.pages.flatMap((page) => page.sections).flatMap((state) => builtFields(build.set, state)).filter(({ field }) => isEmptyList(field));

// The questions of the section that show too early (Fault). Each condition of a question is a trigger of its own, and SchemeServe shows the
// question when one of them is true (../SchemeServe.Core at 8274e3ec7, SchemeServe.QuoteApi/BLL/InternalValidationServiceDataProcessor.cs:216-218,
// :250-252). A hidden question shows no other one (RuleEvaluationService.cs:114-120). So with "A shows for M" and "B shows for A", the condition
// "B shows for M" is true each time that the one on A is true, and the one on A then has no effect.
function tooEarly({ built }: SectionPairs, { records, sections }: Context): { name: string; early: string; late: string }[] {
  const tables = new Map(sections.flatMap((one) => one.built).map(({ name, table }) => [name, table?.formName ?? null]));
  const conditionsOf = (name: string) => {
    const own = records.filter(({ target }) => target === name);
    return own.length > 0 ? own : records.filter(({ target }) => target === (tables.get(name) ?? null));
  };
  const keys = (answers: readonly string[]) => answers.map(optionKey);
  // Each time that one is true, other is true. A trigger with more tests can be false then.
  const isWithin = (one: ConditionRecord, other: ConditionRecord) => other.and === undefined && one.question === other.question && one.test === other.test && (one.test === "is" ? keys(one.answers).every((answer) => keys(other.answers).includes(answer)) : `${one.answers}` === `${other.answers}`);
  // True when the question can show only while the condition is true.
  const needs = (name: string, condition: ConditionRecord, seen: readonly string[]): boolean => {
    const own = seen.includes(name) ? [] : conditionsOf(name);
    return own.length > 0 && own.every((one) => one.state === "built" && (isWithin(one, condition) || needs(one.question, condition, [...seen, name])));
  };
  return built.flatMap(({ name }) => {
    const own = records.filter(({ target }) => target === name);
    if (own.length < 2 || own.some(({ state }) => state !== "built")) return [];
    const pair = own.flatMap((late) => own.filter((early) => early !== late && early.question !== late.question && needs(late.question, early, [])).map((early) => ({ late, early })))[0];
    return pair === undefined ? [] : [{ name, early: pair.early.question, late: pair.late.question }];
  });
}
const earlyWords = (early: string, late: string) => `The condition on "${early}" is true each time that the condition on "${late}" is true. So the question shows before a person answers "${late}".`;

// True for a question that a sentence can need (canBeNeeded), but that must stay optional in SchemeServe, such as a column of a table that can be empty.
const staysOptional = (match: Match, records: readonly ConditionRecord[]) => match.item.canBeNeeded === true && (match.item.condition !== null || match.item.doubt !== undefined) && expectedRequired({ ...match, item: { ...match.item, required: "required" } }, records)?.value === false;

// One line for each table for which code is not certain that it can be empty. It is with the section that built the table. The line comes when the build
// has a required column, or when the build has a column as optional that the specification marks as required.
function emptyTableLines({ built }: SectionPairs, { emptyTables: empty, records, sections }: Context): NotChecked[] {
  return built.flatMap((one): NotChecked[] => {
    const words = isTable(one) ? empty.get(one.name) : undefined;
    if (words === undefined || words.isCertain) return [];
    const isShownBySelf = (name: string) => !records.some(({ target }) => target === name);
    const hasRequired = ((one.field as Question).columns ?? []).some(({ formName, required }) => required && isShownBySelf(`${one.name}_${formName ?? ""}`));
    const optional = sections.flatMap(({ paired }) => paired.matches).filter(({ item, built: column }) => column.table?.formName === one.name && item.required === "required" && !column.field.required && isShownBySelf(column.name)).map(({ built: column }) => `"${column.text}"`);
    if (!hasRequired && optional.length === 0) return [];
    const text = [
      `Can this list have no item? Assist is not certain, so it changed no setting. The specification says: "${words.text}" SchemeServe always checks its first row.`,
      ...(hasRequired ? ["The build has required questions in the list. When the list can be empty, make them optional."] : []),
      ...(optional.length > 0 ? [`The build has these questions as optional, and the specification needs them: ${optional.join(", ")}. When the list always has an item, make them required.`] : []),
    ].join(" ");
    return [{ itemId: one.name, name: one.name, what: "required", text }];
  });
}

// The condition that a sentence beside a table gives (spec-table-condition.ts), and that the build does not have. No row of the checklist has it, so no
// other check finds it. It is a fault when code can read the condition, when the build has a certain match for its question, and when one table
// certainly has the rows of the section. Else it is a line. hasFault is true for a table that has a fault of its condition already. unsure has the
// doubts of the section.
function lostTableConditions({ section, built, paired }: SectionPairs, { records, items, fieldOf, sections }: Context, hasFault: (name: string) => boolean, unsure: readonly Unsure[]): Judged[] {
  const tables = built.filter(isTable);
  if (tables.length === 0) return [];
  // The conditions of a table, or those of its columns when each of them has one.
  const conditionsOf = ({ name, field }: BuiltField) => {
    const own = records.filter(({ target }) => target === name);
    const ofColumns = ((field as Question).columns ?? []).map(({ formName }) => records.filter(({ target, state }) => state === "built" && target === `${name}_${formName ?? ""}`));
    return own.length > 0 || ofColumns.some((list) => list.length === 0) ? own : ofColumns.flat();
  };
  const withRows = tables.filter(({ name }) => paired.matches.some((match) => match.built.name === name || match.built.table?.formName === name));
  const [home, other] = withRows.length > 0 ? withRows : tables;
  // True when leftOutConditions gives the line for a question of the type table with such words. It gives none for a question that is like no
  // question of the build.
  const hasLeftOut = (item: ChecklistItem) => {
    const names = [...paired.matches.filter((match) => match.item === item).map((match) => match.built.name), ...unsure.filter((one) => one.item?.id === item.id).flatMap((one) => one.built.map(({ name }) => name))];
    const near = nearestOf(item, sections.flatMap((one) => one.built).filter(({ name }) => names.includes(name)));
    return near.length > 0 && !near.some(({ name, table }) => records.some(({ target }) => target === name || (table !== null && target === table.formName)));
  };
  return tableConditions(section, items).flatMap(({ text, shownBy }): Judged[] => {
    const open = tables.find((one) => conditionsOf(one).length === 0);
    const line = (table: BuiltField, words: string): Judged[] => (hasFault(table.name) ? [] : [{ faults: [], notChecked: [{ itemId: table.name, name: table.name, what: "condition", text: `${words} "${text}"` }] }]);
    const found = shownBy === null ? undefined : fieldOf.get(shownBy.itemId);
    // A question in a row can show another table only when it is in a MultiPage (controlsOf in spec-correct-input.ts).
    const controller = found === undefined || (found.table !== null && (isInTableControl(found.table) || tables.some(({ name }) => name === found.table?.formName))) ? undefined : found.name;
    if (shownBy === null || controller === undefined || withRows.length === 0 || other !== undefined) {
      const hasItem = section.items.some((item) => isTableItem(item) && item.from !== undefined && (item.condition !== null || item.doubt?.canHide === true) && hasLeftOut(item) && plainWords(text).includes(plainWords(item.from.sentence)));
      return hasItem || open === undefined || tables.some((one) => conditionsOf(one).length > 0) ? [] : line(open, "The build always shows this table. These words of the specification can give a condition for it:");
    }
    const answers = shownBy.answers.map(answerKey).sort();
    const isRight = (one: BuiltField) => {
      const own = conditionsOf(one);
      return own.length > 0 && own.every(({ state, question, test, and }) => state === "built" && question === controller && test === "is" && and === undefined) && `${[...new Set(own.flatMap((record) => record.answers.map(answerKey)))].sort()}` === `${answers}`;
    };
    if (tables.some(isRight) || hasFault(home!.name)) return [];
    const own = conditionsOf(home!);
    const reasons = own.flatMap((record) => (record.state === "not-built" ? [record.reason] : []));
    if (own.length > 0 && reasons.length === 0) return line(home!, "The build shows this table for another question or for other answers than these words of the specification:");
    const itemId = paired.matches.find((match) => match.built.name === home!.name)?.item.id ?? home!.name;
    return [{ faults: [{ itemId, name: home!.name, kind: "condition", why: own.length === 0 ? "none" : "not-built", asked: text, reasons, controller: shownBy.itemId }], notChecked: [] }];
  });
}

// The words of the specification for the question. A row of a table has only its text.
export const insurerWords = ({ text, from }: ChecklistItem): string[] => (from === undefined ? [text] : [from.quote, from.sentence]);

// Also for a pair that is not certain, because the phrase itself shows that the question comes from these words. A question has one such fault.
function insurerFaults(matches: readonly Match[]): Fault[] {
  const byName = new Map<string, Fault>();
  for (const { item, built } of matches) {
    const found = byName.has(built.name) || isTextOnly(built) ? null : insurerAsPerson(insurerWords(item), built.text);
    if (found !== null) byName.set(built.name, { itemId: item.id, name: built.name, kind: "wording", ...found });
  }
  return [...byName.values()];
}

const NOTHING = { matches: [], faults: [], leftOut: [], unsure: [], notChecked: [], notSaid: [] };

function compareSection(pairs: SectionPairs, context: Context): SectionComparison {
  const { section, state, paired } = pairs;
  const { sectionId } = section;
  if (state === undefined) return { sectionId, state: "not-in-plan", ...NOTHING };
  if (state.state === "failed" || state.state === "not-run") return { sectionId, state: "no-result", ...NOTHING };
  // A later sentence can take back the only question of a section. The build must not ask it then.
  const hasTakenBack = section.model?.state === "read" && section.model.refused.some(({ why }) => why === "taken-back");
  if (section.items.length === 0 && section.notRead.length > 0 && !hasTakenBack) return { sectionId, state: "not-read", ...NOTHING, faults: emptyListFaults(pairs, []), notChecked: [...emptyTableLines(pairs, context), ...lostTableConditions(pairs, context, () => false, []).flatMap(({ notChecked }) => notChecked)] };
  const place = new Map(section.items.map(({ id }, index) => [id, index]));
  const matches = [...paired.matches].sort((a, b) => place.get(a.item.id)! - place.get(b.item.id)!);
  const judged = matches.flatMap((match) => {
    const of = { itemId: match.item.id, name: match.built.name };
    return [compareText(of, match), compareType(of, match.item, match.built), compareRequired(of, match, context.records), compareCondition(of, match, pairs, context)];
  });
  // A pair with the same text in a table that code is not certain of is a doubt. But a condition that is missing there must not be silent.
  judged.push(
    ...paired.doubts.map((match) => ({ faults: compareCondition({ itemId: match.item.id, name: match.built.name }, match, pairs, context).faults.filter((fault) => fault.kind === "condition" && fault.why === "none"), notChecked: [] })),
  );
  judged.push(...pairs.several.map(compareBoxes));
  const lists = compareLists(pairs, context);
  judged.push(...lostTableConditions(pairs, context, (name) => judged.some(({ faults }) => faults.some((fault) => fault.kind === "condition" && fault.name === name)), lists.unsure));
  // It is about the build only, so it needs no certain match. A question with another fault of its condition has that one.
  const textOf = (name: string) => context.sections.flatMap(({ built }) => built).find((one) => one.name === name)?.text ?? name;
  const earlyOf = tooEarly(pairs, context).flatMap(({ name, early, late }): Judged[] => {
    if (judged.some(({ faults }) => faults.some((fault) => fault.kind === "condition" && fault.name === name))) return [];
    const item = [...paired.matches, ...paired.doubts, ...lists.possible].find(({ built }) => built.name === name)?.item;
    const of = { itemId: item?.id ?? name, name };
    // Words that code cannot read can ask for both conditions. A correction would then remove a right one, so the person decides.
    const isRead = item !== undefined && item.condition !== null && resolveCondition(item.condition, item, context.items) !== null;
    const words = item === undefined || isRead ? [] : [item.condition, item.doubt?.text, item.notes, item.from?.sentence].flatMap((one) => one ?? []);
    const both = words.find((one) => /\b(?:or|either)\b/i.test(one) || [early, late].every((question) => namesCover(one, textOf(question))));
    if (both !== undefined) return [{ faults: [], notChecked: [{ ...of, what: "condition", text: `The build has two conditions for it, and it shows when one of them is true. ${earlyWords(textOf(early), textOf(late))} The specification can ask for both: "${both}"` }] }];
    return [{ faults: [{ ...of, kind: "condition", why: "too-early", asked: item?.condition ?? null, reasons: [earlyWords(early, late)] }], notChecked: [] }];
  });
  const early = earlyOf.flatMap(({ faults }) => faults);
  // The words of the specification are in this fault, so the options have no other fault and no doubt.
  const empty = emptyListFaults(pairs, lists.unsure);
  const isOther = (name: string) => !empty.some((fault) => fault.name === name);
  // True when each question that can be the item has a built condition, or is in a table that has one.
  const isShownOnly = (itemId: string) => {
    const names = new Set([...lists.possible.filter(({ item }) => item.id === itemId).map(({ built }) => built.name), ...lists.unsure.filter(({ item }) => item?.id === itemId).flatMap(({ built }) => built.map(({ name }) => name))]);
    const hasOne = (target: string) => context.records.some((record) => record.target === target && record.state === "built");
    return [...names].every((name) => hasOne(name) || pairs.built.some((one) => one.name === name && one.table !== null && hasOne(one.table.formName ?? "")));
  };
  // "Details of the claims" can be near the item "Have there been claims?". When another candidate has the type of the item, that type says nothing about
  // this one. The line of the doubt has all the candidates.
  const hasOtherWithType = ({ item, built }: Match) => {
    const names = lists.unsure.filter((one) => one.why === "reworded" && one.item?.id === item.id).flatMap((one) => one.built.map(({ name }) => name));
    const accepts = (one: BuiltField) => typesOf(item, one)?.accepted.includes(parseControlType(one.field.controlType)!) === true;
    return !accepts(built) && context.sections.flatMap((one) => one.built).some((one) => one.name !== built.name && names.includes(one.name) && accepts(one));
  };
  const own = [...[...judged, ...earlyOf].flatMap(({ notChecked }) => notChecked), ...lists.possible.flatMap((match) => linesFor(match, pairs, context, false, isShownOnly(match.item.id)).filter(({ what }) => what !== "type" || !hasOtherWithType(match)))];
  // A line with the words of the specification for the columns of a table is enough.
  const lines = [...own, ...emptyTableLines(pairs, context), ...lists.notChecked.filter(({ name }) => !own.some((one) => one.name === name && one.what === "columns")), ...pairs.several.flatMap(({ item, boxes }) => boxes.slice(0, 1).flatMap((built) => linesFor({ item, built }, pairs, context, true)))];
  const keyOf = ({ name, what, text }: NotChecked) => JSON.stringify([name, what, text]);
  const seen = new Set<string>();
  return {
    sectionId,
    state: "compared",
    matches: [...matches.map((match) => ({ itemId: match.item.id, name: match.built.name, ...(staysOptional(match, context.records) ? { staysOptional: true as const } : {}) })), ...pairs.several.flatMap(({ item, boxes }) => boxes.map(({ name }) => ({ itemId: item.id, name })))],
    faults: [...lists.faults, ...judged.flatMap(({ faults }) => faults).filter((fault) => fault.kind !== "options" || isOther(fault.name)), ...early, ...empty, ...insurerFaults([...matches, ...lists.possible])],
    leftOut: lists.leftOut,
    unsure: lists.unsure,
    notChecked: lines.filter((one) => (one.what !== "options" || isOther(one.name)) && !seen.has(keyOf(one)) && seen.add(keyOf(one)) !== undefined),
    notSaid: notSaidOf(matches, pairs.several),
  };
}

// The compare of each section of the specification, in order.
export function compareBuild(checklist: Checklist, build: SpecBuild): SectionComparison[] {
  const context = contextOf(checklist, build);
  // Two sections can have a doubt about one question. It has one fault of its wording.
  const seen = new Set<string>();
  const once = (fault: Fault) => fault.kind !== "wording" || (!seen.has(fault.name) && seen.add(fault.name) !== undefined);
  return withTwoTimes(context.sections.map((pairs) => compareSection(pairs, context)).map((one) => ({ ...one, faults: one.faults.filter(once) })), context);
}

// Words that change what a question asks, so two texts are the same only when both have them.
const TURNS = /\b(?:not?|never|none|without|before|after|previous|minimum|maximum|first|last|start|end|from|to|other)\b/g;
const LEAD = /^(?:i|we|please|you|do|does|did|the|a|an|to|can|confirm|agree|declare|state|that|is|are|has|have|it|there)\b\s*/;
// The words of a question without its first words, such as "I confirm that" and "Is there".
function coreOf(text: string): string {
  let core = plainWords(text);
  while (LEAD.test(core)) core = core.replace(LEAD, "");
  return core;
}
function isSameQuestion(a: BuiltField, b: BuiltField): boolean {
  if (plainWords(a.text) === plainWords(b.text)) return true;
  if (`${coreOf(a.text).match(TURNS) ?? ""}` !== `${coreOf(b.text).match(TURNS) ?? ""}` || (coreOf(a.text) === "")) return false;
  if (coreOf(a.text) === coreOf(b.text)) return true;
  // Two long texts with nearly the same words. A short text can differ in the one word that matters.
  const [x, y] = [contentWords(coreOf(a.text)), contentWords(coreOf(b.text))];
  return Math.min(x.size, y.size) >= 5 && [...x].filter((word) => y.has(word)).length / Math.max(x.size, y.size) >= 0.8;
}

// The text can ask for one fact in two places. Each section has its own call, so both can build it, and each one can have a certain match. Code
// removes none of them, because it cannot say which place is right. The doubt is with the later section.
function withTwoTimes(comparisons: SectionComparison[], { sections }: Context): SectionComparison[] {
  const isAsked = (one: BuiltField) => !isTextOnly(one) && !isTable(one) && plainWords(one.text) !== "";
  const samePlace = (a: BuiltField, b: BuiltField) => (a.table?.formName ?? null) === (b.table?.formName ?? null);
  const isShown = (a: BuiltField, b: BuiltField) => comparisons.some(({ unsure }) => unsure.some(({ built }) => [a, b].every(({ name }) => built.some((one) => one.name === name))));
  const earlier: BuiltField[] = [];
  return comparisons.map((comparison, index) => {
    const own = sections[index]!.built.filter(isAsked);
    const found = own.flatMap((one): Unsure[] => {
      const first = earlier.find((other) => other.name !== one.name && samePlace(other, one) && isSameQuestion(other, one));
      return first === undefined || isShown(first, one) ? [] : [{ why: "two-times", item: null, built: [shown(first), shown(one)] }];
    });
    earlier.push(...own);
    return found.length === 0 ? comparison : { ...comparison, unsure: [...comparison.unsure, ...found] };
  });
}

// Each CheckBox that is one of more answers to a question. A question with one answer is one tick box, such as a
// declaration, and its person can have to tick it.
export function boxFieldsOf(checklist: Checklist, build: SpecBuild): Match[] {
  return contextOf(checklist, build).sections.flatMap(({ several }) => several.flatMap(({ item, boxes }) => (item.from === undefined && item.options!.length > 1 ? boxes.map((built) => ({ item, built })) : [])));
}

// The questions that code moved to a table that can certainly be empty, also those with no certain match. SchemeServe always checks the
// first row of such a table, so they must be optional (table-can-be-empty in KeptReason).
export const movedToEmptyTable = (checklist: Checklist, build: SpecBuild) => contextOf(checklist, build).movedToEmpty;

// A question that the specification can hide, and that the build always shows. words has the words of the specification.
export type LeftOutCondition = { sectionId: string; itemId: string; text: string; words: string };

// "Only available where the owner has staff" can hide a question too. It is no proof for a condition, so ChecklistItem.doubt does not say it.
const IS_OFFERED = /\b(?:available|offered)\b.*\b(?:if|when|where)\b/i;

// Each condition of the specification that the build does not have, also for a question with no certain match. The note of the model can say it in
// a long text or not at all, so the view gives each one its own line. A condition that a reply gave and that Assist cannot build has its own
// record (conditionRecords), so it is not here.
export function leftOutConditions(checklist: Checklist, build: SpecBuild): LeftOutCondition[] {
  return leftOutOf(contextOf(checklist, build)).map(({ item, words }) => ({ sectionId: item.sectionId, itemId: item.id, text: item.text, words }));
}

function leftOutOf(context: ReturnType<typeof contextOf>): { item: ChecklistItem; words: string; built: BuiltField[] }[] {
  const byName = new Map(context.sections.flatMap(({ built }) => built).map((one) => [one.name, one]));
  // True when a condition of the question, or of its table, names it.
  const hasRecord = ({ name, table }: BuiltField) => context.records.some(({ target }) => target === name || (table !== null && target === table.formName));
  return context.sections.flatMap((pairs) => {
    const { matches, unsure } = compareSection(pairs, context);
    return pairs.section.items.flatMap((item) => {
      const words = item.condition ?? (item.doubt !== undefined && (item.doubt.canHide || IS_OFFERED.test(item.doubt.text)) ? item.doubt.text : item.required === "conditional" ? (item.notes ?? "") : null);
      const names = [...matches.filter(({ itemId }) => itemId === item.id).map(({ name }) => name), ...unsure.filter((one) => one.item?.id === item.id).flatMap(({ built }) => built.map(({ name }) => name))];
      const candidates = names.flatMap((name) => byName.get(name) ?? []);
      // More than one question can be the item, such as two tables of claims. The ones that share the most words with it decide.
      const built = nearestOf(item, candidates);
      return words === null || built.length === 0 || built.some(hasRecord) ? [] : [{ item, words, built }];
    });
  });
}

// The certain matches of all sections, in the order of the specification.
export function matchesOf(checklist: Checklist, build: SpecBuild): Match[] {
  const { items, sections } = contextOf(checklist, build);
  const matches = new Map(sections.flatMap(({ paired }) => paired.matches).map((match) => [match.item.id, match]));
  return items.flatMap(({ id }) => matches.get(id) ?? []);
}

// For the questions that a decline, a referral, or a price reads (decision-questions.ts), by name.
// - optional: the specification says that the question is optional.
// - limited: the specification asks it of some clients only, and the build always shows it. The value has the words of the specification.
// - sections: the section that built each question. A question in the section of a cover can be about the cover.
// gone: the new name of each question that the person took out.
export function settingsOf(checklist: Checklist, build: SpecBuild, gone: ReadonlyMap<string, string> = new Map()): { optional: Set<string>; limited: Map<string, string>; sections: Map<string, string> } {
  const context = contextOf(checklist, build);
  const nameOf = (name: string) => gone.get(name) ?? name;
  // Words such as "If more than half of the dogs are puppies" only say the question again, so they name no clients. A clear condition always counts.
  const repeats = ({ condition, text }: ChecklistItem, words: string) => {
    const [own, given] = [contentWords(text), contentWords(words)];
    return condition === null && own.size > 0 && [...own].every((word) => given.has(word));
  };
  const leftOut = leftOutOf(context).flatMap(({ item, words, built }) => (repeats(item, words) ? [] : built.map(({ name }) => [nameOf(name), words] as const)));
  // A condition that a reply gave and that Assist cannot build. A condition of a table is for each of its columns.
  const works = new Set(context.records.filter(({ state }) => state === "built").map(({ target }) => target));
  const notBuilt = new Set(context.records.filter(({ state, target }) => state === "not-built" && !works.has(target)).map(({ target }) => target));
  const matches = matchesOf(checklist, build);
  const itemOf = new Map(matches.map(({ item, built }) => [built.name, item]));
  const lost = context.sections.flatMap(({ built }) => built).filter(({ name, table }) => notBuilt.has(name) || (table !== null && notBuilt.has(table.formName ?? "")));
  return {
    optional: new Set(matches.flatMap(({ item, built }) => (item.required === "optional" ? [nameOf(built.name)] : []))),
    limited: new Map([...lost.map(({ name }) => [nameOf(name), itemOf.get(name)?.condition ?? ""] as const), ...leftOut]),
    sections: new Map(context.sections.flatMap(({ section, built }) => built.flatMap(({ name }) => (gone.has(name) ? [] : [[name, section.sectionId] as const])))),
  };
}
