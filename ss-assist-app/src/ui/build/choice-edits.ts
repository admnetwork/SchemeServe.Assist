import type { ActurisBuild, BuiltSection } from "../../domain/build/acturis-build";
import { GROUPS, type BuildChoices, type ChoiceGroup, type ChoiceGroupId, type MultiPageChoice, type OptionId, type QuestionChoice } from "../../domain/build/choices";
import { limitsOf } from "../../domain/build/conventions";
import type { QuestionUnit } from "../../domain/build/units";

// The model of the choices view (slice 11 Task 25): the questions of each group, and each change of the choices. Pure code.
// A change gives a new value and does not touch the old one. A choice that the person sets back leaves no key.

// A copy of the record with the value for the key. Undefined removes the key.
function withKey<T>(record: Readonly<Record<string, T>> | undefined, key: string, value: T | undefined): Record<string, T> {
  const { [key]: _, ...rest } = record ?? {};
  return value === undefined ? rest : { ...rest, [key]: value };
}

// The default needs no choice. So a group with its default is the same as a group that the person did not change.
export function setGroup(choices: BuildChoices, id: ChoiceGroupId, option: OptionId): BuildChoices {
  const isDefault = GROUPS.find((group) => group.id === id)?.defaultOption === option;
  return { ...choices, groups: withKey(choices.groups, id, isDefault ? undefined : option) };
}

export function setQuestion(choices: BuildChoices, unitId: string, choice: QuestionChoice | undefined): BuildChoices {
  return { ...choices, questions: withKey(choices.questions, unitId, choice) };
}

export function setRepeat(choices: BuildChoices, partId: string, count: number | string | undefined): BuildChoices {
  return { ...choices, repeats: withKey(choices.repeats, partId, count) };
}

// Undefined gives the setting back to the suggestion.
export function setMultiPage<Key extends keyof MultiPageChoice>(choices: BuildChoices, partId: string, key: Key, value: MultiPageChoice[Key] | undefined): BuildChoices {
  const { [key]: _, ...rest } = choices.multiPages?.[partId] ?? {};
  const next: MultiPageChoice = value === undefined ? rest : { ...rest, [key]: value };
  return { ...choices, multiPages: withKey(choices.multiPages, partId, Object.keys(next).length === 0 ? undefined : next) };
}

// The sections on the page of the section go with it. Each one then names the new page itself, so it stays there when the
// first section goes back to its own page.
export function setPage(choices: BuildChoices, sectionId: string, onPageOf: string | undefined): BuildChoices {
  const pages = withKey(choices.pages, sectionId, onPageOf);
  if (onPageOf !== undefined) for (const [guest, host] of Object.entries(pages)) if (host === sectionId) pages[guest] = onPageOf;
  return { ...choices, pages };
}

export function setRefusedRow(choices: BuildChoices, rowId: string, reason: string | undefined): BuildChoices {
  return { ...choices, refusedRows: withKey(choices.refusedRows, rowId, reason) };
}

// The number of the choices that differ from the defaults and the suggestions.
export function countChoices({ groups, questions, repeats, multiPages, pages, refusedRows }: BuildChoices): number {
  const settings = Object.values(multiPages ?? {}).reduce((sum, item) => sum + Object.keys(item).length, 0);
  return settings + [groups, questions, repeats ?? {}, pages ?? {}, refusedRows ?? {}].reduce((sum, record) => sum + Object.keys(record).length, 0);
}

export type GroupRow = {
  // Null for the questions that are in no group. Such a question has one possible type.
  group: (ChoiceGroup & { id: ChoiceGroupId }) | null;
  questions: QuestionUnit[];
  // The option of the group, by the choice of the person or by default.
  option: string;
  // The number of questions with their own choice.
  own: number;
  // What the person must know about the options that the questions have now.
  limits: string[];
};

// A row for each group that has a question, then a row for the questions in no group.
export function groupRows(units: readonly QuestionUnit[], { resolved }: Pick<ActurisBuild, "resolved">, choices: BuildChoices): GroupRow[] {
  const byGroup = new Map<ChoiceGroupId | null, { questions: QuestionUnit[]; limits: Set<string> }>();
  for (const unit of units) {
    const choice = resolved.get(unit.id);
    if (choice === undefined || unit.question === "") continue;
    const id = choice.kind === "fixed" ? null : choice.group;
    const row = byGroup.get(id) ?? { questions: [], limits: new Set() };
    byGroup.set(id, row);
    row.questions.push(unit);
    if (choice.kind === "option" && choice.option.limits !== undefined) for (const limit of limitsOf(choice.option.limits)) row.limits.add(limit);
  }
  return [...GROUPS, null].flatMap((group): GroupRow[] => {
    const row = byGroup.get(group?.id ?? null);
    if (row === undefined) return [];
    const own = row.questions.filter((unit) => Object.hasOwn(choices.questions, unit.id)).length;
    return [{ group, questions: row.questions, option: group === null ? "" : (choices.groups[group.id] ?? group.defaultOption), own, limits: [...row.limits] }];
  });
}

// The pages that the section can use, one section for each page: the section that owns the page. A page that is not in the
// set is not in the list, except the page that the section uses now.
export function pageTargets({ sections, set }: Pick<ActurisBuild, "sections" | "set">, section: BuiltSection): BuiltSection[] {
  const inSet = new Set(set.questionPages.map((page) => page.questionPageId));
  return sections.filter(
    (other) => other.firstUnitId !== section.firstUnitId && other.canShare && other.onPageOf === null && (inSet.has(other.pageId) || other.firstUnitId === section.onPageOf),
  );
}
