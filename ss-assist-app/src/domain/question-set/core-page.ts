import type { QuestionPage } from "./types";

// A page that SchemeServe generates: the calculation page or the underwriting page. The admin screen does not show it.
export function isCorePage(page: Pick<QuestionPage, "isCalculationPage" | "isUnwritingPage">): boolean {
  return page.isCalculationPage || page.isUnwritingPage;
}
