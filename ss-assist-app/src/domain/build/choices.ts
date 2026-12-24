import type { ControlType } from "../question-set/control-types";
import { placeUnits, type Placement } from "./acturis-parts";
import type { UnitRecord } from "./coverage";
import { reasonsOf, type ConventionId } from "./conventions";
import { lookupFault } from "./lookups";
import { SHEET_NAMES, placeOf, type FailedUnit, type QuestionUnit } from "./units";

// The choices of the person for an Acturis build (slice 11 Tasks 10 to 12). docs/acturis-conventions.md, "Defaults and
// choices", gives the groups. The choices view (Task 25) shows this list.
//
// The choice for a question wins over the choice for its group, and that wins over the default. A choice that the build
// cannot use is a problem, and the next choice in that order applies.
//
// To add a group, add a record to CHOICE_GROUPS. A question is in the first group whose holds() gives true.

// A Drop Down with more answers is a long list (long-drop-down-lookup).
export const LONG_LIST_ABOVE = 100;

export type ChoiceOption = {
  id: string;
  label: string;
  controlType: ControlType;
  // One question for each answer, and not one question.
  perAnswer?: boolean;
  // Off for new business, adjustment, and renewal.
  hidden?: boolean;
  // The question needs at least one answer in the source for this option. Without one, the option "text" applies.
  needsAnswers?: boolean;
  // The reason when this option is the default. Without one, the conventions of the group give the reason.
  reason?: string;
  // The convention whose limits the view shows while a question has this option.
  limits?: ConventionId;
};

export type ChoiceGroup = {
  id: string;
  title: string;
  // The conventions that give the reason for the default.
  conventions: readonly ConventionId[];
  defaultOption: string;
  options: readonly ChoiceOption[];
  holds: (unit: QuestionUnit, place: Placement) => boolean;
};

// The reason for the default of a group. It follows defaultOption, so a change of the default changes the reason too.
export function defaultReasons(group: ChoiceGroup): string[] {
  const reason = optionOf(group, group.defaultOption)?.reason;
  return reason === undefined ? reasonsOf(group.conventions) : [reason];
}

const TEXT = { id: "text", label: "Text", controlType: "Text" } as const satisfies ChoiceOption;

function outsideTable(place: Placement): boolean {
  return place.repeated === null && !place.unknown;
}

function insideTable(place: Placement): boolean {
  return place.repeated !== null && !place.unknown;
}

// A question whose only answers are Yes and No (yes-no-text).
export function isYesNo(unit: QuestionUnit): boolean {
  return unit.answerType === "Drop Down" && unit.answers.length === 2 && unit.answers.includes("Yes") && unit.answers.includes("No");
}

// A question whose answers go in a lookup (power-list-lookup, long-drop-down-lookup).
export function isLongList(unit: QuestionUnit): boolean {
  return unit.answerType === "Power List" || (unit.answerType === "Drop Down" && unit.answers.length > LONG_LIST_ABOVE);
}

