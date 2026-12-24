import { isMultiRow, parseControlType, type ControlType } from "../question-set/control-types";
import type { Question, QuestionSet, TableColumn } from "../question-set/types";
import { YES_NO_TYPES, answerType } from "./spec-answer-types";
import { conditionRecords, type SectionState, type SpecBuild } from "./spec-build";
import { hasConditionWords, type Checklist, type ChecklistItem, type ChecklistSection, type RequiredSetting } from "./spec-checklist";
import { resolveCondition } from "./spec-condition-text";
import type { ConditionRecord } from "./spec-conditions";
import { isPromptOption } from "./spec-rule-notes";
import { canBeSame, canComeFrom, optionKey, plainWords, withoutNote } from "./spec-texts";

// The compare of a build with the checklist of its specification (slice 11 Task 33). It finds the faults that a second call
// must correct, and it never guesses:
// - A question matches only by its whole text. Case, punctuation, and one note in brackets at the end have no effect. When
//   the match is not certain, unsure gives both texts, and it is not a fault and not right.
// - When code cannot judge a part of a question, notChecked gives the words of the specification.

type Of = { itemId: string; name: string };

export type Fault =
  | { kind: "missing"; itemId: string; text: string }
  // A table that the specification does not ask for gives one fault, with no fault for its columns.
  | { kind: "invented"; name: string; text: string }
  | (Of & { kind: "type"; asked: string; accepted: readonly ControlType[]; built: string })
  | (Of & { kind: "options"; missing: string[]; added: string[] })
  // expected is what the build must have. It differs from asked when a rule of Core wins (expectedRequired).
  | (Of & { kind: "required"; asked: RequiredSetting; expected: boolean; built: boolean })
  // - none: the question always shows. reasons is empty.
  // - not-built: the reply gave a condition that Assist cannot build. reasons says why.
  // - different: the condition has another question or other answers.
  // - not-asked: the specification asks the question in every case.
  | (Of & { kind: "condition"; why: "none" | "not-built" | "different" | "not-asked"; asked: string | null; reasons: string[] });

// - reworded: the texts have most of their words in common.
// - repeated: more than one question has the text, so code cannot choose.
// - other-section: another section built a question with the text of the item.
// - unread-text: the checklist has no such question, but the text that code did not read has its words. item is then null.
export type Unsure = { why: "reworded" | "repeated" | "other-section" | "unread-text"; item: { id: string; text: string } | null; built: { name: string; text: string }[] };

// text holds the words of the specification that code cannot judge, or the reason that a question stays optional (KEPT_TEXT).
export type NotChecked = Of & { what: "type" | "options" | "required" | "condition" | "columns"; text: string };

// - compared: the lists are complete.
// - not-read: code read no question of the section, so it cannot judge what the section built.
// - no-result: the section did not run, or it failed. It has its own state in the build.
// - not-in-plan: the plan does not use the section. The checklist can still hold questions of it.
export type SectionComparison = {
  sectionId: string;
  state: "compared" | "not-read" | "no-result" | "not-in-plan";
  matches: Of[];
  faults: Fault[];
  // The questions that the reply names in notBuilt, with the sentence that names each one.
  leftOut: { itemId: string; text: string; reason: string }[];
  unsure: Unsure[];
  notChecked: NotChecked[];
};

// A question, a table, or a column that a section built. name is the name that Core uses for it.
export type BuiltField = { name: string; text: string; field: Question | TableColumn; table: Question | null };
export type Match = { item: ChecklistItem; built: BuiltField };

const isTable = ({ field, table }: BuiltField) => table === null && isMultiRow(field.controlType);
const shown = ({ name, text }: BuiltField) => ({ name, text });

function builtFields(set: QuestionSet, state: SectionState): BuiltField[] {
  if (state.state !== "built") return [];
  const questions = new Map(set.questionPages.flatMap((page) => page.questions).map((question) => [question.formName, question]));
  return state.items.flatMap((item): BuiltField[] => {
    if (item.kind === "page" || item.kind === "option") return [];
    const question = questions.get(item.formName);
    if (question === undefined) return [];
    if (item.kind !== "column") return [{ name: item.formName, text: question.text ?? "", field: question, table: null }];
    const column = question.columns.find(({ formName }) => formName === item.column);
    return column === undefined ? [] : [{ name: `${item.formName}_${item.column}`, text: column.text ?? "", field: column, table: question }];
  });
}

