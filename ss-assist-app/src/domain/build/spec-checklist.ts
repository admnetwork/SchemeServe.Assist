import { convertMarks } from "../ingest/convert-marks";
import { answerType } from "./spec-answer-types";
import { headingText, isContent, ownTitle, type SpecSection } from "./spec-sections";
import { resolveCondition } from "./spec-condition-text";
import { answersInNote, oneAnswer, plainWords, readAnswers, type AnswerList } from "./spec-texts";

// The checklist of a specification (slice 11 Task 33): each question that a clear table asks for. The compare of a build
// (spec-compare.ts) and the changes of code (spec-required.ts) use it. No model gives a value of it here. For a text with no table, a model
// call adds questions, and code marks and checks each one (spec-checklist-text.ts).
//
// Code reads a Markdown table only: a row of headings, a row of dashes, and the rows. This is the form of a specification in
// Markdown and of a converted DOCX. The transcript of a PDF has no such table, so its whole text is not read.
//
// A table is a list of questions when its headings say so (HEADINGS). The words of its rows have no effect.
// 1. A heading of "question" is enough when each other heading is also a known one, or when the table has a column for the
//    type or the required setting. "Question | Condition | Outcome" is then not a list of questions, because it can be a
//    list of rules.
// 2. A heading of "field" is less clear, because a report also has fields. It needs a column for the type, the required
//    setting, or the answer that a declaration needs.
// 3. A table with no type is not a list of questions when most of its questions are also in a table of the section that has
//    the types. It says something about these questions, such as a rule.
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
  // Words that can limit when the question applies, but code is not certain that they do. condition is then null.
  // canHide is true when the words can be about when to ask the question. Code then never makes it required.
  doubt?: { text: string; canHide: boolean };
  // How certain the options are (AnswerList in spec-texts.ts).
  optionsAre?: Pick<AnswerList, "isOpen" | "isFromNote">;
  // Present for a question that a model found in the text (spec-checklist-text.ts). quote has the words of the specification, and start
  // and end are their place in the text of all the sections. Such an item is less certain than a row of a table.
  // sentence has the whole sentence of the quote, and setting has the one that gives required.
  from?: { by: "model"; quote: string; start: number; end: number; sentence: string; setting?: string };
  // The form name of a question of the build that already asks for the fact, by the answer of a correction call (closeSame in spec-correct.ts).
  sameAs?: string;
  // The meaning of condition, when a model named it and code checked it. A row of a table has none (resolveCondition).
  shownBy?: { itemId: string; answers: string[] };
  // The later sentence of the specification that changed the question (spec-changes.ts). before has the old words, so that an answer that is only
  // there gives a fault. hasType and hasCondition are true when the sentence gives that part.
  // list has the later sentences about the question, when one of them changes the answers.
  changed?: { text: string; before: string; hasType?: true; hasCondition?: true; list?: string[] };
  // The sentence that says that each answer is needed, when it gives required (spec-needed.ts). canBeNeeded is true when such a sentence is not
  // certain, and no other words of the specification are about the setting.
  neededBy?: string;
  canBeNeeded?: true;
  // The words that say that the question is required, when code cannot read in which cases the specification asks it. required is then null.
  requiredWords?: string;
};

// - text: the text outside the tables.
// - table: a table that is not a clear list of questions.
// - row: a row of a list of questions with no clear question, such as the heading of a group or a row with too many cells.
export type NotRead = { kind: "text" | "table" | "row"; text: string };
// title is in the words of the specification, or empty (ownTitle in spec-sections.ts), because the compare reads conditions in it.
// isDivided is true for a section of a specification with no heading (spec-divide.ts).
export type ChecklistSection = { sectionId: string; title: string; items: ChecklistItem[]; notRead: NotRead[]; model?: TextRead; isDivided?: true };
// What the call that reads the text of a section gave. It is absent for a section that needs no such call.
// - refused: the questions of the model that code did not take. Their quote is not in the text, has other words, or is too long, or its
//   sentence says that the fact is not needed. two-times: the model gave the question already, at the same place and with other parts.
//   taken-back: a later sentence takes the question back. change-unclear: a later sentence changes it, and code cannot read how. changes-earlier: it
//   only changes a question of an earlier section, which has the change. no-ask: its sentence is about a document, a message, or a rule, and it asks
//   a person for nothing (spec-asks.ts). in-one-box: the text puts it in one question with other facts (spec-one-box.ts).
// - dropped: the parts of a question that the words of the specification do not support. A general part is a sentence about all questions.
//   setting is what the model read in the words for the required setting.
export type TextRead =
  | { state: "read"; refused: { text: string; why: "no-quote" | "other-words" | "long-quote" | "not-asked" | "two-times" | "taken-back" | "change-unclear" | "changes-earlier" | "no-ask" | "in-one-box"; sentence?: string }[]; dropped: { itemId: string; part: "options" | "required" | "general" | "condition" | "place"; text: string; setting?: RequiredSetting }[] }
  | { state: "failed"; why: string }
  | { state: "not-run" };
