import type { QuestionPageRows, QuestionRow } from "../../domain/ingest/all-questions";
import type { Decision } from "../../domain/ingest/resolve";
import { answerFormProblem } from "../../domain/ingest/manual-rows";
import { NOT_TICKED_TEXT } from "../../domain/ingest/review";
import { upper } from "../../domain/ingest/rule-match";
import type { InPlayResult } from "../../domain/ingest/in-play";
import { isPlaceholder } from "../../domain/ingest/set-behaviour";
import { TICKED } from "../../domain/ingest/tick-box";
import type { AnswerSource } from "../../domain/quote/quote-answers";
import { plainText } from "../plain-text";

// The words and the logic of the list "All questions": the answer line, the search, and the answers of one save.

export const ALL_QUESTIONS_TEXT = {
  title: (count: number) => `All questions (${count})`,
  note: "Each question that the answers bring into play. You can change any answer.",
  find: "Find a question or an answer",
  none: "No question in play has this text.",
  noAnswer: "No answer",
  emptied: "No answer (you)",
  change: "Change",
  changeOf: (name: string) => `Change the answer of ${name}`,
  save: "Save",
  cancel: "Cancel",
  clear: "Remove the answer",
  takeBack: "Take back my answer",
  saved: (name: string) => `Saved your answer of ${name}.`,
  tookBack: (name: string) => `Took back your answer of ${name}.`,
  status: "Answer changes",
} as const;

export const ANSWER_SOURCE_TEXT: Record<AnswerSource, string> = {
  person: "you",
  fact: "from the submission",
  clef: "Clef",
  derived: "worked out by code",
  convention: "a convention of the scheme",
  request: "from the quote request",
  case: "from the case",
  default: "the scheme default",
};

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export function titleOf(row: QuestionRow): string {
  const text = plainText(row.text) || row.formName;
  return row.rowNumber === null ? text : `${text}, row ${row.rowNumber}`;
}

// The option labels of each question, by its form name in upper case.
type Labels = ReadonlyMap<string, ReadonlyMap<string, string>>;

// The answer as the person reads it, or "" for no answer.
function shownValue(row: QuestionRow, all: Labels): string {
  const labels = all.get(upper(row.formName));
  const values = row.parts.map((part) => {
    const value = row.values[part.name] ?? "";
    if (part.control.kind === "tick") return value === "" ? (row.source === null ? "" : NOT_TICKED_TEXT) : value === TICKED ? "Ticked" : value;
    return labels?.get(value) ?? value;
  });
  return values.filter((value) => value !== "").join(", ");
}

export function answerText(row: QuestionRow, labels: Labels): string {
  const shown = shownValue(row, labels);
  if (shown !== "") return `${shown} (${ANSWER_SOURCE_TEXT[row.source ?? "default"]})`;
  return row.byPerson ? ALL_QUESTIONS_TEXT.emptied : ALL_QUESTIONS_TEXT.noAnswer;
}

export const DEFAULTS_KEPT_TEXT = {
  title: "Kept at the scheme default",
  count: (count: number, checked: boolean) => `${count} kept at the scheme default${checked ? ", checked by you" : ""}`,
  counts: (count: number, checked: boolean) => (checked ? `(${count}, checked by you)` : `(${count})`),
  note: "No fact gives an answer to these questions, so each one kept the default of the scheme. Check them. They do not block Confirm.",
  accept: "I checked all of these",
  accepted: (count: number) => `Marked ${count} ${count === 1 ? "answer" : "answers"} as checked.`,
  undo: "Undo",
  undone: "Took back the mark.",
  change: "Change",
  changeOf: (title: string) => `Change the default answer of ${title}`,
} as const;

export type KeptPage = { pageId: string; title: string; items: { row: QuestionRow; title: string; value: string }[] };

// The questions in play whose answer is only the scheme default, by page. openNames are the answer names of the open
// decisions, which ask the person already. A placeholder, such as "- Select -", is no answer.
export function defaultsKept(pages: readonly QuestionPageRows[], openNames: readonly string[], labels: Labels): KeptPage[] {
  const open = new Set(openNames.map((name) => name.toLowerCase()));
  return pages.flatMap((page) => {
    const items = page.rows.flatMap((row) => {
      if (row.source !== "default" || row.byPerson || answerNames(row).some((name) => open.has(name.toLowerCase())) || open.has(row.name.toLowerCase())) return [];
      const value = shownValue(row, labels);
      return value === "" || row.parts.every((part) => isPlaceholder(row.values[part.name] ?? "")) ? [] : [{ row, title: titleOf(row), value }];
    });
    return items.length === 0 ? [] : [{ pageId: page.pageId, title: page.title, items }];
  });
}

