import { newColumn, newPage, newQuestion, newTable } from "../change/apply";
import type { ControlType } from "../question-set/control-types";
import type { Question, QuestionSet, TableColumn } from "../question-set/types";
import { nestedRepeats, placeUnits, type PartRun, type PlacedUnits, type Placement } from "./acturis-parts";
import { isLongList, resolveChoices, singleQuestionTypes, type BuildChoices, type ChoiceOption, type ChoiceProblem, type ColumnRef, type ResolvedChoice } from "./choices";
import type { UnitRecord } from "./coverage";
import { ANSWER_REASONS, buildLookups, longLists, lookupFault, type AnswerRecord, type BuiltLookup, type LongList, type LongListUnit } from "./lookups";
import { acceptSystemIds, answerWords, assignNames, instanceName, multiPageWords, mustGet, questionWords, takenNames, type NameRequest } from "./names";
import { oncePer } from "./once-per-source";
import { resolvePageSplit, sectionId } from "./page-split";
import { chosenKey, columnTexts, keyOptions, limitOf, linkTextOf, nameOf, repeatedParts, resolveRepeats, suggestedKey, type KeyCandidate, type RepeatedPart } from "./repeats";
import { triggerRecords, type TriggerRecord } from "./triggers";
import type { AnswerType, QuestionUnit } from "./units";

// The build of a question set from the source units of an Acturis workbook (slice 11 Tasks 10 to 12). Plan:
// docs/specs/doing/slice-11-build-from-specification-plan.md. docs/acturis-conventions.md gives the rules, and
// choices.ts applies the choices of the person.
//
// A repeated part becomes a MultiPage on a page of its own (repeats.ts). A long list becomes a lookup
// (lookups.ts). A FOLLOWS trigger is never built (triggers.ts). fixed-pages.ts adds the pages of the reference set.
//
// Each record and each link has the key of the unit id. The workbooks repeat whole blocks with the same part and
// question text, so the build never finds a unit by its text.

export const CLIENT_DETAILS = "Client Details";

export const BUILD_REASONS = {
  noQuestion: "the row has no question",
  repeatUnknown: "No row gives the repeat limit of a part above the question, so the question can be in a repeated part.",
  nestedRepeatUnknown: "No row gives the repeat limit of a nested part above the question, so the number of its columns is unknown.",
  repeatTooDeep: "The question is in a repeated part inside a nested repeat. The build cannot number its columns.",
} as const;

export type BuildInput = {
  units: readonly QuestionUnit[];
  // The built set gets the ids and the risk groups of this set. It gets none of its pages or page triggers. No built
  // question has a form name of this set, and no built page has a page id of it. A page title can be the same. Give it
  // only the pages that the build must keep names for.
  base: QuestionSet;
  choices: BuildChoices;
};

// A question or a column of the built set, and the source units that it came from. A MultiPage has no item, because it
// comes from a part. BuiltPart records it.
export type BuiltItem = {
  pageId: string;
  // The form name of the question, or of the column inside its MultiPage.
  formName: string;
  unitIds: string[];
  // The answer of a CheckBox of a Multiple Answers question.
  answer?: string;
  // For a column: the form name of its MultiPage.
  multiPage?: string;
  // For a column of a nested repeat: the instance, from 1.
  instance?: number;
};

// A section of the workbook and its page. The page is in the set only when the section has a built question. The page
// id does not change when the page is not in the set. A repeated part below the section has a page of its own, which
// BuiltPart records. Its units are also units of the section.
export type BuiltSection = {
  // The page of the questions of the section. Another section can have the same page (page-split.ts).
  pageId: string;
  title: string;
  path: string[];
  unitIds: string[];
  // True when the set has a question of the section, or its MultiPage when the section is a repeated part.
  built: boolean;
  // The key of the section in BuildChoices.pages.
  firstUnitId: string;
  // The title of its own page, also when it uses the page of another section.
  name: string;
  // The firstUnitId of the section whose page it uses. Null when it has its own page.
  onPageOf: string | null;
  // False for a section with no question outside a MultiPage. It cannot share a page.
  canShare: boolean;
};

