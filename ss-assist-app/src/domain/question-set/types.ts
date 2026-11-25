// The question set as Core's question-set routes send it as JSON.
// Source: ../SchemeServe.Core at 247c7db46. QSA is SchemeServe.QuestionSetsApi.
//
// Serialization rules from Core:
// - Core uses Newtonsoft with the ASP.NET default settings: camelCase keys, nulls written, no global enum converter.
//   SchemeServe.BaseApi/Startup.cs:320-328.
// - A property with DefaultValueHandling.Ignore is absent when it has its C# default value (null, false, 0, zero time).
//   These properties are optional here.
// - Nullable reference types are off in Core, so each C# string can be null. Each string here allows null.
//   There are two exceptions. Question.controlType is never null, because the read turns an unknown type into Text
//   (QSA/BLL/QuestionSetSerializerService.cs:580-586). A group is never null, because Core writes it from an enum.
// - Each C# list can also be null. The read always builds each list, so a list here is not null.
//   Exceptions: RiskGroupModifier.InsurerValues, which the read sets to null when it has no values.
// - Enums with VerifiedStringEnumConverter are strings: the Display name, then the Description, then the member name.
//   SchemeServe.Libs/SchemeServe.Core.Common/Json/VerifiedStringEnumConverter.cs:92-96,
//   SchemeServe.Libs/SchemeServe.Core.Common/Extensions/Enum.cs:13-28.
// - A C# decimal is a JSON number. A C# TimeSpan is a JSON string, for example "00:00:00".

// A string of digits. Core writes it for an enum value that is not a member.
// Enum.Parse and Enum.TryParse accept a numeric string, and ToPrettyString then gives the number as text.
// SchemeServe.Libs/SchemeServe.Core.Common/Extensions/Enum.cs:27.
export type EnumNumber = `${number}`;

// QSA/Models/QuestionSets/RiskGroupModifier.cs:10-16.
// The value can also be a string of digits: Core reads it with Enum.Parse and Enum.TryParse
// (QSA/BLL/QuestionSetSerializerService.cs:223,626).
export const CANCELLATION_CALCULATION_TYPES = ["ProRata", "Full", "None"] as const;
export type CancellationCalculationType = (typeof CANCELLATION_CALCULATION_TYPES)[number] | EnumNumber;

// QSA/Models/QuestionSets/DisplayTrigger.cs:8-13
export const DISPLAY_TRIGGER_ACTIONS = ["Show", "Hide"] as const;
export type DisplayTriggerAction = (typeof DISPLAY_TRIGGER_ACTIONS)[number];

// QSA/Models/QuestionSets/Rule.cs:10-57. The JSON value is the Display name.
export const COMPARISON_TYPES = [
  "EQUAL",
  "NOT_EQUAL",
  "GREATER_THAN",
  "LESS_THAN",
  "CONTAINS",
  "NOT_CONTAINS",
  "REGEX",
  "NOT_REGEX",
  "EMAIL",
  "DATATYPE",
  "MULTI_CONTAINS",
  "LOOKUP_EQUAL",
  "LOOKUP_NOT_EQUAL",
  "IN_LOOKUP",
  "NOT_IN_LOOKUP",
] as const;
export type ComparisonType = (typeof COMPARISON_TYPES)[number];

// QSA/Models/QuestionSets/Rule.cs:59-68
export const RULE_DATA_TYPES = ["String", "Decimal", "Boolean", "Date", "Field", "Lookup"] as const;
export type RuleDataType = (typeof RULE_DATA_TYPES)[number];

// QSA/Models/QuestionSets/Rule.cs:70-75
export const RULE_ACTION_TYPES = ["Validation", "DisplayTrigger"] as const;
export type RuleActionType = (typeof RULE_ACTION_TYPES)[number];

// QSA/Models/QuestionSets/RiskGroupModifier.cs:20-25
export const RISK_GROUP_MODIFIER_TYPES = ["Discount", "Load"] as const;
export type RiskGroupModifierType = (typeof RISK_GROUP_MODIFIER_TYPES)[number];

// QSA/Models/QuestionSets/Question.cs:22-64. The JSON value is the Description.
export const POLICY_TERM_PERIODS = [
  "1-Day",
  "1-Month",
  "1-Year",
  "2-Day",
  "2-Month",
  "2-Year",
  "3-Day",
  "3-Month",
  "3-Year",
  "4-Day",
  "4-Month",
  "4-Year",
  "5-Day",
  "5-Month",
  "5-Year",
  "6-Day",
  "6-Month",
  "6-Year",
  "7-Day",
  "7-Month",
  "7-Year",
  "8-Day",
  "8-Month",
  "8-Year",
  "9-Day",
  "9-Month",
  "9-Year",
  "10-Day",
  "10-Month",
  "10-Year",
  "14-Day",
  "11-Month",
  "11-Year",
  "21-Day",
  "18-Month",
  "28-Day",
  "30-Day",
  "60-Day",
  "90-Day",
] as const;
export type PolicyTermPeriod = (typeof POLICY_TERM_PERIODS)[number];

