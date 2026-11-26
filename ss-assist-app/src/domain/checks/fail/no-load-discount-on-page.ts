import { hasText } from "../../question-set/blank";
import { loadOrDiscountType } from "../../question-set/control-types";
import { capitalize, pageLabel, questionLabel } from "../plain-words";
import { failed, passed, type Check, type Finding } from "../types";

// Core refuses a publish when a page question has a load or discount type (QuestionControlTypes.cs:150-156).
// PublishPage first writes the question row with GetOrCreate, then throws NotImplementedException, so the
// publish ends with a 500 error after a part of it is written (QuestionSetsData.cs:575-576, :641-644).
// PublishPage reads the questions of each page only, not the columns (QuestionSetsData.cs:557-559).
// TableLoad and TableDiscount also fail control-type-known, because they are not in All.

export const noLoadDiscountOnPage: Check = {
  id: "no-load-discount-on-page",
  level: "fail",
  source:
    "SchemeServe.QuestionSetsApi/DAL/QuestionSetsData.cs:641-644; SchemeServe.QuestionSetsApi/Models/SchemeServeObjects/QuestionControlTypes.cs:150-156",
  title: "No question on a page has a load or discount type",
  run: ({ set }) => {
    const findings: Finding[] = [];
    set.questionPages.forEach((page, pageIndex) => {
      (page.questions ?? []).forEach((question, questionIndex) => {
        const type = loadOrDiscountType(question.controlType ?? null);
        if (type === null) return;
        const target = hasText(question.formName) ? question.formName : `questionPages[${pageIndex}].questions[${questionIndex}].controlType`;
        const owner = capitalize(questionLabel(question, questionIndex, pageLabel(page, pageIndex)));
        const message =
          `${owner} has the type ${type}. This type is not allowed on a page. ` +
          "The next publish of the scheme stops with an error, after SchemeServe writes a part of it.";
        findings.push({ target, message });
      });
    });
    return findings.length === 0 ? passed() : failed(findings);
  },
};