// A value that the source does not give. Assist suggests it, and the person can change it in the choices view (Task 25).
// A value from a source wins over a suggestion, but an Acturis workbook gives none of these values. from tells who gave
// value. suggestion is always the value of Assist.
export type Setting<T> = { value: T; from: "suggestion" | "person"; suggestion: T };

export type KeyQuestion = ColumnRef & { formName: string; text: string };

// A repeated part of the workbook and its MultiPage. The MultiPage and its page are in the set only when it has a
// column. firstUnitId is the key of the part in BuildChoices.repeats.
export type BuiltPart = {
  firstUnitId: string;
  path: string[];
  pageId: string;
  title: string;
  // The form name of the MultiPage, and the text of the link that adds a row.
  systemId: Setting<string>;
  linkText: Setting<string>;
  // The column that identifies a row. Null when the part has no column.
  keyQuestion: Setting<KeyQuestion> | null;
  // The columns that the person can choose as the key question. The suggestion can be outside this list.
  keyOptions: KeyQuestion[];
  built: boolean;
  // True when another repeated part has the same firstUnitId. A choice then cannot name this part, and the limits of the
  // workbook apply.
  ambiguous: boolean;
  // The repeat limit of the workbook, and the row limit of the MultiPage.
  limit: number;
  rowLimit: number;
  // The number of built columns.
  columns: number;
  unitIds: string[];
  // The repeated parts inside it: the repeat limit of the workbook, and the number of instances in the build.
  nested: { firstUnitId: string; path: string[]; ambiguous: boolean; limit: number; instances: number }[];
};

// The size of the built set. A MultiPage is one question. bytes is the size of the JSON of the set in UTF-8.
export type SetSize = { pages: number; questions: number; columns: number; bytes: number };

export type ActurisBuild = {
  set: QuestionSet;
  // One record for each unit, in the order of the units. coverageOf() takes it.
  records: UnitRecord[];
  // The questions and the columns of the set, in the order of the units, then of the instances.
  items: BuiltItem[];
  // In the order of the pages.
  sections: BuiltSection[];
  // The repeated parts, in the order of the pages.
  parts: BuiltPart[];
  // The lookups that the questions and the columns of the set use. The set names each one by its source id.
  lookups: BuiltLookup[];
  // One record for each answer row of a question with a long list, also when the question uses no lookup. coverageOf()
  // takes them, apart from records.
  answers: AnswerRecord[];
  size: SetSize;
  // One record for each different trigger of a unit.
  triggers: TriggerRecord[];
  // The choice that applies to each unit, by unit id.
  resolved: ReadonlyMap<string, ResolvedChoice>;
  // The choices that the build could not use. The set is complete without them, so show each one to the person.
  problems: ChoiceProblem[];
};

// The type of a question that is in no choice group: type-text, type-dynamic, type-address, type-year, and type-date.
// Each other question becomes a Text, which holds whatever Acturis sends: a Yes/No row (yes-no-text), and a question
// with no type.
const FIXED_TYPES: Readonly<Partial<Record<AnswerType, ControlType>>> = {
  Text: "Text",
  "Dynamic - Drop Down": "Text",
  "Dynamic - Multi Ans": "Text",
  Address: "Address",
  Year: "Text",
  Date: "DatePicker",
};

function fixedOption(unit: QuestionUnit): ChoiceOption {
  const controlType = (unit.answerType === null ? undefined : FIXED_TYPES[unit.answerType]) ?? "Text";
  return { id: "fixed", label: controlType, controlType };
}

// The names and the ids of the lists do not depend on a choice.
const listsOf = oncePer((units: readonly QuestionUnit[]) => longLists(units.filter(isLongList)));

