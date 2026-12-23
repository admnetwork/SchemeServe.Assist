import { newQuestion } from "../change/apply";
import type { Question, QuestionOption, TableColumn } from "../question-set/types";
import { nestedRepeats, type PartRun, type PlacedUnits } from "./acturis-parts";
import type { BuildChoices, ChoiceProblem } from "./choices";
import type { AnswerType, QuestionUnit } from "./units";

// The repeated parts of an Acturis build (slice 11 Task 11): each part that becomes a MultiPage, its nested repeats, the
// choices of the person for them, and the MultiPage with its columns. docs/acturis-conventions.md gives the rules:
// repeated-part-multipage, multipage-own-page, nested-part-columns, nested-repeat-numbered, multipage-row-limit,
// multipage-key-question, multipage-link-text, and multipage-system-id.
//
// Source: ../SchemeServe.Core at 8274e3ec7. QSA is SchemeServe.QuestionSetsApi. SER is
// QSA/BLL/QuestionSetSerializerService.cs. TP is QSA/Models/SchemeServeObjects/TemplateParser.cs.

// A part that becomes a MultiPage. Compare parts by the PartRun object, because a path can occur again.
export type RepeatedPart = {
  run: PartRun;
  // The index of the section of its first question.
  section: number;
  units: QuestionUnit[];
  // The repeated parts inside it that the build can number, in sheet order.
  nested: PartRun[];
};

// The repeated parts, in sheet order.
export function repeatedParts(units: readonly QuestionUnit[], { byUnit }: PlacedUnits): RepeatedPart[] {
  const parts = new Map<PartRun, RepeatedPart>();
  for (const unit of units) {
    const place = byUnit.get(unit.id);
    if (place === undefined || place.repeated === null) continue;
    const part: RepeatedPart = parts.get(place.repeated) ?? { run: place.repeated, section: place.section, units: [], nested: [] };
    parts.set(place.repeated, part);
    part.units.push(unit);
    const inner = nestedRepeats(place);
    if (!place.unknown && inner.length === 1 && !part.nested.includes(inner[0])) part.nested.push(inner[0]);
  }
  return [...parts.values()];
}

// The repeat limit of the workbook. Each repeated part has one.
export function limitOf(run: PartRun): number {
  return run.max ?? 1;
}

export function nameOf(run: PartRun): string {
  return run.path[run.path.length - 1] ?? "";
}

// The rows of each MultiPage and the instances of each nested repeat, and each choice that the build cannot use. A
// part with no choice, or with a choice that the build cannot use, has the limit of the workbook. ambiguous holds each
// part that shares its first unit with another repeated part, so no choice can name it.
export function resolveRepeats(parts: readonly RepeatedPart[], choices: BuildChoices): { counts: ReadonlyMap<PartRun, number>; ambiguous: ReadonlySet<PartRun>; problems: ChoiceProblem[] } {
  const counts = new Map<PartRun, number>();
  const byFirstUnit = new Map<string, PartRun[]>();
  for (const run of parts.flatMap((part) => [part.run, ...part.nested])) {
    counts.set(run, limitOf(run));
    byFirstUnit.set(run.firstUnitId, [...(byFirstUnit.get(run.firstUnitId) ?? []), run]);
  }
  const problems: ChoiceProblem[] = [];
  for (const [partId, count] of Object.entries(choices.repeats ?? {})) {
    const runs = byFirstUnit.get(partId) ?? [];
    if (runs.length === 0) {
      problems.push({ kind: "unknown-part", partId, message: `A choice names the part ${partId}, which is not a repeated part that the build uses.` });
    } else if (runs.length > 1) {
      problems.push({ kind: "ambiguous-part", partId, message: `A choice names the part ${partId}, and more than one repeated part starts there. The limits of the workbook apply.` });
    } else if (!Number.isInteger(count) || count < 1 || count > limitOf(runs[0])) {
      const limit = limitOf(runs[0]);
      problems.push({ kind: "number-not-allowed", partId, message: `The part ${partId} cannot have the number ${String(count)}. Use a whole number from 1 to ${limit}. The limit of the workbook applies.` });
    } else counts.set(runs[0], count);
  }
  const ambiguous = new Set([...byFirstUnit.values()].filter((runs) => runs.length > 1).flat());
  return { counts, ambiguous, problems };
}

