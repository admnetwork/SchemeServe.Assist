import {
  ANSWER_TYPES,
  unitId,
  type ActurisCover,
  type ActurisSource,
  type AnswerRow,
  type AnswerType,
  type BlankRow,
  type FailedCode,
  type FailedUnit,
  type QuestionUnit,
} from "./units";
import { RISK_CAPTURE_SHEET, cellAt, sheetByName, type Sheet, type SheetRow, type Workbook } from "./xlsx";

export type { ActurisSource } from "./units";

// The read of an Acturis data-capture workbook into source units (slice 11 Task 6). Plan:
// docs/specs/doing/slice-11-build-from-specification-plan.md. The spec section "The Acturis workbook" gives the layout.
//
// - "Cover" gives the category, the policy type, and the product target. Each label is in a cell, and its value is
//   the next cell with text in the same row. A colon after the label is ignored.
// - "Risk capture" gives one row for each question, in order. Each row becomes one unit or one failed unit.
// - "Risk capture with answers" gives one row for each answer and trigger of a question. The rows of a question are
//   adjacent, and the questions are in the order of "Risk capture". The read matches the two sheets in order by the
//   repeat limits, the part path, the part, the question, and the answer type of each row.
// - "Risk Capture with ABI" is not read.
//
// The leading spaces of PART give the depth of the part, six for each step. The leading spaces of QUESTION give the
// depth of a question under another question. Such a question has a FOLLOWS trigger in the answer sheet.
//
// Every row of the two sheets is in one unit, one failed unit, or the list of blank rows. A row that the read cannot
// use is in a failed unit with a reason, and the read goes on with the next row. A reason holds fixed text only.
//
// Limit: when a question row has no answer rows and its key also occurs later, the match takes the nearer of the two
// explanations: the question row has no answer rows, or the answer rows before the match belong to no question row.
// With two question rows of the same key and the answer rows of only one of them, the earlier row gets the answer rows
// and the later row fails with no-answer-rows. The truth can be the opposite.

export const ANSWERS_SHEET = "Risk capture with answers";
export const COVER_SHEET = "Cover";

// Why the read refused the workbook:
// - no-risk-capture: the workbook has no "Risk capture" sheet.
// - no-answers-sheet: the workbook has no "Risk capture with answers" sheet.
// - missing-column: the header row of a sheet does not name a column that the read needs.
export type ActurisRefusal = "no-risk-capture" | "no-answers-sheet" | "missing-column";

export type ActurisRead = { ok: true; source: ActurisSource } | { ok: false; refusal: ActurisRefusal; reason: string };

const INDENT_STEP = 6;

const COLUMN = {
  min: "PART_MIN_INSTANCES",
  max: "PART_MAX_INSTANCES",
  part: "PART",
  question: "QUESTION",
  answer: "AVAILABLE_ANSWERS",
  type: "ANSWER_DATA_TYPE",
  follows: "FOLLOWS",
} as const;

type ColumnKey = keyof typeof COLUMN;
type Columns = Record<ColumnKey, number | undefined>;

const QUESTION_COLUMNS: readonly ColumnKey[] = ["min", "max", "part", "question", "type"];
const ANSWER_COLUMNS: readonly ColumnKey[] = ["min", "max", "part", "question", "answer", "type", "follows"];

const REASONS: Readonly<Record<FailedCode, string>> = {
  "no-part": "The row has no part.",
  "part-indent": "The spaces before the part are not a multiple of six.",
  "part-depth": "The part is more than one step deeper than the part above it.",
  "question-indent": "The spaces before the question are not a multiple of six.",
  "repeat-limits":
    "The repeat limits are not whole numbers, the maximum is below 1, or the minimum is above the maximum.",
  "answer-type": "The answer type is not one that the read knows.",
  "type-without-question": "The row has an answer type but no question.",
  "no-answer-rows": `The sheet "${ANSWERS_SHEET}" has no rows for this question.`,
  "answers-unsplit": "Identical question rows have answer rows that do not split evenly between them.",
  "orphan-answer-rows": `These answer rows match no row of the sheet "${RISK_CAPTURE_SHEET}".`,
};

