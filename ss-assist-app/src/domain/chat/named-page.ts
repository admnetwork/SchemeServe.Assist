import type { OneChange } from "../change/one-change";
import type { QuestionSet } from "../question-set/types";

// The page of a new question (slice 13 Task 16). The model of the scheme edit picks it, also when the person names a page that does
// not exist, or names none. So code compares the page with the words of the person, and the proposal says when they do not name it.

const flat = (text: string): string => text.replace(/\s+/g, " ").trim().toLowerCase();
// "The premises" and "Premises page" name the same page.
const core = (title: string): string => flat(title).replace(/^the /, "").replace(/ page$/, "");

// The title of a page, also of a page that an earlier change of the request adds. Undefined for a page that does not exist.
export function pageTitleOf(id: string, set: QuestionSet, changes: readonly OneChange[]): string | undefined {
  const added = changes.flatMap((change) => (change.op === "add-page" ? [change.page] : []));
  const page = [...set.questionPages, ...added].find(({ questionPageId }) => questionPageId === id);
  return page && (page.pageTitle?.trim() || page.stubTitle?.trim() || id);
}

// The titles of the pages that get a new question, and that text does not name. A question that the text names, and that the new one
// comes after, also names its page.
export function pagesNotNamed(set: QuestionSet, changes: readonly OneChange[], text: string): string[] {
  const words = flat(text);
  const names = (value: string | null | undefined) => typeof value === "string" && core(value) !== "" && words.includes(core(value));
  const titles = changes.flatMap((change) => {
    if (change.op !== "add-question") return [];
    const title = pageTitleOf(change.page, set, changes);
    const page = set.questionPages.find(({ questionPageId }) => questionPageId === change.page);
    const after = page?.questions.find(({ formName }) => formName === change.after);
    const isNamed = names(change.page) || names(title) || names(page?.stubTitle) || names(change.after) || names(after?.text);
    return title === undefined || isNamed ? [] : [title];
  });
  return [...new Set(titles)];
}