// QSA/Models/SchemeServeObjects/IQuestionControl.cs:10-17.
// The parser accepts any string for a group. Core reads the group from the template XML with Enum.Parse
// (QSA/Models/SchemeServeObjects/TemplateParser.cs:257,415). For a number that is not a member,
// the converter writes a JSON string of digits, for example "4"
// (SchemeServe.Libs/SchemeServe.Core.Common/Json/VerifiedStringEnumConverter.cs:94-95).
export const QUESTION_GROUPS = ["All", "Standard", "Underwriting", "Calculation", "Claims"] as const;
export type QuestionGroup = (typeof QUESTION_GROUPS)[number];

// QSA/Models/QuestionSets/Question.cs:15-19
export type QuestionOption = {
  key: string | null;
  value: string | null;
};

// QSA/Models/QuestionSets/Rule.cs:8-95
export type Rule = {
  testQuestionName: string | null;
  warningText: string | null;
  testValue: string | null;
  testParameter: string | null;
  testParameterColumnIndex: number;
  testType: ComparisonType;
  testValueType: RuleDataType;
  actionType: RuleActionType;
};

// QSA/Models/QuestionSets/Validator.cs:5-8
export type Validator = {
  rules: Rule[];
};

// QSA/Models/QuestionSets/QuestionTrigger.cs:8-18
export type QuestionTrigger = {
  rules: Rule[];
  action: DisplayTriggerAction;
  targetQuestion: string | null;
};

// QSA/Models/QuestionSets/PageTrigger.cs:8-18. The page name holds a QuestionPageId.
export type PageTrigger = {
  rules: Rule[];
  action: DisplayTriggerAction;
  pageName: string | null;
};

// QSA/Models/QuestionSets/TableDiscount.cs:7-27. Core declares the first four members as public fields.
// Newtonsoft writes public fields as it writes properties.
export type TableDiscount = {
  discountOrLoad: string | null;
  rateOrFixedAmount: string | null;
  defaultValue: number;
  cancellationAction: string | null;
  coverSourceColumnName?: string | null;
  riskGroup: string | null;
  name: string | null;
  formName: string | null;
};

// QSA/Models/QuestionSets/TableCharge.cs:7-24. Core declares the first four members as public fields.
export type TableCharge = {
  coverSourceColumnName?: string | null;
  rateOrFixedAmount: string | null;
  defaultValue: number;
  cancellationAction: string | null;
  riskGroup: string | null;
  name: string | null;
  formName: string | null;
};

// QSA/Models/QuestionSets/TableColumn.cs:14-150
export type TableColumn = {
  key?: boolean;
  formName: string | null;
  required: boolean;
  resetIfHidden: boolean;
  sum: boolean;
  defaultValue?: string | null;
  width?: string | null;
  excludeOnDocuments?: boolean;
  excludeValueFromMatrixPageRow?: boolean;
  // A control type name, for example "Text". Task 6 adds the list of known names.
  // Null when the template has an unknown name: QuestionControlType.Parse gives null
  // (QSA/Models/SchemeServeObjects/QuestionControlTypes.cs:628-637), and the read copies it with no fallback
  // (QSA/Models/SchemeServeObjects/TemplateParser.cs:432, QSA/BLL/QuestionSetSerializerService.cs:776).
  controlType: string | null;
  fileLookup?: string | null;
  minDays?: number;
  maxDays?: number;
  minMonths?: number;
  maxMonths?: number;
  minYears?: number;
  maxYears?: number;
  minDateOffset?: number;
  maxDateOffset?: number;
  includeTime?: boolean;
  editTime?: boolean;
  // A TimeSpan, for example "00:00:00".
  defaultTime: string;
  isDropDownAutoComplete?: boolean;
  overrideDropdownCapacityLimit?: boolean;
  options: QuestionOption[];
  text?: string | null;
  helpText?: string | null;
  infoText?: string | null;
  maxWordLength?: number;
  includeHour?: boolean;
  defaultChecked?: boolean;
  defaultModifier?: string | null;
  defaultRate?: string | null;
  defaultResult?: string | null;
  readOnly?: boolean;
  showOnFirstPremiumQuote: boolean;
  showOnMtaQuote: boolean;
  showOnRenewalQuote: boolean;
  privacyDocumentTemplateId?: string | null;
  termsConditionsTemplateId?: string | null;
  downloadDocumentTemplateId?: string | null;
  cancellationCalculation: CancellationCalculationType;
  linkText?: string | null;
  uploadTypes?: string | null;
  reOrdered: boolean;
  // Absent for "All". See QUESTION_GROUPS.
  group?: string;
};

