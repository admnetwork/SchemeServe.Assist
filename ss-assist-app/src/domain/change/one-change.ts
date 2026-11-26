import { newNameCollisions } from "../checks/name-collisions";
import { CALCULATION_PAGE_ID } from "../question-set/calculation-page";
import { isMultiRow, loadOrDiscountType, parseControlType, type ControlType } from "../question-set/control-types";
import type { NameIndex } from "../question-set/names";
import type { ParseIssue } from "../question-set/parse";
import { isReservedName } from "../question-set/reserved-names";
import type { Question, QuestionOption, QuestionPage, QuestionSet } from "../question-set/types";
import { hasWhiteSpace } from "../question-set/whitespace";

// One change to a question set, as the model proposes it for E1 and slice 2.
// Spec: docs/specs/done/slice-1-domain-library.md, "The one-change shape", and
// docs/specs/doing/slice-2-scheme-edit.md, "The operations". The shape has no apply.

export type NewOption = { key: string; value: string };

export type NewQuestion = {
  formName: string;
  controlType: string;
  text: string;
  required: boolean;
  options?: NewOption[];
  // The quote-type flags. A flag that the change leaves out is true, as Core's XML default is
  // (QSA/Models/SchemeServeObjects/QuestionFromXml.cs:93, :103-104).
  showOnFirstPremiumQuote?: boolean;
  showOnMtaQuote?: boolean;
  showOnRenewalQuote?: boolean;
};

// The quote-type flags of a question. A false flag skips the question for that quote type
// (SchemeServe.QuoteApi/DAL/ValidationData.cs:83-96).
export const QUOTE_TYPE_FLAGS = ["showOnFirstPremiumQuote", "showOnMtaQuote", "showOnRenewalQuote"] as const;
export type QuoteTypeFlag = (typeof QUOTE_TYPE_FLAGS)[number];

// The fields that update-question may change, each with the type of its value.
export type FieldValues = { text: string; helpText: string; infoText: string; required: boolean; controlType: string } & Record<QuoteTypeFlag, boolean>;
export type UpdateField = keyof FieldValues;

export type AddQuestion = {
  op: "add-question";
  // A questionPageId.
  page: string;
  // The form name of the question that comes before the new question, or null for the start of the page.
  after: string | null;
  question: NewQuestion;
};

export type UpdateQuestion = { [F in UpdateField]: { op: "update-question"; formName: string; field: F; value: FieldValues[F] } }[UpdateField];

export type RemoveQuestion = { op: "remove-question"; formName: string };

export type AddOption = { op: "add-option"; formName: string; option: NewOption };

// Change the value of the option with this key. The key does not change.
export type UpdateOption = { op: "update-option"; formName: string; key: string; value: string };

// The request asks for a question that exists. The change names it and changes nothing.
export type Duplicate = { op: "duplicate"; formName: string; reason: string };

export type OneChange = AddQuestion | UpdateQuestion | RemoveQuestion | AddOption | UpdateOption | Duplicate;

export const OPS = ["add-question", "update-question", "remove-question", "add-option", "update-option", "duplicate"] as const;
export const UPDATE_FIELDS: readonly UpdateField[] = ["text", "helpText", "infoText", "required", "controlType", ...QUOTE_TYPE_FLAGS];

export type ParseOneChangeResult = { ok: true; change: OneChange } | { ok: false; issues: ParseIssue[] };

// The reader of one change. It is strict: an unknown op, a missing field, an extra field, or a wrong type gives an
// issue. The path starts at "$". A message names the expected shape and never holds a value or a key from the input.
// It never throws.

type Fields = Record<string, unknown>;