const whole = plainWords;
const bare = (text: string) => plainWords(withoutNote(text));
// The ways to be certain, in order: the same text, a note that the build adds, and a note that the build leaves out.
const WAYS = [[whole, whole], [whole, bare], [bare, whole]] as const;

type Paired = { matches: Match[]; repeated: { item: ChecklistItem; built: BuiltField[] }[]; items: ChecklistItem[]; built: BuiltField[] };

// The certain pairs, and what is left. A text that more than one item or question has gives no pair.
function pairUp(allItems: readonly ChecklistItem[], allBuilt: readonly BuiltField[]): Paired {
  const result: Paired = { matches: [], repeated: [], items: [...allItems], built: [...allBuilt] };
  for (const [ofItem, ofBuilt] of WAYS) {
    for (const key of new Set(result.items.map(({ text }) => ofItem(text)))) {
      const items = result.items.filter(({ text }) => ofItem(text) === key);
      const built = result.built.filter(({ text }) => ofBuilt(text) === key);
      if (key === "" || built.length === 0) continue;
      if (items.length === 1 && built.length === 1) result.matches.push({ item: items[0]!, built: built[0]! });
      else result.repeated.push(...items.map((item) => ({ item, built })));
      result.items = result.items.filter((item) => !items.includes(item));
      result.built = result.built.filter((one) => !built.includes(one));
    }
  }
  return result;
}

// The certain pairs of a section. The columns of a table that the specification asks for by name are the parts of that one
// question, so each other question comes before them.
function pairSection(items: readonly ChecklistItem[], built: readonly BuiltField[]): Paired {
  const asked = new Set(pairUp(items, built.filter(isTable)).matches.map((match) => match.built.name));
  const isPart = ({ table }: BuiltField) => table !== null && asked.has(table.formName ?? "");
  const first = pairUp(items, built.filter((one) => !isPart(one)));
  const second = pairUp(first.items, built.filter(isPart));
  return { matches: [...first.matches, ...second.matches], repeated: [...first.repeated, ...second.repeated], items: second.items, built: [...first.built, ...second.built] };
}

// The sentence of the reason that names the item by its reference or its text, or null. A reference needs a letter and a
// digit, and a text of one word needs quotation marks, because other sentences can hold a number or a single word.
function reasonFor({ ref, text }: ChecklistItem, reason: string | null): string | null {
  if (reason === null) return null;
  const words = plainWords(text);
  const inWords = (source: string, part: string) => ` ${plainWords(source)} `.includes(` ${part} `);
  const isNamed = (source: string) =>
    (ref !== null && /\p{L}/u.test(ref) && /\p{N}/u.test(ref) && inWords(source, plainWords(ref))) ||
    (words.includes(" ") ? inWords(source, words) : words !== "" && [...source.matchAll(/["“']([^"“”']+)["”']/g)].some(([, quoted]) => plainWords(quoted!) === words));
  return reason.split(/(?<=[.!?])\s+|\n/).find(isNamed) ?? (isNamed(reason) ? reason : null);
}

type SectionPairs = { section: ChecklistSection; state: SectionState | undefined; paired: Paired };

type Context = {
  build: SpecBuild;
  sections: SectionPairs[];
  records: ConditionRecord[];
  items: ChecklistItem[];
  // The question of each item with a certain match, in all sections.
  fieldOf: ReadonlyMap<string, BuiltField>;
};

function contextOf(checklist: Checklist, build: SpecBuild): Context {
  const states = new Map(build.pages.flatMap((page) => page.sections).map((state) => [state.sectionId, state]));
  const sections = checklist.sections.map((section) => {
    const state = states.get(section.sectionId);
    return { section, state, paired: pairSection(section.items, state === undefined ? [] : builtFields(build.set, state)) };
  });
  return {
    build,
    sections,
    records: conditionRecords(build),
    items: checklist.sections.flatMap(({ items }) => items),
    fieldOf: new Map(sections.flatMap(({ paired }) => paired.matches).map(({ item, built }) => [item.id, built])),
  };
}