const TYPE_BY_NAME: ReadonlyMap<string, AnswerType> = new Map(ANSWER_TYPES.map((type) => [typeName(type), type]));

// One row of either sheet, with the text of each column and the key that matches the two sheets.
type ParsedRow = {
  number: number;
  min: string;
  max: string;
  part: string;
  question: string;
  type: string;
  answer: string;
  follows: string;
  // The names of the parts above the part of the row.
  parents: string[];
  // A fault of the part that the walk of the parts found.
  partFault: FailedCode | undefined;
  key: string;
};

// Adjacent rows of one sheet with the same key.
type Run = { key: string; rows: ParsedRow[] };

export function readActurisWorkbook(workbook: Workbook): ActurisRead {
  const questionSheet = sheetByName(workbook, RISK_CAPTURE_SHEET);
  if (questionSheet === undefined) {
    return { ok: false, refusal: "no-risk-capture", reason: `The workbook has no "${RISK_CAPTURE_SHEET}" sheet.` };
  }
  const answerSheet = sheetByName(workbook, ANSWERS_SHEET);
  if (answerSheet === undefined) {
    return { ok: false, refusal: "no-answers-sheet", reason: `The workbook has no "${ANSWERS_SHEET}" sheet.` };
  }
  const questionColumns = columns(questionSheet, QUESTION_COLUMNS);
  const answerColumns = columns(answerSheet, ANSWER_COLUMNS);
  if (questionColumns === undefined || answerColumns === undefined) {
    const name = questionColumns === undefined ? RISK_CAPTURE_SHEET : ANSWERS_SHEET;
    return { ok: false, refusal: "missing-column", reason: `The sheet "${name}" does not have a column that the read needs.` };
  }

  const blank: BlankRow[] = [];
  const questionRows = parseRows(questionSheet, questionColumns, "risk-capture", blank);
  const answerRows = parseRows(answerSheet, answerColumns, "with-answers", blank);

  const units: QuestionUnit[] = [];
  const failed: FailedUnit[] = [];
  for (const [rows, answers] of match(runs(questionRows), runs(answerRows), failed)) {
    const unitAnswers = splitAnswers(rows.length, answers);
    rows.forEach((row, index) => {
      const share = unitAnswers === undefined ? (index === 0 ? answers : []) : unitAnswers[index];
      const fault = rowFault(row) ?? (unitAnswers === undefined ? "answers-unsplit" : undefined) ??
        (answers.length === 0 ? "no-answer-rows" : undefined);
      if (fault === undefined) units.push(unit(row, share));
      else failed.push(failedQuestion(row, share, fault));
    });
  }

  return {
    ok: true,
    source: {
      cover: readCover(sheetByName(workbook, COVER_SHEET)),
      units,
      failed,
      blank,
      counts: { questionRows: questionRows.rows + questionRows.blank, answerRows: answerRows.rows + answerRows.blank },
    },
  };
}

// The index of each column in the header row: the first row of the sheet. Undefined when a needed column is missing.
function columns(sheet: Sheet, needed: readonly ColumnKey[]): Columns | undefined {
  const header = sheet.rows[0]?.cells.map((cell) => cell.trim().toUpperCase()) ?? [];
  const result = {} as Columns;
  for (const key of Object.keys(COLUMN) as ColumnKey[]) {
    const index = header.indexOf(COLUMN[key]);
    result[key] = index < 0 ? undefined : index;
  }
  return needed.every((key) => result[key] !== undefined) ? result : undefined;
}

type ParsedSheet = { parsed: ParsedRow[]; rows: number; blank: number };

