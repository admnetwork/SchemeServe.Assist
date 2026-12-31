import { isNumberControl } from "../ingest/check-mapping";
import { isMultiRow, parseControlType } from "../question-set/control-types";
import type { Question, QuestionSet, TableColumn } from "../question-set/types";
import { conditionRecords, namesOf, sectionPlace, type SpecBuild, type SpecNameIndex } from "./spec-build";
import type { Checklist } from "./spec-checklist";
import { compareBuild, isTermChoice, type Fault } from "./spec-compare";
import { resolveCondition } from "./spec-condition-text";
import { isReplyCondition, type ConditionTest } from "./spec-conditions";
import { faultId } from "./spec-correct";
import { faultWords } from "./spec-fault-words";
import type { SectionReference } from "./spec-references";
import type { SpecSection } from "./spec-sections";
import { contentWords } from "./spec-texts";

// What the correction call of one section gets (slice 11 Task 33): the text of the section, its faults in words, the
// questions that have a fault, the questions that a condition can need, and the form names in use. It never gets the whole
// set. It gets the text of a question with no fault only when a condition can need that question, or for asked.

type Test = { test: ConditionTest; answers: string[] };
// conditions show this question, and controls are the conditions of other questions on this one. otherConditions are the
// conditions of such a question on the other questions, because each one also shows it.
export type FaultyQuestion = { name: string; text: string; type: string; options: string[]; conditions: ({ question: string } & Test)[]; controls: ({ show: string; otherConditions: ({ question: string } & Test)[] } & Test)[] };
export type ControlQuestion = { name: string; text: string; type: string; options: string[] };
// question is the form name of the question with the fault, or null for a missing question.
export type CorrectionInput = {
  pageTitle: string;
  pageId: string | null;
  section: { title: string; text: string };
  faults: { id: string; question: string | null; text: string }[];
  questions: FaultyQuestion[];
  controls: ControlQuestion[];
  index: SpecNameIndex;
  // The questions that the build has, when a fault is about a question that a model read in the text. Without them, the call can add a
  // question that the build asks in other words. It has the questions of the section, and those of the other sections while they are few.
  asked?: { name: string; text: string }[];
  // The sentences about more than one subject that are not in the section (spec-general.ts). The caller adds them.
  general?: string[];
  // The later sentences that change an earlier statement (spec-changes.ts). The caller adds them.
  changes?: string[];
  // The other parts that the section names by number (spec-references.ts). The caller adds them.
  references?: SectionReference[];
  // True for a specification with no heading. The caller adds it (dividedOf in spec-general.ts).
  divided?: true;
};

// The most characters of the questions of all sections in asked. Above it, asked has the questions of the section only.
export const MAX_ASKED_CHARS = 9000;

type Named = { name: string; field: Question | TableColumn; table: Question | null };

function namedFields(set: QuestionSet): Named[] {
  return set.questionPages.flatMap((page) =>
    page.questions.flatMap((question): Named[] => [
      { name: question.formName ?? "", field: question, table: null },
      ...question.columns.map((column) => ({ name: `${question.formName ?? ""}_${column.formName ?? ""}`, field: column, table: question })),
    ]),
  );
}

const shown = ({ name, field }: Named): ControlQuestion => ({ name, text: field.text ?? "", type: field.controlType ?? "", options: (field.options ?? []).flatMap(({ value }) => value ?? []) });

function askedOf(build: SpecBuild, sectionId: string, fields: readonly Named[]): { name: string; text: string }[] {
  const namesIn = (isOwn: boolean) => new Set(build.pages.flatMap((page) => page.sections).filter((state) => (state.sectionId === sectionId) === isOwn).flatMap((state) => (state.state === "built" ? [...namesOf(state.items)] : [])));
  const own = namesIn(true);
  const others = namesIn(false);
  const textsOf = (names: ReadonlySet<string>) => fields.filter(({ name }) => names.has(name)).map(({ name, field }) => ({ name, text: field.text ?? "" }));
  const all = [...textsOf(own), ...textsOf(others)];
  return all.reduce((total, { text }) => total + text.length, 0) <= MAX_ASKED_CHARS ? all : textsOf(own);
}

// The types that a condition can test (testsOf in spec-conditions.ts).
const TESTED = ["YesNo", "YesNoDropDown", "Radio", "DropDown", "CheckBox"];
const canTest = ({ field }: Named) => isNumberControl(field.controlType) || TESTED.includes(parseControlType(field.controlType) ?? "");

// Words of a condition that say nothing about its question.
const GENERAL = new Set("required shown show only selected yes no applie apply applicable answer question true ticked chosen".split(" "));

const NO_ANSWERS = " Use only answers that the section gives. An answer in a note counts, also when it is the only one: the note \"London by default\" gives the answer \"London\". When the section gives no answer, give a reason and do not make one up.";

const FROM_MODEL = " A model read this question in the text of the section, so the fault can be wrong. When the text does not ask for the change, give a reason.";

// The model gave this as the reason to build nothing. The two forms are those of rule 10 in build-page.ts.
const TWO_FORMS =
  " It is true that a table cannot hold a table, but it is no reason to leave the question out. Build one of two forms: one TextArea column in the row, whose text names each part that the specification asks for, or one table of the policy, with a column that names the item and a column for each part. When the section names no parts, use the TextArea column.";

