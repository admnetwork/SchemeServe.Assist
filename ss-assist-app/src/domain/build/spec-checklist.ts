import { convertMarks } from "../ingest/convert-marks";
import { answerType } from "./spec-answer-types";
import { headingText, isContent, type SpecSection } from "./spec-sections";
import { listInNote, readList } from "./spec-texts";

// The checklist of a specification (slice 11 Task 33): each question that a clear table asks for. The compare of a build
// (spec-compare.ts) and the changes of code (spec-required.ts) use it. No model gives a value of it.
//
// Code reads a Markdown table only: a row of headings, a row of dashes, and the rows. This is the form of a specification in
// Markdown and of a converted DOCX. The transcript of a PDF has no such table, so its whole text is not read.
//
// A table is a list of questions when its headings say so (HEADINGS). The words of its rows have no effect.
// 1. A heading of "question" is enough when each other heading is also a known one, or when the table has a column for the
//    type, the required setting, the options, or the condition. "Question | Answer | Outcome" is then not a list of
//    questions, because it can be a list of rules.
// 2. A heading of "field" is less clear, because a report also has fields. It needs a column for the type, the required
//    setting, or the answer that a declaration needs.
//
// Nothing is lost silently. The text, the tables, and the rows that give no item are in notRead of their section. The words
// of a cell that code does not use are in other of the item.

export type RequiredSetting = "required" | "optional" | "conditional";

export type ChecklistItem = {
  // "<section id>/item:<n>", from 1.
  id: string;
  sectionId: string;
  ref: string | null;
  text: string;
  // The answer type in the words of the specification.
  type: string | null;
  // The answers that the table lists, or null when it gives no list that code can read with certainty.
  options: string[] | null;
  // null when the table does not give the setting, or gives it in words that code does not know.
  required: RequiredSetting | null;
  // The words of the condition that shows the question.
  condition: string | null;
  notes: string | null;
  // The cells that code does not use, with their headings.
  other: { heading: string; text: string }[];
};

// - text: the text outside the tables.
// - table: a table that is not a clear list of questions.
// - row: a row of a list of questions with no clear question, such as the heading of a group or a row with too many cells.
export type NotRead = { kind: "text" | "table" | "row"; text: string };
export type ChecklistSection = { sectionId: string; title: string; items: ChecklistItem[]; notRead: NotRead[] };
// One entry for each section of the specification, in order.
export type Checklist = { sections: ChecklistSection[] };

// The headings that code knows, in lower case with no text in brackets and no punctuation. Of two headings with one role,
// the table uses the one that comes first here.
const HEADINGS = {
  question: ["question", "questions", "question text", "question wording", "question label"],
  field: ["field", "field name", "field label", "data item", "declaration", "statement"],
  ref: ["ref", "ref no", "reference", "question ref", "question no", "question number", "question id", "no", "number", "id", "#"],
  type: ["answer type", "question type", "type of answer", "response type", "field type", "input type", "control type", "data type", "type", "answer format", "format", "control"],
  required: ["required", "is required", "mandatory", "compulsory", "required/optional", "mandatory/optional", "m/o", "m/o/c"],
  options: ["options", "answer options", "response options", "dropdown options", "list options", "choices", "possible answers", "allowed values", "permitted values", "list values"],
  condition: ["condition", "conditions", "display condition", "show when", "show if", "shown when", "shown if", "displayed when", "visible when", "visible if", "asked when", "asked if", "conditional on", "depends on", "dependency"],
  // The answer that a declaration needs. It is not the required setting.
  answer: ["required answer", "expected answer", "acceptable answer"],
  notes: ["notes", "note", "comments", "comment", "remarks", "guidance", "additional information"],
} as const;
type Role = keyof typeof HEADINGS;
const ROLES = Object.keys(HEADINGS) as Role[];

const DELIMITER_ROW = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

const headingKey = (cell: string) => cell.toLowerCase().replace(/\([^()]*\)/g, " ").replace(/[^\p{L}\p{N}#/]+/gu, " ").replace(/\s*\/\s*/g, "/").trim();

// The text of a cell without its Markdown marks. A mark around only a part of the cell stays.
function cellText(cell: string): string {
  const text = cell.replace(/<br\s*\/?>/gi, "\n").trim();
  const wrapped = /^(\*\*|__|`)(.+)\1$/s.exec(text);
  return (wrapped === null || wrapped[2]!.includes(wrapped[1]!) ? text : wrapped[2]!).replace(/\\([!-/:-@[-`{-~])/g, "$1").trim();
}

function cellsOf(row: string): string[] {
  const inner = row.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "");
  return inner.split(/(?<!\\)\|/).map(cellText);
}