// The rows below the header row. A blank row goes to the blank list. The walk keeps the names of the open parts:
// a part at depth d closes every part at depth d or deeper. A part that is too deep, or whose spaces are not a
// multiple of six, gets a fault and does not open. So the rows under it also get a fault and never a wrong path.
function parseRows(sheet: Sheet, columns: Columns, which: "risk-capture" | "with-answers", blank: BlankRow[]) {
  const text = (row: SheetRow, key: ColumnKey) => {
    const index = columns[key];
    return index === undefined ? "" : cellAt(row, index);
  };
  const result: ParsedSheet = { parsed: [], rows: 0, blank: 0 };
  let open: string[] = [];
  const header = sheet.rows[0]?.number ?? 0;
  for (const row of sheet.rows) {
    if (row.number <= header) continue;
    if (row.cells.every((cell) => cell.trim() === "")) {
      blank.push({ sheet: which, row: row.number });
      result.blank += 1;
      continue;
    }
    result.rows += 1;
    const part = text(row, "part");
    const name = part.trim();
    const spaces = leadingSpaces(part);
    const depth = Math.floor(spaces / INDENT_STEP);
    let partFault: FailedCode | undefined;
    let parents: string[];
    if (name === "") {
      partFault = "no-part";
      parents = open;
    } else if (spaces % INDENT_STEP !== 0) {
      partFault = "part-indent";
      open = open.slice(0, depth);
      parents = open;
    } else if (depth > open.length) {
      partFault = "part-depth";
      parents = open;
    } else {
      parents = open.slice(0, depth);
      open = [...parents, name];
    }
    const parsed: Omit<ParsedRow, "key"> = {
      number: row.number,
      min: text(row, "min"),
      max: text(row, "max"),
      part,
      question: text(row, "question"),
      type: text(row, "type"),
      answer: text(row, "answer"),
      follows: text(row, "follows"),
      parents,
      partFault,
    };
    const key = JSON.stringify([parsed.min.trim(), parsed.max.trim(), parents, part, parsed.question, parsed.type.trim()]);
    result.parsed.push({ ...parsed, key });
  }
  return result;
}

function runs(sheet: ParsedSheet): Run[] {
  const result: Run[] = [];
  for (const row of sheet.parsed) {
    const last = result[result.length - 1];
    if (last !== undefined && last.key === row.key) last.rows.push(row);
    else result.push({ key: row.key, rows: [row] });
  }
  return result;
}

// Pairs each run of question rows with its run of answer rows, in order. A question run with no answer run gets no
// answer rows. An answer run that matches no question run becomes a failed unit.
function match(questions: Run[], answers: Run[], failed: FailedUnit[]): [ParsedRow[], ParsedRow[]][] {
  const pairs: [ParsedRow[], ParsedRow[]][] = [];
  let next = 0;
  questions.forEach((question, index) => {
    const found = indexOfKey(answers, question.key, next);
    if (found < 0) {
      pairs.push([question.rows, []]);
      return;
    }
    if (found > next) {
      // Either this question run has no answer rows, or the answer runs from next to found have no question run.
      const later = indexOfKey(questions, answers[next].key, index + 1);
      if (later >= 0 && later - index <= found - next) {
        pairs.push([question.rows, []]);
        return;
      }
      for (const orphan of answers.slice(next, found)) failed.push(orphanAnswers(orphan.rows));
    }
    pairs.push([question.rows, answers[found].rows]);
    next = found + 1;
  });
  for (const orphan of answers.slice(next)) failed.push(orphanAnswers(orphan.rows));
  return pairs;
}

function indexOfKey(runList: Run[], key: string, from: number): number {
  for (let index = from; index < runList.length; index += 1) if (runList[index].key === key) return index;
  return -1;
}

// The answer rows of each of count identical question rows: an even split in order. Undefined when the rows do not
// split evenly.
function splitAnswers(count: number, answers: ParsedRow[]): ParsedRow[][] | undefined {
  if (answers.length % count !== 0) return undefined;
  const size = answers.length / count;
  return Array.from({ length: count }, (_, index) => answers.slice(index * size, (index + 1) * size));
}

// The first fault of a question row that the row alone shows.
function rowFault(row: ParsedRow): FailedCode | undefined {
  if (row.partFault !== undefined) return row.partFault;
  if (leadingSpaces(row.question) % INDENT_STEP !== 0) return "question-indent";
  if (repeatLimits(row) === undefined) return "repeat-limits";
  const type = answerType(row.type);
  if (type === undefined) return "answer-type";
  if (type !== null && row.question.trim() === "") return "type-without-question";
  return undefined;
}

