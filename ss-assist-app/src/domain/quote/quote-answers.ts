import { parseControlType, type ControlType } from "../question-set/control-types";
import type { QuestionSet } from "../question-set/types";

// The answer body of a quote. One body serves the validation check and the write.
// Core matches an answer name with no regard to case (QuoteApi/Models/Answers.cs:43-68).

// One answer as Core sends and reads it. QuoteApi/Models/Answers.cs.
export type QuoteAnswer = { questionName: string; value: string };

// The reply of GET /quote/schemes/{id}:initialise (QA/Controllers/ValidationController.cs:30-54). Core saves this
// request under requestId, and :validate-all adds the answers that it gets to it (ValidationService.cs:82-97).
// quoteType is the display text, such as "First Premium".
export type Initialise = {
  requestId: string;
  schemeId: number;
  questionSetId: number;
  quoteType: string;
  quoteStage: string;
  answers: QuoteAnswer[];
};

// Where an answer of the draft came from. case: the latest record of the case, for an adjustment (slice 5 Task 16).
// derived: a value that code worked out from a date of the submission, such as an age (T9f, resolve.ts).
export type AnswerSource = "default" | "fact" | "clef" | "person" | "case" | "derived";
export type DraftAnswer = { value: string; source: AnswerSource };

// The answers that Assist adds to the defaults, by question name.
export type QuoteDraft = ReadonlyMap<string, DraftAnswer>;

export type QuoteAnswersOptions = {
  // The date of today as yyyy-MM-dd. It replaces a date token.
  today: string;
  // The names of the rating figures in lower case, without a row suffix. ratingFigureNames gives them.
  ratingFigures?: ReadonlySet<string>;
};

// Core's Guid in the "D" form. Core writes it in lower case. Guid.Parse also reads upper case.
export const REQUEST_ID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

// The largest value of a C# int.
const MAX_ID = 2_147_483_647;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isId(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0 && value <= MAX_ID;
}

function readAnswer(value: unknown): QuoteAnswer | null {
  if (!isObject(value) || typeof value.questionName !== "string" || value.questionName === "") return null;
  if (typeof value.value !== "string") return null;
  return { questionName: value.questionName, value: value.value };
}

// The :initialise reply, or null when its shape is not Core's. A bad answer makes the whole reply null, because a
// lost default could change the check.
export function parseInitialise(value: unknown): Initialise | null {
  if (!isObject(value)) return null;
  const { requestId, schemeId, questionSetId, quoteType, quoteStage, answers } = value;
  if (typeof requestId !== "string" || !REQUEST_ID.test(requestId)) return null;
  if (!isId(schemeId) || !isId(questionSetId)) return null;
  if (typeof quoteType !== "string" || typeof quoteStage !== "string" || !Array.isArray(answers)) return null;
  const read: QuoteAnswer[] = [];
  for (const item of answers) {
    const answer = readAnswer(item);
    if (answer === null) return null;
    read.push(answer);
  }
  return { requestId, schemeId, questionSetId, quoteType, quoteStage, answers: read };
}

// :initialise names a table or multi-page cell <name>_Row<n> (ValidationService.cs:76-82). Core counts the rows of a
// write from the _Row#<n> names only, so a _Row<n> cell is lost (QA/BLL/CaseRecordCreationService.cs:1259-1310).
// Core matches a name with no regard to case, so these patterns ignore case too, and the rename keeps the case.
const PLAIN_ROW = /_(Row)(\d+)$/i;
const ANY_ROW = /_Row#?\d+$/i;

// The _Row#<n> form of a name. Any other name stays as it is. The read-back uses it too.
export function rowName(name: string): string {
  return name.replace(PLAIN_ROW, "_$1#$2");
}

// The date tokens that Core reads as the date of today (QuoteApi/BLL/RuleEvaluationService.cs:20). A default of
// scheme 71616 on dev is "Today". :validate-all refuses it with "Please enter a valid date value" (dev, 2026-11-27).
const DATE_TOKENS = new Set(["today", "[now]"]);

