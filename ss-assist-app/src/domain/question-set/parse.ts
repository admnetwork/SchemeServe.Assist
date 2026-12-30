import {
  CANCELLATION_CALCULATION_TYPES,
  COMPARISON_TYPES,
  DISPLAY_TRIGGER_ACTIONS,
  POLICY_TERM_PERIODS,
  RISK_GROUP_MODIFIER_TYPES,
  RULE_ACTION_TYPES,
  RULE_DATA_TYPES,
} from "./types";
import type {
  EnumNumber,
  InsurerValue,
  PageTrigger,
  Question,
  QuestionOption,
  QuestionPage,
  QuestionSet,
  QuestionTrigger,
  RiskGroup,
  RiskGroupModifier,
  Rule,
  TableCharge,
  TableColumn,
  TableDiscount,
  Validator,
} from "./types";

// A place where the JSON does not match Core's question-set model.
// The path starts at "$", for example "$.questionPages[0].questions[2].formName".
// The message names the expected shape. It never holds a value from the input.
export type ParseIssue = {
  path: string;
  message: string;
};

export type ParseResult = { ok: true; set: QuestionSet } | { ok: false; issues: ParseIssue[] };

// A decoder reads one value. It returns INVALID and adds issues when the value has the wrong shape.
const INVALID = Symbol("invalid");
type Invalid = typeof INVALID;
// The issues list can also carry a list for the paths of unknown fields. findUnknownFields gives it one.
type Issues = ParseIssue[] & { unknown?: string[] };
type Decoder<T> = (value: unknown, path: string, issues: Issues) => T | Invalid;

// A field that Core can leave out of the JSON.
type Optional<T> = { optional: Decoder<T> };

// The keys of T that are optional.
type OptionalKeys<T> = { [K in keyof T]-?: object extends Pick<T, K> ? K : never }[keyof T];