export function buildFromUnits({ units, base, choices }: BuildInput): ActurisBuild {
  const placed = placeUnits(units);
  const resolved = resolveChoices(units, choices);
  const repeated = repeatedParts(units, placed);
  const { counts, ambiguous, problems } = resolveRepeats(repeated, choices);
  const { names, suggestedIds, systemIds, problems: idProblems } = buildNames(units, placed.byUnit, repeated, base, choices);
  const pages = planPages(units, placed, repeated, base);
  const sectionNames = pages.sections.map((page) => page.title);
  const split = resolvePageSplit(placed.sections, pages.canShare, sectionNames, choices);
  const sectionPages = split.pageOf.map((index) => pages.sections[index]);
  const partProblems = [...idProblems, ...unknownMultiPages(repeated, choices)];

  const questions: Question[][] = placed.sections.map(() => []);
  const tables = new Map(repeated.map((part) => [part.run, { ...mustGet(pages.parts, part.run), formName: systemIds.get(part.run) ?? mustGet(suggestedIds, part.run), textOf: columnTexts(part), blocks: [] as ColumnBlock[], candidates: [] as KeyCandidate[] }]));
  const records: UnitRecord[] = [];
  const items: BuiltItem[] = [];
  const lists = listsOf(units);
  const longListUnits: LongListUnit[] = [];
  const noLookup = new Set(resolved.problems.filter((problem) => problem.kind === "lookup-not-possible").map((problem) => problem.unitId));
  for (const unit of units) {
    const place = placed.byUnit.get(unit.id);
    const choice = resolved.byUnit.get(unit.id);
    // placeUnits and resolveChoices give a value for each unit. Without one, coverageOf gives the unit the state failed.
    if (place === undefined || choice === undefined) continue;
    const open = openRecord(unit, place, choice);
    const list = choice.kind === "option" && choice.option.controlType === "FileLookup" ? mustGet(lists, unit.id) : undefined;
    if (isLongList(unit)) longListUnits.push({ unit, off: list !== undefined && open === null ? null : offLookup(unit, open, noLookup.has(unit.id)) });
    if (open !== null) {
      records.push(open);
      continue;
    }
    if (place.repeated === null) {
      const { pageId } = sectionPages[place.section];
      for (const { key, text, answer, ...control } of unitControls(unit, choice, list)) {
        const formName = mustGet(names, key);
        questions[place.section].push(newQuestion({ formName, text, ...fieldsOf(control) }));
        items.push({ pageId, formName, unitIds: [unit.id], ...(answer === undefined ? {} : { answer }) });
      }
    } else {
      const table = mustGet(tables, place.repeated);
      const nested = nestedRepeats(place)[0] ?? null;
      const block = blockOf(table.blocks, nested);
      const instances = nested === null ? 1 : mustGet(counts, nested);
      for (let instance = 1; instance <= instances; instance += 1) {
        for (const { key, text, answer, ...control } of unitControls(unit, choice, list)) {
          const base = mustGet(names, key);
          const formName = nested === null ? base : instanceName(base, instance);
          const column = newColumn({ formName, text: table.textOf(unit, text, nested, instance), ...fieldsOf(control) });
          (block.byInstance[instance - 1] ??= []).push(column);
          table.candidates.push({ unit, column, ...(answer === undefined ? {} : { answer }), ...(nested === null ? {} : { instance }) });
          items.push({
            pageId: table.pageId,
            formName,
            unitIds: [unit.id],
            ...(answer === undefined ? {} : { answer }),
            multiPage: table.formName,
            ...(nested === null ? {} : { instance }),
          });
        }
      }
    }
    records.push({ unitId: unit.id, state: "built" });
  }

  // The questions of a shared page are in the order of the source.
  const pageQuestions = new Map<string, Question[]>();
  sectionPages.forEach(({ pageId }, index) => pageQuestions.set(pageId, [...(pageQuestions.get(pageId) ?? []), ...questions[index]]));
  const parts = repeated.map(({ run, units: own, nested }): BuiltPart => {
    const { pageId, title, formName, blocks, candidates } = mustGet(tables, run);
    const columns = blocks.flatMap((block) => block.byInstance.flat());
    const rowLimit = mustGet(counts, run);
    const { linkText, keyQuestion, problems: found } = multiPageSettings(run, candidates, title, choices);
    partProblems.push(...found);
    if (columns.length > 0) pageQuestions.set(pageId, [newTable({ formName, controlType: "MultiPage", text: title, required: false, linkText: linkText.value, rowLimit, columns })]);
    return {
      firstUnitId: run.firstUnitId,
      path: run.path,
      pageId,
      title,
      systemId: { value: formName, from: systemIds.has(run) ? "person" : "suggestion", suggestion: mustGet(suggestedIds, run) },
      linkText,
      keyQuestion,
      keyOptions: keyOptions(candidates).map(keyQuestionOf),
      built: columns.length > 0,
      ambiguous: ambiguous.has(run),
      limit: limitOf(run),
      rowLimit,
      columns: columns.length,
      unitIds: own.map((unit) => unit.id),
      nested: nested.map((item) => ({ firstUnitId: item.firstUnitId, path: item.path, ambiguous: ambiguous.has(item), limit: limitOf(item), instances: mustGet(counts, item) })),
    };
  });
  const isBuilt = (pageId: string) => (pageQuestions.get(pageId) ?? []).length > 0;

  const set: QuestionSet = {
    ...structuredClone({ ...base, questionPages: [], pageTriggers: [] }),
    questionPages: pages.inOrder.flatMap(({ pageId, title }) =>
      isBuilt(pageId) ? [{ ...newPage({ questionPageId: pageId, pageTitle: title, stubTitle: title }), questions: pageQuestions.get(pageId) ?? [] }] : [],
    ),
  };
  return {
    set,
    records,
    items,
    sections: placed.sections.map((section, index): BuiltSection => ({
      ...sectionPages[index],
      path: section.path,
      unitIds: section.unitIds,
      built: questions[index].length > 0 || (!pages.canShare[index] && isBuilt(pages.sections[index].pageId)),
      firstUnitId: sectionId(section),
      name: sectionNames[index],
      onPageOf: split.pageOf[index] === index ? null : sectionId(placed.sections[split.pageOf[index]]),
      canShare: pages.canShare[index],
    })),
    parts,
    ...buildLookups(longListUnits, lists),
    size: sizeOf(set),
    triggers: triggerRecords(units),
    resolved: resolved.byUnit,
    problems: [...resolved.problems, ...problems, ...partProblems, ...split.problems],
  };
}