// The short drop-downs and the Multiple Answers of a repeated part are in their groups too. Their choice applies to the
// columns.
export const CHOICE_GROUPS = [
  {
    id: "short-drop-down",
    title: "Short drop-downs",
    conventions: ["type-drop-down"],
    defaultOption: "text",
    options: [TEXT, { id: "drop-down", label: "DropDown with options", controlType: "DropDown", needsAnswers: true }],
    holds: (unit) => unit.answerType === "Drop Down" && !isYesNo(unit) && !isLongList(unit),
  },
  {
    id: "currency-question",
    title: "Currency outside a MultiPage",
    conventions: ["type-currency-question"],
    defaultOption: "text",
    options: [TEXT, { id: "money", label: "Money", controlType: "Money" }],
    holds: (unit, place) => unit.answerType === "Currency 0.dp" && outsideTable(place),
  },
  {
    id: "number-question",
    title: "Number outside a MultiPage",
    conventions: ["type-number-question"],
    defaultOption: "text",
    options: [TEXT, { id: "number", label: "Number", controlType: "Number" }],
    holds: (unit, place) => unit.answerType === "Number 0.dp" && outsideTable(place),
  },
  {
    id: "percentage-question",
    title: "Percentage outside a MultiPage",
    conventions: ["type-percentage-question"],
    defaultOption: "text",
    options: [TEXT, { id: "percentage", label: "Percentage", controlType: "Percentage" }],
    holds: (unit, place) => unit.answerType === "Percentage 2.dp" && outsideTable(place),
  },
  {
    id: "currency-column",
    title: "Currency in a MultiPage",
    conventions: ["type-currency"],
    defaultOption: "money",
    options: [{ id: "money", label: "Money", controlType: "Money" }, TEXT],
    holds: (unit, place) => unit.answerType === "Currency 0.dp" && insideTable(place),
  },
  {
    id: "number-column",
    title: "Number in a MultiPage",
    conventions: ["type-number"],
    defaultOption: "number",
    options: [{ id: "number", label: "Number", controlType: "Number" }, TEXT],
    holds: (unit, place) => unit.answerType === "Number 0.dp" && insideTable(place),
  },
  {
    id: "percentage-column",
    title: "Percentage in a MultiPage",
    conventions: ["type-percentage"],
    defaultOption: "percentage",
    options: [{ id: "percentage", label: "Percentage", controlType: "Percentage" }, TEXT],
    holds: (unit, place) => unit.answerType === "Percentage 2.dp" && insideTable(place),
  },
  {
    id: "multiple-answers",
    title: "Multiple Answers",
    conventions: ["type-multiple-answers", "multiple-answers-hidden"],
    defaultOption: "check-boxes-off",
    options: [
      {
        id: "check-boxes-off",
        label: "CheckBoxes, off for new business, adjustment, and renewal",
        controlType: "CheckBox",
        perAnswer: true,
        hidden: true,
        needsAnswers: true,
      },
      { id: "check-boxes-on", label: "CheckBoxes that are on", controlType: "CheckBox", perAnswer: true, needsAnswers: true },
      { ...TEXT, label: "One Text" },
    ],
    holds: (unit) => unit.answerType === "Multiple Answers",
  },
  {
    id: "long-list",
    title: "Long lists",
    conventions: ["power-list-lookup", "long-drop-down-lookup", "lookup-shape"],
    // Nic chose "text" on 2026-12-24. Core refuses a quote when the answer of a visible lookup question is empty or is not
    // in the list (docs/core-issues/r24-empty-table-lookup-column-fails.md). To change it, change this line, the tests, and the docs.
    defaultOption: "text",
    // FileLookup is the drop-down on a lookup. Core clears the lookup of a DropDown question
    // (SchemeServe.QuestionSetsApi/BLL/QuestionSetSerializerService.cs:108-113, :1043-1046).
    options: [
      { id: "lookup", label: "Drop-down on a lookup", controlType: "FileLookup", needsAnswers: true, limits: "power-list-lookup" },
      { ...TEXT, reason: "SchemeServe accepts each answer on a Text, also an empty answer and an answer that is not in a list." },
    ],
    holds: isLongList,
  },
] as const satisfies readonly ChoiceGroup[];

export type ChoiceGroupId = (typeof CHOICE_GROUPS)[number]["id"];
export type OptionId = (typeof CHOICE_GROUPS)[number]["options"][number]["id"];

export const GROUPS: readonly (ChoiceGroup & { id: ChoiceGroupId })[] = CHOICE_GROUPS;

// The exception for one question: another option of its group, or left out with a reason. A question of any kind can be
// left out.
export type QuestionChoice = { kind: "option"; option: OptionId } | { kind: "leave-out"; reason: string };

// A column of a MultiPage, as BuiltItem names it: its question, the answer of a CheckBox, and the instance of a nested repeat.
export type ColumnRef = { unitId: string; answer?: string; instance?: number };

// The settings of one MultiPage. A setting that is absent keeps the suggestion of Assist.
export type MultiPageChoice = { keyQuestion?: ColumnRef; linkText?: string; systemId?: string };

export type BuildChoices = {
  groups: Readonly<Partial<Record<ChoiceGroupId, OptionId>>>;
  // Keyed by unit id.
  questions: Readonly<Record<string, QuestionChoice>>;
  // The number for each repeated part, keyed by the firstUnitId of the part. For an outermost repeated part it is the
  // row limit of the MultiPage. For a nested repeat it is the number of instances. The default is the limit of the
  // workbook. resolveRepeats in repeats.ts reads it.
  // A text is what the person gave when it is not a whole number. The build reports it, so the view can show it again.
  repeats?: Readonly<Record<string, number | string>>;
  // The settings of each MultiPage, keyed by the firstUnitId of its part, as repeats is. A nested repeat is not a MultiPage,
  // and no two MultiPages have the same firstUnitId.
  multiPages?: Readonly<Record<string, MultiPageChoice>>;
  // The page split. The key is the firstUnitId of a section, and the value is the firstUnitId of the section whose page it
  // uses. page-split.ts reads it.
  pages?: Readonly<Record<string, string>>;
  // The rows that the reader refused and that the person marks as not built: the reason, keyed by the id of the row.
  refusedRows?: Readonly<Record<string, string>>;
};

