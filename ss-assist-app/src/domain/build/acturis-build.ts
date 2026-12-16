import { newPage, newQuestion } from "../change/apply";
import type { ControlType } from "../question-set/control-types";
import type { Question, QuestionSet } from "../question-set/types";
import { placeUnits, type Placement } from "./acturis-parts";
import { isLongList, resolveChoices, singleQuestionTypes, type BuildChoices, type ChoiceOption, type ChoiceProblem, type ResolvedChoice } from "./choices";
import type { UnitRecord } from "./coverage";
import { answerWords, assignNames, questionWords, takenNames, type NameRequest } from "./names";
import type { AnswerType, QuestionUnit } from "./units";

// The build of a question set from the source units of an Acturis workbook (slice 11 Task 10). Plan:
// docs/specs/doing/slice-11-build-from-specification-plan.md. docs/acturis-conventions.md gives the rules, and
// choices.ts applies the choices of the person.
//
// This task builds the questions that are not in a repeated part. A question in a repeated part (Task 11), a long list
// (Task 12), and each FOLLOWS trigger (Task 13) are not built, with the reason "next task".
//
// Each record and each link has the key of the unit id. The workbooks repeat whole blocks with the same part and
// question text, so the build never finds a unit by its text.

export const CLIENT_DETAILS = "Client Details";

export const BUILD_REASONS = {
  nextTask: "next task",
  noQuestion: "the row has no question",
  repeatUnknown: "No row gives the repeat limit of a part above the question, so the question can be in a repeated part.",
} as const;

export type BuildInput = {
  units: readonly QuestionUnit[];
  // The built set gets the ids and the risk groups of this set. It gets none of its pages or page triggers. No built
  // question has a form name of this set, and no built page has a page id of it. A page title can be the same. Give it
  // only the pages that the build must keep names for.
  base: QuestionSet;
  choices: BuildChoices;
};

// A question of the built set, and the source units that it came from.
export type BuiltItem = {
  pageId: string;
  formName: string;
  unitIds: string[];
  // The answer of a CheckBox of a Multiple Answers question.
  answer?: string;
};

// A section of the workbook and its page. The page is in the set only when the section has a built question. The page
// id does not change when the page is not in the set.
export type BuiltSection = { pageId: string; title: string; path: string[]; unitIds: string[]; built: boolean };

export type TriggerRecord = { unitId: string; trigger: string; state: "not-built"; reason: string };