function keyQuestionOf({ unit, column, answer, instance }: KeyCandidate): KeyQuestion {
  return { unitId: unit.id, formName: column.formName, text: column.text, ...(answer === undefined ? {} : { answer }), ...(instance === undefined ? {} : { instance }) };
}

// The link text and the key question of a MultiPage, and the choices for them that the build cannot use. It marks one
// column as the key. A MultiPage with no column has no key question, so a choice for it waits and is no problem.
function multiPageSettings(run: PartRun, candidates: readonly KeyCandidate[], title: string, { multiPages = {} }: BuildChoices) {
  const own = Object.hasOwn(multiPages, run.firstUnitId) ? multiPages[run.firstUnitId] : {};
  const problems: ChoiceProblem[] = [];
  const suggestion = linkTextOf(run);
  let linkText: Setting<string> = { value: suggestion, from: "suggestion", suggestion };
  const text = own.linkText?.trim();
  if (text === "") problems.push({ kind: "link-text-not-allowed", blocks: true, partId: run.firstUnitId, message: `The link text of the MultiPage "${title}" is empty. SchemeServe needs one. The build uses the suggestion "${suggestion}".` });
  else if (text !== undefined) linkText = { value: text, from: "person", suggestion };

  const suggested = suggestedKey(candidates);
  if (suggested === undefined) return { linkText, keyQuestion: null, problems };
  const chosen = own.keyQuestion === undefined ? undefined : chosenKey(candidates, own.keyQuestion);
  if (chosen !== undefined && "fault" in chosen) {
    const why = chosen.fault === "key-not-found" ? "The MultiPage does not have that column now" : "That column is off, or it occurs more than one time in a row";
    problems.push({ kind: chosen.fault, blocks: true, partId: run.firstUnitId, message: `The build cannot use the key question that you chose for the MultiPage "${title}". ${why}. The build uses the suggestion "${suggested.column.text}".` });
  }
  const given = chosen !== undefined && "key" in chosen ? chosen.key : undefined;
  const key = given ?? suggested;
  key.column.key = true;
  const keyQuestion: Setting<KeyQuestion> = { value: keyQuestionOf(key), from: given === undefined ? "suggestion" : "person", suggestion: keyQuestionOf(suggested) };
  return { linkText, keyQuestion, problems };
}

