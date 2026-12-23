import type { ActurisBuild } from "./acturis-build";
import { ANSWERS_SHEET } from "./acturis-read";
import { isLongList } from "./choices";
import { countParts, coverageOf, type Coverage, type CoverageError, type CoverageErrorKind, type PartCount, type UnitRecord } from "./coverage";
import { ANSWER_REASONS, keyOf, lookupAnswers, type AnswerRecord } from "./lookups";
import { triggerCoverage, triggerIds } from "./triggers";
import { placeOf, rowAccount, unitId, type ActurisSource, type QuestionUnit, type UnitSheet } from "./units";
import { RISK_CAPTURE_SHEET } from "./xlsx";

// The coverage of a whole Acturis build (slice 11 Task 14): the questions, the answer rows of the long lists, and the
// triggers, each with its own counts. The build view (Task 15) and the choices view (Task 25) show it.
//
// The units to check come from the source only, so a build that leaves something out cannot make the check smaller. The
// total of each kind does not depend on the choices. A record that says "built" counts only when the set and the lookups
// of the build hold the unit.
//
// A row that the reader refused is a failed unit of the questions. The read gives no triggers for such a row, so only the
// failed unit shows that triggers can be missing. It blocks the import.

export type CoverageKind = "question" | "answer" | "trigger";

// The place of a source unit, for a view.
type UnitPlace = {
  kind: CoverageKind;
  // The unit id of the question, or of the refused row.
  questionId: string;
  // The first row of the unit. For a trigger, it is the row of its question.
  sheet: UnitSheet;
  row: number;
  // Empty when the read does not know the place of the part. part is then the name in the row, which can be empty.
  partPath: string[];
  part: string;
  // Empty for a row with no question.
  question: string;
};

// text is the text of the answer or of the trigger. A question has none.
type SourceUnit = UnitPlace & { unitId: string; text?: string };

// A unit that is not built or failed.
export type OpenUnit = SourceUnit & Pick<UnitRecord, "state" | "reason">;

// The open units of one question with the same kind, state, and reason. sheet and row are the place of the first one.
export type OpenGroup = UnitPlace & Pick<UnitRecord, "state" | "reason"> & { count: number };

export type KindCoverage = Coverage & { parts: PartCount[] };

export type ActurisCoverage = {
  // One unit for each question row, and one for each group of answer rows that match no question row.
  questions: KindCoverage;
  // The answer rows of the questions with a long list, for each choice. The answers of another question have no unit of
  // their own: no lookup can hold them, and the state of the question is their state.
  answers: KindCoverage;
  triggers: KindCoverage;
  // Each open unit of the three kinds, in the order of the source. The answer rows and the triggers of a question come
  // after it. The answer rows that match no question row come last. A long list held as Text puts each of its answer rows
  // here, so the list can have thousands of units. Show openGroups first.
  open: OpenUnit[];
  // The open units, counted for each question and reason, in the order of the first unit.
  openGroups: OpenGroup[];
  // The answer to "does coverage block the import". Each failed unit and each error blocks. A unit that is not built with
  // a reason does not. The reasons are texts for the person. Equal faults are one text, with a count and the first place.
  importBlock: { blocked: boolean; reasons: string[] };
};

export const COVERAGE_FAULTS = {
  notInSet: "Assist has a fault: the built scheme does not have the question or a column of this row.",
  notInLookup: "Assist has a fault: the question has no lookup that holds this answer.",
} as const;

type Build = Pick<ActurisBuild, "set" | "items" | "records" | "answers" | "lookups" | "triggers">;

// Give it the source that made the build.
export function acturisCoverage(source: ActurisSource, build: Build): ActurisCoverage {
  const units = sourceUnits(source);
  const ofKind = (kind: CoverageKind) => units.filter((unit) => unit.kind === kind);
  const [questionUnits, answerUnits, triggerUnits] = [ofKind("question"), ofKind("answer"), ofKind("trigger")];
  const controls = controlsByUnit(build);

  // The refused rows come first, because coverageOf keeps the first record of a unit.
  const refused = source.failed.map(({ id, reason }): UnitRecord => ({ unitId: id, state: "failed", reason }));
  const built = build.records.map((record) => (record.state === "built" && !controls.has(record.unitId) ? failed(record.unitId, COVERAGE_FAULTS.notInSet) : record));
  const questions = withParts(coverageOf(idsOf(questionUnits), [...refused, ...built]), questionUnits);
  const failedQuestions = new Set(questions.units.filter((record) => record.state === "failed").map((record) => record.unitId));
  const answers = withParts(coverageOf(idsOf(answerUnits), checkedAnswers(answerUnits, build, controls, failedQuestions)), answerUnits);
  const triggers = withParts(triggerCoverage(source.units, build.triggers), triggerUnits);

  const openRecords = { question: openById(questions), answer: openById(answers), trigger: openById(triggers) };
  const open = units.flatMap((unit): OpenUnit[] => {
    const record = openRecords[unit.kind].get(unit.unitId);
    return record === undefined ? [] : [{ ...unit, state: record.state, reason: record.reason }];
  });
  const reasons = [
    ...failedReasons(open),
    // The account proves that the units hold each row of the sheets. coverageOf proves that each unit has a state.
    ...rowAccount(source).problems,
    ...errorReasons("question", questions.errors),
    ...errorReasons("answer", answers.errors),
    ...errorReasons("trigger", triggers.errors),
  ];
  return { questions, answers, triggers, open, openGroups: groupsOf(open), importBlock: { blocked: reasons.length > 0, reasons } };
}