export const NO_CHOICES: BuildChoices = { groups: {}, questions: {} };

// Why the build cannot use a choice:
// - unknown-unit: the choice names a question that is not in the source.
// - unknown-group: the choice names a group that does not exist.
// - option-not-allowed: the group does not have the option.
// - no-choice: the question is in no group, so it has no options.
// - no-reason: the choice leaves out a question and gives no reason. The question stays.
// - needs-answers: the option needs answers, and the source gives none. The option "text" applies.
// - lookup-not-possible: a lookup of SchemeServe cannot hold an answer of the question. The option "text" applies.
// - unknown-part: the choice names a part that is not in the source, that does not repeat, or that the build cannot number.
// - ambiguous-part: two repeated parts start at the same question, so the choice does not identify one of them.
// - number-not-allowed: the number is not a whole number from 1 to the limit of the workbook.
// - system-id-not-allowed: the system id is not valid, or one of its names is reserved or in use.
// - link-text-not-allowed: the link text is empty.
// - key-not-found: the MultiPage does not have the column now.
// - key-not-allowed: nobody can identify a row with the column, because it is off or repeats in the row.
// - unknown-section: the choice names a section that is not in the source.
// - page-not-allowed: the two sections cannot share a page.
// - unknown-row: the choice names a row that the reader did not refuse.
export type ChoiceProblemKind =
  | "unknown-unit"
  | "unknown-group"
  | "option-not-allowed"
  | "no-choice"
  | "no-reason"
  | "needs-answers"
  | "lookup-not-possible"
  | "unknown-part"
  | "ambiguous-part"
  | "number-not-allowed"
  | "system-id-not-allowed"
  | "link-text-not-allowed"
  | "key-not-found"
  | "key-not-allowed"
  | "unknown-section"
  | "page-not-allowed"
  | "unknown-row";

// blocks is true when the result differs from what the person asked for. Such a problem blocks the import until the
// person changes the choice. A default that the build cannot use is not a request of the person, so it does not block.
export type ChoiceProblem = { kind: ChoiceProblemKind; message: string; blocks: boolean; unitId?: string; group?: string; option?: string; partId?: string };

export type ResolvedChoice =
  | { kind: "option"; group: ChoiceGroupId; option: ChoiceOption; from: "question" | "group" | "default" }
  // group is the group of the question, or null when it is in no group.
  | { kind: "leave-out"; reason: string; group: ChoiceGroupId | null }
  // The question is in no group. Its convention gives its type.
  | { kind: "fixed" };

// The question in a problem text, with its row, because a question text can occur again.
function nameOfUnit({ question, row }: QuestionUnit): string {
  return question === "" ? `of row ${row}` : `"${question}" (row ${row})`;
}

function madeText(from: "question" | "group" | "default"): string {
  return from === "default" ? "The build makes it a Text." : 'The build makes it a Text. To accept that, choose "Text" for this question.';
}

function groupOf(unit: QuestionUnit, place: Placement | undefined) {
  return place === undefined || unit.question === "" ? undefined : GROUPS.find((group) => group.holds(unit, place));
}

function optionOf(group: ChoiceGroup, id: string | undefined): ChoiceOption | undefined {
  return group.options.find((option) => option.id === id);
}