function unknownMultiPages(repeated: readonly RepeatedPart[], { multiPages = {} }: BuildChoices): ChoiceProblem[] {
  const known = new Set(repeated.map((part) => part.run.firstUnitId));
  return Object.keys(multiPages).flatMap((partId) => (known.has(partId) ? [] : [{ kind: "unknown-part" as const, blocks: true, partId, message: `A choice names the MultiPage ${partId}, which is not in the source.` }]));
}

export function sizeOf(set: QuestionSet): SetSize {
  const questions = set.questionPages.flatMap((page) => page.questions);
  return {
    pages: set.questionPages.length,
    questions: questions.length,
    columns: questions.reduce((sum, question) => sum + question.columns.length, 0),
    bytes: new TextEncoder().encode(JSON.stringify(set)).byteLength,
  };
}

// The columns of adjacent questions of one nested repeat, for each instance. So the columns of instance 1 come before the
// columns of instance 2. The questions outside a nested repeat are in a block with one instance.
type ColumnBlock = { nested: PartRun | null; byInstance: TableColumn[][] };

function blockOf(blocks: ColumnBlock[], nested: PartRun | null): ColumnBlock {
  const last = blocks[blocks.length - 1];
  if (last !== undefined && last.nested === nested) return last;
  const block: ColumnBlock = { nested, byInstance: [] };
  blocks.push(block);
  return block;
}

// The record of a unit that the build does not build, or null.
function openRecord(unit: QuestionUnit, place: Placement, choice: ResolvedChoice): UnitRecord | null {
  if (choice.kind === "leave-out") return { unitId: unit.id, state: "not-built", reason: choice.reason };
  return neverBuilt(unit, place);
}

// The state of the answer rows of a long list that the build puts on no lookup. open is the record of a unit that is not
// built, or null. When the person chose Text, that is the reason, also for a list that a lookup cannot hold.
function offLookup(unit: QuestionUnit, open: UnitRecord | null, noLookup: boolean): NonNullable<LongListUnit["off"]> {
  if (open?.state === "failed") return { state: "failed", reason: ANSWER_REASONS.questionFailed };
  if (open !== null) return { state: "not-built", reason: ANSWER_REASONS.questionNotBuilt(open.reason ?? "") };
  const fault = noLookup ? lookupFault(unit.answers) : undefined;
  return { state: "not-built", reason: fault === undefined ? ANSWER_REASONS.heldAsText : ANSWER_REASONS.noLookup(fault) };
}

// The record of a unit that no choice can build, or null. It depends on the source only.
function neverBuilt(unit: QuestionUnit, place: Placement): UnitRecord | null {
  if (unit.question === "") return { unitId: unit.id, state: "not-built", reason: BUILD_REASONS.noQuestion };
  if (place.unknown) return { unitId: unit.id, state: "failed", reason: place.repeated === null ? BUILD_REASONS.repeatUnknown : BUILD_REASONS.nestedRepeatUnknown };
  if (nestedRepeats(place).length > 1) return { unitId: unit.id, state: "failed", reason: BUILD_REASONS.repeatTooDeep };
  return null;
}

type Control = { key: string; controlType: ControlType; text: string; shown: boolean; options: { key: string; value: string }[]; fileLookup?: string; answer?: string };

// The fields of a new question or a new column that come from its control. No control is required (not-required).
function fieldsOf({ controlType, shown, options, fileLookup }: Pick<Control, "controlType" | "shown" | "options" | "fileLookup">) {
  return { controlType, required: false, showOnFirstPremiumQuote: shown, showOnMtaQuote: shown, showOnRenewalQuote: shown, options, fileLookup };
}

// The controls of one unit, for a question or a column: one for each answer, or one for the unit. The text is the text
// of the workbook (question-text, type-multiple-answers).
// list is the long list of a control on a lookup.
function unitControls(unit: QuestionUnit, choice: ResolvedChoice, list?: LongList): Control[] {
  const option = choice.kind === "option" ? choice.option : fixedOption(unit);
  const control = {
    controlType: option.controlType,
    shown: option.hidden !== true,
    options: option.controlType === "DropDown" ? unit.answers.map((answer) => ({ key: answer, value: answer })) : [],
    ...(list === undefined ? {} : { fileLookup: String(list.sourceId) }),
  };
  if (option.perAnswer === true) return unit.answers.map((answer, index) => ({ ...control, key: answerKey(unit, index), text: answer, answer }));
  return [{ ...control, key: unit.id, text: unit.question }];
}

