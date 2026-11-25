import { newNameCollisions } from "../checks/name-collisions";
import { parseControlType, type ControlType } from "../question-set/control-types";
import type { NameIndex } from "../question-set/names";
import type { ParseIssue } from "../question-set/parse";
import { isReservedName } from "../question-set/reserved-names";
import type { Question, QuestionOption, QuestionSet } from "../question-set/types";
import { hasWhiteSpace } from "../question-set/whitespace";

// One change to a question set, as the model proposes it for E1 and slice 2.
// Spec: docs/specs/doing/slice-1-domain-library.md, "The one-change shape".
// The shape has no apply. Slice 2 adds the apply, and may extend the shape.

export type NewOption = { key: string; value: string };

export type NewQuestion = {
  formName: string;
  controlType: string;
  text: string;
  required: boolean;
  options?: NewOption[];
};

// The fields that update-question may change, each with the type of its value.
export type FieldValues = { text: string; helpText: string; required: boolean; controlType: string };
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

export type AddOption = { op: "add-option"; formName: string; option: NewOption };

// The request asks for a question that exists. The change names it and changes nothing.
export type Duplicate = { op: "duplicate"; formName: string; reason: string };

export type OneChange = AddQuestion | UpdateQuestion | AddOption | Duplicate;

export const OPS = ["add-question", "update-question", "add-option", "duplicate"] as const;
export const UPDATE_FIELDS: readonly UpdateField[] = ["text", "helpText", "required", "controlType"];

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
    const fields = this.object(value, path, ["formName", "controlType", "text", "required", "options"]);
    if (fields === null) return { formName: "", controlType: "", text: "", required: false };
    const question: NewQuestion = {
      formName: this.string(fields.formName, `${path}.formName`, true),
      controlType: this.string(fields.controlType, `${path}.controlType`, true),
      text: this.string(fields.text, `${path}.text`),
      required: this.boolean(fields.required, `${path}.required`),
    };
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
      case "add-option": {
        const fields = this.object(json, "$", ["op", "formName", "option"]);
        if (fields === null) return null;
        return { op, formName: this.string(fields.formName, "$.formName", true), option: this.option(fields.option, "$.option") };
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
  // The new question has a list with options, and its type is not a select type.
  | { kind: "field-not-allowed"; formName: string; field: "options" }
  // Two options of the new question have the same key.
  | { kind: "option-key-repeated"; formName: string; key: string }
  // Two options of the new question have the same value after normalizeText.
  | { kind: "option-value-repeated"; formName: string }
  | { kind: "not-a-select-question"; formName: string }
  | { kind: "no-options-list"; formName: string }
  // The added option has the key or the value of an option that the question has.
  | { kind: "option-key-exists"; formName: string; key: string }
  | { kind: "option-value-exists"; formName: string };

// The types whose options a person chooses from. The read turns YesNo and YesNoDropDown into Radio and DropDown
// (QSA/BLL/QuestionSetSerializerService.cs:589-603), so a read set holds only these two.
export const SELECT_TYPES: readonly ControlType[] = ["Radio", "DropDown"];

function isSelect(controlType: string): boolean {
  const type = parseControlType(controlType);
  return type !== null && SELECT_TYPES.includes(type);
}

function findQuestion(set: QuestionSet, formName: string): Question | undefined {
  for (const page of set.questionPages) {
    const question = page.questions.find((item) => item.formName === formName);
    if (question) return question;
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
  const question = findQuestion(set, change.formName);
  if (question === undefined) return [{ kind: "question-not-found", formName: change.formName }];
  if (change.op === "update-question" && change.field === "controlType" && parseControlType(change.value) === null) {
    return [{ kind: "unknown-control-type", controlType: change.value }];
  }
  if (change.op === "add-option") {
    if (!isSelect(question.controlType)) return [{ kind: "not-a-select-question", formName: change.formName }];
    if (question.options === undefined) return [{ kind: "no-options-list", formName: change.formName }];
    return optionProblems(change, question.options);
  }
  return [];
}