function isRecord(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

class Reader {
  readonly issues: ParseIssue[] = [];

  issue(path: string, message: string): void {
    this.issues.push({ path, message });
  }

  // The object at the path, with only the allowed keys, or null.
  object(value: unknown, path: string, keys: readonly string[]): Fields | null {
    if (!isRecord(value)) {
      this.issue(path, "expected an object");
      return null;
    }
    const allowed = new Set(keys);
    if (Object.keys(value).some((key) => !allowed.has(key))) this.issue(path, "has a field that the op does not allow");
    return value;
  }

  // A string. An identifier must not be empty.
  string(value: unknown, path: string, identifier = false): string {
    if (typeof value === "string" && (!identifier || value.length > 0)) return value;
    this.issue(path, identifier ? "expected a string that is not empty" : "expected a string");
    return "";
  }

  // A form name that is not empty, or null.
  after(value: unknown, path: string): string | null {
    if (value === null || (typeof value === "string" && value.length > 0)) return value;
    this.issue(path, "expected a form name or null");
    return null;
  }

  boolean(value: unknown, path: string): boolean {
    if (typeof value === "boolean") return value;
    this.issue(path, "expected true or false");
    return false;
  }

  option(value: unknown, path: string): NewOption {
    const fields = this.object(value, path, ["key", "value"]);
    if (fields === null) return { key: "", value: "" };
    return { key: this.string(fields.key, `${path}.key`), value: this.string(fields.value, `${path}.value`) };
  }

  question(value: unknown, path: string): NewQuestion {
    const fields = this.object(value, path, ["formName", "controlType", "text", "required", "options", ...QUOTE_TYPE_FLAGS]);
    if (fields === null) return { formName: "", controlType: "", text: "", required: false };
    const question: NewQuestion = {
      formName: this.string(fields.formName, `${path}.formName`, true),
      controlType: this.string(fields.controlType, `${path}.controlType`, true),
      text: this.string(fields.text, `${path}.text`),
      required: this.boolean(fields.required, `${path}.required`),
    };
    // Each flag is optional. A flag that is present must be true or false.
    for (const flag of QUOTE_TYPE_FLAGS) {
      if (flag in fields) question[flag] = this.boolean(fields[flag], `${path}.${flag}`);
    }
    if (!("options" in fields)) return question;
    if (!Array.isArray(fields.options)) {
      this.issue(`${path}.options`, "expected a list");
      return question;
    }
    return { ...question, options: fields.options.map((option, index) => this.option(option, `${path}.options[${index}]`)) };
  }

  update(fields: Fields): UpdateQuestion | null {
    const formName = this.string(fields.formName, "$.formName", true);
    const field = UPDATE_FIELDS.find((name) => name === fields.field);
    if (field === undefined) {
      this.issue("$.field", `expected one of: ${UPDATE_FIELDS.join(", ")}`);
      return null;
    }
    const value = fields.value;
    switch (field) {
      case "required":
      case "showOnFirstPremiumQuote":
      case "showOnMtaQuote":
      case "showOnRenewalQuote":
        return { op: "update-question", formName, field, value: this.boolean(value, "$.value") };
      case "controlType":
        return { op: "update-question", formName, field, value: this.string(value, "$.value", true) };
      default:
        return { op: "update-question", formName, field, value: this.string(value, "$.value") };
    }
  }

  change(json: unknown): OneChange | null {
    if (!isRecord(json)) {
      this.issue("$", "expected an object");
      return null;
    }
    const op = OPS.find((name) => name === json.op);
    if (op === undefined) {
      this.issue("$.op", `expected one of: ${OPS.join(", ")}`);
      return null;
    }
    switch (op) {
      case "add-question": {
        const fields = this.object(json, "$", ["op", "page", "after", "question"]);
        if (fields === null) return null;
        const page = this.string(fields.page, "$.page", true);
        const after = this.after(fields.after, "$.after");
        return { op, page, after, question: this.question(fields.question, "$.question") };
      }
      case "update-question": {
        const fields = this.object(json, "$", ["op", "formName", "field", "value"]);
        return fields === null ? null : this.update(fields);
      }
      case "remove-question": {
        const fields = this.object(json, "$", ["op", "formName"]);
        if (fields === null) return null;
        return { op, formName: this.string(fields.formName, "$.formName", true) };
      }
      case "add-option": {
        const fields = this.object(json, "$", ["op", "formName", "option"]);
        if (fields === null) return null;
        return { op, formName: this.string(fields.formName, "$.formName", true), option: this.option(fields.option, "$.option") };
      }
      case "update-option": {
        const fields = this.object(json, "$", ["op", "formName", "key", "value"]);
        if (fields === null) return null;
        const formName = this.string(fields.formName, "$.formName", true);
        // The key is read as the key of add-option is read.
        return { op, formName, key: this.string(fields.key, "$.key"), value: this.string(fields.value, "$.value") };
      }
      case "duplicate": {
        const fields = this.object(json, "$", ["op", "formName", "reason"]);
        if (fields === null) return null;
        return { op, formName: this.string(fields.formName, "$.formName", true), reason: this.string(fields.reason, "$.reason") };
      }
    }
  }
}

// Read one change from JSON. It never throws.
export function parseOneChange(json: unknown): ParseOneChangeResult {
  const reader = new Reader();
  let change: OneChange | null;
  try {
    change = reader.change(json);
  } catch {
    // A getter or a proxy in the input can throw. Fixed text only.
    return { ok: false, issues: [{ path: "$", message: "could not be read" }] };
  }
  if (change === null || reader.issues.length > 0) return { ok: false, issues: reader.issues };
  return { ok: true, change };
}

// One problem of a parsed change against a set. A problem holds identifiers from the change only, never text.
export type ChangeProblem =
  | { kind: "page-not-found"; page: string }
  | { kind: "after-not-on-page"; page: string; after: string }
  | { kind: "question-not-found"; formName: string }
  // Core refuses the new form name at the next save: the name or a name that Core generates for it exists.
  | { kind: "name-refused"; formName: string }
  // Core refuses a new form name with whitespace or a reserved new form name (QuestionSetsService.cs:377-381,
  // :397-401). A new name is never in savedNames, so the exemption for saved names does not apply.
  | { kind: "name-has-whitespace"; formName: string }
  | { kind: "name-reserved"; formName: string }
  | { kind: "unknown-control-type"; controlType: string }
  // The new question has a multi-row, load, or discount type. The one-change shape has no columns, and Publish
  // refuses a load or discount type on a page (QSA/DAL/QuestionSetsData.cs:641-644).
  | { kind: "control-type-not-allowed"; formName: string; controlType: string }
  // The update changes the control type to or from a multi-row, load, or discount type. controlType is the new type.
  | { kind: "control-type-change-not-allowed"; formName: string; controlType: string }
  // The update changes the control type to a select type, and the question has no options.
  | { kind: "no-options-for-type"; formName: string; controlType: string }
  // The question to remove is on the calculation page.
  | { kind: "calculation-page-question"; formName: string }
  // The question has no option with the key of update-option.
  | { kind: "option-not-found"; formName: string; key: string }
  // The new question has a list with options, and its type is not a select type.
  | { kind: "field-not-allowed"; formName: string; field: "options" }
  // Two options of the new question have the same key.
  | { kind: "option-key-repeated"; formName: string; key: string }
  // Two options of the new question have the same value after normalizeText.
  | { kind: "option-value-repeated"; formName: string }
  | { kind: "not-a-select-question"; formName: string }
  | { kind: "no-options-list"; formName: string }
  // The added option has the key or the value of an option that the question has. For update-option, another option
  // of the question has the new value.
  | { kind: "option-key-exists"; formName: string; key: string }
  | { kind: "option-value-exists"; formName: string };

// The types whose options a person chooses from. The read turns YesNo and YesNoDropDown into Radio and DropDown
// (QSA/BLL/QuestionSetSerializerService.cs:589-603), so a read set holds only these two.
export const SELECT_TYPES: readonly ControlType[] = ["Radio", "DropDown"];

function isSelect(controlType: string): boolean {
  const type = parseControlType(controlType);
  return type !== null && SELECT_TYPES.includes(type);
}

// A multi-row type (QCT:330-335, :376-382) or a load or discount type (QCT:150-156), as control-types.ts lists them.
// The match ignores case, as QCT:628-637 does.
function isRowOrLoadType(controlType: string | null): boolean {
  return isMultiRow(controlType) || loadOrDiscountType(controlType) !== null;
}

// The question with the form name, and its page. A column is not a question.
function findQuestion(set: QuestionSet, formName: string): { question: Question; page: QuestionPage } | undefined {
  for (const page of set.questionPages) {
    const question = page.questions.find((item) => item.formName === formName);
    if (question) return { question, page };
  }
  return undefined;
}

function checkAdd(change: AddQuestion, set: QuestionSet, nameIndex: NameIndex): ChangeProblem[] {
  const problems: ChangeProblem[] = [];
  const { formName, controlType, options } = change.question;
  // The name index has no map of pages, so find the page in the set.
  const page = set.questionPages.find((item) => item.questionPageId === change.page);
  if (page === undefined) problems.push({ kind: "page-not-found", page: change.page });
  else if (change.after !== null && !page.questions.some((item) => item.formName === change.after)) {
    problems.push({ kind: "after-not-on-page", page: change.page, after: change.after });
  }
  if (newNameCollisions(nameIndex, formName, controlType).length > 0) problems.push({ kind: "name-refused", formName });
  if (hasWhiteSpace(formName)) problems.push({ kind: "name-has-whitespace", formName });
  if (isReservedName(formName)) problems.push({ kind: "name-reserved", formName });
  if (parseControlType(controlType) === null) problems.push({ kind: "unknown-control-type", controlType });
  else if (isRowOrLoadType(controlType)) problems.push({ kind: "control-type-not-allowed", formName, controlType });
  // An empty options list is allowed on any type, because the read gives a list to each question with no file lookup
  // (QSA/BLL/QuestionSetSerializerService.cs:681-690). A list with options is allowed on a select type only.
  else if (options !== undefined && options.length > 0 && !isSelect(controlType)) {
    problems.push({ kind: "field-not-allowed", formName, field: "options" });
  }
  const keys = new Set<string>();
  const values = new Set<string>();
  for (const { key, value } of options ?? []) {
    if (keys.has(key)) problems.push({ kind: "option-key-repeated", formName, key });
    if (values.has(normalizeText(value))) problems.push({ kind: "option-value-repeated", formName });
    keys.add(key);
    values.add(normalizeText(value));
  }
  return problems;
}

// A text value for a match: trim it, fold the case, change each run of white space to one space, and remove one
// final full stop. The E1 scorer compares text with the same steps (eval/e1/README.md).
export function normalizeText(value: string | null): string {
  return (value ?? "").trim().toLowerCase().replace(/\s+/g, " ").replace(/\.$/, "").trim();
}

// The problems of an added option against the options of the question. A key is an identifier, so its match is
// exact. A value is text that the person sees, so its match is after normalizeText.
function optionProblems(change: AddOption, options: readonly QuestionOption[]): ChangeProblem[] {
  const { formName, option } = change;
  const problems: ChangeProblem[] = [];
  if (options.some((item) => item.key === option.key)) problems.push({ kind: "option-key-exists", formName, key: option.key });
  if (options.some((item) => normalizeText(item.value) === normalizeText(option.value))) problems.push({ kind: "option-value-exists", formName });
  return problems;
}

// The problems of a parsed change against the set. An empty list means that the change can apply.
// nameIndex is buildNameIndex(set). The function does not apply the change.
// It checks the change only, not the rest of the set. Slice 2 runs the full check list on the set after the apply.
export function checkOneChange(change: OneChange, set: QuestionSet, nameIndex: NameIndex): ChangeProblem[] {
  if (change.op === "add-question") return checkAdd(change, set, nameIndex);
  const found = findQuestion(set, change.formName);
  if (found === undefined) return [{ kind: "question-not-found", formName: change.formName }];
  const { question, page } = found;
  const { formName } = change;
  switch (change.op) {
    case "update-question":
      // parseOneChange refuses a field that is not in UPDATE_FIELDS, so a parsed change holds only a listed field.
      return change.field === "controlType" ? checkTypeUpdate(formName, question, change.value) : [];
    case "remove-question":
      // Core's calculation page is the page with this id, with a case-sensitive match. QuestionPage.cs:42.
      return page.questionPageId === CALCULATION_PAGE_ID ? [{ kind: "calculation-page-question", formName }] : [];
    case "add-option":
      if (!isSelect(question.controlType)) return [{ kind: "not-a-select-question", formName }];
      if (question.options === undefined) return [{ kind: "no-options-list", formName }];
      return optionProblems(change, question.options);
    case "update-option": {
      // A key is an identifier, so its match is exact.
      const options = question.options ?? [];
      if (!options.some((item) => item.key === change.key)) return [{ kind: "option-not-found", formName, key: change.key }];
      // Another option has the new value, with the match of add-option. The option's own value is allowed.
      const others = options.filter((item) => item.key !== change.key);
      if (others.some((item) => normalizeText(item.value) === normalizeText(change.value))) return [{ kind: "option-value-exists", formName }];
      return [];
    }
    case "duplicate":
      return [];
  }
}

// The problems of a control type update.
function checkTypeUpdate(formName: string, question: Question, value: string): ChangeProblem[] {
  const type = parseControlType(value);
  if (type === null) return [{ kind: "unknown-control-type", controlType: value }];
  // The same type in another case is not a change. A current type that is not in All, such as TableLoad, always
  // differs, because the new type is in All.
  const changes = parseControlType(question.controlType) !== type;
  if (changes && (isRowOrLoadType(question.controlType) || isRowOrLoadType(value))) {
    return [{ kind: "control-type-change-not-allowed", formName, controlType: value }];
  }
  // A select type with no options gives the person nothing to choose. Radio and DropDown do not need a file lookup, so
  // Core clears the file lookup at save and at read (SER:1043-1046, :676-679). The read then takes the options from
  // the saved list (SER:681-690). So an empty list and no list both give a select question with no options.
  // YesNo and YesNoDropDown are not select types here, because the read gives each of them two options (SER:589-603).
  // SER is QSA/BLL/QuestionSetSerializerService.cs.
  if (isSelect(value) && (question.options ?? []).length === 0) return [{ kind: "no-options-for-type", formName, controlType: value }];
  return [];
}