type Table = { headings: string[]; rows: string[]; lines: string[] };
type Part = { text: string } | { table: Table };

// The tables of the lines, and the text between them.
function partsOf(lines: readonly string[]): Part[] {
  const parts: Part[] = [];
  let open: string[] = [];
  const close = () => {
    if (open.some(isContent)) parts.push({ text: open.join("\n").trim() });
    open = [];
  };
  for (let at = 0; at < lines.length; at += 1) {
    const delimiter = lines[at + 1] ?? "";
    if (!lines[at]!.includes("|") || !delimiter.includes("|") || !DELIMITER_ROW.test(delimiter)) {
      open.push(lines[at]!);
      continue;
    }
    close();
    const end = lines.findIndex((line, index) => index > at + 1 && !line.includes("|"));
    const all = lines.slice(at, end === -1 ? lines.length : end);
    // A converted table can have empty headings, with the real headings in its first row.
    const isEmpty = cellsOf(all[0]!).every((cell) => cell === "") && all.length > 2;
    parts.push({ table: { headings: cellsOf(all[isEmpty ? 2 : 0]!), rows: all.slice(isEmpty ? 3 : 2), lines: all } });
    at += all.length - 1;
  }
  close();
  return parts;
}

type Columns = Partial<Record<Role, number>>;

// The place of each role in a list of questions, or null when the table is not one.
function columnsOf(headings: readonly string[]): Columns | null {
  const keys = headings.map(headingKey);
  const placeOf = (role: Role) => HEADINGS[role].map((heading) => keys.indexOf(heading)).find((place) => place !== -1);
  const columns: Columns = Object.fromEntries(ROLES.flatMap((role) => (placeOf(role) === undefined ? [] : [[role, placeOf(role)]])));
  const has = (...roles: Role[]) => roles.some((role) => columns[role] !== undefined);
  if (has("question")) return has("type", "required", "options", "condition") || keys.every((key) => ROLES.some((role) => (HEADINGS[role] as readonly string[]).includes(key))) ? columns : null;
  return has("field") && has("type", "required", "answer") ? columns : null;
}

const REQUIRED_WORDS = ["yes", "y", "required", "mandatory", "m", "compulsory", "always", "true", "✓", "✔"];
const OPTIONAL_WORDS = ["no", "n", "optional", "o", "not required", "not mandatory", "false"];
const CONDITIONAL = /^(?:conditional(?:ly required)?|cond|c)\b[\s:,.(–—-]*(.*?)\)?$/is;
const REQUIRED_WHEN = /^(?:(?:yes|y|required|mandatory)\b[\s:,(–—-]*)?((?:only )?(?:if|when|where)\b.*?)\)?$/is;

function readRequired(cell: string): { required: RequiredSetting | null; condition: string | null } {
  const key = cell.toLowerCase().replace(/[.*]+$/, "").trim();
  if (REQUIRED_WORDS.includes(key)) return { required: "required", condition: null };
  if (OPTIONAL_WORDS.includes(key)) return { required: "optional", condition: null };
  const words = (CONDITIONAL.exec(cell) ?? REQUIRED_WHEN.exec(cell))?.[1];
  return words === undefined ? { required: null, condition: null } : { required: "conditional", condition: words === "" ? null : words };
}

const NO_CONDITION = /^(|-|–|—|none|no|n\/a|always|not applicable)$/i;
const CONDITION_WORDS = /\b(if|when|where|unless|only for)\b|^(required|mandatory|asked?|shown?|displayed|visible|needed|applies|applicable) (for|to|on|in)\b/i;
// What an underwriter does with an answer. Such a sentence can also have "if" or "unless".
const RULE_WORDS = /\b(refer(s|red|rals?)?|declin\w*|endorse\w*|loadings?|discounts?)\b/i;

// True when the words can limit when a question shows.
export function hasConditionWords(text: string): boolean {
  return CONDITION_WORDS.test(text);
}

