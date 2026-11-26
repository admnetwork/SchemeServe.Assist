import { hasText } from "../question-set/blank";
import type { Question, QuestionPage } from "../question-set/types";

// Shared text for the finding messages and the reasons. The reader is an underwriter or a scheme builder.
// A message names a page by its title and page id, and a question by its form name. It does not name a page by
// its place in the set: Core's hidden calculation page makes a page number differ from the page that the person sees.

// What happens for a fail check that Core runs at save.
export const SAVE_FAILS = "The next save of the scheme fails.";

// The reason for a risk-group check that did not run. Core gives the risk groups only to a user of the owning account
// (SchemeServe.QuestionSetsApi/BLL/QuestionSetSerializerService.cs:144-153).
export const RISK_GROUPS_HIDDEN = "The risk groups are visible only to a user of the account that owns the scheme.";

// The page, by its title and page id. The place shows only when the page has neither.
export function pageLabel(page: Pick<QuestionPage, "pageTitle" | "questionPageId"> | undefined, pageIndex: number): string {
  const title = page && hasText(page.pageTitle) ? page.pageTitle : null;
  const id = page && hasText(page.questionPageId) ? page.questionPageId : null;
  if (title !== null && id !== null) return `the page "${title}" (${id})`;
  if (title !== null) return `the page "${title}"`;
  if (id !== null) return `the page ${id}`;
  return `page ${pageIndex + 1} (no title and no page id)`;
}

// The question, by its form name. A question with no form name is named by its place on its page.
export function questionLabel(question: Pick<Question, "formName">, questionIndex: number, page: string): string {
  return hasText(question.formName) ? `the question ${question.formName}` : `question ${questionIndex + 1} on ${page}`;
}

// The text with its first letter in upper case, for the start of a sentence.
export function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