// QSA/Models/QuestionSets/Question.cs:20-215
export type Question = {
  cancellationCalculation: CancellationCalculationType;
  // A control type name, for example "Text". Task 6 adds the list of known names.
  // Never null: the read turns an unknown type into Text. QSA/BLL/QuestionSetSerializerService.cs:580-586.
  controlType: string;
  defaultChecked?: boolean;
  defaultModifier?: string | null;
  defaultRate?: string | null;
  defaultResult?: string | null;
  // A TimeSpan, for example "00:00:00".
  defaultTime?: string;
  defaultValue?: string | null;
  downloadDocumentTemplateId?: string | null;
  editTime?: boolean;
  fileLookup?: string | null;
  formName: string | null;
  // See QUESTION_GROUPS.
  group: string;
  helpText?: string | null;
  includeTime?: boolean;
  infoText?: string | null;
  isCoverage?: boolean;
  isDropDownAutoComplete?: boolean;
  linkText?: string | null;
  maxDays?: number;
  minDays?: number;
  maxMonths?: number;
  minMonths?: number;
  maxPageLimit?: number;
  maxQuestionsPerPage?: number;
  maxWordLength?: number;
  maxYears?: number;
  minYears?: number;
  minDateOffset?: number;
  maxDateOffset?: number;
  // Optional, because the property has DefaultValueHandling.Ignore. The read always sets a list.
  options?: QuestionOption[];
  overrideDropdownCapacityLimit?: boolean;
  percentageOf?: string | null;
  readOnly?: boolean;
  required: boolean;
  resetIfHidden: boolean;
  riskGroup?: string | null;
  riskGroupId?: number;
  showOnFirstPremiumQuote: boolean;
  showOnMtaQuote: boolean;
  showOnRenewalQuote: boolean;
  tag?: string | null;
  termsConditionsTemplateId?: string | null;
  text: string | null;
  privacyDocumentTemplateId?: string | null;
  uploadTypes?: string | null;
  terms: PolicyTermPeriod[];
  charges: TableCharge[];
  modifiers: TableDiscount[];
  columns: TableColumn[];
  // The read does not set it. QSA/BLL/QuestionSetSerializerService.cs:622-667.
  questionId?: string | null;
};

// QSA/Models/QuestionSets/QuestionPage.cs:8-43
export type QuestionPage = {
  questions: Question[];
  showOnFirstPremiumQuote: boolean;
  showOnMtaQuote: boolean;
  showOnRenewalQuote: boolean;
  pageTitle: string | null;
  questionPageId: string | null;
  stubTitle: string | null;
  pageType?: string | null;
  validators: Validator[];
  questionTriggers: QuestionTrigger[];
  isPostQuote: boolean;
  // Core computes it: questionPageId is "PageCalculation".
  isCalculationPage: boolean;
  // Core computes it: questionPageId is "PageUnderwriting". The spelling is Core's.
  isUnwritingPage: boolean;
};

// QSA/Models/QuestionSets/RiskGroupModifier.cs:42-48
export type InsurerValue = {
  insurerId: number;
  value: number;
};

// QSA/Models/QuestionSets/RiskGroupModifier.cs:18-49
export type RiskGroupModifier = {
  text: string | null;
  formName: string | null;
  isRate: boolean;
  isFee: boolean;
  // Null when the modifier has no insurer values. QSA/BLL/QuestionSetSerializerService.cs:238-239.
  insurerValues: InsurerValue[] | null;
  cancellationCalculation: CancellationCalculationType;
  type: RiskGroupModifierType;
};

// QSA/Models/QuestionSets/RiskGroup.cs:8-29
export type RiskGroup = {
  id?: number;
  name: string | null;
  position: number;
  colour: string | null;
  defaultInsurer: number;
  reportName: string | null;
  isAddOn: boolean;
  reportName_Active: boolean;
  reportName_AsTotal: boolean;
  modifiers: RiskGroupModifier[];
};

// QSA/Models/QuestionSets/QuestionSet.cs:9-25 and QSA/Models/QuestionSets/QuestionSetInput.cs:8-23.
// TemplateXml and SharedToMasterAccountId have [JsonIgnore], so the JSON does not hold them.
// The risk groups are empty for a user who is not a master user of the owning account.
export type QuestionSet = {
  schemeId: number;
  questionSetId?: number;
  masterAccountId: number;
  questionPages: QuestionPage[];
  pageTriggers: PageTrigger[];
  riskGroups: RiskGroup[];
};