// One entry for each section of the specification, in order.
// needed has the sentences that say that each answer is needed (spec-needed.ts). sectionId is there when it can be about that section only.
export type Checklist = { sections: ChecklistSection[]; needed?: { text: string; isCertain: boolean; sectionId?: string }[] };

// The model says that such a question asks nothing, or that it is a part of another one.
const ASKS_NOTHING: ReadonlySet<string> = new Set(["not-asked", "taken-back", "changes-earlier", "no-ask", "in-one-box"]);
export const asksNothing = ({ why }: { why: string }): boolean => ASKS_NOTHING.has(why);

// The headings that code knows, in lower case with no text in brackets and no punctuation. Of two headings with one role,
// the table uses the one that comes first here.
const HEADINGS = {
  question: ["question", "questions", "question text", "question wording", "question label"],
  field: ["field", "field name", "field label", "data item", "declaration", "statement"],
  ref: ["ref", "ref no", "reference", "question ref", "question no", "question number", "question id", "no", "number", "id", "#"],
  type: ["answer type", "question type", "type of answer", "response type", "field type", "input type", "control type", "data type", "type", "answer format", "format", "control"],
  required: ["required", "is required", "mandatory", "compulsory", "required/optional", "mandatory/optional", "m/o", "m/o/c"],
  optional: ["optional", "is optional"],
  options: ["options", "answer options", "response options", "dropdown options", "list options", "choices", "possible answers", "allowed values", "permitted values", "list values"],
  condition: ["condition", "conditions", "display condition", "show when", "show if", "shown when", "shown if", "displayed when", "visible when", "visible if", "asked when", "asked if", "conditional on", "depends on", "dependency"],
  // The answer that a declaration needs. It is not the required setting.
  answer: ["required answer", "expected answer", "acceptable answer"],
  notes: ["notes", "note", "comments", "comment", "remarks", "guidance", "additional information"],
} as const;
type Role = keyof typeof HEADINGS;
const ROLES = Object.keys(HEADINGS) as Role[];

const DELIMITER_ROW = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

