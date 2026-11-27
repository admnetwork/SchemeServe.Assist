import type { PageTrigger, Question, QuestionPage, QuestionSet, QuestionTrigger, Rule, TableColumn } from "../src/domain/question-set/types";
import { column, question, validSet } from "./question-set-builder";

// A synthetic set with the shape of a property owners scheme on dev: a start date that brings a rollover question
// into play, and a multi-page of properties whose property type decides the questions of its row.
// The names follow the spec (slice-5-ingestion-and-quotes.md, "Triggers bring required questions into play" and
// "Triggers inside a multi-page"). Three test values are the real scheme configuration that the spec names: the
// trigger date "2025-05-01", and the regexes "^Residential" and "^Commercial". Every other option, lookup id, and
// test value is made up. The set holds no case or client data.

export const RESIDENTIAL_LOOKUP = "9001";
export const OCCUPANCY_LOOKUP = "9002";
export const TRADE_LOOKUP = "9003";

// The MULTI_CONTAINS values: commercial types with a flat above, which also ask the residential occupancy.
export const FLAT_ABOVE_TYPES = ["Commercial - Shop with Flat Above", "Commercial - Office with Flat Above"];

export function rule(testQuestionName: string, testType: Rule["testType"], testValueType: Rule["testValueType"], testValue: string | null, testParameter = ""): Rule {
  return {
    testQuestionName,
    warningText: null,
    testValue,
    testParameter,
    testParameterColumnIndex: 1,
    testType,
    testValueType,
    actionType: "DisplayTrigger",
  };
}

export function show(targetQuestion: string, ...rules: Rule[]): QuestionTrigger {
  return { rules, action: "Show", targetQuestion };
}

export function hide(targetQuestion: string, ...rules: Rule[]): QuestionTrigger {
  return { rules, action: "Hide", targetQuestion };
}

export function q(formName: string, controlType: string, overrides: Partial<Question> = {}): Question {
  return {
    ...question(formName, controlType),
    required: false,
    defaultValue: null,
    options: [],
    showOnFirstPremiumQuote: true,
    showOnMtaQuote: true,
    showOnRenewalQuote: true,
    ...overrides,
  };
}

export function col(formName: string, controlType: string, overrides: Partial<TableColumn> = {}): TableColumn {
  return { ...column(formName, controlType), required: false, defaultValue: null, options: [], ...overrides };
}

export function yesNo(): { key: string; value: string }[] {
  return [
    { key: "Yes", value: "Yes" },
    { key: "No", value: "No" },
  ];
}

export function page(questionPageId: string, questions: Question[], questionTriggers: QuestionTrigger[] = [], overrides: Partial<QuestionPage> = {}): QuestionPage {
  return {
    ...validSet().questionPages[0],
    questionPageId,
    pageTitle: `Synthetic ${questionPageId}`,
    questions,
    questionTriggers,
    validators: [],
    showOnFirstPremiumQuote: true,
    showOnMtaQuote: true,
    showOnRenewalQuote: true,
    isPostQuote: false,
    isCalculationPage: false,
    isUnwritingPage: false,
    ...overrides,
  };
}

export function setOf(questionPages: QuestionPage[], pageTriggers: PageTrigger[] = []): QuestionSet {
  return { ...validSet(), questionPages, pageTriggers, riskGroups: [] };
}

export function propertyOwnersSet(): QuestionSet {
  const general = page(
    "Page1",
    [
      q("Start_Date", "InceptionDate", { defaultValue: "Today" }),
      q("RolloverYN", "Radio", { required: true, options: yesNo() }),
      q("RolloverUpload", "SmallTitle", { required: true }),
      q("RolloverDetail", "TextArea", { required: true }),
      q("PolicyholderType", "DropDown", {
        required: true,
        defaultValue: "- Select -",
        options: [
          { key: "Individual", value: "Individual" },
          { key: "Company", value: "Company" },
        ],
      }),
      q("RenewalReason", "Text", { required: true, showOnFirstPremiumQuote: false, showOnMtaQuote: false }),
      q("PremiumTotal", "Total"),
    ],
    [
      show("RolloverYN", rule("Start_Date", "GREATER_THAN", "Date", "2025-05-01")),
      show("RolloverDetail", rule("RolloverYN", "EQUAL", "String", "Yes")),
    ],
  );
  const properties = page(
    "Page6",
    [
      q("MP", "MultiPage", {
        columns: [
          col("InsuredAddress", "Address", { required: true }),
          col("SectionHeader", "Title", { required: true }),
          col("PropertyType", "FileLookup", { required: true, fileLookup: RESIDENTIAL_LOOKUP }),
          col("ResidentialOccupancy", "FileLookup", { required: true, fileLookup: OCCUPANCY_LOOKUP }),
          col("Trade", "FileLookup", { required: true, fileLookup: TRADE_LOOKUP }),
          col("AdditionalTradesYesNo", "Radio", { required: true, options: yesNo(), defaultValue: "No" }),
          col("AdditionalTradeDescription", "TextArea", { required: true }),
          col("TradeGroup", "Text", { required: true }),
        ],
      }),
    ],
    [
      show("MP_ResidentialOccupancy", rule("MP_PropertyType", "REGEX", "String", "^Residential")),
      show("MP_ResidentialOccupancy", rule("MP_PropertyType", "MULTI_CONTAINS", "String", FLAT_ABOVE_TYPES.join("|"))),
      show("MP_Trade", rule("MP_PropertyType", "REGEX", "String", "^Commercial")),
      show("MP_AdditionalTradesYesNo", rule("MP_PropertyType", "REGEX", "String", "^Commercial")),
      show("MP_AdditionalTradesYesNo", rule("MP_PropertyType", "REGEX", "String", "^Residential")),
      show("MP_AdditionalTradeDescription", rule("MP_AdditionalTradesYesNo", "EQUAL", "String", "Yes")),
      // A trigger that never shows its target: the start date is never this text.
      show("MP_TradeGroup", rule("Start_Date", "EQUAL", "String", "NEVERSHOW", "DATALOOKUP_ID_9004")),
    ],
  );
  const newBusiness = page("Page3", [q("NewBusinessDeclaration", "Radio", { required: true, options: yesNo() })], [], {
    showOnMtaQuote: false,
    showOnRenewalQuote: false,
  });
  const company = page("Page4", [q("CompanyNumber", "Text", { required: true })]);
  return setOf([general, properties, newBusiness, company], [{ action: "Show", pageName: "Page4", rules: [rule("PolicyholderType", "NOT_EQUAL", "String", "Individual")] }]);
}
