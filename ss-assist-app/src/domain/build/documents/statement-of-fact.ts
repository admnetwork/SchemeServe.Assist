import { plainText } from "../../change/system-id-references";
import { parseControlType } from "../../question-set/control-types";
import { isCorePage } from "../../question-set/core-page";
import { HIDDEN_TRIGGER_VALUE } from "../../question-set/row-facts";
import type { Question, QuestionPage, QuestionSet, TableColumn } from "../../question-set/types";
import { neverShows } from "../fixed-pages";
import { brokerRows } from "./broker";
import { toWrite, type Block, type DocumentLayout, type Row, type Section } from "./layout";
import { answerToken, isPlainId, type AnswerField, type TokenRefusal } from "./tokens";
import { singularOf } from "./words";

// The Statement of Fact of a question set: a section for each page, and a row for each question. Code makes all of it.

// - schemeserve-page: a page that SchemeServe makes, such as the calculations.
// - never-shows: no person ever sees the question.
// - excluded: the question set keeps it out of documents.
// - no-columns: a table with no columns.
export type LeftOutReason = TokenRefusal | "schemeserve-page" | "never-shows" | "excluded" | "no-columns";
// name is "<table>_<column>" for a column. For a table with no columns, it is the table.
export type LeftOutQuestion = { name: string; table: string | null; page: string; reason: LeftOutReason };
export type StatementOfFact = { layout: DocumentLayout; leftOut: LeftOutQuestion[] };
// The names of the questions that ask the broker to check something: the list added of withWarnings (warning-questions.ts). A name is
// "<table>_<column>" for a column.
export type PromptNames = ReadonlySet<string>;
export const NO_PROMPTS: PromptNames = new Set();
// reliance is the wording that a person gave.
export type StatementTexts = { reliance?: string; prompts?: PromptNames };

const CASE_ROWS = (broker: readonly Row[]): Row[] => [
  { label: "Scheme", value: { kind: "case", item: "scheme" } },
  { label: "Reference", value: { kind: "case", item: "reference" } },
  ...broker,
  { label: "Cover starts", value: { kind: "case", item: "start" } },
  { label: "Cover ends", value: { kind: "case", item: "end" } },
  { label: "Date of this document", value: { kind: "case", item: "today" } },
];
export const RELIANCE_SUBJECT = "The insurer relies on this information, and incorrect or incomplete information can affect the cover.";

type Shown = { showOnFirstPremiumQuote: boolean; showOnMtaQuote: boolean; showOnRenewalQuote: boolean };
const isOff = (item: Shown) => !item.showOnFirstPremiumQuote && !item.showOnMtaQuote && !item.showOnRenewalQuote;
const labelOf = (text: string | null | undefined, name: string) => plainText(text ?? "").replace(/\s+/g, " ").trim() || name;

function pageReason(set: QuestionSet, page: QuestionPage): LeftOutReason | null {
  if (isCorePage(page)) return "schemeserve-page";
  const own = set.pageTriggers.filter(({ pageName }) => pageName === page.questionPageId);
  return isOff(page) || own.some(neverShows) ? "never-shows" : null;
}

