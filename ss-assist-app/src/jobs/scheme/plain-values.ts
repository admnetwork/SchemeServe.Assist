import { insurerById, type InsurerList } from "../../domain/change/insurers";
import type { DataLookup } from "../../domain/change/lookups";
import { hasText } from "../../domain/question-set/blank";
import type { Question, QuestionOption, QuestionPage, QuestionSet } from "../../domain/question-set/types";
import { plainText } from "../plain-text";

// The plain forms of record values, pages, questions, and fields. plain-change.ts and plain-read-back.ts use them.
// Brackets hold a form name and nothing else.

export const NOT_SET = "not set";
export const EMPTY = "empty";
// A value that has no plain form, such as a list. Debug shows it.
export const OTHER_VALUE = "a value that Debug shows";
// A field that has no plain label. The row names the field and its values, then the note and the hint follow.
export const NO_NAME = "A setting changes, and Assist has no plain name for it.";
export const DEBUG_HINT = "Debug shows it.";

// The plain label of each question field that a scheme edit can change.
export const FIELD_LABELS: Readonly<Record<string, string>> = {
  text: "Question text",
  helpText: "Help text",
  infoText: "Information text",
  required: "Required",
  controlType: "Type",
  fileLookup: "Lookup",
  showOnFirstPremiumQuote: "Shown on new business",
  showOnMtaQuote: "Shown on adjustments",
  showOnRenewalQuote: "Shown on renewals",
  // A change of a system id (slice 15). The column rows use the same label.
  formName: "System id",
};

// The plain label of each risk group field that a scheme edit can change (QSA/Models/QuestionSets/RiskGroup.cs).
export const RISK_GROUP_FIELD_LABELS: Readonly<Record<string, string>> = {
  defaultInsurer: "Insurer",
};

// The plain label of each page field (QSA/Models/QuestionSets/QuestionPage.cs). The question list has its own diff.
export const PAGE_FIELD_LABELS: Readonly<Record<string, string>> = {
  pageTitle: "Page title",
  questionPageId: "Page id",
  stubTitle: "Short title",
  pageType: "Page type",
  showOnFirstPremiumQuote: "Shown on new business",
  showOnMtaQuote: "Shown on adjustments",
  showOnRenewalQuote: "Shown on renewals",
  validators: "Validators",
  questionTriggers: "Question triggers",
  isPostQuote: "Shown after the quote",
  isCalculationPage: "Calculation page",
  isUnwritingPage: "Underwriting page",
};

// Text from Core can hold HTML. It shows as plain text only.
export function plainOf(text: string | null | undefined): string {
  return plainText(text ?? "");
}

export function plainValue(value: unknown): string {
  if (value === undefined || value === null) return NOT_SET;
  if (typeof value === "boolean") return value ? "yes" : "no";
  if (typeof value === "number") return String(value);
  // An empty string is a value, so it differs from a field that is not set.
  if (typeof value === "string") return plainOf(value) || EMPTY;
  return OTHER_VALUE;
}

// The page by its title. The page id follows when the title is empty or another page has the same title, so that
// the name still names one page. The same rule as plainPageLabel in src/domain/checks/plain-words.ts.
export function pageName(page: QuestionPage | undefined, pages: readonly QuestionPage[]): string {
  const title = plainOf(page?.pageTitle);
  const key = title.toLowerCase();
  const shared = title !== "" && pages.some((other) => other !== page && plainOf(other.pageTitle).toLowerCase() === key);
  if (title !== "" && !shared) return title;
  const shown = title === "" ? "a page with no title" : title;
  return page && hasText(page.questionPageId) ? `${shown}, page id ${page.questionPageId}` : shown;
}

// "Shop name (ShopName)". A question with no text shows its form name only.
export function questionName(question: Pick<Question, "text" | "formName"> | undefined, formName: string | null): string {
  const text = plainOf(question?.text);
  const name = formName ?? "";
  if (text === "") return name === "" ? "a question with no text and no form name" : name;
  return name === "" ? text : `${text} (${name})`;
}

// The value of an option, with its key when the key differs.
export function optionText(option: unknown): string {
  const fields = typeof option === "object" && option !== null ? (option as QuestionOption) : undefined;
  const value = plainOf(fields?.value) || NOT_SET;
  const key = fields?.key ?? "";
  return key !== "" && key !== fields?.value ? `${value} with the key ${key}` : value;
}

export function lookupName(id: unknown, lookups: readonly DataLookup[] | undefined): string {
  if (id === undefined || id === null || id === "") return NOT_SET;
  const found = lookups?.find((lookup) => String(lookup.dataLookupId) === String(id));
  return found ? found.displayName : "a lookup that is not in the list";
}

export function findPage(set: QuestionSet, pageId: string | null): QuestionPage | undefined {
  return set.questionPages.find((page) => page.questionPageId === pageId);
}

export function findQuestion(set: QuestionSet, pageId: string | null, formName: string | null): Question | undefined {
  return findPage(set, pageId)?.questions.find((question) => question.formName === formName);
}

export const NO_INSURER = "No insurer";

// The insurer of a risk group by its name in the scheme's loaded list. 0 is no insurer (QSA/Models/QuestionSets/RiskGroup.cs:20).
// An id that is not on the list shows with a note and does not fail: dev has deleted and shared insurers. An id when
// the list is not loaded shows with another note. The name comes from the list, never from model text.
export function insurerLabel(value: unknown, insurers: InsurerList | undefined): string {
  if (value === 0) return NO_INSURER;
  if (typeof value !== "number") return plainValue(value);
  if (insurers?.status !== "loaded") return `${value}, insurer list not read`;
  return insurerById(value, insurers)?.name ?? `${value}, not in this scheme's insurer list`;
}
