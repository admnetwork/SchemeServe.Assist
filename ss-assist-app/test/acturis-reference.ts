import type { Question, QuestionPage, QuestionSet, Rule } from "../src/domain/question-set/types";
import { CALCULATION_PAGE_NAMES } from "../src/domain/question-set/calculation-page";
import { FIXED_PAGE_TITLES } from "../src/domain/build/fixed-pages";
import { column, question, validSet } from "./question-set-builder";

// A synthetic reference set for the fixed pages (slice 11 Task 13). It has the shape of the reference scheme: pages with
// questions of Acturis, then the 8 fixed pages. The titles of the fixed pages, and the page ids "Page1", "Page12",
// "Page13", "Page15" to "Page19", "PageCalculation", and "PageUnderwriting" are also in the real reference set. The form
// names are synthetic, apart from the names of Core's calculation page. No test uses the real reference set.

export const REFERENCE_SOURCE = { schemeName: "Synth Reference", bundleId: "synth-reference-bundle", schemeId: 101 };

export function rule(testQuestionName: string, fields: Partial<Rule> = {}): Rule {
  return { testQuestionName, warningText: null, testValue: "NEVERSHOW", testParameter: "", testParameterColumnIndex: 1, testType: "EQUAL", testValueType: "String", actionType: "DisplayTrigger", ...fields };
}

export function referencePage(title: string, pageId: string, questions: Question[], fields: Partial<QuestionPage> = {}): QuestionPage {
  const [template] = validSet().questionPages;
  return { ...template, pageTitle: title, stubTitle: title, questionPageId: pageId, questions, validators: [], questionTriggers: [], ...fields };
}

const OFF = { showOnFirstPremiumQuote: false, showOnMtaQuote: false, showOnRenewalQuote: false };

// The page ids of the fixed pages, in the order of the list. The set holds them in another order.
export const FIXED_PAGE_IDS = ["Page17", "Page16", "Page18", "Page19", "Page15", "Page2", "PageCalculation", "PageUnderwriting"];

// The column of the builder is a key column.
const plain = (formName: string, controlType = "Text") => ({ ...column(formName, controlType), key: false });

export function referenceSet(): QuestionSet {
  const base = validSet();
  const fixed: Question[][] = [
    [question("SynthPolicyNumber")],
    [question("SynthAdjustment", "Number")],
    [question("SynthPolicyExcess", "Money")],
    [question("SynthRequestedSum", "Money")],
    [question("SynthRateVersion", "Number")],
    [{ ...question("SynthPremium", "Money"), riskGroup: "Contents", riskGroupId: 12 }],
    CALCULATION_PAGE_NAMES.map((name) => ({ ...question(name, "Total"), riskGroup: "Main", riskGroupId: 11 })),
    [],
  ];
  const fixedPages = FIXED_PAGE_TITLES.map((title, index) => referencePage(title, FIXED_PAGE_IDS[index], fixed[index], index >= 6 ? OFF : {}));
  const premises: Question = {
    ...question("SynthPremises", "MultiPage", [
      plain("ExcessTitle", "Title"),
      plain("RowExcess", "Money"),
      plain("SumsTitle", "Title"),
      plain("RowRequestedSum", "Money"),
      plain("PremisesName"),
      { ...plain("PremisesAddress", "Address"), key: true },
      plain("PremisesUse"),
      plain("WorkTitle", "Title"),
      plain("RowReferral", "Radio"),
      plain("RowNote"),
    ]),
    charges: [
      { coverSourceColumnName: "setInRatingFile", rateOrFixedAmount: "Rate", defaultValue: 0, cancellationAction: "ProRata", riskGroup: "Contents", name: "Row charge", formName: "RowCharge" },
    ],
  };
  const people = question("SynthPeople", "MultiPage", [{ ...plain("PersonTitle"), key: true }, plain("PeopleHeading", "Title")]);
  return {
    ...base,
    // The Calculations page comes first among the fixed pages, so the order of the list is not the order of the set.
    questionPages: [
      referencePage("Client Details", "Page1", [question("SynthCompanyName"), question("SynthPartners")]),
      referencePage("Buildings", "Page12", [premises]),
      referencePage("People", "Page13", [people]),
      fixedPages[5],
      ...fixedPages.filter((_, index) => index !== 5),
    ],
    pageTriggers: FIXED_PAGE_IDS.slice(0, 6).map((pageName) => ({ action: "Show", pageName, rules: [rule("SynthPartners")] })),
  };
}

// The set with one fixed page changed.
export function withFixedPage(title: (typeof FIXED_PAGE_TITLES)[number], change: (page: QuestionPage) => QuestionPage): QuestionSet {
  const set = referenceSet();
  return { ...set, questionPages: set.questionPages.map((page) => (page.pageTitle === title ? change(page) : page)) };
}