function answerKey(unit: QuestionUnit, index: number): string {
  return `${unit.id}/${index}`;
}

type BuildNames = {
  // The key is the unit id or the answer key. For a column of a nested repeat, the name is the base of instanceName.
  names: Map<string, string>;
  // The system id of each MultiPage: the suggestion, and the one that the person gave when the build can use it.
  suggestedIds: Map<PartRun, string>;
  systemIds: Map<PartRun, string>;
  problems: ChoiceProblem[];
};

// A name for each question, each MultiPage, each column, and each answer of a Multiple Answers question. A question gets
// its name even when it is not built, or when its option does not use the name. A column gets the names of all the
// instances of the workbook. So the names do not depend on the choices. One choice comes after that: the system id that
// the person gives to a MultiPage. It changes the name of that MultiPage only.
//
// The questions outside a repeated part get their names first, then their answers, the MultiPages, the columns, and the
// answers of the columns. So a column never takes the name of a question.
function buildNames(units: readonly QuestionUnit[], places: ReadonlyMap<string, Placement>, repeated: readonly RepeatedPart[], base: QuestionSet, { multiPages = {} }: BuildChoices): BuildNames {
  const used = takenNames(base);
  const outside = nameRequests(units.filter((unit) => places.get(unit.id)?.repeated === null), places);
  const names = new Map([...assignNames(outside.forUnits, used), ...assignNames(outside.forAnswers, used)]);

  const tableNames = assignNames(
    repeated.map(({ run }, index) => ({ key: String(index), words: (limit) => multiPageWords(nameOf(run), limit), controlTypes: ["MultiPage"], rowCounts: true })),
    used,
  );
  const suggestedIds = new Map(repeated.map(({ run }, index) => [run, mustGet(tableNames, String(index))]));

  const inside = nameRequests(units.filter((unit) => (places.get(unit.id)?.repeated ?? null) !== null), places, suggestedIds);
  for (const requests of [inside.forUnits, inside.forAnswers]) for (const [key, name] of assignNames(requests, used)) names.set(key, name);

  const columns = [...inside.forUnits, ...inside.forAnswers];
  const requests = repeated.flatMap(({ run }) => {
    const systemId = Object.hasOwn(multiPages, run.firstUnitId) ? multiPages[run.firstUnitId].systemId?.trim() : undefined;
    const suggested = mustGet(suggestedIds, run);
    return systemId === undefined ? [] : [{ key: run.firstUnitId, systemId, suggested, columns: columns.filter((column) => column.within === suggested) }];
  });
  const { accepted, faults } = acceptSystemIds(requests, names, used);
  return {
    names,
    suggestedIds,
    systemIds: new Map(repeated.flatMap(({ run }) => (accepted.has(run.firstUnitId) ? [[run, mustGet(accepted, run.firstUnitId)] as const] : []))),
    problems: requests.flatMap(({ key, systemId, suggested }): ChoiceProblem[] =>
      faults.has(key) ? [{ kind: "system-id-not-allowed", blocks: true, partId: key, message: `The build cannot use the system id "${systemId}". ${mustGet(faults, key)} The build uses the suggestion "${suggested}".` }] : [],
    ),
  };
}

