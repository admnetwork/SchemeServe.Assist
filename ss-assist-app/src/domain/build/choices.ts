import type { ControlType } from "../question-set/control-types";
import { placeUnits, type Placement } from "./acturis-parts";
import type { ConventionId } from "./conventions";
import { lookupFault } from "./lookups";
import type { QuestionUnit } from "./units";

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
    defaultOption: "lookup",
    // FileLookup is the drop-down on a lookup. Core clears the lookup of a DropDown question
    // (SchemeServe.QuestionSetsApi/BLL/QuestionSetSerializerService.cs:108-113, :1043-1046).
    options: [{ id: "lookup", label: "Drop-down on a lookup", controlType: "FileLookup", needsAnswers: true }, TEXT],
    holds: isLongList,
  },
] as const satisfies readonly ChoiceGroup[];

export type ChoiceGroupId = (typeof CHOICE_GROUPS)[number]["id"];
export type OptionId = (typeof CHOICE_GROUPS)[number]["options"][number]["id"];

const GROUPS: readonly (ChoiceGroup & { id: ChoiceGroupId })[] = CHOICE_GROUPS;

// The exception for one question: another option of its group, or left out with a reason. A question of any kind can be
// left out.
export type QuestionChoice = { kind: "option"; option: OptionId } | { kind: "leave-out"; reason: string };

export type BuildChoices = {
  groups: Readonly<Partial<Record<ChoiceGroupId, OptionId>>>;
  // Keyed by unit id.
  questions: Readonly<Record<string, QuestionChoice>>;
  // The number for each repeated part, keyed by the firstUnitId of the part. For an outermost repeated part it is the
  // row limit of the MultiPage. For a nested repeat it is the number of instances. The default is the limit of the
  // workbook. resolveRepeats in repeats.ts reads it.
  repeats?: Readonly<Record<string, number>>;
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
  | "number-not-allowed";

export type ChoiceProblem = { kind: ChoiceProblemKind; message: string; unitId?: string; group?: string; option?: string; partId?: string };

export type ResolvedChoice =
  | { kind: "option"; group: ChoiceGroupId; option: ChoiceOption; from: "question" | "group" | "default" }
  | { kind: "leave-out"; reason: string }
  // The question is in no group. Its convention gives its type.
  | { kind: "fixed" };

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
      problems.push({ kind: "unknown-group", group: id, message: `A choice names the group ${id}, which does not exist.` });
      continue;
    }
    const found = optionOf(group, option);
    if (found === undefined) problems.push({ kind: "option-not-allowed", group: id, option, message: `The group "${group.title}" does not have the option ${option}.` });
    else groupOptions.set(id, found);
  }

  const { byUnit: places } = placeUnits(units);
  const unitById = new Map(units.map((unit) => [unit.id, unit]));
  const own = new Map<string, ChoiceOption>();
  const byUnit = new Map<string, ResolvedChoice>();
  for (const [unitId, choice] of Object.entries(choices.questions)) {
    const unit = unitById.get(unitId);
    if (unit === undefined) {
      problems.push({ kind: "unknown-unit", unitId, message: `A choice names the question ${unitId}, which is not in the source.` });
      continue;
    }
    if (choice.kind === "leave-out") {
      const reason = choice.reason.trim();
      if (reason === "") problems.push({ kind: "no-reason", unitId, message: `The choice to leave out the question ${unitId} has no reason.` });
      else byUnit.set(unitId, { kind: "leave-out", reason });
      continue;
    }
    const { option } = choice;
    const group = groupOf(unit, places.get(unitId));
    if (group === undefined) {
      problems.push({ kind: "no-choice", unitId, option, message: `The question ${unitId} has no options to choose from.` });
      continue;
    }
    const found = optionOf(group, option);
    if (found === undefined) problems.push({ kind: "option-not-allowed", unitId, group: group.id, option, message: `The question ${unitId} cannot have the option ${option}.` });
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
        unitId: unit.id,
        group: group.id,
        option: option.id,
        message: `The source gives no answers for the question ${unit.id}, and the option ${option.id} needs answers. The option ${TEXT.id} applies to this question.`,
      });
      option = TEXT;
    }
    const fault = option.controlType === "FileLookup" ? lookupFault(unit.answers) : undefined;
    if (fault !== undefined) {
      problems.push({
        kind: "lookup-not-possible",
        unitId: unit.id,
        group: group.id,
        option: option.id,
        message: `The question ${unit.id} cannot use a lookup. ${fault} The option ${TEXT.id} applies to this question.`,
      });
      option = TEXT;
    }
    byUnit.set(unit.id, { kind: "option", group: group.id, option, from });
  }
  return { byUnit, problems };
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