function idsOf(units: readonly SourceUnit[]): string[] {
  return units.map((unit) => unit.unitId);
}

function failed(id: string, reason: string): UnitRecord {
  return { unitId: id, state: "failed", reason };
}

// The lookup of each question and column of a unit, or null for a control with no lookup. A unit with no item, or with an
// item that the set does not have, is not in the map.
function controlsByUnit({ set, items }: Build): Map<string, (string | null)[]> {
  const keyOfControl = (pageId: string | null, multiPage: string | null, formName: string | null) => JSON.stringify([pageId, multiPage, formName]);
  const inSet = new Map<string, string | null>();
  for (const page of set.questionPages) {
    for (const question of page.questions) {
      inSet.set(keyOfControl(page.questionPageId, null, question.formName), question.fileLookup ?? null);
      for (const column of question.columns) inSet.set(keyOfControl(page.questionPageId, question.formName, column.formName), column.fileLookup ?? null);
    }
  }
  const controls = new Map<string, (string | null)[]>();
  const missing = new Set<string>();
  for (const item of items) {
    const lookup = inSet.get(keyOfControl(item.pageId, item.multiPage ?? null, item.formName));
    for (const id of item.unitIds) {
      if (lookup === undefined) missing.add(id);
      else controls.set(id, [...(controls.get(id) ?? []), lookup]);
    }
  }
  for (const id of missing) controls.delete(id);
  return controls;
}

// The records of the answer rows, after two checks. Each answer row of a failed question is failed. An answer row that is
// built or merged is failed when no lookup of its question holds the answer.
function checkedAnswers(units: readonly SourceUnit[], build: Build, controls: ReadonlyMap<string, (string | null)[]>, failedQuestions: ReadonlySet<string>): UnitRecord[] {
  const byId = new Map(units.map((unit) => [unit.unitId, unit]));
  const held = new Map(build.lookups.map((lookup) => [lookup.sourceId, lookupAnswers(lookup)]));
  const isHeld = ({ lookupId, lookupRow }: AnswerRecord, unit: SourceUnit): boolean => {
    if (lookupId === undefined || lookupRow === undefined) return false;
    const answer = held.get(lookupId)?.get(lookupRow);
    const lookups = controls.get(unit.questionId) ?? [];
    return answer !== undefined && keyOf(answer.trim()) === keyOf(unit.text ?? "") && lookups.length > 0 && lookups.every((lookup) => lookup === String(lookupId));
  };
  const records = build.answers.map((record): UnitRecord => {
    const unit = byId.get(record.unitId);
    if (unit === undefined) return record;
    if (failedQuestions.has(unit.questionId)) return failed(record.unitId, ANSWER_REASONS.questionFailed);
    return (record.state === "built" || record.state === "merged") && !isHeld(record, unit) ? failed(record.unitId, COVERAGE_FAULTS.notInLookup) : record;
  });
  const given = new Set(build.answers.map((record) => record.unitId));
  const noRecord = units.filter((unit) => failedQuestions.has(unit.questionId) && !given.has(unit.unitId));
  return [...records, ...noRecord.map((unit) => failed(unit.unitId, ANSWER_REASONS.questionFailed))];
}

function withParts(coverage: Coverage, units: readonly SourceUnit[]): KindCoverage {
  const paths = new Map(units.map((unit) => [unit.unitId, unit.partPath]));
  return { ...coverage, parts: countParts(coverage.units, (record) => paths.get(record.unitId) ?? []) };
}

function openById(coverage: Coverage): Map<string, UnitRecord> {
  return new Map(coverage.open.map((record) => [record.unitId, record]));
}

function groupsOf(open: readonly OpenUnit[]): OpenGroup[] {
  const groups = new Map<string, OpenGroup>();
  for (const { unitId: _, text: __, ...unit } of open) {
    const key = JSON.stringify([unit.kind, unit.questionId, unit.state, unit.reason]);
    const group = groups.get(key);
    if (group === undefined) groups.set(key, { ...unit, count: 1 });
    else group.count += 1;
  }
  return [...groups.values()];
}