const NO_TERMS = " Give the type DropDown with these answers, because Assist cannot set the terms of a TermChoice.";

export function correctionInput(build: SpecBuild, checklist: Checklist, section: SpecSection, faults: readonly Fault[]): CorrectionInput {
  const fields = namedFields(build.set);
  const byName = new Map(fields.map((one) => [one.name, one]));
  // The call can only repeat a condition that a reply can give. So it gets no trigger of a warning (slice 18 Task 12).
  const records = conditionRecords(build).filter(isReplyCondition);
  const items = checklist.sections.flatMap((one) => one.items);
  // A question with more than one answer has one CheckBox for each answer, so an item can have more than one name.
  const matches = compareBuild(checklist, build).flatMap((one) => one.matches);
  const matchedBy = (ids: readonly string[]) => new Set(matches.flatMap(({ itemId, name }) => (ids.includes(itemId) ? [name] : [])));
  const itemOf = (fault: Fault) => (fault.kind === "invented" ? undefined : items.find(({ id }) => id === fault.itemId));
  const nameOf = (fault: Fault) => (fault.kind === "missing" ? null : fault.name);
  const builtOf = (name: string | null) => {
    const field = byName.get(name ?? "")?.field;
    return { text: field?.text ?? "", type: field?.controlType ?? "" };
  };
  const names = [...new Set(faults.flatMap((fault) => nameOf(fault) ?? []))];

  // The questions that the condition of a fault can need. A condition that code can read gives one question. Else they are
  // the questions with a word of the condition, and with no such question those of the section.
  const inSection = matchedBy(checklist.sections.find(({ sectionId }) => sectionId === section.id)?.items.map(({ id }) => id) ?? []);
  const controlsOf = (fault: Fault): Named[] => {
    // A sentence beside a table names the question. The build has a certain match for it.
    if (fault.kind === "condition" && fault.controller !== undefined) return fields.filter((one) => matchedBy([fault.controller!]).has(one.name));
    const item = itemOf(fault);
    const words = item?.condition ?? item?.doubt?.text ?? (item?.required === "conditional" ? (item.notes ?? "") : null);
    if (item === undefined || words === null || (fault.kind !== "condition" && fault.kind !== "missing")) return [];
    const target = byName.get(nameOf(fault) ?? "");
    // A row can test its own row, a question outside a table, and no other table. From outside, only a MultiPage works.
    const canReach = ({ table }: Named) => table === null || (target === undefined || target.table === null ? parseControlType(table.controlType) === "MultiPage" || target === undefined : table === target.table);
    const all = fields.filter((one) => one !== target && one.table !== target?.field && canTest(one) && canReach(one));
    const resolved = resolveCondition(words, item, items);
    const known = all.filter(({ name }) => resolved !== null && matchedBy([resolved.itemId]).has(name));
    if (known.length > 0) return known;
    const asked = [...contentWords(words)].filter((word) => !GENERAL.has(word));
    const near = all.filter(({ field }) => [...contentWords(`${field.text ?? ""} ${field.formName?.replace(/([a-z])([A-Z])/g, "$1 $2") ?? ""}`)].some((word) => asked.includes(word)));
    return near.length > 0 ? near : all.filter(({ name }) => inSection.has(name));
  };
  const current = records.filter(({ target }) => names.includes(target)).map(({ question }) => question);
  const controls = new Set([...faults.flatMap(controlsOf).map(({ name }) => name), ...current]);

  const isFromModel = faults.some((fault) => (fault.kind === "missing" && itemOf(fault)?.from !== undefined) || (fault.kind === "required" && fault.by === "model"));

  return {
    ...(isFromModel ? { asked: askedOf(build, section.id, fields) } : {}),
    ...sectionPlace(build, section.id),
    section: { title: section.title, text: section.text },
    faults: faults.map((fault) => ({ id: faultId(fault), question: nameOf(fault), text: faultWords(fault, itemOf(fault), builtOf(nameOf(fault))) + (fault.kind === "type" ? ` Types that fit: ${fault.accepted.join(", ")}.` : fault.kind === "no-options" ? NO_ANSWERS + (isTermChoice(builtOf(fault.name).type) ? NO_TERMS : "") : fault.kind === "missing" && fault.isTableInRow === true ? TWO_FORMS : "") + (itemOf(fault)?.from === undefined ? "" : FROM_MODEL) })),
    questions: names.flatMap((name) => {
      const found = byName.get(name);
      if (found === undefined) return [];
      return {
        ...shown(found),
        conditions: records.filter(({ target }) => target === name).map(({ question, test, answers }) => ({ question, test, answers: [...answers] })),
        controls: records.filter(({ question }) => question === name).map(({ target, test, answers }) => ({
          show: target,
          test,
          answers: [...answers],
          otherConditions: records.filter((other) => other.target === target && other.question !== name).map((other) => ({ question: other.question, test: other.test, answers: [...other.answers] })),
        })),
      };
    }),
    controls: fields.filter((one) => controls.has(one.name) && !isMultiRow(one.field.controlType)).map(shown),
    index: sectionPlace(build, section.id).index,
  };
}