// The faults of the questions that are in one of the two lists only.
function compareLists({ section, state, paired }: SectionPairs, { sections }: Context): Pick<SectionComparison, "faults" | "leftOut" | "unsure"> {
  const result: Pick<SectionComparison, "faults" | "leftOut" | "unsure"> = { faults: [], leftOut: [], unsure: [] };
  const all = [...paired.matches.map(({ built }) => built), ...paired.repeated.flatMap(({ built }) => built)];
  const partOf = (names: ReadonlySet<string | null>) => ({ table }: BuiltField) => table !== null && names.has(table.formName);
  // A table that holds a question of the checklist is the place of that question. The specification does not name it.
  const isPlace = (left: readonly BuiltField[]) => (one: BuiltField) => isTable(one) && all.concat(left).some(partOf(new Set([one.name])));
  const askedTables = new Set(all.filter(isTable).map(({ name }) => name));
  const candidates = paired.built.filter((one) => !isPlace([])(one));
  for (const { item, built } of paired.repeated) result.unsure.push({ why: "repeated", item: { id: item.id, text: item.text }, built: built.map(shown) });

  const reason = state?.state === "built" ? state.notBuilt : state?.state === "not-built" ? state.reason : null;
  const others = sections.filter((other) => other.section !== section).flatMap(({ paired: other }) => other.built);
  const used: BuiltField[] = [];
  for (const item of paired.items) {
    const place = { id: item.id, text: item.text };
    const similar = candidates.filter((one) => canBeSame(item.text, one.text));
    const elsewhere = pairUp([item], others);
    const found = [...elsewhere.matches.map(({ built }) => built), ...elsewhere.repeated.flatMap(({ built }) => built)];
    const given = reasonFor(item, reason);
    if (found.length > 0) result.unsure.push({ why: "other-section", item: place, built: found.map(shown) });
    else if (similar.length > 0) {
      used.push(...similar);
      result.unsure.push({ why: "reworded", item: place, built: similar.map(shown) });
    } else if (given !== null) result.leftOut.push({ itemId: item.id, text: item.text, reason: given });
    else result.faults.push({ kind: "missing", itemId: item.id, text: item.text });
  }

  const unread = section.notRead.map(({ text }) => text).join("\n");
  const left = candidates.filter((one) => !used.includes(one) && !isPlace(used)(one));
  const wholeTables = new Set([...askedTables, ...used.filter(isTable).map(({ name }) => name), ...left.filter(isTable).map(({ name }) => name)]);
  const missingElsewhere = sections.filter((other) => other.section !== section).flatMap(({ paired: other }) => other.items);
  for (const one of left) {
    if (partOf(wholeTables)(one) || pairUp(missingElsewhere, [one]).built.length === 0) continue;
    if (canComeFrom(one.text, unread)) result.unsure.push({ why: "unread-text", item: null, built: [shown(one)] });
    else result.faults.push({ kind: "invented", ...shown(one) });
  }
  return result;
}

type Judged = { faults: Fault[]; notChecked: NotChecked[] };

const answersOf = ({ field }: BuiltField) => {
  const type = parseControlType(field.controlType);
  if (type === "YesNo" || type === "YesNoDropDown") return ["Yes", "No"];
  if (type !== "Radio" && type !== "DropDown") return null;
  return (field.options ?? []).flatMap(({ value }, index) => (value === null || isPromptOption(value, index) ? [] : [value]));
};

function compareOptions(of: Of, item: ChecklistItem, asked: readonly string[], built: BuiltField): Judged {
  const answers = answersOf(built);
  if (answers === null) return { faults: [], notChecked: [{ ...of, what: "options", text: item.notes ?? asked.join(", ") }] };
  const lacks = (list: readonly string[], option: string) => !list.some((other) => optionKey(other) === optionKey(option));
  const missing = asked.filter((option) => lacks(answers, option));
  const added = answers.filter((option) => lacks(asked, option));
  // "Monitored" and "Monitored alarm" can be one answer, so they are not a fault.
  const words = (option: string) => optionKey(option).split(" ");
  const isPart = (a: string, b: string) => words(a).every((word) => words(b).includes(word));
  const pairs = missing.flatMap((one) => added.filter((other) => isPart(one, other) || isPart(other, one)).map((other) => [one, other] as const));
  const surely = (option: string) => !pairs.some((pair) => pair.includes(option));
  const [lost, extra] = [missing.filter(surely), added.filter(surely)];
  return {
    faults: lost.length + extra.length === 0 ? [] : [{ ...of, kind: "options", missing: lost, added: extra }],
    notChecked: pairs.length === 0 ? [] : [{ ...of, what: "options", text: pairs.map(([one, other]) => `"${one}" and "${other}"`).join(", ") }],
  };
}

