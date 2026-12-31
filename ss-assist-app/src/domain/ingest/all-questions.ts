import { parseControlType, type ControlType } from "../question-set/control-types";
import type { QuestionSet } from "../question-set/types";
import { rowName, type AnswerSource, type QuoteDraft, type SourcedAnswer } from "../quote/quote-answers";
import { questionsInPlay, type InPlayQuestion, type QuoteType } from "./in-play";
import { controlOf, rowNumberOf, rowParts, type RowControl, type RowPart } from "./manual-rows";
import { upper as fold } from "./rule-match";
import { quoteScope, setBehaviour, type QuestionBehaviour } from "./set-behaviour";

// Every question in play that a person can answer, with its answer in the body and where that answer comes from. The
// person can change any of them: a mapped fact, a default, a choice of Clef, or an answer of the case. The answer of the
// person goes over the others in the body, as it does for a decision (useIngest.ts, sendDraft).

export type QuestionRow = {
  // The answer name, with the row suffix.
  name: string;
  formName: string;
  // The row as a person counts it, from 1, or null.
  rowNumber: number | null;
  // The question text from the set. It can hold HTML. The UI shows it as plain text only.
  text: string | null;
  required: boolean;
  control: RowControl;
  parts: RowPart[];
  // The value of each part in the body, by part name. A part with no answer has "".
  values: Record<string, string>;
  // Where the answer comes from, or null when the question has no answer.
  source: AnswerSource | null;
  // True when the draft holds an answer of the person for a part, also an empty one.
  byPerson: boolean;
};

export type QuestionPageRows = { pageId: string; title: string; rows: QuestionRow[] };

// The types with no answer that a person gives: headings, spaces, containers, figures that Core works out, and files.
const NO_ANSWER: readonly ControlType[] = [
  "Hidden",
  "Title",
  "SmallTitle",
  "Spacer",
  "Table",
  "TableControl",
  "MultiPage",
  "Total",
  "TotalDiscount",
  "TotalLoad",
  "FileUpload",
  "DownloadDocument",
  "PostcodePerilsData",
  "ApiCallback",
];

// The source with the most weight for a composite question, whose parts can have different sources.
const WEIGHT: readonly AnswerSource[] = ["person", "clef", "derived", "convention", "fact", "request", "case", "default"];

export function allQuestions(set: QuestionSet, body: readonly SourcedAnswer[], draft: QuoteDraft, quoteType: QuoteType, now?: Date): QuestionPageRows[] {
  const answers = new Map(body.map((answer) => [fold(answer.questionName), answer]));
  const own = new Set([...draft].filter(([, answer]) => answer.source === "person").map(([name]) => nameKey(name)));
  const pages = setBehaviour(set, quoteType).pages;
  const behaviours = new Map<string, QuestionBehaviour>();
  for (const question of pages.flatMap((page) => page.questions)) if (!behaviours.has(question.name)) behaviours.set(question.name, question);
  const rowOfQuestion = (question: InPlayQuestion): QuestionRow | null => {
    const type = parseControlType(question.controlType);
    if (type === null || NO_ANSWER.includes(type)) return null;
    const behaviour = behaviours.get(question.formName);
    const control = controlOf(type, behaviour);
    // A column of a table with no row yet is the first row, because a quote cannot hold a cell with no row.
    const row = question.row ?? (question.parent === null ? null : "_Row#0");
    const name = `${question.formName}${row ?? ""}`;
    const parts = rowParts({ formName: question.formName, name, row, type, required: question.required, isColumn: question.parent !== null }, control);
    const given = parts.flatMap((part) => answers.get(fold(part.name)) ?? []);
    // An empty value is "not ticked" for a tick box, unless it is only the default.
    const filled = given.filter((answer) => answer.value !== "" || answer.source === "person" || (control.kind === "tick" && answer.source !== "default"));
    return {
      name,
      formName: question.formName,
      rowNumber: rowNumberOf(row),
      text: behaviour?.text ?? null,
      required: question.required,
      control,
      parts,
      values: Object.fromEntries(parts.map((part) => [part.name, answers.get(fold(part.name))?.value ?? ""])),
      source: WEIGHT.find((source) => filled.some((answer) => answer.source === source)) ?? null,
      byPerson: parts.some((part) => own.has(nameKey(part.name))),
    };
  };
  const inPlay = questionsInPlay(set, Object.fromEntries(body.map((answer) => [answer.questionName, answer.value])), quoteType, { now });
  // questionsInPlay gives the known and the unknown questions apart. The rows go in the order of the set.
  const rank = new Map(quoteScope(set, quoteType).questions.map((scoped, index) => [scoped.name, index]));
  const all = [...inPlay.questions, ...inPlay.unknown].sort((a, b) => (rank.get(a.formName) ?? 0) - (rank.get(b.formName) ?? 0));
  const byPage = new Map<string, QuestionRow[]>();
  for (const question of all) {
    const row = rowOfQuestion(question);
    if (row !== null) byPage.set(question.pageId, [...(byPage.get(question.pageId) ?? []), row]);
  }
  return pages.flatMap((page) => {
    const rows = byPage.get(page.pageId);
    return rows === undefined ? [] : [{ pageId: page.pageId, title: page.title ?? page.pageId, rows }];
  });
}

// A quote request can name a cell _Row1, and the set names it _Row#1. The two are one answer.
const nameKey = (name: string) => fold(rowName(name));

// The draft with answers of the person. An empty value is an answer too: the question then has no answer in the body,
// also when a fact or a default gave one. A name that differs only in case or in the row form is replaced.
export function withPersonAnswers(draft: QuoteDraft, answers: Readonly<Record<string, string>>): QuoteDraft {
  const names = new Set(Object.keys(answers).map(nameKey));
  const next = new Map([...draft].filter(([name]) => !names.has(nameKey(name))));
  for (const [name, value] of Object.entries(answers)) next.set(name, { value, source: "person" });
  return next;
}

// The draft without the answers of the person for these names, so that the fact, the case, or the default counts again.
// An answer of a quote request comes back, because the draft held it before the person changed it.
export function withoutPersonAnswers(draft: QuoteDraft, names: readonly string[], request: readonly { questionName: string; value: string }[] = []): QuoteDraft {
  const wanted = new Set(names.map(nameKey));
  const next = new Map([...draft].filter(([name, answer]) => answer.source !== "person" || !wanted.has(nameKey(name))));
  for (const { questionName, value } of request) {
    if (wanted.has(nameKey(questionName)) && ![...next.keys()].some((name) => nameKey(name) === nameKey(questionName))) next.set(questionName, { value, source: "request" });
  }
  return next;
}