// A legend after a colon, such as "Mandatory: Y/N", is not a part of the heading.
const headingKey = (cell: string) => cell.toLowerCase().replace(/:.*$/s, "").replace(/\([^()]*\)/g, " ").replace(/[^\p{L}\p{N}#/]+/gu, " ").replace(/\s*\/\s*/g, "/").trim();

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
  if (has("question")) return has("type", "required", "optional") || keys.every((key) => ROLES.some((role) => (HEADINGS[role] as readonly string[]).includes(key))) ? columns : null;
  return has("field") && has("type", "required", "optional", "answer") ? columns : null;
}

const REQUIRED_WORDS = ["yes", "y", "required", "mandatory", "m", "compulsory", "always", "true", "✓", "✔"];
const OPTIONAL_WORDS = ["no", "n", "optional", "o", "not required", "not mandatory", "false"];
const CONDITIONAL = /^(?:conditional(?:ly required)?|cond|c)\b[\s:,.(–—-]*(.*?)\)?$/is;
const REQUIRED_WHEN = /^(?:(?:yes|y|required|mandatory)\b[\s:,(–—-]*)?((?:only )?(?:if|when|where)\b.*?)\)?$/is;

function readRequired(cell: string): { required: RequiredSetting | null; condition: string | null } {
  const key = cell.toLowerCase().replace(/[.*†]+$/, "").trim();
  if (REQUIRED_WORDS.includes(key)) return { required: "required", condition: null };
  if (OPTIONAL_WORDS.includes(key)) return { required: "optional", condition: null };
  const conditional = CONDITIONAL.exec(cell)?.[1];
  if (conditional !== undefined) return { required: "conditional", condition: conditional === "" ? null : conditional };
  const words = REQUIRED_WHEN.exec(cell)?.[1];
  return words === undefined || isNoAnswer(words) ? { required: null, condition: null } : { required: "conditional", condition: words };
}

const OPPOSITE: Readonly<Record<RequiredSetting, RequiredSetting>> = { required: "optional", optional: "required", conditional: "conditional" };

// The words of a condition column that limit nothing, such as "Always shown" or "All cases".
const NO_CONDITION = /^(|[-–—]+|none|no|n\/a|not applicable|(always|unconditional(ly)?)( \p{L}+)?|(all|any|every|each)( (cases?|times?|quotes?|quote types|types|business|policies|risks|customers|clients|applicants|proposers|circumstances|situations))?)\.?$/iu;
// A quote type is not an answer of a question.
const QUOTE_TYPES = /^((new business|renewals?|mta|mtas|mid[- ]?term adjustments?|adjustments?|cancellations?|nb|for|on|and|or|only|quotes?|cases?)[\s,&/.]*)+$/i;
// Words about the knowledge of the person, not about an answer, such as "if known" or "where applicable".
const NO_ANSWER = /^(?:only\s+)?(?:if|when|where|as)\s+(?:(?:it|they|this|there)\s+)?(?:(?:is|are)\s+)?(?:known|available|applicable|relevant|appropriate|possible|any|held|needed|necessary|required|supplied|provided|different)\.?$/i;
const isNoAnswer = (text: string) => NO_ANSWER.test(text.trim());

const CONDITION_WORDS = /\b(if|when|where|unless|only for|subject to|depend(?:s|ing) on|provided that|follow[- ]?up (?:to|of|from))\b|^(required|mandatory|asked?|shown?|displayed|visible|needed|applies|applicable) (for|to|on|in)\b/i;
// What an underwriter does with an answer. Such a sentence can also have "if" or "unless".
const RULE_WORDS = /\b(refer(s|red|rals?)?|declin\w*|endorse\w*|loadings?|discounts?)\b/i;

// True when the words can limit when a question shows.
export function hasConditionWords(text: string): boolean {
  return CONDITION_WORDS.test(text);
}

// True when the sentence says what an answer leads to, not when a question shows.
export function isRule(text: string): boolean {
  return RULE_WORDS.test(text);
}

// The words of the condition of a conditional question: the first sentence of the notes that gives one, or the start of the
// question, such as "If boarded, how many nights?".
function findCondition(notes: string, question: string): string | null {
  const sentences = notes.split(/(?<=[.;])\s+|\n/).map((sentence) => sentence.trim().replace(/[.;]$/, ""));
  return sentences.find((sentence) => hasConditionWords(sentence) && !RULE_WORDS.test(sentence)) ?? conditionAtStart(question);
}

// "When did you start, and why?" asks for the time, and it is not a condition.
function conditionAtStart(question: string): string | null {
  return /^(?:if|when|where)\b(?!\s+(?:is|are|was|were|do|does|did|will|would|can|could|has|have)\b)[^,?]*(?=,)/i.exec(question)?.[0] ?? null;
}

// A sentence about when to ask the question.
const ABOUT_ASKING = /\b(ask(ed)?|required?|show[ns]?|display(ed)?|visible|appl(y|ies)|applicable|needed|completed?|answer(ed)?|mandatory|relevant|follow[- ]?up)\b|^(only )?(if|when|where|unless|subject to|depend\w* on)\b/i;
// "If yes, ask K3" is about the answer of this question, so it says when to ask another one.
const ABOUT_OWN_ANSWER = /^(?:if|when|where)\s+(?:the answer is\s+|answered\s+)?["“']?(?:yes|no|so|not|ticked|selected)\b["”']?\s*[,:–-]\s*\S/i;
const HAS_IF = /\b(if|when|where|unless|subject to|depend\w* on|follow[- ]?up|only)\b/i;

// Words that let a person give no answer, or that name an answer of another question.
const LEFT_EMPTY = /\b(skip|omit|leave (it |this )?(blank|empty)|ignore)\b|=\s*["“']?(yes|no)\b/i;
// "Shop owners only". A list of answers, such as "Bells only, monitored", has a comma.
const FOR_SOME = /^[^,;:]+\bonly$/i;

// The doubt about a question that the table does not mark as conditional. "If the boat is let, who is the tenant?" is the text of the question, so it does not
// change what the cells say (cells):
// - condition: the row has a cell for the condition, so the text gives no doubt.
// - required: only the required cell says something. The text is then a line for the person, and the setting stays. But "If so" is about the question before it.
// - none: the text can be the condition.
function findDoubt(notes: string, question: string, cells: "condition" | "required" | "none"): ChecklistItem["doubt"] {
  const start = cells === "condition" ? null : conditionAtStart(question);
  if (start !== null && (cells === "none" || AFTER_ANOTHER.test(start))) return { text: start, canHide: !isNoAnswer(start) };
  const inNotes = doubtInNotes(notes);
  return inNotes ?? (start === null ? undefined : { text: start, canHide: false });
}
const AFTER_ANOTHER = /^(?:if|when|where) (?:so|yes|no|not)\b/i;

function doubtInNotes(notes: string): ChecklistItem["doubt"] {
  const sentences = notes.split(/(?<=[.;])\s+|\n/).map((sentence) => sentence.trim().replace(/[.;]$/, "")).filter((sentence) => (hasConditionWords(sentence) || LEFT_EMPTY.test(sentence) || FOR_SOME.test(sentence)) && !RULE_WORDS.test(sentence) && !ABOUT_OWN_ANSWER.test(sentence));
  const canHide = (sentence: string) => LEFT_EMPTY.test(sentence) || (ABOUT_ASKING.test(sentence) && HAS_IF.test(sentence));
  const text = sentences.find(canHide) ?? sentences[0];
  return text === undefined ? undefined : { text, canHide: canHide(text) };
}

// The words of a condition column. The heading "Condition" is also used for a limit on the answer, and the other headings,
// such as "Show when", are about when to ask the question.
function readConditionCell(cell: string, heading: string): Pick<ChecklistItem, "condition" | "doubt"> {
  if (NO_CONDITION.test(cell)) return { condition: null };
  if (QUOTE_TYPES.test(cell)) return { condition: null, doubt: { text: cell, canHide: false } };
  const isClear = !isNoAnswer(cell) && (!headingKey(heading).startsWith("condition") || headingKey(heading) === "conditional on" || hasConditionWords(cell) || /=|\bis\b|^(yes|no) to\b/i.test(cell));
  return isClear ? { condition: cell } : { condition: null, doubt: { text: cell, canHide: true } };
}

const orNull = (text: string) => (text === "" ? null : text);

function itemOf(headings: readonly string[], cells: readonly string[], columns: Columns, place: Pick<ChecklistItem, "id" | "sectionId">): ChecklistItem {
  const cell = (role: Role) => (columns[role] === undefined ? "" : (cells[columns[role]] ?? ""));
  const text = cell("question") || cell("field");
  const type = orNull(cell("type"));
  const read = type === null ? null : answerType(type);
  const asked = readRequired(cell("required") || cell("optional"));
  const setting = cell("required") === "" && asked.required !== null ? { ...asked, required: OPPOSITE[asked.required] } : asked;
  const notes = cell("notes");
  const given = readConditionCell(cell("condition"), headings[columns.condition ?? -1] ?? "");
  const inColumn = readAnswers(cell("options"));
  const isChoice = read?.kind === "choice" || read?.kind === "several";
  const list = inColumn ?? (isChoice ? ((read.detail === null ? null : readAnswers(read.detail)) ?? answersInNote(notes) ?? (read.kind === "choice" && read.detail !== null && type!.includes(":") ? oneAnswer(read.detail) : null)) : null);
  const { answers = null, ...optionsAre } = list ?? {};
  const used: Role[] = ["question", "ref", "type", "notes", "condition"];
  if (columns.question === undefined) used.push("field");
  // A mark after the setting, such as "Yes*", points to a text that code did not find.
  if (setting.required !== null && !/[*†]$/.test(cell("required"))) used.push("required", "optional");
  if (inColumn !== null) used.push("options");
  const usedPlaces = used.map((role) => columns[role]);
  const words = given.condition ?? setting.condition ?? (setting.required === "conditional" ? findCondition(notes, text) : null);
  const condition = words === null || (given.condition === null && isNoAnswer(words)) ? null : words;
  const doubt = condition !== null ? undefined : (given.doubt ?? (words === null ? findDoubt(notes, text, columns.condition !== undefined ? "condition" : setting.required !== null ? "required" : "none") : { text: words, canHide: true }));
  return {
    ...place,
    ref: orNull(cell("ref")),
    text,
    type,
    options: answers,
    required: setting.required,
    condition,
    notes: orNull(notes),
    other: headings.flatMap((heading, index) => (usedPlaces.includes(index) || (cells[index] ?? "") === "" ? [] : [{ heading, text: cells[index]! }])),
    ...(doubt === undefined ? {} : { doubt }),
    ...(Object.keys(optionsAre).length === 0 ? {} : { optionsAre }),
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

// True when the table has no type, and at least half of its questions are in a table of the section that has the types.
function isAboutOthers(table: Table, tables: readonly Table[]): boolean {
  const columns = columnsOf(table.headings);
  if (columns === null || columns.type !== undefined) return false;
  const textsOf = ({ headings, rows }: Table) => {
    const places = columnsOf(headings)!;
    return rows.map((row) => plainWords(cellsOf(row)[places.question ?? places.field!] ?? "")).filter((text) => text !== "");
  };
  const typed = new Set(tables.filter((other) => columnsOf(other.headings)?.type !== undefined).flatMap(textsOf));
  const own = textsOf(table);
  return own.length > 0 && own.filter((text) => typed.has(text)).length * 2 >= own.length;
}

function readSection(section: SpecSection, lines: readonly string[]): ChecklistSection {
  const [sectionId, title] = [section.id, ownTitle(section)];
  const heading = title === "" ? -1 : lines.findIndex((line) => headingText(line) === title);
  const items: ChecklistItem[] = [];
  const notRead: NotRead[] = [];
  const parts = partsOf(lines.filter((_, index) => index !== heading));
  const tables = parts.flatMap((part) => ("table" in part ? [part.table] : []));
  for (const part of parts) {
    if ("text" in part) {
      notRead.push({ kind: "text", text: part.text });
      continue;
    }
    const { headings, rows, lines: all } = part.table;
    const columns = isAboutOthers(part.table, tables) ? null : columnsOf(headings);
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
  return { sectionId, title, items, notRead, ...(section.isMadeTitle ? { isDivided: true } : {}) };
}

// The checklist of the sections of one text, in order. The lines that the convert route adds are not content
// (convert-marks.ts), and code must see the lines of the whole text to find them.
export function specChecklist(sections: readonly SpecSection[]): Checklist {
  const linesOf = ({ text }: SpecSection) => text.replace(/\n$/, "").split("\n").map((line) => line.replace(/\r$/, ""));
  const marks = convertMarks(sections.flatMap(linesOf));
  let at = 0;
  const read = sections.map((section) => readSection(section, linesOf(section).filter(() => !marks[at++])));
  return { sections: withClearDoubts(read) };
}

// The note of another question that says when to ask this one, such as "If yes, ask K2" in the row of K1. A row with its own
// condition or doubt names the other question for that, so it gives nothing here.
function noteFrom({ id, ref }: ChecklistItem, all: readonly ChecklistItem[]): string | null {
  if (ref === null || !/\p{L}.*\d|\d\.\d/u.test(ref)) return null;
  const names = new RegExp(`(?<![\\p{L}\\p{N}.])${ref.replace(/[^\p{L}\p{N}]/gu, "\\$&")}(?![\\p{L}\\p{N}]|\\.\\p{N})`, "iu");
  const found = all.find((other) => other.id !== id && other.condition === null && other.doubt === undefined && other.notes !== null && names.test(other.notes) && /\b(yes|no|if|when|where|unless|ask|opens?|shows?|leads? to)\b/i.test(other.notes) && !RULE_WORDS.test(other.notes));
  return found?.notes ?? null;
}

const ABOUT_SECTION = /\b(this|these|the following) (section|part|page|questions?|table|fields?)\b|\bthis (is|applies)\b/i;

// The words of the title, or of the text that code did not read, that can limit when all questions of the section show.
export function sectionLimit({ title, notRead }: ChecklistSection): string | null {
  const sentences = notRead.filter(({ kind }) => kind === "text").flatMap(({ text }) => text.split(/(?<=[.;!?])\s+|\n/).map((sentence) => sentence.trim()));
  const limits = (text: string) => hasConditionWords(text) && !RULE_WORDS.test(text);
  return limits(title) ? title : (sentences.find((sentence) => limits(sentence) && ABOUT_SECTION.test(sentence)) ?? null);
}

// A doubt that code can read as an answer of another question is a condition, such as "Only asked where K1 is Yes".
function withClearDoubts(sections: readonly ChecklistSection[]): ChecklistSection[] {
  const all = sections.flatMap(({ items }) => items);
  return sections.map((section) => ({
    ...section,
    items: section.items.map(({ doubt: own, ...item }) => {
      const words = item.condition === null && !own?.canHide ? (noteFrom(item, all) ?? sectionLimit(section)) : null;
      const doubt = words === null ? own : { text: words, canHide: true };
      if (doubt === undefined) return item;
      return doubt.canHide && resolveCondition(doubt.text, item, all) !== null ? { ...item, condition: doubt.text } : { ...item, doubt };
    }),
  }));
}