// The text of a column (question-text). A column of a nested part always names its part, and a column of a nested repeat
// also gives its instance. A column of the repeated part itself has only the text.
export function columnTexts({ run, units }: RepeatedPart): (unit: QuestionUnit, text: string, nested: PartRun | null, instance: number) => string {
  // Each nested part, and the parts above it inside the table.
  const paths = new Map<string, string[]>();
  for (const unit of units) {
    for (let end = run.path.length + 1; end <= unit.partPath.length; end += 1) {
      const path = unit.partPath.slice(run.path.length, end);
      paths.set(JSON.stringify(path), path);
    }
  }
  // The last names of the path, as few as no other nested part shares.
  const label = (path: readonly string[]): string => {
    for (let count = 1; count < path.length; count += 1) {
      const tail = path.slice(-count);
      const sharing = [...paths.values()].filter((other) => tail.every((name, at) => other[other.length - count + at] === name));
      if (sharing.length <= 1) return tail.join(" - ");
    }
    return path.join(" - ");
  };
  return (unit, text, nested, instance) => {
    if (nested !== null) {
      const below = unit.partPath.slice(nested.path.length);
      return `${[`${label(nested.path.slice(run.path.length))} ${instance}`, ...below].join(" - ")}: ${text}`;
    }
    const path = unit.partPath.slice(run.path.length);
    return path.length > 0 ? `${label(path)}: ${text}` : text;
  };
}

// The link that adds a row (multipage-link-text). It has no copy number.
export function linkTextOf(run: PartRun): string {
  return `Add another ${nameOf(run)}`;
}

// A new column always has a form name and a text. TableColumn allows null for a column that Core gives.
export type NewColumn = TableColumn & { formName: string; text: string };

// A built column of a MultiPage, with the question that it came from. repeats is true in a nested repeat.
export type KeyCandidate = { unit: QuestionUnit; column: NewColumn; repeats: boolean };

// The answer types that do not identify a row: the amounts and the numbers. A CheckBox of a Multiple Answers question
// does not identify a row either.
const NOT_KEY_TYPES: readonly (AnswerType | null)[] = ["Currency 0.dp", "Number 0.dp", "Percentage 2.dp", "Multiple Answers"];

// Make one column of a MultiPage its key question, and give it back (multipage-key-question). It is the first Address,
// then the first question that is not in NOT_KEY_TYPES. A question in a nested repeat is not used. When no question
// qualifies, it is the first column. The answer type of the source decides, so the choice of a type does not move the
// key. Undefined when the MultiPage has no column.
//
// Core marks the endorsements that are linked to the answer of the key question as deleted when the row is deleted
// (SchemeServe.QuoteApi/BLL/CaseRecordCreationService.cs:1401-1414). The read gives the key back (SER:762).
export function markKeyColumn(candidates: readonly KeyCandidate[]): KeyCandidate | undefined {
  const outside = candidates.filter((item) => !item.repeats);
  const key = outside.find(({ unit }) => unit.answerType === "Address") ?? outside.find(({ unit }) => !NOT_KEY_TYPES.includes(unit.answerType)) ?? candidates[0];
  if (key !== undefined) key.column.key = true;
  return key;
}

// A MultiPage that is on for each quote type. The row limit is MaxPageLimit (QSA/Models/QuestionSets/Question.cs:144),
// and the read gives it back (SER:652). The Mono editor requires the row limit and the link text of a MultiPage
// (../SchemeServe.Frontend.Mono/apps/questionseteditor/src/validations/question/index.ts:715-732).
export function newMultiPage(fields: { formName: string; text: string; linkText: string; rowLimit: number; columns: TableColumn[] }): Question {
  return {
    ...newQuestion({ formName: fields.formName, controlType: "MultiPage", text: fields.text, required: false }),
    linkText: fields.linkText,
    maxPageLimit: fields.rowLimit,
    columns: fields.columns,
  };
}

// A new column in Core's read form, so that the read-back after the save matches it.
// - The read sets most of the fields (SER:760-818). It joins the upload types to "", and a column with no default time
//   gets the time 0.
// - The read does not set the calculation or reOrdered. They keep the defaults of the class: ProRata and false
//   (QSA/Models/QuestionSets/TableColumn.cs:137, :145).
// - The save ignores the group of a column (SER:68-105), so the column has no group.
// - excludeValueFromMatrixPageRow is true for a column that shows on a quote, as in the reference scheme. The Mono editor
//   also sets it for a new question (../SchemeServe.Frontend.Mono/apps/questionseteditor/src/data/index.js:523). The
//   hidden columns of the reference scheme do not have it. Core leaves out a false value (TableColumn.cs:41-42).
// - The column has no key. markKeyColumn gives the key to one column of the MultiPage.
export function newColumn(fields: { formName: string; controlType: string; text: string; shown: boolean; options: QuestionOption[]; fileLookup?: string }): NewColumn {
  return {
    formName: fields.formName,
    required: false,
    resetIfHidden: false,
    sum: false,
    ...(fields.shown ? { excludeValueFromMatrixPageRow: true } : {}),
    controlType: fields.controlType,
    defaultTime: "00:00:00",
    options: fields.options,
    ...(fields.fileLookup === undefined ? {} : { fileLookup: fields.fileLookup }),
    text: fields.text,
    showOnFirstPremiumQuote: fields.shown,
    showOnMtaQuote: fields.shown,
    showOnRenewalQuote: fields.shown,
    cancellationCalculation: "ProRata",
    uploadTypes: "",
    reOrdered: false,
  };
}