// The words of the condition of a conditional question: the first sentence of the notes that gives one, or the start of the
// question, such as "If boarded, how many nights?".
function findCondition(notes: string, question: string): string | null {
  const sentences = notes.split(/(?<=[.;])\s+|\n/).map((sentence) => sentence.trim().replace(/[.;]$/, ""));
  return sentences.find((sentence) => hasConditionWords(sentence) && !RULE_WORDS.test(sentence)) ?? /^(?:if|when|where)\b[^,?]*(?=,)/i.exec(question)?.[0] ?? null;
}

const orNull = (text: string) => (text === "" ? null : text);

function itemOf(headings: readonly string[], cells: readonly string[], columns: Columns, place: Pick<ChecklistItem, "id" | "sectionId">): ChecklistItem {
  const cell = (role: Role) => (columns[role] === undefined ? "" : (cells[columns[role]] ?? ""));
  const text = cell("question") || cell("field");
  const type = orNull(cell("type"));
  const read = type === null ? null : answerType(type);
  const setting = readRequired(cell("required"));
  const notes = cell("notes");
  const given = NO_CONDITION.test(cell("condition")) ? null : cell("condition");
  const inColumn = readList(cell("options"));
  const options = inColumn ?? (read?.kind === "choice" ? ((read.detail === null ? null : readList(read.detail)) ?? listInNote(notes)) : null);
  const used: Role[] = ["question", "ref", "type", "notes", "condition"];
  if (columns.question === undefined) used.push("field");
  if (setting.required !== null) used.push("required");
  if (inColumn !== null) used.push("options");
  const usedPlaces = used.map((role) => columns[role]);
  return {
    ...place,
    ref: orNull(cell("ref")),
    text,
    type,
    options,
    required: setting.required,
    condition: given ?? setting.condition ?? (setting.required === "conditional" ? findCondition(notes, text) : null),
    notes: orNull(notes),
    other: headings.flatMap((heading, index) => (usedPlaces.includes(index) || (cells[index] ?? "") === "" ? [] : [{ heading, text: cells[index]! }])),
  };
}

// True when a row gives a clear question. A row that has only the text of the question, in a table with more columns that
// describe it, can be the heading of a group.
function isQuestionRow(headings: readonly string[], cells: readonly string[], columns: Columns): boolean {
  const place = columns.question ?? columns.field!;
  if (cells.length > headings.length || !/[\p{L}\p{N}]/u.test(cells[place] ?? "")) return false;
  const describes = columns.type !== undefined || columns.required !== undefined;
  return !describes || cells.some((cell, index) => index !== place && cell !== "");
}

function readSection({ id: sectionId, title }: SpecSection, lines: readonly string[]): ChecklistSection {
  const heading = lines.findIndex((line) => headingText(line) === title);
  const items: ChecklistItem[] = [];
  const notRead: NotRead[] = [];
  for (const part of partsOf(lines.filter((_, index) => index !== heading))) {
    if ("text" in part) {
      notRead.push({ kind: "text", text: part.text });
      continue;
    }
    const { headings, rows, lines: all } = part.table;
    const columns = columnsOf(headings);
    if (columns === null) {
      notRead.push({ kind: "table", text: all.join("\n").trim() });
      continue;
    }
    for (const row of rows) {
      const cells = cellsOf(row);
      if (isQuestionRow(headings, cells, columns)) items.push(itemOf(headings, cells, columns, { id: `${sectionId}/item:${items.length + 1}`, sectionId }));
      else if (cells.some((cell) => cell !== "")) notRead.push({ kind: "row", text: row.trim() });
    }
  }
  return { sectionId, title, items, notRead };
}

// The checklist of the sections of one text, in order. The lines that the convert route adds are not content
// (convert-marks.ts), and code must see the lines of the whole text to find them.
export function specChecklist(sections: readonly SpecSection[]): Checklist {
  const linesOf = ({ text }: SpecSection) => text.replace(/\n$/, "").split("\n").map((line) => line.replace(/\r$/, ""));
  const marks = convertMarks(sections.flatMap(linesOf));
  let at = 0;
  return {
    sections: sections.map((section) => {
      const lines = linesOf(section).filter(() => !marks[at++]);
      return readSection(section, lines);
    }),
  };
}