// One decoder for each key of T, so the compiler finds a field that the parser does not read.
type Shape<T> = {
  [K in keyof T]-?: K extends OptionalKeys<T> ? Optional<Exclude<T[K], undefined>> : Decoder<T[K]>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function check<T>(test: (value: unknown) => value is T, message: string): Decoder<T> {
  return (value, path, issues) => {
    if (test(value)) return value;
    issues.push({ path, message });
    return INVALID;
  };
}

const string = check((v): v is string => typeof v === "string", "expected a string");
const boolean = check((v): v is boolean => typeof v === "boolean", "expected true or false");
const integer = check((v): v is number => Number.isInteger(v), "expected a whole number");
const decimal = check((v): v is number => typeof v === "number" && Number.isFinite(v), "expected a number");

function oneOf<T extends string>(values: readonly T[]): Decoder<T> {
  const allowed: ReadonlySet<string> = new Set(values);
  return check((v): v is T => typeof v === "string" && allowed.has(v), `expected one of: ${values.join(", ")}`);
}

function nullable<T>(decoder: Decoder<T>): Decoder<T | null> {
  return (value, path, issues) => (value === null ? null : decoder(value, path, issues));
}

function optional<T>(decoder: Decoder<T>): Optional<T> {
  return { optional: decoder };
}

function list<T>(item: Decoder<T>): Decoder<T[]> {
  return (value, path, issues) => {
    if (!Array.isArray(value)) {
      issues.push({ path, message: "expected a list" });
      return INVALID;
    }
    const out: T[] = [];
    let valid = true;
    value.forEach((entry: unknown, index) => {
      const decoded = item(entry, `${path}[${index}]`, issues);
      if (decoded === INVALID) valid = false;
      else out.push(decoded);
    });
    return valid ? out : INVALID;
  };
}

// Reads the known fields of an object. It leaves an unknown field out of the result. When the issues list carries an
// unknown list, it adds the path of each unknown field to it.
function object<T>(shape: Shape<T>): Decoder<T> & { keys: readonly string[] } {
  const fields: [string, Decoder<unknown> | Optional<unknown>][] = Object.entries(shape);
  const known: ReadonlySet<string> = new Set(Object.keys(shape));
  const decode: Decoder<T> = (value, path, issues) => {
    if (!isRecord(value)) {
      issues.push({ path, message: "expected an object" });
      return INVALID;
    }
    if (issues.unknown) for (const key of Object.keys(value)) if (!known.has(key)) issues.unknown.push(`${path}.${key}`);
    const out: Record<string, unknown> = {};
    let valid = true;
    for (const [key, field] of fields) {
      const fieldPath = `${path}.${key}`;
      const present = Object.prototype.hasOwnProperty.call(value, key);
      const isOptional = typeof field === "object";
      if (!present) {
        if (isOptional) continue;
        issues.push({ path: fieldPath, message: "missing" });
        valid = false;
        continue;
      }
      const decoded = (isOptional ? field.optional : field)(value[key], fieldPath, issues);
      if (decoded === INVALID) valid = false;
      else out[key] = decoded;
    }
    // The shape has one decoder for each key of T, and each decoder returned its type.
    return valid ? (out as T) : INVALID;
  };
  return Object.assign(decode, { keys: Object.keys(shape) });
}

const text = nullable(string);
// A member name, or a string of digits for a value that is not a member. See EnumNumber in types.ts.
function enumOrDigits<T extends string>(values: readonly T[]): Decoder<T | EnumNumber> {
  const allowed: ReadonlySet<string> = new Set(values);
  return check(
    (v): v is T | EnumNumber => typeof v === "string" && (allowed.has(v) || /^\d+$/.test(v)),
    `expected one of: ${values.join(", ")}, or a string of digits`,
  );
}

const cancellationCalculation = enumOrDigits(CANCELLATION_CALCULATION_TYPES);
const action = oneOf(DISPLAY_TRIGGER_ACTIONS);

const questionOption = object<QuestionOption>({ key: text, value: text });

const rule = object<Rule>({
  testQuestionName: text,
  warningText: text,
  testValue: text,
  testParameter: text,
  testParameterColumnIndex: integer,
  testType: oneOf(COMPARISON_TYPES),
  testValueType: oneOf(RULE_DATA_TYPES),
  actionType: oneOf(RULE_ACTION_TYPES),
});

const validator = object<Validator>({ rules: list(rule) });

const questionTrigger = object<QuestionTrigger>({ rules: list(rule), action, targetQuestion: text });

const pageTrigger = object<PageTrigger>({ rules: list(rule), action, pageName: text });

const tableDiscount = object<TableDiscount>({
  discountOrLoad: text,
  rateOrFixedAmount: text,
  defaultValue: decimal,
  cancellationAction: text,
  coverSourceColumnName: optional(text),
  riskGroup: text,
  name: text,
  formName: text,
});

const tableCharge = object<TableCharge>({
  coverSourceColumnName: optional(text),
  rateOrFixedAmount: text,
  defaultValue: decimal,
  cancellationAction: text,
  riskGroup: text,
  name: text,
  formName: text,
});

const tableColumn = object<TableColumn>({
  key: optional(boolean),
  formName: text,
  required: boolean,
  resetIfHidden: boolean,
  sum: boolean,
  defaultValue: optional(text),
  width: optional(text),
  excludeOnDocuments: optional(boolean),
  excludeValueFromMatrixPageRow: optional(boolean),
  controlType: text,
  fileLookup: optional(text),
  minDays: optional(integer),
  maxDays: optional(integer),
  minMonths: optional(integer),
  maxMonths: optional(integer),
  minYears: optional(integer),
  maxYears: optional(integer),
  minDateOffset: optional(integer),
  maxDateOffset: optional(integer),
  includeTime: optional(boolean),
  editTime: optional(boolean),
  defaultTime: string,
  isDropDownAutoComplete: optional(boolean),
  overrideDropdownCapacityLimit: optional(boolean),
  options: list(questionOption),
  text: optional(text),
  helpText: optional(text),
  infoText: optional(text),
  maxWordLength: optional(integer),
  includeHour: optional(boolean),
  defaultChecked: optional(boolean),
  defaultModifier: optional(text),
  defaultRate: optional(text),
  defaultResult: optional(text),
  readOnly: optional(boolean),
  showOnFirstPremiumQuote: boolean,
  showOnMtaQuote: boolean,
  showOnRenewalQuote: boolean,
  privacyDocumentTemplateId: optional(text),
  termsConditionsTemplateId: optional(text),
  downloadDocumentTemplateId: optional(text),
  cancellationCalculation,
  linkText: optional(text),
  uploadTypes: optional(text),
  reOrdered: boolean,
  group: optional(string),
});

const question = object<Question>({
  cancellationCalculation,
  controlType: string,
  defaultChecked: optional(boolean),
  defaultModifier: optional(text),
  defaultRate: optional(text),
  defaultResult: optional(text),
  defaultTime: optional(string),
  defaultValue: optional(text),
  downloadDocumentTemplateId: optional(text),
  editTime: optional(boolean),
  fileLookup: optional(text),
  formName: text,
  group: string,
  helpText: optional(text),
  includeTime: optional(boolean),
  infoText: optional(text),
  isCoverage: optional(boolean),
  isDropDownAutoComplete: optional(boolean),
  linkText: optional(text),
  maxDays: optional(integer),
  minDays: optional(integer),
  maxMonths: optional(integer),
  minMonths: optional(integer),
  maxPageLimit: optional(integer),
  maxQuestionsPerPage: optional(integer),
  maxWordLength: optional(integer),
  maxYears: optional(integer),
  minYears: optional(integer),
  minDateOffset: optional(integer),
  maxDateOffset: optional(integer),
  options: optional(list(questionOption)),
  overrideDropdownCapacityLimit: optional(boolean),
  percentageOf: optional(text),
  readOnly: optional(boolean),
  required: boolean,
  resetIfHidden: boolean,
  riskGroup: optional(text),
  riskGroupId: optional(integer),
  showOnFirstPremiumQuote: boolean,
  showOnMtaQuote: boolean,
  showOnRenewalQuote: boolean,
  tag: optional(text),
  termsConditionsTemplateId: optional(text),
  text,
  privacyDocumentTemplateId: optional(text),
  uploadTypes: optional(text),
  terms: list(oneOf(POLICY_TERM_PERIODS)),
  charges: list(tableCharge),
  modifiers: list(tableDiscount),
  columns: list(tableColumn),
  questionId: optional(text),
});

const questionPage = object<QuestionPage>({
  questions: list(question),
  showOnFirstPremiumQuote: boolean,
  showOnMtaQuote: boolean,
  showOnRenewalQuote: boolean,
  pageTitle: text,
  questionPageId: text,
  stubTitle: text,
  pageType: optional(text),
  validators: list(validator),
  questionTriggers: list(questionTrigger),
  isPostQuote: boolean,
  isCalculationPage: boolean,
  isUnwritingPage: boolean,
});

const insurerValue = object<InsurerValue>({ insurerId: integer, value: decimal });

const riskGroupModifier = object<RiskGroupModifier>({
  text,
  formName: text,
  isRate: boolean,
  isFee: boolean,
  insurerValues: nullable(list(insurerValue)),
  cancellationCalculation,
  type: oneOf(RISK_GROUP_MODIFIER_TYPES),
});

const riskGroup = object<RiskGroup>({
  id: optional(integer),
  name: text,
  position: integer,
  colour: text,
  defaultInsurer: integer,
  reportName: text,
  isAddOn: boolean,
  reportName_Active: boolean,
  reportName_AsTotal: boolean,
  modifiers: list(riskGroupModifier),
});

const questionSet = object<QuestionSet>({
  schemeId: integer,
  questionSetId: optional(integer),
  masterAccountId: integer,
  questionPages: list(questionPage),
  pageTriggers: list(pageTrigger),
  riskGroups: list(riskGroup),
});

// The names of the fields that Core's model has, as Assist knows it.
export const QUESTION_SET_FIELDS = { page: questionPage.keys, question: question.keys, column: tableColumn.keys, option: questionOption.keys } as const;

// Checks the JSON from a Core question-set read against Core's model. It never throws.
// A missing required field or list is an issue. It does not become an empty value.
export function parseQuestionSet(json: unknown): ParseResult {
  const issues: ParseIssue[] = [];
  const set = questionSet(json, "$", issues);
  return set === INVALID ? { ok: false, issues } : { ok: true, set };
}

// The path of each field in the JSON that Core's model, as Assist knows it, does not have. A save sends the parsed set,
// so it would lose such a field, for example one that a newer Core adds. The paths are in the order of the JSON.
export function findUnknownFields(json: unknown): string[] {
  const issues: Issues = Object.assign<ParseIssue[], { unknown: string[] }>([], { unknown: [] });
  questionSet(json, "$", issues);
  return issues.unknown ?? [];
}