function compareType(of: Of, item: ChecklistItem, built: BuiltField): Judged {
  const type = item.type === null ? null : answerType(item.type);
  const controlType = parseControlType(built.field.controlType);
  const notChecked: NotChecked[] = [];
  if (type !== null && type.accepted === null) notChecked.push({ ...of, what: "type", text: item.type! });
  if (type?.accepted) {
    const isYesNo = type.kind === "choice" && item.options?.length === 2 && ["yes", "no"].every((answer) => item.options!.some((option) => optionKey(option) === answer));
    // A table cannot hold a table, so a table in a row becomes one TextArea column (rule 10 in build-page.ts).
    const accepted = [...type.accepted, ...(isYesNo ? YES_NO_TYPES : []), ...(type.kind === "table" && built.table !== null ? (["TextArea"] as const) : [])];
    if (controlType === null || !accepted.includes(controlType)) return { faults: [{ ...of, kind: "type", asked: item.type!, accepted, built: built.field.controlType ?? "" }], notChecked };
  }
  if (type?.kind === "table") return { faults: [], notChecked: item.notes === null || item.notes === item.condition ? notChecked : [...notChecked, { ...of, what: "columns", text: item.notes }] };
  const asked = item.options ?? (type?.kind === "yes-no" ? ["Yes", "No"] : null);
  if (asked === null) return { faults: [], notChecked: type?.kind === "choice" ? [...notChecked, { ...of, what: "options", text: item.notes ?? "" }] : notChecked };
  const options = compareOptions(of, item, asked, built);
  return { faults: options.faults, notChecked: [...notChecked, ...options.notChecked] };
}

// The conditions of the question. A column with none hides with its table, so it then has those of the table.
function conditionsFor({ name, table }: BuiltField, records: readonly ConditionRecord[]): ConditionRecord[] {
  const own = records.filter(({ target }) => target === name);
  return own.length > 0 || table === null ? own : records.filter(({ target }) => target === table.formName);
}

const isConditional = ({ required, condition }: ChecklistItem) => required === "conditional" || condition !== null;

// - table-column: Core checks a required column of a TableControl one time when the table has no row, and it then refuses
//   the quote. Core gives a first row to a MultiPage only (../SchemeServe.Core at 8274e3ec7,
//   SchemeServe.QuoteApi/BLL/InternalValidationServiceDataProcessor.cs:52-68, :84-93, and DAL/ValidationData.cs:152-155,
//   :738-771). A column that depends only on columns of its table is not checked then, because with no answer its condition
//   is not true (InternalValidationServiceDataProcessor.cs:421).
// - no-condition: the condition is not built, so the question always shows. Core checks each question that shows
//   (InternalValidationServiceDataProcessor.cs:419-424), and the quote would need an answer that does not apply.
export type KeptReason = "table-column" | "no-condition";

export const KEPT_TEXT: Readonly<Record<KeptReason, string>> = {
  "table-column": "The column stays optional, because SchemeServe refuses the quote when the table has no row.",
  "no-condition": "The question stays optional, because its condition is not built and it always shows.",
};

// The required setting that the build must have. It follows the specification, with the two exceptions of Core. The result
// is null when the specification does not give the setting in words that code knows. withConditions in spec-conditions.ts
// applies the same exceptions to a question with a condition.
export function expectedRequired({ item, built }: Match, records: readonly ConditionRecord[]): { value: boolean; kept: KeptReason | null } | null {
  if (item.required === null) return null;
  if (item.required === "optional") return { value: false, kept: null };
  const conditions = conditionsFor(built, records);
  if (conditions.some(({ state }) => state === "not-built") || (conditions.length === 0 && isConditional(item))) return { value: false, kept: "no-condition" };
  const { table, name } = built;
  if (table === null || parseControlType(table.controlType) !== "TableControl") return { value: true, kept: null };
  const columns = table.columns.map(({ formName }) => `${table.formName ?? ""}_${formName ?? ""}`);
  const isInRow = conditions.length > 0 && conditions.every(({ target, question }) => target === name && columns.includes(question));
  return isInRow ? { value: true, kept: null } : { value: false, kept: "table-column" };
}

function compareRequired(of: Of, match: Match, records: readonly ConditionRecord[]): Judged {
  const { item, built } = match;
  const expected = expectedRequired(match, records);
  const words = item.required === null ? item.other.find(({ heading }) => /required|mandatory|compulsory|^m\/o/i.test(heading) && !/answer/i.test(heading))?.text : undefined;
  if (expected === null || item.required === null) return { faults: [], notChecked: words === undefined ? [] : [{ ...of, what: "required", text: words }] };
  return {
    faults: expected.value === built.field.required ? [] : [{ ...of, kind: "required", asked: item.required, expected: expected.value, built: built.field.required }],
    notChecked: expected.kept === null || item.required === "conditional" ? [] : [{ ...of, what: "required", text: KEPT_TEXT[expected.kept] }],
  };
}

