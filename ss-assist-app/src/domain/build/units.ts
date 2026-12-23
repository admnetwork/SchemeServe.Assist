// The source units of an Acturis data-capture workbook (slice 11 Task 6). Plan:
// docs/specs/doing/slice-11-build-from-specification-plan.md. A unit is one question row of the "Risk capture" sheet
// with its answer rows from the "Risk capture with answers" sheet. A row that the read cannot use is in a failed unit
// with the reason. Every row of both sheets is in exactly one unit, one failed unit, or the list of blank rows.
// rowAccount() proves this from the lists. Coverage (Task 14) cites each unit by its id.

// The sheet of a row: "risk-capture" is the "Risk capture" sheet, and "with-answers" is the
// "Risk capture with answers" sheet.
export type UnitSheet = "risk-capture" | "with-answers";

export const SHEET_NAMES: Readonly<Record<UnitSheet, string>> = { "risk-capture": "Risk capture", "with-answers": "Risk capture with answers" };

// The stable id of a unit: the sheet and the row number of its first row, such as "risk-capture:12".
export function unitId(sheet: UnitSheet, row: number): string {
  return `${sheet}:${row}`;
}

// The sheet and the row of an id that unitId() made, also at the start of a longer id. Undefined for another text.
export function placeOf(id: string): { sheet: UnitSheet; row: number } | undefined {
  const [, sheet, row] = /^(risk-capture|with-answers):(\d+)/.exec(id) ?? [];
  return sheet === undefined ? undefined : { sheet: sheet as UnitSheet, row: Number(row) };
}

// The answer types of the spec, in the spelling of the workbooks. The last two occur in Commercial Combined only.
export const ANSWER_TYPES = [
  "Drop Down",
  "Text",
  "Currency 0.dp",
  "Number 0.dp",
  "Percentage 2.dp",
  "Multiple Answers",
  "Power List",
  "Address",
  "Year",
  "Date",
  "Dynamic - Drop Down",
  "Dynamic - Multi Ans",
] as const;

export type AnswerType = (typeof ANSWER_TYPES)[number];

// One row of "Risk capture with answers". answer and follows keep the text of the cell, with its spaces.
export type AnswerRow = { row: number; answer: string; follows: string };

export type QuestionUnit = {
  id: string;
  // The row number in "Risk capture".
  row: number;
  // The names of the parts from the top part to the part of the row, without the leading spaces.
  partPath: string[];
  // The depth of the part: the leading spaces of PART divided by six. partPath has depth + 1 names.
  depth: number;
  // The depth of the question under another question: the leading spaces of QUESTION divided by six.
  questionDepth: number;
  // The question text without the leading and trailing spaces. Empty for a row with no question.
  question: string;
  // PART_MIN_INSTANCES and PART_MAX_INSTANCES.
  repeat: { min: number; max: number };
  // Null for a row with no type.
  answerType: AnswerType | null;
  // Every answer row of the question, in sheet order.
  answerRows: AnswerRow[];
  // The distinct answers that are not empty, without leading and trailing spaces, in sheet order.
  answers: string[];
  // The distinct FOLLOWS triggers that are not empty, without leading and trailing spaces, in sheet order.
  triggers: string[];
};

// Why the read cannot use a row:
// - no-part: the row has no part.
// - part-indent: the spaces before the part are not a multiple of six.
// - part-depth: the part is more than one step deeper than the part above it.
// - question-indent: the spaces before the question are not a multiple of six.
// - repeat-limits: a repeat limit is not a whole number, the maximum is below 1, or the minimum is above the maximum.
// - answer-type: the answer type is not one of ANSWER_TYPES.
// - type-without-question: the row has an answer type but no question.
// - no-answer-rows: "Risk capture with answers" has no rows for the question row.
// - answers-unsplit: identical adjacent question rows have answer rows that do not split evenly between them.
// - orphan-answer-rows: answer rows that match no question row.
export type FailedCode =
  | "no-part"
  | "part-indent"
  | "part-depth"
  | "question-indent"
  | "repeat-limits"
  | "answer-type"
  | "type-without-question"
  | "no-answer-rows"
  | "answers-unsplit"
  | "orphan-answer-rows";

export type FailedUnit = {
  id: string;
  sheet: UnitSheet;
  // The row number in "Risk capture". Null for orphan answer rows.
  questionRow: number | null;
  // The row numbers in "Risk capture with answers" that the failed unit holds.
  answerRows: number[];
  code: FailedCode;
  // Fixed text. It holds no cell text.
  reason: string;
  // The part and the question of the first row, without leading and trailing spaces, for the read view.
  part: string;
  question: string;
  // The names of the parts from the top part to the part of the row, as in QuestionUnit. Empty when the read does not know
  // the place of the part: no-part, part-indent, part-depth, and answer rows with such a fault.
  partPath: string[];
  // The distinct FOLLOWS triggers of the answer rows, as in QuestionUnit. The coverage counts them, so they are not lost
  // when the person marks the row as not built.
  triggers: string[];
};

// A row with no text in any cell.
export type BlankRow = { sheet: UnitSheet; row: number };

export type ActurisCover = { category: string | null; policyType: string | null; productTarget: string | null };

export type ActurisSource = {
  cover: ActurisCover;
  units: QuestionUnit[];
  failed: FailedUnit[];
  blank: BlankRow[];
  // The rows of each sheet below the header row, counted from the sheet.
  counts: { questionRows: number; answerRows: number };
};

export type SheetAccount = { total: number; units: number; failed: number; blank: number };

export type RowAccount = {
  // True when each row of both sheets is in exactly one place and the places hold every row.
  complete: boolean;
  questionRows: SheetAccount;
  answerRows: SheetAccount;
  // Fixed text for each fault that the check found. Each one is a fault of the read, and the person can see it.
  problems: string[];
};

// The check that every row of both sheets is in a unit, a failed unit, or the list of blank rows, and in one only.
export function rowAccount(source: ActurisSource): RowAccount {
  const problems: string[] = [];
  const question = tally(SHEET_NAMES["risk-capture"], source.counts.questionRows, problems);
  const answer = tally(SHEET_NAMES["with-answers"], source.counts.answerRows, problems);

  for (const unit of source.units) {
    question.add("units", unit.row);
    for (const row of unit.answerRows) answer.add("units", row.row);
  }
  for (const unit of source.failed) {
    if (unit.questionRow !== null) question.add("failed", unit.questionRow);
    for (const row of unit.answerRows) answer.add("failed", row);
  }
  for (const row of source.blank) (row.sheet === "risk-capture" ? question : answer).add("blank", row.row);

  const questionRows = question.finish();
  const answerRows = answer.finish();
  return { complete: problems.length === 0, questionRows, answerRows, problems };
}

function rowsText(count: number): string {
  return `${count} ${count === 1 ? "row" : "rows"}`;
}

function tally(sheetName: string, total: number, problems: string[]) {
  const seen = new Set<number>();
  const account: SheetAccount = { total, units: 0, failed: 0, blank: 0 };
  let repeated = 0;
  return {
    add(place: "units" | "failed" | "blank", row: number) {
      account[place] += 1;
      if (seen.has(row)) repeated += 1;
      seen.add(row);
    },
    finish(): SheetAccount {
      if (repeated > 0) problems.push(`Assist has a fault: it counted ${rowsText(repeated)} of the sheet "${sheetName}" more than one time.`);
      const counted = account.units + account.failed + account.blank;
      if (counted !== total) problems.push(`Assist has a fault: the sheet "${sheetName}" has ${rowsText(total)}, but Assist counted ${counted}.`);
      return account;
    },
  };
}
