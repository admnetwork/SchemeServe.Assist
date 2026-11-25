import { loadOrDiscountType } from "../../question-set/control-types";
import { failed, passed, type Check, type Finding } from "../types";

// Core refuses a publish when a page question has a load or discount type (QuestionControlTypes.cs:150-156).
// PublishPage first writes the question row with GetOrCreate, then throws NotImplementedException, so the
// publish ends with a 500 error after a part of it is written (QuestionSetsData.cs:575-576, :641-644).
// PublishPage reads the questions of each page only, not the columns (QuestionSetsData.cs:557-559).
// TableLoad and TableDiscount also fail control-type-known, because they are not in All.

function hasText(value: string | null | undefined): value is string {
  return typeof value === "string" && value.trim() !== "";
}

export const noLoadDiscountOnPage: Check = {
  id: "no-load-discount-on-page",
  level: "fail",
  source:
    "SchemeServe.QuestionSetsApi/DAL/QuestionSetsData.cs:641-644; SchemeServe.QuestionSetsApi/Models/SchemeServeObjects/QuestionControlTypes.cs:150-156",
  title: "No page question has a load or discount type",
  run: ({ set }) => {
    const findings: Finding[] = [];
    set.questionPages.forEach((page, pageIndex) => {
      (page.questions ?? []).forEach((question, questionIndex) => {
        const type = loadOrDiscountType(question.controlType ?? null);
        if (type === null) return;
        const target = hasText(question.formName) ? question.formName : `questionPages[${pageIndex}].questions[${questionIndex}].controlType`;
        const message =
          `The question at page ${pageIndex + 1}, question ${questionIndex + 1} has the type ${type}. ` +
          "Core refuses this type on a page at publish, with a 500 error, after it writes the template row.";
        findings.push({ target, message });
      });
    });
    return findings.length === 0 ? passed() : failed(findings);
  },
};