function compareCondition(of: Of, { item, built }: Match, { section }: SectionPairs, { records, items, fieldOf }: Context): Judged {
  const conditions = conditionsFor(built, records);
  const reasons = conditions.flatMap((record) => (record.state === "not-built" ? [record.reason] : []));
  const fault = (why: Extract<Fault, { kind: "condition" }>["why"]): Judged => ({ faults: [{ ...of, kind: "condition", why, asked: item.condition, reasons }], notChecked: [] });
  const notChecked = (text: string): Judged => ({ faults: [], notChecked: [{ ...of, what: "condition", text }] });
  const nothing: Judged = { faults: [], notChecked: [] };
  if (!isConditional(item)) {
    if (conditions.length === 0 || reasons.length > 0) return nothing;
    // The text around the table can give a condition for all its questions, and so can the notes.
    const around = [item.notes ?? "", item.text, ...section.notRead.map(({ text }) => text)].find(hasConditionWords);
    return item.required === null || conditions.some(({ target }) => target !== built.name) || around !== undefined ? notChecked(around ?? "") : { faults: [{ ...of, kind: "condition", why: "not-asked", asked: null, reasons }], notChecked: [] };
  }
  if (conditions.length === 0) return fault("none");
  if (reasons.length > 0) return fault("not-built");
  const asked = item.condition === null ? null : resolveCondition(item.condition, item, items);
  const controller = asked === null ? undefined : fieldOf.get(asked.itemId);
  if (asked === null || controller === undefined) return notChecked(item.condition ?? item.notes ?? "");
  // The condition on a tick box has the answer "ticked" (spec-conditions.ts).
  const keyOf = (answer: string) => (answer === "ticked" ? "yes" : optionKey(answer));
  const answers = new Set(conditions.flatMap((record) => record.answers.map(keyOf)));
  const isSame = conditions.every(({ question, test }) => question === controller.name && test === "is") && answers.size === new Set(asked.answers.map(keyOf)).size && asked.answers.every((answer) => answers.has(keyOf(answer)));
  return isSame ? nothing : fault("different");
}

const NOTHING = { matches: [], faults: [], leftOut: [], unsure: [], notChecked: [] };

function compareSection(pairs: SectionPairs, context: Context): SectionComparison {
  const { section, state, paired } = pairs;
  const { sectionId } = section;
  if (state === undefined) return { sectionId, state: "not-in-plan", ...NOTHING };
  if (state.state === "failed" || state.state === "not-run") return { sectionId, state: "no-result", ...NOTHING };
  if (section.items.length === 0 && section.notRead.length > 0) return { sectionId, state: "not-read", ...NOTHING };
  const place = new Map(section.items.map(({ id }, index) => [id, index]));
  const matches = [...paired.matches].sort((a, b) => place.get(a.item.id)! - place.get(b.item.id)!);
  const judged = matches.flatMap((match) => {
    const of = { itemId: match.item.id, name: match.built.name };
    return [compareType(of, match.item, match.built), compareRequired(of, match, context.records), compareCondition(of, match, pairs, context)];
  });
  const lists = compareLists(pairs, context);
  return {
    sectionId,
    state: "compared",
    matches: matches.map(({ item, built }) => ({ itemId: item.id, name: built.name })),
    faults: [...lists.faults, ...judged.flatMap(({ faults }) => faults)],
    leftOut: lists.leftOut,
    unsure: lists.unsure,
    notChecked: judged.flatMap(({ notChecked }) => notChecked),
  };
}

// The compare of each section of the specification, in order.
export function compareBuild(checklist: Checklist, build: SpecBuild): SectionComparison[] {
  const context = contextOf(checklist, build);
  return context.sections.map((pairs) => compareSection(pairs, context));
}

// The certain matches of all sections, in the order of the specification.
export function matchesOf(checklist: Checklist, build: SpecBuild): Match[] {
  const { items, fieldOf } = contextOf(checklist, build);
  return items.flatMap((item) => (fieldOf.has(item.id) ? [{ item, built: fieldOf.get(item.id)! }] : []));
}