function repeatLimits(row: ParsedRow): { min: number; max: number } | undefined {
  const whole = /^\d+$/;
  const min = row.min.trim();
  const max = row.max.trim();
  if (!whole.test(min) || !whole.test(max)) return undefined;
  const limits = { min: Number(min), max: Number(max) };
  return limits.max >= 1 && limits.min <= limits.max ? limits : undefined;
}

// The answer type of the cell text. Null for an empty cell. Undefined for a type that the spec does not list.
// Case and runs of spaces are ignored.
function answerType(text: string): AnswerType | null | undefined {
  const name = typeName(text);
  return name === "" ? null : TYPE_BY_NAME.get(name);
}

function typeName(text: string): string {
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}

function unit(row: ParsedRow, answers: ParsedRow[]): QuestionUnit {
  const answerRows: AnswerRow[] = answers.map((answer) => ({ row: answer.number, answer: answer.answer, follows: answer.follows }));
  return {
    id: unitId("risk-capture", row.number),
    row: row.number,
    partPath: [...row.parents, row.part.trim()],
    depth: row.parents.length,
    questionDepth: leadingSpaces(row.question) / INDENT_STEP,
    question: row.question.trim(),
    // rowFault() found no fault, so both values are present.
    repeat: repeatLimits(row) ?? { min: 0, max: 0 },
    answerType: answerType(row.type) ?? null,
    answerRows,
    answers: distinct(answerRows.map((answer) => answer.answer)),
    triggers: distinct(answerRows.map((answer) => answer.follows)),
  };
}

function failedQuestion(row: ParsedRow, answers: ParsedRow[], code: FailedCode): FailedUnit {
  return {
    id: unitId("risk-capture", row.number),
    sheet: "risk-capture",
    questionRow: row.number,
    answerRows: answers.map((answer) => answer.number),
    code,
    reason: REASONS[code],
    part: row.part.trim(),
    question: row.question.trim(),
    partPath: knownPath(row),
    triggers: distinct(answers.map((answer) => answer.follows)),
  };
}

// The part path of a refused row, or an empty path when the part itself has a fault.
function knownPath(row: ParsedRow): string[] {
  return row.partFault === undefined ? [...row.parents, row.part.trim()] : [];
}

function orphanAnswers(rows: ParsedRow[]): FailedUnit {
  const first = rows[0];
  return {
    id: unitId("with-answers", first.number),
    sheet: "with-answers",
    questionRow: null,
    answerRows: rows.map((row) => row.number),
    code: "orphan-answer-rows",
    reason: REASONS["orphan-answer-rows"],
    part: first.part.trim(),
    question: first.question.trim(),
    partPath: knownPath(first),
    triggers: distinct(rows.map((row) => row.follows)),
  };
}

// The texts that are not empty, without leading and trailing spaces, each once, in order.
function distinct(texts: string[]): string[] {
  const result = new Set<string>();
  for (const text of texts) {
    const trimmed = text.trim();
    if (trimmed !== "") result.add(trimmed);
  }
  return [...result];
}

function leadingSpaces(text: string): number {
  return text.length - text.trimStart().length;
}

const COVER_LABELS: Readonly<Record<keyof ActurisCover, string>> = {
  category: "category",
  policyType: "policy type",
  productTarget: "product target",
};

function readCover(sheet: Sheet | undefined): ActurisCover {
  const cover: ActurisCover = { category: null, policyType: null, productTarget: null };
  if (sheet === undefined) return cover;
  for (const key of Object.keys(COVER_LABELS) as (keyof ActurisCover)[]) {
    for (const row of sheet.rows) {
      const label = row.cells.findIndex((cell) => cell.trim().replace(/\s*:$/, "").toLowerCase() === COVER_LABELS[key]);
      if (label < 0) continue;
      const value = row.cells.slice(label + 1).find((cell) => cell.trim() !== "");
      if (value !== undefined) {
        cover[key] = value.trim();
        break;
      }
    }
  }
  return cover;
}