function nameRequests(units: readonly QuestionUnit[], places: ReadonlyMap<string, Placement>, partNames: ReadonlyMap<PartRun, string> = new Map()) {
  const forUnits: NameRequest[] = [];
  const forAnswers: NameRequest[] = [];
  for (const unit of units) {
    const place = places.get(unit.id);
    if (place === undefined || unit.question === "") continue;
    const part = unit.partPath[unit.partPath.length - 1] ?? "";
    const [nested] = nestedRepeats(place);
    const column = {
      ...(place.repeated === null ? {} : { within: mustGet(partNames, place.repeated) }),
      ...(nested === undefined ? {} : { instances: limitOf(nested) }),
    };
    const controlTypes = [fixedOption(unit).controlType, ...singleQuestionTypes(unit, place)];
    forUnits.push({ key: unit.id, words: (limit) => questionWords(part, unit.question, limit), controlTypes, ...column });
    if (unit.answerType !== "Multiple Answers") continue;
    unit.answers.forEach((_, index) => {
      forAnswers.push({ key: answerKey(unit, index), words: (limit) => answerWords(part, unit.question, unit.answers, limit)[index], controlTypes: ["CheckBox"], ...column });
    });
  }
  return { forUnits, forAnswers };
}

// A page of the build: the page of a section, or the page of a repeated part.
type PlannedPage = { pageId: string; title: string };
// canShare is true for a section that can have a question outside a MultiPage.
type PagePlan = { inOrder: PlannedPage[]; sections: PlannedPage[]; canShare: boolean[]; parts: ReadonlyMap<PartRun, PlannedPage> };

// The page of each section, then the pages of the repeated parts below it (multipage-own-page). A repeated part that is
// a section uses the page of the section. The sections get their titles before the parts, so a repeated part changes no
// title of a section. A page that no choice can build takes no title from another page. The titles do not depend on the
// choices, so a page that a choice leaves out keeps its title.
function planPages(units: readonly QuestionUnit[], { sections, byUnit }: PlacedUnits, repeated: readonly RepeatedPart[], base: QuestionSet): PagePlan {
  const isSection = ({ run }: RepeatedPart) => run.path.length === 2;
  const own = repeated.filter((part) => !isSection(part));
  // The sections and the repeated parts that can have a question on their own page. A repeated part that is a section
  // counts as its section.
  const possible = new Set<number | PartRun>();
  const sharing = new Set<number>();
  for (const unit of units) {
    const place = mustGet(byUnit, unit.id);
    if (neverBuilt(unit, place) !== null) continue;
    if (place.repeated === null) sharing.add(place.section);
    if (place.repeated === null || place.repeated.path.length === 2) possible.add(place.section);
    else possible.add(place.repeated);
  }
  const titles = uniqueTitles([
    ...sections.map(({ path }, index) => ({ name: path.length > 1 ? path[1] : CLIENT_DETAILS, possible: possible.has(index) })),
    ...own.map(({ run }) => ({ name: nameOf(run), possible: possible.has(run) })),
  ]);
  const pageIds = newPageIds(titles.length, base);

  const plan: PagePlan & { parts: Map<PartRun, PlannedPage> } = { inOrder: [], sections: [], canShare: sections.map((_, index) => sharing.has(index)), parts: new Map() };
  const add = (title: string): PlannedPage => {
    const page = { pageId: pageIds[plan.inOrder.length], title };
    plan.inOrder.push(page);
    return page;
  };
  sections.forEach((_, index) => {
    const page = add(titles[index]);
    plan.sections.push(page);
    for (const part of repeated) {
      if (part.section === index) plan.parts.set(part.run, isSection(part) ? page : add(titles[sections.length + own.indexOf(part)]));
    }
  });
  return plan;
}

// A number ends a title that occurs again (repeated-block-numbered). A page that is not possible keeps its plain name.
function uniqueTitles(pages: readonly { name: string; possible: boolean }[]): string[] {
  const used = new Set<string>();
  return pages.map(({ name, possible }) => {
    if (!possible) return name;
    let title = name;
    for (let number = 2; used.has(title); number += 1) title = `${name} ${number}`;
    used.add(title);
    return title;
  });
}

// The ids "Page1", "Page2", and so on, as Core names the pages of a new set
// (SchemeServe.QuestionSetsApi/Models/QuestionSets/QuestionSetInput.cs:33-52), without the ids of the base set.
function newPageIds(count: number, base: QuestionSet): string[] {
  const used = new Set(base.questionPages.map((page) => page.questionPageId));
  const ids: string[] = [];
  for (let number = 1; ids.length < count; number += 1) if (!used.has(`Page${number}`)) ids.push(`Page${number}`);
  return ids;
}