// The answer names that the open decisions ask for. The name of an "answers" decision is the label of its fact, so its
// questions come from its picks.
export function askedNames(decisions: readonly Decision[]): string[] {
  return decisions.flatMap((decision) => [
    decision.name,
    ...decision.parts.map((part) => part.name),
    ...(decision.kind === "answers" ? decision.picks.flatMap((pick) => [pick.name, ...pick.parts.map((part) => part.name), ...pick.answers.map((answer) => answer.name)]) : []),
  ]);
}

// True when the person checked each answer of the group as it is now. A new question or another value is not checked.
export function isChecked(pages: readonly KeptPage[], checked: Readonly<Record<string, string>>): boolean {
  return Object.entries(keptAnswers(pages)).every(([name, value]) => checked[name] === value);
}

// The values of the group by answer name.
export function keptAnswers(pages: readonly KeptPage[]): Record<string, string> {
  return Object.fromEntries(pages.flatMap((page) => page.items.flatMap(({ row }) => Object.entries(row.values).filter(([, value]) => value !== ""))));
}

// Every question in play by its answer name.
export function questionsByName(pages: readonly QuestionPageRows[]): Map<string, QuestionRow> {
  return new Map(pages.flatMap((page) => page.rows.map((row) => [row.name.toLowerCase(), row] as const)));
}

export function questionOf(questions: ReadonlyMap<string, QuestionRow>, name: string | null): QuestionRow | undefined {
  return name === null ? undefined : questions.get(name.toLowerCase());
}

// The question text of an answer name, with the label of its part, or null when the question is not in the list. The check can
// name a question, a part, or the copy of a part (N8 of slice 19).
export function titleOfName(pages: readonly QuestionPageRows[], name: string): string | null {
  for (const row of pages.flatMap((page) => page.rows)) {
    if (same(row.name, name)) return titleOf(row);
    const part = row.parts.find((item) => [item.name, ...(item.copies ?? [])].some((own) => same(own, name)));
    if (part !== undefined) return part.label === null ? titleOf(row) : `${titleOf(row)}, ${part.label}`;
  }
  return null;
}

// The answer of the person that replaced the value of a fact, or undefined.
export function changedAnswer(row: QuestionRow, labels: Labels): string | undefined {
  return row.byPerson ? shownValue(row, labels) : undefined;
}

// The page and the row of a jump, or undefined when the question is not in play.
export function placeOf(pages: readonly QuestionPageRows[], name: string): { page: QuestionPageRows; row: QuestionRow } | undefined {
  for (const page of pages) for (const row of page.rows) if (same(row.name, name)) return { page, row };
  return undefined;
}

// The questions whose text, name, or answer holds the text.
export function questionsWith(pages: readonly QuestionPageRows[], text: string, labels: Labels): readonly QuestionPageRows[] {
  const wanted = text.trim().toLowerCase();
  if (wanted === "") return pages;
  return pages.flatMap((page) => {
    const rows = page.rows.filter((row) => [titleOf(row), row.name, shownValue(row, labels), ...Object.values(row.values)].some((item) => item.toLowerCase().includes(wanted)));
    return rows.length === 0 ? [] : [{ ...page, rows }];
  });
}

// The answer names of a question, with each copy, such as the email confirmation.
export function answerNames(row: QuestionRow): string[] {
  return row.parts.flatMap((part) => [part.name, ...(part.copies ?? [])]);
}

// True when a typed answer is not a number or a date that the check takes.
export function hasBadForm(row: QuestionRow, typed: Readonly<Record<string, string>>): boolean {
  return row.parts.some((part) => answerFormProblem(part.control, typed[part.name] ?? "") !== null);
}

// The question of the first row of a table, for the name of a column or of its part with no row.
export function firstRowOf(pages: readonly QuestionPageRows[], name: string): QuestionRow | undefined {
  const cell = `${name}_Row#0`;
  return pages.flatMap((page) => page.rows).find((row) => same(row.name, cell) || answerNames(row).some((own) => same(own, cell)));
}

// A table that the platform cannot check, and the questions in play whose answers show it.
export type TableCause = { table: string; causes: QuestionRow[] };

// names holds column names with no row. inPlay is the result for the answers that the check sent, with the reasons. The reason is
// that of the table itself, because the reason of a column can be another cell of the row. A table with no such reason
// always shows, so it is left out.
export function tableCausesOf(names: readonly string[], pages: readonly QuestionPageRows[], inPlay: InPlayResult): TableCause[] {
  const tables = new Map<string, QuestionRow[]>();
  for (const name of names) {
    const cell = firstRowOf(pages, name);
    const parent = inPlay.questions.find((question) => cell !== undefined && same(question.name, cell.name))?.parent;
    if (parent === undefined || parent === null || tables.has(parent)) continue;
    const reasons = inPlay.questions.find((question) => question.name === parent)?.shownBy ?? [];
    const rows = reasons.flatMap((reason) => reason.conditions.flatMap((condition) => placeOf(pages, condition.name)?.row ?? []));
    tables.set(parent, [...new Set(rows)]);
  }
  return [...tables].flatMap(([table, causes]) => (causes.length === 0 ? [] : [{ table, causes }]));
}