// True when the value is a date token. The read-back uses it too.
export function isDateToken(value: string): boolean {
  return DATE_TOKENS.has(value.trim().toLowerCase());
}

// A placeholder option of a drop-down, such as "- Select -" or "-select-". Core stores it as sent (dev, 2026-11-27,
// requests 10a and 10b), so it never goes out as an answer.
const PLACEHOLDER = /^\s*-\s*select\s*-\s*$/i;

// A risk group total or sub-total cell. Core computes it. CaseRecordCreationService.cs stores one for each row.
const RISK_GROUP_TOTAL = /(?:^|_)RISKGROUP_ID_\d+_(?:Sub)?Total$/i;

export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

// True when the name is a rating figure: a risk group total, or a name of ratingFigures. Core computes these. The
// adjustment check leaves out the figures of the case record too (adjustment-delta.ts).
export function isRatingFigure(name: string, ratingFigures: ReadonlySet<string> | undefined): boolean {
  const base = name.replace(ANY_ROW, "");
  return RISK_GROUP_TOTAL.test(base) || (ratingFigures?.has(base.toLowerCase()) ?? false);
}

// True when the value is a placeholder option, such as "- Select -".
export function isPlaceholderValue(value: string): boolean {
  return PLACEHOLDER.test(value);
}

// The default value to send, or null to leave the default out.
function defaultValue(value: string, today: string): string | null {
  if (PLACEHOLDER.test(value)) return null;
  if (isDateToken(value)) return today;
  return value;
}

// The body answers: the defaults first, with each _Row<n> name renamed to _Row#<n>, each rating figure removed,
// each date token turned into today, and each placeholder left out. Then the draft goes over them.
// No _Row<n> name goes out, and each name goes out once. A draft name keeps its own spelling.
export function quoteAnswers(defaults: readonly QuoteAnswer[], draft: QuoteDraft, options: QuoteAnswersOptions): QuoteAnswer[] {
  if (!ISO_DATE.test(options.today)) throw new Error("today must be a yyyy-MM-dd date.");
  const byName = new Map<string, QuoteAnswer>();
  for (const answer of defaults) {
    const name = rowName(answer.questionName);
    if (isRatingFigure(name, options.ratingFigures)) continue;
    const value = defaultValue(answer.value, options.today);
    if (value === null) continue;
    byName.set(name.toLowerCase(), { questionName: name, value });
  }
  for (const [questionName, answer] of draft) {
    const name = rowName(questionName);
    byName.delete(name.toLowerCase());
    byName.set(name.toLowerCase(), { questionName: name, value: answer.value });
  }
  return [...byName.values()];
}

// The rating figure types. TableLoad and TableDiscount are not here: Core keeps a TableLoad default in :initialise
// (QuoteApi/BLL/ValidationData.cs:99-102), so the body keeps it too.
const RATING_FIGURE_TYPES: readonly ControlType[] = ["Total", "TotalLoad", "TotalDiscount"];

function isCalculationType(controlType: string | null): boolean {
  const type = parseControlType(controlType);
  return type !== null && RATING_FIGURE_TYPES.includes(type);
}

// The rating figures of a set, in lower case: each question and table column of type Total, TotalLoad, or
// TotalDiscount. Core puts these types in the Calculation group (QSA/Models/SchemeServeObjects/TemplateParser.cs:310-318).
// A column is named <table>_<column>, without the row suffix.
// A Money question with a risk group is not here. On dev, scheme 71616 sent such defaults, and Core stored them as sent
// (requests 8a and 10a of 2026-11-27).
export function ratingFigureNames(set: QuestionSet): Set<string> {
  const names = new Set<string>();
  for (const page of set.questionPages) {
    for (const question of page.questions) {
      if (question.formName === null) continue;
      if (isCalculationType(question.controlType)) names.add(question.formName.toLowerCase());
      for (const column of question.columns) {
        if (column.formName !== null && isCalculationType(column.controlType)) {
          names.add(`${question.formName}_${column.formName}`.toLowerCase());
        }
      }
    }
  }
  return names;
}

// The local date of the given time as yyyy-MM-dd.
export function localDate(now: Date): string {
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}
