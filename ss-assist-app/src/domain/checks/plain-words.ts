import { hasText } from "../question-set/blank";
import type { Question, QuestionPage } from "../question-set/types";

// Shared text for the finding messages and the reasons. The reader is an underwriter or a scheme builder.
// A message names a page by its title and page id, and a question by its form name. It does not name a page by
// its place in the set: Core's hidden calculation page makes a page number differ from the page that the person sees.

// What happens for a fail check that Core runs at save.
export const SAVE_FAILS = "The next save of the scheme fails.";

// The reason for a risk-group check that did not run. Core gives the risk groups only to a user of the owning account
// (SchemeServe.QuestionSetsApi/BLL/QuestionSetSerializerService.cs:144-153). An older scheme can also give an empty list,
// so the first sentence states only what Assist received.
export const RISK_GROUPS_HIDDEN =
  "Assist received no risk groups for this scheme. SchemeServe sends them only to a user of the account that owns the scheme.";

// The pages that SchemeServe generates. The question-set tree hides them unless Debug is on, so a message says what they are.
const GENERATED_PAGE_IDS: ReadonlySet<string> = new Set(["PageCalculation", "PageUnderwriting"]);

const GENERATED = "a page that SchemeServe generates";

// The page, by its title and page id. The place shows only when the page has neither.
export function pageLabel(page: Pick<QuestionPage, "pageTitle" | "questionPageId"> | undefined, pageIndex: number): string {
  const title = page && hasText(page.pageTitle) ? page.pageTitle : null;
  const id = page && hasText(page.questionPageId) ? page.questionPageId : null;
  const generated = id !== null && GENERATED_PAGE_IDS.has(id);
  if (title !== null && id !== null) return generated ? `the page "${title}" (${id}, ${GENERATED})` : `the page "${title}" (${id})`;
  if (title !== null) return `the page "${title}"`;
  if (id !== null) return generated ? `the page ${id} (${GENERATED})` : `the page ${id}`;
  return `a page with no title and no page id, number ${pageIndex + 1} in the scheme`;
}

type PageName = Pick<QuestionPage, "pageTitle" | "questionPageId">;

function titleKey(page: PageName): string | null {
  return hasText(page.pageTitle) ? page.pageTitle.trim().toLowerCase() : null;
}

// The page for the view with Debug off: by its title alone (Nic, decision D3 of 2026-11-26). The label keeps the
// page id when the title is empty or another page has the same title, so that it still names one page.
// pageLabel stays the Debug form.
export function plainPageLabel(page: PageName, pageIndex: number, pages: readonly PageName[]): string {
  const key = titleKey(page);
  if (key === null || pages.some((other) => other !== page && titleKey(other) === key)) return pageLabel(page, pageIndex);
  const title = page.pageTitle ?? "";
  const generated = hasText(page.questionPageId) && GENERATED_PAGE_IDS.has(page.questionPageId);
  return generated ? `the page "${title}" (${GENERATED})` : `the page "${title}"`;
}

// The calculation page that Core adds, as name-collisions.ts names it, and its plain form.
const ADDED_CALCULATION_PAGE = "the calculation page (PageCalculation)";

// The finding message for the view with Debug off. Each page label of the slice 1 rule becomes the plain label.
// The match is exact text that pageLabel gives for a page of the set, so no other text changes.
export function plainMessage(message: string, pages: readonly PageName[]): string {
  let out = message.split(ADDED_CALCULATION_PAGE).join("the calculation page");
  pages.forEach((page, pageIndex) => {
    const full = pageLabel(page, pageIndex);
    const plain = plainPageLabel(page, pageIndex, pages);
    if (full !== plain) out = out.split(full).join(plain);
  });
  return out;
}

// The question, by its form name. A question with no form name is named by its place on its page.
export function questionLabel(question: Pick<Question, "formName">, questionIndex: number, page: string): string {
  return hasText(question.formName) ? `the question ${question.formName}` : `question ${questionIndex + 1} on ${page}`;
}

// The text with its first letter in upper case, for the start of a sentence.
export function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