export function pageSection(set: QuestionSet, page: QuestionPage, prompts: PromptNames): { section: Section; leftOut: LeftOutQuestion[] } {
  const title = labelOf(page.pageTitle, page.questionPageId ?? "");
  const leftOut: LeftOutQuestion[] = [];
  const blocks: Block[] = [];
  const whole = pageReason(set, page);
  const hidden = new Set(page.questionTriggers.filter(({ rules }) => rules.some(({ testValue }) => testValue === HIDDEN_TRIGGER_VALUE)).map(({ targetQuestion }) => targetQuestion));

  const fullName = (table: string | null, name: string) => (table === null ? name : `${table}_${name}`);
  const leave = (table: string | null, name: string, reason: LeftOutReason) => leftOut.push({ name: fullName(table, name), table, page: title, reason });
  const reasonOf = (item: Question | TableColumn, name: string): LeftOutReason | null => {
    if (whole !== null) return whole;
    if (isOff(item) || hidden.has(name)) return "never-shows";
    // Core declares the setting on a column. A question can have it in the file of an older scheme.
    return "excludeOnDocuments" in item && item.excludeOnDocuments === true ? "excluded" : null;
  };
  // The row of a question or a column, or null when it is left out.
  const rowOf = (table: string | null, item: Question | TableColumn): Row | null => {
    const name = item.formName ?? "";
    const reason = reasonOf(item, fullName(table, name));
    const controlType = parseControlType(item.controlType);
    const field: AnswerField | null = controlType === null ? null : { table, name, controlType };
    const token = field === null ? null : answerToken(field);
    if (reason === null && field !== null && token?.ok) {
      // The client gets the document, and a prompt is for the broker.
      const isPrompt = prompts.has(fullName(table, name));
      return { label: labelOf(item.text, name), value: { kind: "answer", ...field }, ...(isPrompt ? { isOff: true, isPrompt } : {}) };
    }
    leave(table, name, reason ?? (token === null || token.ok ? "type" : token.reason));
    return null;
  };

  for (const question of page.questions) {
    const name = question.formName ?? "";
    const type = parseControlType(question.controlType);
    if (type !== "MultiPage" && type !== "TableControl") {
      const row = rowOf(null, question);
      const last = blocks.at(-1);
      if (row === null) continue;
      if (last?.kind === "rows") last.rows.push(row);
      else blocks.push({ kind: "rows", rows: [row] });
      continue;
    }
    // A table that is out takes all of its columns with it.
    const out = reasonOf(question, name) ?? (type === "TableControl" && !isPlainId(name) ? "name" : null);
    if (question.columns.length === 0) leave(null, name, out ?? "no-columns");
    else if (out !== null) question.columns.forEach((column) => leave(name, column.formName ?? "", out));
    else if (type === "MultiPage") {
      const rows = question.columns.flatMap((column) => rowOf(name, column) ?? []);
      if (rows.length > 0) blocks.push({ kind: "each", table: name, heading: singularOf(labelOf(question.text, name)), rows });
    } else {
      // SchemeServe writes this table, and it leaves out only an excluded column. So a column that never shows prints too, with no answers.
      const isIn = question.columns.map((column) => {
        const reason = reasonOf(column, fullName(name, column.formName ?? ""));
        if (reason !== null) leave(name, column.formName ?? "", reason);
        return reason === null;
      });
      const asking = question.columns.filter((column, index) => isIn[index] && prompts.has(fullName(name, column.formName ?? ""))).map((column) => labelOf(column.text, column.formName ?? ""));
      if (isIn.includes(true)) blocks.push({ kind: "table", name, heading: labelOf(question.text, name), ...(asking.length > 0 ? { prompts: asking } : {}) });
    }
  }
  return { section: { heading: title, blocks }, leftOut };
}

export function statementOfFact(set: QuestionSet, { reliance, prompts = NO_PROMPTS }: StatementTexts = {}): StatementOfFact {
  const pages = set.questionPages.map((page) => pageSection(set, page, prompts));
  const notice: Block = reliance === undefined ? toWrite(RELIANCE_SUBJECT) : { kind: "text", text: reliance, needsWording: false, subject: RELIANCE_SUBJECT };
  const asked = pages.flatMap(({ section }) => section.blocks).flatMap((block) => (block.kind === "rows" ? block.rows : []));
  const sections: Section[] = [
    { heading: "Policy and broker", blocks: [{ kind: "rows", rows: CASE_ROWS(brokerRows(asked).account) }] },
    ...pages.map(({ section }) => section).filter(({ blocks }) => blocks.length > 0),
    // The client gets this document, and the notes are internal. So the default is off.
    { heading: "Referral notes", isOff: true, blocks: [{ kind: "case", item: "referral-notes" }] },
    { heading: "Important", blocks: [notice] },
  ];
  return { layout: { title: "Statement of Fact", sections }, leftOut: pages.flatMap((page) => page.leftOut) };
}