// The choice for each unit, and each choice for a group or a question that the build cannot use.
export function resolveChoices(units: readonly QuestionUnit[], choices: BuildChoices): { byUnit: Map<string, ResolvedChoice>; problems: ChoiceProblem[] } {
  const problems: ChoiceProblem[] = [];
  const groupOptions = new Map<string, ChoiceOption>();
  for (const [id, option] of Object.entries(choices.groups)) {
    const group = GROUPS.find((item) => item.id === id);
    if (group === undefined) {
      problems.push({ kind: "unknown-group", blocks: true, group: id, message: `A choice names the group ${id}, which does not exist.` });
      continue;
    }
    const found = optionOf(group, option);
    if (found === undefined) problems.push({ kind: "option-not-allowed", blocks: true, group: id, option, message: `The group "${group.title}" does not have the option ${option}.` });
    else groupOptions.set(id, found);
  }

  const { byUnit: places } = placeUnits(units);
  const unitById = new Map(units.map((unit) => [unit.id, unit]));
  const own = new Map<string, ChoiceOption>();
  const byUnit = new Map<string, ResolvedChoice>();
  for (const [unitId, choice] of Object.entries(choices.questions)) {
    const unit = unitById.get(unitId);
    if (unit === undefined) {
      problems.push({ kind: "unknown-unit", blocks: true, unitId, message: `A choice names the question ${unitId}, which is not in the source.` });
      continue;
    }
    if (choice.kind === "leave-out") {
      const reason = choice.reason.trim();
      if (reason === "") problems.push({ kind: "no-reason", blocks: true, unitId, message: `The choice to leave out ${nameOfUnit(unit)} has no reason. Give a reason.` });
      else byUnit.set(unitId, { kind: "leave-out", reason, group: groupOf(unit, places.get(unitId))?.id ?? null });
      continue;
    }
    const { option } = choice;
    const group = groupOf(unit, places.get(unitId));
    if (group === undefined) {
      problems.push({ kind: "no-choice", blocks: true, unitId, option, message: `The question ${nameOfUnit(unit)} has no options to choose from.` });
      continue;
    }
    const found = optionOf(group, option);
    if (found === undefined) problems.push({ kind: "option-not-allowed", blocks: true, unitId, group: group.id, option, message: `The question ${nameOfUnit(unit)} cannot have the option ${option}.` });
    else own.set(unitId, found);
  }

  for (const unit of units) {
    if (byUnit.has(unit.id)) continue;
    const group = groupOf(unit, places.get(unit.id));
    if (group === undefined) {
      byUnit.set(unit.id, { kind: "fixed" });
      continue;
    }
    const forQuestion = own.get(unit.id);
    const forGroup = groupOptions.get(group.id);
    const from = forQuestion !== undefined ? "question" : forGroup !== undefined ? "group" : "default";
    let option: ChoiceOption = forQuestion ?? forGroup ?? optionOf(group, group.defaultOption) ?? TEXT;
    if (option.needsAnswers === true && unit.answers.length === 0) {
      problems.push({
        kind: "needs-answers",
        blocks: from !== "default",
        unitId: unit.id,
        group: group.id,
        option: option.id,
        message: `The workbook gives no answers for the question ${nameOfUnit(unit)}, and the option "${option.label}" needs answers. ${madeText(from)}`,
      });
      option = TEXT;
    }
    const fault = option.controlType === "FileLookup" ? lookupFault(unit.answers) : undefined;
    if (fault !== undefined) {
      problems.push({
        kind: "lookup-not-possible",
        blocks: from !== "default",
        unitId: unit.id,
        group: group.id,
        option: option.id,
        message: `The question ${nameOfUnit(unit)} cannot use a lookup. ${fault} ${madeText(from)}`,
      });
      option = TEXT;
    }
    byUnit.set(unit.id, { kind: "option", group: group.id, option, from });
  }
  return { byUnit, problems };
}

function rowText(id: string): string {
  const place = placeOf(id);
  return place === undefined ? `the row ${id}` : `row ${place.row} of the sheet "${SHEET_NAMES[place.sheet]}"`;
}

// The record of each row that the reader refused: not built when the person gave a reason, and failed if not. It also gives
// each choice for a row that the build cannot use.
export function resolveRefusedRows(rows: readonly FailedUnit[], { refusedRows = {} }: BuildChoices): { records: UnitRecord[]; problems: ChoiceProblem[] } {
  const chosen = new Map(Object.entries(refusedRows).map(([id, reason]) => [id, reason.trim()]));
  const records = rows.map(({ id, reason }): UnitRecord => {
    const given = chosen.get(id) ?? "";
    return given === "" ? { unitId: id, state: "failed", reason } : { unitId: id, state: "not-built", reason: given };
  });
  const known = new Set(rows.map((row) => row.id));
  const problems = [...chosen].flatMap(([id, reason]): ChoiceProblem[] => {
    if (!known.has(id)) return [{ kind: "unknown-row", blocks: true, unitId: id, message: `A choice names ${rowText(id)}, which Assist did not refuse.` }];
    return reason === "" ? [{ kind: "no-reason", blocks: true, unitId: id, message: `The choice not to build ${rowText(id)} has no reason. Give a reason.` }] : [];
  });
  return { records, problems };
}

// The number of questions of each group in the source.
export function countGroups(units: readonly QuestionUnit[]): Record<ChoiceGroupId, number> {
  const { byUnit } = placeUnits(units);
  const counts = Object.fromEntries(GROUPS.map((group) => [group.id, 0])) as Record<ChoiceGroupId, number>;
  for (const unit of units) {
    const group = groupOf(unit, byUnit.get(unit.id));
    if (group !== undefined) counts[group.id] += 1;
  }
  return counts;
}

// Each control type that the question can have in a group, as one question. The names of a build use it.
export function singleQuestionTypes(unit: QuestionUnit, place: Placement): ControlType[] {
  return (groupOf(unit, place)?.options ?? []).filter((option) => option.perAnswer !== true).map((option) => option.controlType);
}