export type ActurisBuild = {
  set: QuestionSet;
  // One record for each unit, in the order of the units. coverageOf() takes it.
  records: UnitRecord[];
  // The questions of the set, in the order of the units.
  items: BuiltItem[];
  // In the order of the pages.
  sections: BuiltSection[];
  // One record for each different trigger of a unit.
  triggers: TriggerRecord[];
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

export function buildFromUnits({ units, base, choices }: BuildInput): ActurisBuild {
  const placed = placeUnits(units);
  const resolved = resolveChoices(units, choices);
  const names = buildNames(units, placed.byUnit, base);
  const titles = sectionTitles(placed.sections.map((section) => section.path));
  const pageIds = newPageIds(placed.sections.length, base);

  const questions: Question[][] = placed.sections.map(() => []);
  const records: UnitRecord[] = [];
  const items: BuiltItem[] = [];
  for (const unit of units) {
    const place = placed.byUnit.get(unit.id);
    const choice = resolved.byUnit.get(unit.id);
    // placeUnits and resolveChoices give a value for each unit. Without one, coverageOf gives the unit the state failed.
    if (place === undefined || choice === undefined) continue;
    const open = openRecord(unit, place, choice);
    if (open !== null) {
      records.push(open);
      continue;
    }
    const pageId = pageIds[place.section];
    for (const { question, answer } of unitQuestions(unit, choice, names)) {
      questions[place.section].push(question);
      items.push({ pageId, formName: question.formName ?? "", unitIds: [unit.id], ...(answer === undefined ? {} : { answer }) });
    }
    records.push({ unitId: unit.id, state: "built" });
  }

  const sections = placed.sections.map(
    ({ path, unitIds }, index): BuiltSection => ({ pageId: pageIds[index], title: titles[index], path, unitIds, built: questions[index].length > 0 }),
  );
  return {
    set: {
      ...structuredClone({ ...base, questionPages: [], pageTriggers: [] }),
      questionPages: sections.flatMap(({ pageId, title, built }, index) =>
        built ? [{ ...newPage({ questionPageId: pageId, pageTitle: title, stubTitle: title }), questions: questions[index] }] : [],
      ),
    },
    records,
    items,
    sections,
    triggers: units.flatMap((unit) => unit.triggers.map((trigger): TriggerRecord => ({ unitId: unit.id, trigger, state: "not-built", reason: BUILD_REASONS.nextTask }))),
    problems: resolved.problems,
  };
}

// The record of a unit that this task does not build, or null.
function openRecord(unit: QuestionUnit, place: Placement, choice: ResolvedChoice): UnitRecord | null {
  if (choice.kind === "leave-out") return { unitId: unit.id, state: "not-built", reason: choice.reason };
  if (unit.question === "") return { unitId: unit.id, state: "not-built", reason: BUILD_REASONS.noQuestion };
  if (place.unknown) return { unitId: unit.id, state: "failed", reason: BUILD_REASONS.repeatUnknown };
  if (place.repeated !== null || isLongList(unit)) return { unitId: unit.id, state: "not-built", reason: BUILD_REASONS.nextTask };
  return null;
}

// The questions of one unit: one for each answer, or one for the unit. No question is required (not-required), and the
// text is the text of the workbook (question-text, type-multiple-answers).
function unitQuestions(unit: QuestionUnit, choice: ResolvedChoice, names: ReadonlyMap<string, string>): { question: Question; answer?: string }[] {
  const option = choice.kind === "option" ? choice.option : fixedOption(unit);
  const shown = option.hidden !== true;
  const make = (key: string, text: string) =>
    newQuestion({
      formName: names.get(key) ?? "",
      controlType: option.controlType,
      text,
      required: false,
      showOnFirstPremiumQuote: shown,
      showOnMtaQuote: shown,
      showOnRenewalQuote: shown,
      ...(option.controlType === "DropDown" ? { options: unit.answers.map((answer) => ({ key: answer, value: answer })) } : {}),
    });
  if (option.perAnswer === true) return unit.answers.map((answer, index) => ({ question: make(answerKey(unit, index), answer), answer }));
  return [{ question: make(unit.id, unit.question) }];
}

function answerKey(unit: QuestionUnit, index: number): string {
  return `${unit.id}/${index}`;
}

// A name for each question outside a repeated part, and for each answer of a Multiple Answers question. The key is the
// unit id or the answer key. A question gets its name even when it is not built, or when its option does not use the
// name. So the names do not depend on the choices. The questions get their names before the answers.
function buildNames(units: readonly QuestionUnit[], places: ReadonlyMap<string, Placement>, base: QuestionSet): Map<string, string> {
  const forUnits: NameRequest[] = [];
  const forAnswers: NameRequest[] = [];
  for (const unit of units) {
    const place = places.get(unit.id);
    if (place === undefined || place.repeated !== null || unit.question === "") continue;
    const part = unit.partPath[unit.partPath.length - 1] ?? "";
    const controlTypes = [fixedOption(unit).controlType, ...singleQuestionTypes(unit, place)];
    forUnits.push({ key: unit.id, words: (limit) => questionWords(part, unit.question, limit), controlTypes });
    if (unit.answerType !== "Multiple Answers") continue;
    unit.answers.forEach((_, index) => {
      forAnswers.push({ key: answerKey(unit, index), words: (limit) => answerWords(part, unit.question, unit.answers, limit)[index], controlTypes: ["CheckBox"] });
    });
  }
  const used = takenNames(base);
  return new Map([...assignNames(forUnits, used), ...assignNames(forAnswers, used)]);
}

// The page title of each section: "Client Details" for the top part, or the name of the part. A number ends the title
// of a section that occurs again (repeated-block-numbered).
function sectionTitles(paths: readonly (readonly string[])[]): string[] {
  const used = new Set<string>();
  return paths.map((path) => {
    const name = path.length > 1 ? path[1] : CLIENT_DETAILS;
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