const KINDS: readonly CoverageKind[] = ["question", "answer", "trigger"];

const SHEET_NAMES: Readonly<Record<UnitSheet, string>> = { "risk-capture": RISK_CAPTURE_SHEET, "with-answers": ANSWERS_SHEET };

type Place = { sheet: UnitSheet; row: number };
type Noun = readonly [one: string, more: string];

// A unit of the questions in the answer sheet is a group of answer rows that match no question row.
function nounOf(kind: CoverageKind, place: Place | undefined): Noun {
  if (kind === "trigger") return ["trigger", "triggers"];
  if (kind === "answer") return ["answer row", "answer rows"];
  return place?.sheet === "with-answers" ? ["group of answer rows", "groups of answer rows"] : ["question row", "question rows"];
}

function countText(count: number, noun: Noun): string {
  return `${count.toLocaleString("en-GB")} ${noun[count === 1 ? 0 : 1]}`;
}

// The sentence that gives the place of the first unit, with a space before it. Empty when the place is not known.
function placeText(count: number, noun: Noun, place: Place | undefined): string {
  if (place === undefined) return "";
  return ` ${count === 1 ? `The ${noun[0]}` : "The first one"} is in row ${place.row} of the sheet "${SHEET_NAMES[place.sheet]}".`;
}

// One text for each different reason of the failed units of a kind.
function failedReasons(open: readonly OpenUnit[]): string[] {
  return KINDS.flatMap((kind) => {
    const groups = new Map<string, { count: number; first: OpenUnit }>();
    for (const unit of open) {
      if (unit.kind !== kind || unit.state !== "failed") continue;
      const group = groups.get(unit.reason ?? "");
      if (group === undefined) groups.set(unit.reason ?? "", { count: 1, first: unit });
      else group.count += 1;
    }
    return [...groups].map(([reason, { count, first }]) => {
      const noun = nounOf(kind, first);
      return `${countText(count, noun)} failed. ${reason}${placeText(count, noun, first)}`;
    });
  });
}

const ERROR_TEXT: Readonly<Record<CoverageErrorKind, (units: string) => string>> = {
  "repeated-unit": (units) => `Assist has a fault: it counted ${units} more than one time.`,
  "unknown-unit": (units) => `Assist has a fault: it gave a state to ${units} that it did not expect.`,
  twice: (units) => `Assist has a fault: it gave ${units} more than one state.`,
};

// One text for each kind of error, with the count of the different units.
function errorReasons(kind: CoverageKind, errors: readonly CoverageError[]): string[] {
  return (Object.keys(ERROR_TEXT) as CoverageErrorKind[]).flatMap((error) => {
    const ids = [...new Set(errors.filter((item) => item.kind === error).map((item) => item.unitId))];
    if (ids.length === 0) return [];
    const place = placeOf(ids[0]);
    const noun = nounOf(kind, place);
    return [`${ERROR_TEXT[error](countText(ids.length, noun))}${placeText(ids.length, noun, place)}`];
  });
}

// Every unit of the source, in the order of the source.
function sourceUnits(source: ActurisSource): SourceUnit[] {
  const read = source.units.map((unit) => ({ sheet: "risk-capture" as const, row: unit.row, units: unitsOf(unit) }));
  const refused = source.failed.map(({ id, sheet, questionRow, answerRows, partPath, part, question }) => {
    const row = questionRow ?? answerRows[0];
    return { sheet, row, units: [{ kind: "question", unitId: id, questionId: id, sheet, row, partPath, part, question } satisfies SourceUnit] };
  });
  const sheetOrder = (sheet: UnitSheet) => (sheet === "risk-capture" ? 0 : 1);
  return [...read, ...refused].sort((a, b) => sheetOrder(a.sheet) - sheetOrder(b.sheet) || a.row - b.row).flatMap((item) => item.units);
}

// A question, its answer rows when it has a long list, and its triggers.
function unitsOf(unit: QuestionUnit): SourceUnit[] {
  const place = { questionId: unit.id, partPath: unit.partPath, part: unit.partPath[unit.partPath.length - 1] ?? "", question: unit.question };
  const own = { sheet: "risk-capture", row: unit.row, ...place } as const;
  const answerRows = isLongList(unit) ? unit.answerRows : [];
  return [
    { kind: "question", unitId: unit.id, ...own },
    ...answerRows.map(({ row, answer }): SourceUnit => ({ kind: "answer", unitId: unitId("with-answers", row), sheet: "with-answers", row, ...place, text: answer.trim() })),
    ...triggerIds(unit).map((id, index): SourceUnit => ({ kind: "trigger", unitId: id, ...own, text: unit.triggers[index] })),
  ];
}
