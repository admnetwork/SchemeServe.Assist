import { newNameCollisions, saveCheckCollisions, serializerCollisions } from "../checks/name-collisions";
import { CALCULATION_PAGE_ID } from "../question-set/calculation-page";
import { COLUMN_TYPES_NEED_SETUP, compositeSuffixes, isMultiRow, loadOrDiscountType, parseControlType, permittedChildren, type ControlType } from "../question-set/control-types";
import { buildNameIndex, type NameEntry, type NameIndex } from "../question-set/names";
import type { ParseIssue } from "../question-set/parse";
import { isReservedName } from "../question-set/reserved-names";
import { isBlank } from "../question-set/blank";
import type { Question, QuestionOption, QuestionPage, QuestionSet, TableColumn } from "../question-set/types";
import { hasWhiteSpace } from "../question-set/whitespace";
import { sameJson } from "./diff";
import { insurerById, resolveInsurer, type InsurerList } from "./insurers";
import { isLookupType } from "./lookups";
import type { SystemIdReferenceProblem } from "./system-id-apply";

// One change to a question set, as the model proposes it for E1 and slice 2.
// Spec: docs/specs/done/slice-1-domain-library.md, "The one-change shape", and
// docs/specs/done/slice-2-scheme-edit.md, "The operations". The shape has no apply.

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
  // The id of a data lookup (QSA/Models/QuestionSets/Question.cs:105). Required for a lookup type, and refused for
  // every other type.
  fileLookup?: string;
};

// The quote-type flags of a question. A false flag skips the question for that quote type
// (SchemeServe.QuoteApi/DAL/ValidationData.cs:83-96).
export const QUOTE_TYPE_FLAGS = ["showOnFirstPremiumQuote", "showOnMtaQuote", "showOnRenewalQuote"] as const;
export type QuoteTypeFlag = (typeof QUOTE_TYPE_FLAGS)[number];

// The fields that update-question may change, each with the type of its value. fileLookup alone changes the lookup of
// a lookup question.
export type FieldValues = {
  text: string;
  helpText: string;
  infoText: string;
  required: boolean;
  controlType: string;
  fileLookup: string;
} & Record<QuoteTypeFlag, boolean>;
export type UpdateField = keyof FieldValues;

export type AddQuestion = {
  op: "add-question";
  // A questionPageId.
  page: string;
  // The form name of the question that comes before the new question, or null for the start of the page.
  after: string | null;
  question: NewQuestion;
};

// A change of the control type to a lookup type carries the lookup in fileLookup, in the same change. No other
// update takes fileLookup beside its field.
export type UpdateQuestion = {
  [F in UpdateField]: { op: "update-question"; formName: string; field: F; value: FieldValues[F] } & (F extends "controlType" ? { fileLookup?: string } : unknown);
}[UpdateField];

// The fields that update-column may change, each with the type of its value. Plan:
// docs/specs/doing/slice-2a-feedback-from-user-plan.md, "Architecture decisions" and Task 3. A column change sets no
// lookup, so it has no fileLookup field.
export type ColumnFieldValues = {
  text: string;
  helpText: string;
  infoText: string;
  required: boolean;
  controlType: string;
} & Record<QuoteTypeFlag, boolean>;
export type ColumnField = keyof ColumnFieldValues;

// Change one field of one column of a multi-row question. formName is the form name of the question, and column is
// the form name of the column.
export type UpdateColumn = {
  [F in ColumnField]: { op: "update-column"; formName: string; column: string; field: F; value: ColumnFieldValues[F] };
}[ColumnField];

// A column of a new table. A new column sets no lookup, so it has no fileLookup field.
export type NewTableColumn = Omit<NewQuestion, "fileLookup">;

// The values of a new table that a source can leave open. keyColumn is the form name of the column that identifies a
// row, linkText the text of the link that adds a row, and rowLimit the largest number of rows.
export type TableSettings = { keyColumn: string; linkText: string; rowLimit: number };
export type OpenTableSettings = { [F in keyof TableSettings]: TableSettings[F] | null };

type TableWith<Settings> = {
  op: "add-table";
  page: string;
  after: string | null;
  question: Omit<NewQuestion, "options" | "fileLookup"> & Settings & { columns: NewTableColumn[] };
};

// Add a TableControl or a MultiPage question together with its columns (slice 11 Task 26). page and after are as in
// add-question. Only the section call of a specification build gives this op (src/domain/build/spec-table.ts). It is not
// in OneChange, OPS, or ONE_CHANGE_SCHEMA, so the chat does not offer it, and E1 measures the same prompt.
// checkOneChange and applyChange take it.
export type AddTable = TableWith<TableSettings>;

// The change as the model gives it: a setting that the source does not give is null.
export type OpenAddTable = TableWith<OpenTableSettings>;

// Add columns to a TableControl or a MultiPage question that exists (slice 11 Task 28). formName is the form name of the
// table. after is the form name of the column before the new columns, or null for the start. The table keeps its key
// question and its settings. Like add-table, only a specification build gives this op, and the chat does not offer it.
export type AddColumns = { op: "add-columns"; formName: string; after: string | null; columns: NewTableColumn[] };

// The changes that only a specification build makes.
export type BuildOnlyChange = AddTable | AddColumns;

export type RemoveQuestion = { op: "remove-question"; formName: string };

export type AddOption = { op: "add-option"; formName: string; option: NewOption };

// Change the value of the option with this key. The key does not change.
export type UpdateOption = { op: "update-option"; formName: string; key: string; value: string };

// The request asks for a question that exists. The change names it and changes nothing.
export type Duplicate = { op: "duplicate"; formName: string; reason: string };

// A new question page. The field names are Core's (QSA/Models/QuestionSets/QuestionPage.cs:20-34). A flag that the
// change leaves out is true, as for a question. Core's XML read also defaults each page flag to true
// (QSA/Models/SchemeServeObjects/TemplateParser.cs:118-120). A false flag skips the page for that quote type
// (SchemeServe.QuoteApi/DAL/ValidationData.cs:72-76). The shape has no isPostQuote, so a new page is never a post-quote
// page.
export type NewPage = {
  questionPageId: string;
  pageTitle: string;
  // The short title.
  stubTitle: string;
  showOnFirstPremiumQuote?: boolean;
  showOnMtaQuote?: boolean;
  showOnRenewalQuote?: boolean;
};

export type AddPage = {
  op: "add-page";
  page: NewPage;
  // The questionPageId of the page that comes before the new page, or null for the start of the set.
  after: string | null;
};

// Set the insurer of one risk group. Plan: docs/specs/done/slice-2-scheme-edit-plan.md, Task 15. riskGroup is the
// exact name of a risk group in the set. insurerName is the name of the insurer as the request gives it. The model
// never gives an insurer id: code finds the id in the scheme's loaded insurer list (resolveInsurer in insurers.ts).
// An empty name is read, so that code can block it with a plain reason: the request names no insurer.
export type SetInsurer = { op: "risk-group.set-insurer"; riskGroup: string; insurerName: string };

// A request to clear the insurer of a risk group. Assist does not clear an insurer, so checkOneChange always blocks
// this change. It is its own op, so that its reason differs from the reason of a request that names no insurer.
export type ClearInsurer = { op: "risk-group.clear-insurer"; riskGroup: string };

// Add an insurer of the account to the scheme. Plan: docs/specs/done/slice-2-scheme-edit-plan.md, Task 25.
// insurerName is the name as the request gives it. Code finds the id in the account's loaded insurer list. The change
// writes the scheme, not the question set. An empty name is read, so that code can block it with a plain reason.
export type AddInsurer = { op: "scheme.add-insurer"; insurerName: string };

// The request is not a change to the question set (Task T3b). reason is one of a closed list:
// - submission: add, attach, map, or quote from a broker submission. Assist opens the submission drop.
// - quote: a new business quote, an adjustment, or a renewal with no submission.
// - case: find a case, open a case, or change the status of a case.
// - other: any other request that is not a scheme edit.
// The item is the only item of its list, and it changes nothing. No text of the model goes with it.
export const NOT_SCHEME_EDIT_REASONS = ["submission", "quote", "case", "other"] as const;
export type NotSchemeEditReason = (typeof NOT_SCHEME_EDIT_REASONS)[number];
export type NotSchemeEdit = { op: "not-scheme-edit"; reason: NotSchemeEditReason };

// True unless the list holds a not-scheme-edit item beside another item. parseChanges and the browser read of the
// act reply both use it.
export function notSchemeEditAlone(changes: readonly OneChange[]): boolean {
  return changes.length <= 1 || !changes.some((change) => change.op === "not-scheme-edit");
}

// Change the system id of one question, or of one column of a multi-row question. Spec:
// docs/specs/doing/slice-15-system-id-change.md, "Operation". formName is the system id of the question. column is the
// form name of the column, as in update-column. newName is the new form name of the question, or of the column when
// the change names a column. So the new system id of a column is "<formName>_<newName>".
// The list reader gives this op, and the model gives it for a request in words (slice 15 Task 5).
export type ChangeSystemId = { op: "change-system-id"; formName: string; column?: string; newName: string };

// One change of a system id in a group. item is the number of the item in the request, from 1. It is unique in the
// group, and the problems of the item name it by this number. modelChange is the place of the change in the reply of
// the model, from 1, for a change that the model gave. It is absent for an item of the list. The issues name an item
// of the list as "Item n of the list", and a change of the model as "Change n" (slice 15 Task 5).
export type SystemIdItem = { item: number; change: ChangeSystemId; modelChange?: number };

// All the changes of a system id of one request, as one change. Plan: docs/specs/doing/slice-15-system-id-change-plan.md,
// Task 15. Each item names a system id of the set as the request read it. Code applies all the items together to one
// copy of the set, and the checks run on the set after all the changes. So the proposal has one diff and one Confirm.
// Code makes this op from the changes of a request (system-id-group.ts). It is never in OPS, and the model never gives it.
export type ChangeSystemIds = { op: "change-system-ids"; items: SystemIdItem[] };

export type OneChange =
  | AddQuestion
  | UpdateQuestion
  | RemoveQuestion
  | AddOption
  | UpdateOption
  | UpdateColumn
  | Duplicate
  | AddPage
  | SetInsurer
  | ClearInsurer
  | AddInsurer
  | NotSchemeEdit
  | ChangeSystemId
  | ChangeSystemIds;

export const OPS = [
  "add-question",
  "update-question",
  "remove-question",
  "add-option",
  "update-option",
  "update-column",
  "duplicate",
  "add-page",
  "risk-group.set-insurer",
  "risk-group.clear-insurer",
  "scheme.add-insurer",
  "not-scheme-edit",
  "change-system-id",
] as const;
export const UPDATE_FIELDS: readonly UpdateField[] = ["text", "helpText", "infoText", "required", "controlType", ...QUOTE_TYPE_FLAGS, "fileLookup"];
export const COLUMN_FIELDS: readonly ColumnField[] = ["text", "helpText", "infoText", "required", "controlType", ...QUOTE_TYPE_FLAGS];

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

  // A form name or a page id that is not empty, or null.
  after(value: unknown, path: string, kind: "form name" | "page id" = "form name"): string | null {
    if (value === null || (typeof value === "string" && value.length > 0)) return value;
    this.issue(path, `expected a ${kind} or null`);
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
    const fields = this.object(value, path, ["formName", "controlType", "text", "required", "options", ...QUOTE_TYPE_FLAGS, "fileLookup"]);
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
    if ("fileLookup" in fields) question.fileLookup = this.string(fields.fileLookup, `${path}.fileLookup`, true);
    if (!("options" in fields)) return question;
    if (!Array.isArray(fields.options)) {
      this.issue(`${path}.options`, "expected a list");
      return question;
    }
    return { ...question, options: fields.options.map((option, index) => this.option(option, `${path}.options[${index}]`)) };
  }

  column(value: unknown, path: string): NewTableColumn {
    if (isRecord(value) && "fileLookup" in value) this.issue(path, "has a field that the op does not allow");
    return this.question(value, path);
  }

  columns(value: unknown, path: string): NewTableColumn[] {
    if (Array.isArray(value)) return value.map((column, index) => this.column(column, `${path}[${index}]`));
    this.issue(path, "expected a list");
    return [];
  }

  // A text that is not blank, or null.
  textOrNull(value: unknown, path: string): string | null {
    if (value === null || (typeof value === "string" && !isBlank(value))) return value;
    this.issue(path, "expected a string that is not blank, or null");
    return null;
  }

  // A number or null. checkAddTable checks the value.
  numberOrNull(value: unknown, path: string): number | null {
    if (value === null || typeof value === "number") return value;
    this.issue(path, "expected a number or null");
    return null;
  }

  addTable(json: unknown): OpenAddTable | null {
    const fields = this.object(json, "$", ["op", "page", "after", "question"]);
    if (fields === null) return null;
    if (fields.op !== "add-table") this.issue("$.op", "expected add-table");
    const path = "$.question";
    const table = this.object(fields.question, path, ["formName", "controlType", "text", "required", ...QUOTE_TYPE_FLAGS, "keyColumn", "linkText", "rowLimit", "columns"]);
    if (table === null) return null;
    const { keyColumn, linkText, rowLimit, columns, ...own } = table;
    return {
      op: "add-table",
      page: this.string(fields.page, "$.page", true),
      after: this.after(fields.after, "$.after"),
      question: {
        ...this.question(own, path),
        keyColumn: this.textOrNull(keyColumn, `${path}.keyColumn`),
        linkText: this.textOrNull(linkText, `${path}.linkText`),
        rowLimit: this.numberOrNull(rowLimit, `${path}.rowLimit`),
        columns: this.columns(columns, `${path}.columns`),
      },
    };
  }

  addColumns(json: unknown): AddColumns | null {
    const fields = this.object(json, "$", ["op", "formName", "after", "columns"]);
    if (fields === null) return null;
    if (fields.op !== "add-columns") this.issue("$.op", "expected add-columns");
    return {
      op: "add-columns",
      formName: this.string(fields.formName, "$.formName", true),
      after: this.after(fields.after, "$.after"),
      columns: this.columns(fields.columns, "$.columns"),
    };
  }

  page(value: unknown, path: string): NewPage {
    const fields = this.object(value, path, ["questionPageId", "pageTitle", "stubTitle", ...QUOTE_TYPE_FLAGS]);
    if (fields === null) return { questionPageId: "", pageTitle: "", stubTitle: "" };
    const page: NewPage = {
      questionPageId: this.string(fields.questionPageId, `${path}.questionPageId`, true),
      pageTitle: this.string(fields.pageTitle, `${path}.pageTitle`, true),
      stubTitle: this.string(fields.stubTitle, `${path}.stubTitle`, true),
    };
    // Each flag is optional. A flag that is present must be true or false.
    for (const flag of QUOTE_TYPE_FLAGS) {
      if (flag in fields) page[flag] = this.boolean(fields[flag], `${path}.${flag}`);
    }
    return page;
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
      case "controlType": {
        const change: UpdateQuestion = { op: "update-question", formName, field, value: this.string(value, "$.value", true) };
        if (!("fileLookup" in fields)) return change;
        return { ...change, fileLookup: this.string(fields.fileLookup, "$.fileLookup", true) };
      }
      case "fileLookup":
        return { op: "update-question", formName, field, value: this.string(value, "$.value", true) };
      default:
        return { op: "update-question", formName, field, value: this.string(value, "$.value") };
    }
  }

  updateColumn(fields: Fields): UpdateColumn | null {
    const formName = this.string(fields.formName, "$.formName", true);
    const column = this.string(fields.column, "$.column", true);
    const field = COLUMN_FIELDS.find((name) => name === fields.field);
    if (field === undefined) {
      this.issue("$.field", `expected one of: ${COLUMN_FIELDS.join(", ")}`);
      return null;
    }
    const value = fields.value;
    switch (field) {
      case "required":
      case "showOnFirstPremiumQuote":
      case "showOnMtaQuote":
      case "showOnRenewalQuote":
        return { op: "update-column", formName, column, field, value: this.boolean(value, "$.value") };
      case "controlType":
        return { op: "update-column", formName, column, field, value: this.string(value, "$.value", true) };
      default:
        return { op: "update-column", formName, column, field, value: this.string(value, "$.value") };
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
        // Only a control type update may carry fileLookup.
        const keys = json.field === "controlType" ? ["op", "formName", "field", "value", "fileLookup"] : ["op", "formName", "field", "value"];
        const fields = this.object(json, "$", keys);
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
      case "update-column": {
        const fields = this.object(json, "$", ["op", "formName", "column", "field", "value"]);
        return fields === null ? null : this.updateColumn(fields);
      }
      case "duplicate": {
        const fields = this.object(json, "$", ["op", "formName", "reason"]);
        if (fields === null) return null;
        return { op, formName: this.string(fields.formName, "$.formName", true), reason: this.string(fields.reason, "$.reason") };
      }
      case "not-scheme-edit": {
        const fields = this.object(json, "$", ["op", "reason"]);
        if (fields === null) return null;
        const reason = NOT_SCHEME_EDIT_REASONS.find((item) => item === fields.reason);
        if (reason === undefined) {
          this.issue("$.reason", `expected one of: ${NOT_SCHEME_EDIT_REASONS.join(", ")}`);
          return null;
        }
        return { op, reason };
      }
      case "add-page": {
        const fields = this.object(json, "$", ["op", "page", "after"]);
        if (fields === null) return null;
        const page = this.page(fields.page, "$.page");
        return { op, page, after: this.after(fields.after, "$.after", "page id") };
      }
      case "risk-group.set-insurer": {
        const fields = this.object(json, "$", ["op", "riskGroup", "insurerName"]);
        if (fields === null) return null;
        return { op, riskGroup: this.string(fields.riskGroup, "$.riskGroup", true), insurerName: this.string(fields.insurerName, "$.insurerName") };
      }
      case "risk-group.clear-insurer": {
        const fields = this.object(json, "$", ["op", "riskGroup"]);
        if (fields === null) return null;
        return { op, riskGroup: this.string(fields.riskGroup, "$.riskGroup", true) };
      }
      case "scheme.add-insurer": {
        const fields = this.object(json, "$", ["op", "insurerName"]);
        if (fields === null) return null;
        return { op, insurerName: this.string(fields.insurerName, "$.insurerName") };
      }
      case "change-system-id": {
        // column is present only for a column. checkOneChange checks the names against the set.
        const fields = this.object(json, "$", ["op", "formName", "column", "newName"]);
        if (fields === null) return null;
        const formName = this.string(fields.formName, "$.formName", true);
        const newName = this.string(fields.newName, "$.newName", true);
        if (!("column" in fields)) return { op, formName, newName };
        return { op, formName, column: this.string(fields.column, "$.column", true), newName };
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

type ReadChange<T> = { ok: true; change: T } | { ok: false; issues: ParseIssue[] };

// Read one add-table change from JSON, as strictly as parseOneChange reads a change. It never throws.
export function parseAddTable(json: unknown): ReadChange<OpenAddTable> {
  return readBuildOnly((reader) => reader.addTable(json));
}

// Read one add-columns change from JSON, in the same way.
export function parseAddColumns(json: unknown): ReadChange<AddColumns> {
  return readBuildOnly((reader) => reader.addColumns(json));
}

function readBuildOnly<T>(read: (reader: Reader) => T | null): ReadChange<T> {
  const reader = new Reader();
  try {
    const change = read(reader);
    return change === null || reader.issues.length > 0 ? { ok: false, issues: reader.issues } : { ok: true, change };
  } catch {
    // A getter or a proxy in the input can throw. Fixed text only.
    return { ok: false, issues: [{ path: "$", message: "could not be read" }] };
  }
}

export type ParseChangesResult = { ok: true; changes: OneChange[] } | { ok: false; issues: ParseIssue[] };

// Read the reply of the model: an object with an ordered list of one or more changes. Plan:
// docs/specs/done/slice-2-scheme-edit-plan.md, Task 23. parseOneChange reads each change strictly, and each issue
// path starts at the place of its change, such as "$.changes[1].op". It never throws.
export function parseChanges(json: unknown): ParseChangesResult {
  try {
    if (!isRecord(json)) return { ok: false, issues: [{ path: "$", message: "expected an object" }] };
    if (Object.keys(json).some((key) => key !== "changes")) return { ok: false, issues: [{ path: "$", message: "has a field that is not changes" }] };
    const { changes } = json;
    if (!Array.isArray(changes) || changes.length === 0) {
      return { ok: false, issues: [{ path: "$.changes", message: "expected a list with at least one change" }] };
    }
    const issues: ParseIssue[] = [];
    const parsed: OneChange[] = [];
    changes.forEach((item, index) => {
      const result = parseOneChange(item);
      if (result.ok) parsed.push(result.change);
      else issues.push(...result.issues.map((issue) => ({ ...issue, path: `$.changes[${index}]${issue.path.slice(1)}` })));
    });
    if (issues.length > 0) return { ok: false, issues };
    // A request that is not a scheme edit has no change beside it.
    if (!notSchemeEditAlone(parsed)) {
      return { ok: false, issues: [{ path: "$.changes", message: "not-scheme-edit must be the only item of the list" }] };
    }
    return { ok: true, changes: parsed };
  } catch {
    // A getter or a proxy in the input can throw. Fixed text only.
    return { ok: false, issues: [{ path: "$", message: "could not be read" }] };
  }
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
  | { kind: "option-value-exists"; formName: string }
  // A new lookup question, or a control type change to a lookup type, has no fileLookup. controlType is the new type.
  | { kind: "lookup-required"; formName: string; controlType: string }
  // The change sets fileLookup on a type that is not a lookup type. Core clears it (SER:1043-1046, :676-679).
  // controlType is the type of the question after the change.
  | { kind: "lookup-not-allowed"; formName: string; controlType: string | null }
  // The fileLookup is not the id of a lookup in the full loaded list.
  | { kind: "lookup-not-found"; formName: string; fileLookup: string }
  // The change sets a fileLookup, and Assist could not read the list of lookups.
  | { kind: "lookups-not-read"; formName: string }
  // add-page. page is the id of the new page. after is the id of the page before it. See checkAddPage.
  | { kind: "page-id-exists"; page: string }
  | { kind: "page-id-has-whitespace"; page: string }
  | { kind: "page-id-reserved"; page: string }
  // A question or a table of a specification build is on one of Core's own pages. See corePageProblems.
  | { kind: "core-page-question"; page: string; formName: string }
  | { kind: "after-page-not-found"; after: string }
  | { kind: "page-after-post-quote"; page: string; after: string }
  // risk-group.set-insurer. riskGroup is the risk group name of the change. insurerName is its insurer name. See
  // checkSetInsurer and checkRiskGroupEdit.
  | { kind: "risk-group-not-found"; riskGroup: string }
  | { kind: "risk-group-repeated"; riskGroup: string }
  // risk-group.set-insurer and scheme.add-insurer: the request names no insurer.
  | { kind: "insurer-name-empty" }
  | { kind: "insurers-not-read"; riskGroup: string }
  | { kind: "insurer-not-found"; insurerName: string }
  | { kind: "insurer-name-repeated"; insurerName: string }
  | { kind: "insurer-not-on-scheme"; riskGroup: string }
  | { kind: "risk-group-other-change"; riskGroup: string }
  // risk-group.clear-insurer. Assist does not clear an insurer.
  | { kind: "insurer-clear-not-allowed"; riskGroup: string }
  // scheme.add-insurer. See checkAddInsurer.
  | { kind: "account-insurers-not-read" }
  | { kind: "scheme-insurers-not-read" }
  | { kind: "insurer-not-in-account"; insurerName: string }
  | { kind: "account-insurer-name-repeated"; insurerName: string }
  | { kind: "insurer-already-on-scheme"; insurerName: string }
  | { kind: "insurer-name-on-scheme"; insurerName: string }
  // update-column. formName is the question form name and column the column form name of the change. See
  // checkUpdateColumn.
  | { kind: "column-not-found"; formName: string; column: string }
  | { kind: "column-control-type-change-not-allowed"; formName: string; column: string; controlType: string }
  | { kind: "column-no-options-for-type"; formName: string; column: string; controlType: string }
  | { kind: "column-lookup-type-not-allowed"; formName: string; column: string; controlType: string }
  // The parent type does not permit the new type for a column. parentType is the type of the question, as Core spells it.
  | { kind: "column-type-not-permitted"; formName: string; column: string; controlType: string; parentType: string }
  | { kind: "column-text-no-form-name"; formName: string; column: string }
  // A composite type, or a type that needs a setting (COLUMN_TYPES_NEED_SETUP in control-types.ts).
  | { kind: "column-type-needs-setup"; formName: string; column: string; controlType: string }
  // A change from a composite type. controlType is the current type of the column.
  | { kind: "column-composite-type-change"; formName: string; column: string; controlType: string }
  // add-table. formName is the form name of the new table, and column the form name of its column. See checkAddTable.
  // A name of the new table differs only in case from a name of the set or of the table. formName is the full name.
  | { kind: "name-case-only"; formName: string; existing: string }
  | { kind: "new-column-type-not-allowed"; formName: string; column: string; controlType: string; parentType: string }
  | { kind: "new-column-no-options"; formName: string; column: string; controlType: string }
  | { kind: "table-no-columns"; formName: string }
  | { kind: "key-column-not-found"; formName: string; column: string }
  // max is the largest row limit of the table type.
  | { kind: "row-limit-not-allowed"; formName: string; max: number }
  // add-columns. formName is the form name of the table. See checkAddColumns.
  | { kind: "not-a-table"; formName: string }
  | { kind: "no-new-columns"; formName: string }
  // Only a specification build refuses these. The name index of a build (src/domain/build/spec-index.ts) cannot hold the
  // name, the page id, or the page title, because it is longer than max characters or has a control character.
  | { kind: "name-not-in-index"; formName: string; max: number }
  | { kind: "page-not-in-index"; page: string; part: "id" | "title"; max: number }
  // change-system-id. systemId is the system id before the change. newName is a full system id after the change: the
  // new system id, or a name that SchemeServe makes from it. See checkChangeSystemId.
  | { kind: "system-id-not-found"; systemId: string }
  | { kind: "system-id-unchanged"; systemId: string }
  | { kind: "system-id-empty"; systemId: string }
  | { kind: "system-id-has-whitespace"; systemId: string; newName: string }
  | { kind: "system-id-reserved"; systemId: string; newName: string }
  | { kind: "system-id-exists"; systemId: string; newName: string }
  | { kind: "system-id-case-only"; systemId: string; newName: string; existing: string }
  // A change of IPT or PolicyFee. systemId is the system id before the change.
  | { kind: "system-id-calculation-change"; systemId: string }
  // A change that gives the name IPT or PolicyFee to another item. newName is the new system id.
  | { kind: "system-id-calculation-target"; systemId: string; newName: string }
  // A change of a rate name. rateName is the rate name before the change: the system id, or a name that follows it.
  | { kind: "system-id-rate-name-change"; systemId: string; rateName: string }
  // A change that gives a rate name. newName is the rate name after the change. newSystemId is the system id after the
  // change when the rate name follows from it, such as a column name of a changed question.
  | { kind: "system-id-rate-name-target"; systemId: string; newName: string; newSystemId?: string }
  // change-system-ids. items are the item numbers, in order. See checkChangeSystemIds.
  | { kind: "system-id-items-same-system-id"; items: number[]; systemId: string }
  | { kind: "system-id-items-same-new-name"; items: number[]; newName: string }
  // A problem of one item of the group. item is the number of the item.
  | { kind: "system-id-item"; item: number; problem: ChangeProblem | SystemIdReferenceProblem };

// The types whose options a person chooses from. The read turns YesNo and YesNoDropDown into Radio and DropDown
// (QSA/BLL/QuestionSetSerializerService.cs:589-603), so a read set holds only these two.
export const SELECT_TYPES: readonly ControlType[] = ["Radio", "DropDown"];

export function isSelect(controlType: string): boolean {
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

// The column with the form name, in a multi-row question. The match is exact, as for a form name. Core reads the
// columns of a question only for a multi-row type (QuestionSetsService.cs:415, as control-types.ts cites), so a
// column of another type is not found. The apply uses the same lookup.
export function findColumn(question: Question, column: string): TableColumn | undefined {
  if (!isMultiRow(question.controlType)) return undefined;
  return question.columns.find((item) => item.formName === column);
}

// The ids of the loaded data lookups, from lookupIds in lookups.ts. Undefined when Assist could not read the list.
export type LoadedLookups = ReadonlySet<string> | undefined;

// The lookup problems of a change that leaves the question with the type controlType and the lookup fileLookup.
// fileLookup is undefined when the change sets no lookup. needsLookup is true when the change must set one.
function lookupProblems(
  formName: string,
  controlType: string | null,
  fileLookup: string | undefined,
  needsLookup: boolean,
  lookups: LoadedLookups,
): ChangeProblem[] {
  if (fileLookup === undefined) return needsLookup ? [{ kind: "lookup-required", formName, controlType: controlType ?? "" }] : [];
  if (!isLookupType(controlType)) return [{ kind: "lookup-not-allowed", formName, controlType }];
  if (lookups === undefined) return [{ kind: "lookups-not-read", formName }];
  // The full loaded list, not only the shortlist that the model saw.
  return lookups.has(fileLookup) ? [] : [{ kind: "lookup-not-found", formName, fileLookup }];
}

// The problems of the place of a new question. The name index has no map of pages, so find the page in the set.
function placeProblems(change: AddQuestion | AddTable, set: QuestionSet): ChangeProblem[] {
  const page = set.questionPages.find((item) => item.questionPageId === change.page);
  if (page === undefined) return [{ kind: "page-not-found", page: change.page }];
  if (change.after === null || page.questions.some((item) => item.formName === change.after)) return [];
  return [{ kind: "after-not-on-page", page: change.page, after: change.after }];
}

// The problems of the options of a new question or a new column with each other.
function newOptionProblems(formName: string, options: readonly NewOption[]): ChangeProblem[] {
  const problems: ChangeProblem[] = [];
  const keys = new Set<string>();
  const values = new Set<string>();
  for (const { key, value } of options) {
    if (keys.has(key)) problems.push({ kind: "option-key-repeated", formName, key });
    if (values.has(normalizeText(value))) problems.push({ kind: "option-value-repeated", formName });
    keys.add(key);
    values.add(normalizeText(value));
  }
  return problems;
}

function checkAdd(change: AddQuestion, set: QuestionSet, nameIndex: NameIndex, lookups: LoadedLookups): ChangeProblem[] {
  const { formName, controlType, options, fileLookup } = change.question;
  const problems = placeProblems(change, set);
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
  problems.push(...newOptionProblems(formName, options ?? []));
  problems.push(...lookupProblems(formName, controlType, fileLookup, isLookupType(controlType), lookups));
  return problems;
}

// The types that a new column of the table type can have: the types that Core permits for it, with no lookup type and
// no type that needs a setting outside the question set (COLUMN_TYPES_NEED_SETUP in control-types.ts). A composite type,
// such as Address, is allowed here, because checkAddTable checks the names of its parts.
export function newColumnTypes(parentType: string): readonly ControlType[] {
  return (permittedChildren(parentType) ?? []).filter(
    (type) => !isLookupType(type) && (!COLUMN_TYPES_NEED_SETUP.includes(type) || compositeSuffixes(type).length > 0),
  );
}

// The types that show a text or a space and take no answer, so they cannot identify a row.
const NO_ANSWER_TYPES: readonly ControlType[] = ["Title", "SmallTitle", "Spacer"];

export function takesAnswer(controlType: string): boolean {
  const type = parseControlType(controlType);
  return type === null || !NO_ANSWER_TYPES.includes(type);
}

// The names of the set, and the names that Core adds, by their key with no case.
function takenNames(nameIndex: NameIndex): Map<string, string> {
  return new Map([...nameIndex.entries, ...nameIndex.addedByCore].map(({ name }) => [caseKey(name), name]));
}

// The names of a new question that differ only in case from a name of the set: its form name, and each name that Core
// makes for a part of it. Such names would share one answer (tableNameProblems). Only a specification build uses this
// check (src/domain/build/spec-build.ts). The chat does not refuse such a name.
export function caseOnlyProblems({ formName, controlType }: NewQuestion, nameIndex: NameIndex): ChangeProblem[] {
  const taken = takenNames(nameIndex);
  return [formName, ...compositeSuffixes(controlType).map((suffix) => `${formName}_${suffix}`)].flatMap((name): ChangeProblem[] => {
    const existing = taken.get(caseKey(name));
    return existing === undefined || existing === name ? [] : [{ kind: "name-case-only", formName: name, existing }];
  });
}

type NameClaims = { problems: ChangeProblem[]; claim: (name: string) => void };

// Claim names one at a time. A name that the set or an earlier claim has gives a problem.
function nameClaims(nameIndex: NameIndex): NameClaims {
  const problems: ChangeProblem[] = [];
  const taken = takenNames(nameIndex);
  const claim = (name: string) => {
    const existing = taken.get(caseKey(name));
    if (existing === undefined) taken.set(caseKey(name), name);
    else if (existing === name) problems.push({ kind: "name-refused", formName: name });
    else problems.push({ kind: "name-case-only", formName: name, existing });
  };
  return { problems, claim };
}

// Claim the names of new columns of the table formName, with the rules of tableNameProblems.
function claimColumns(formName: string, columns: readonly NewTableColumn[], { problems, claim }: NameClaims): void {
  for (const column of columns) {
    const name = `${formName}_${column.formName}`;
    if (hasWhiteSpace(column.formName)) problems.push({ kind: "name-has-whitespace", formName: name });
    if (isReservedName(name)) problems.push({ kind: "name-reserved", formName: name });
    claim(name);
    for (const suffix of compositeSuffixes(column.controlType)) claim(`${name}_${suffix}`);
  }
}

// The problems of the names of a new table: its form name, each "<question>_<column>" name, and each name that Core
// makes for a part of a column. Core's save check and its serializer refuse a name that occurs twice
// (name-collisions.ts). Core compares with case, but the answer match ignores case
// (docs/core-contract-questions.md:195), so two names that differ only in case would share one answer.
function tableNameProblems({ formName, columns }: AddTable["question"], nameIndex: NameIndex): ChangeProblem[] {
  const claims = nameClaims(nameIndex);
  const { problems, claim } = claims;
  // Core refuses white space and a reserved name in a question name and in a "<question>_<column>" name
  // (QuestionSetsService.cs:377-401, :417-444). It does not check the name of a part.
  if (hasWhiteSpace(formName)) problems.push({ kind: "name-has-whitespace", formName });
  if (isReservedName(formName)) problems.push({ kind: "name-reserved", formName });
  claim(formName);
  claimColumns(formName, columns, claims);
  return problems;
}

// The problems of one new column of a table: its type and its options.
function newColumnProblems({ formName, controlType: parentType }: { formName: string; controlType: string }, column: NewTableColumn): ChangeProblem[] {
  const { controlType, options = [] } = column;
  const type = parseControlType(controlType);
  // TableLoad and TableDiscount are not in CONTROL_TYPES, but Assist names them as load and discount types.
  if (type === null && loadOrDiscountType(controlType) === null) return [{ kind: "unknown-control-type", controlType }];
  if (type === null || !newColumnTypes(parentType).includes(type)) {
    return [{ kind: "new-column-type-not-allowed", formName, column: column.formName, controlType, parentType: parseControlType(parentType) ?? parentType }];
  }
  const name = `${formName}_${column.formName}`;
  // No change adds an option to a column, so a select column with no options would stay with no choices.
  if (isSelect(controlType) && options.length === 0) return [{ kind: "new-column-no-options", formName, column: column.formName, controlType }];
  if (!isSelect(controlType) && options.length > 0) return [{ kind: "field-not-allowed", formName: name, field: "options" }];
  return newOptionProblems(name, options);
}

// The largest row limit of a table type.
// - TableControl: 200. The Mono editor refuses a higher value
//   (../SchemeServe.Frontend.Mono/apps/questionseteditor/src/validations/question/index.ts:715-719), and its dialog shows
//   the field for a MultiPage only, so a person could not correct the value there.
// - MultiPage: the largest C# int, because MaxPageLimit is an int (QSA/Models/QuestionSets/Question.cs:144). The rule of
//   the editor for a MultiPage replaces the limit of 200 (index.ts:720-723).
function maxRowLimit(controlType: string): number {
  return parseControlType(controlType) === "TableControl" ? 200 : 2_147_483_647;
}

// The problems of a new table.
// - The type is TableControl or MultiPage, and at least one column takes an answer.
// - The key question is one column that takes an answer. So a table always has exactly one key question.
// - The row limit is a whole number from 1 to the limit of the table type (maxRowLimit).
function checkAddTable(change: AddTable, set: QuestionSet, nameIndex: NameIndex): ChangeProblem[] {
  const { question } = change;
  const { formName, controlType, columns, keyColumn, rowLimit } = question;
  const problems = [...placeProblems(change, set), ...tableNameProblems(question, nameIndex)];
  if (!isMultiRow(controlType)) return [...problems, { kind: "control-type-not-allowed", formName, controlType }];
  problems.push(...columns.flatMap((column) => newColumnProblems(question, column)));
  const answers = columns.filter((column) => takesAnswer(column.controlType));
  if (answers.length === 0) problems.push({ kind: "table-no-columns", formName });
  else if (!answers.some((column) => column.formName === keyColumn)) problems.push({ kind: "key-column-not-found", formName, column: keyColumn });
  const max = maxRowLimit(controlType);
  if (!Number.isInteger(rowLimit) || rowLimit < 1 || rowLimit > max) problems.push({ kind: "row-limit-not-allowed", formName, max });
  return problems;
}

// The problems of new columns for a table that exists. The question is a TableControl or a MultiPage, after names one of
// its columns, and each new column follows the rules of a column of a new table.
function checkAddColumns({ formName, after, columns }: AddColumns, question: Question, nameIndex: NameIndex): ChangeProblem[] {
  const { controlType } = question;
  if (controlType === null || !isMultiRow(controlType)) return [{ kind: "not-a-table", formName }];
  if (columns.length === 0) return [{ kind: "no-new-columns", formName }];
  const claims = nameClaims(nameIndex);
  claimColumns(formName, columns, claims);
  return [
    ...(after === null || findColumn(question, after) !== undefined ? [] : [{ kind: "column-not-found" as const, formName, column: after }]),
    ...claims.problems,
    ...columns.flatMap((column) => newColumnProblems({ formName, controlType }, column)),
  ];
}

// The page ids that Core gives a meaning. The match is case-sensitive, as Core's is.
// - PageCalculation: Core computes IsCalculationPage from it (QSA/Models/QuestionSets/QuestionPage.cs:42). The save
//   adds Core's own calculation page when no page has it (QSA/BLL/QuestionSetSerializerService.cs:924-936), and writes
//   the risk groups into it (SER:1315-1405).
// - PageUnderwriting: Core computes IsUnwritingPage from it (QuestionPage.cs:43). Core's new set gives it to the
//   Endorsements page (QSA/Models/QuestionSets/QuestionSetInput.cs:72-77).
export const RESERVED_PAGE_IDS: readonly string[] = [CALCULATION_PAGE_ID, "PageUnderwriting"];

// The problem of a new question, a new table, or new columns on one of Core's own pages. formName is the form name of the
// question or the table. Only a specification build uses this check (src/domain/build/spec-build.ts), because the model
// can put a question there by the title of the page. The chat permits such a place, because a person can ask for it.
export function corePageProblems(page: string | null, formName: string): ChangeProblem[] {
  return page !== null && RESERVED_PAGE_IDS.includes(page) ? [{ kind: "core-page-question", page, formName }] : [];
}

// The problem of a new page id that differs only in case from one of Core's own page ids. Core's match is case-sensitive,
// so such a page would be a normal page that looks like Core's own. Only a specification build uses this check.
// checkAddPage refuses the exact id, also for the chat.
export function corePageIdProblems(id: string): ChangeProblem[] {
  return !RESERVED_PAGE_IDS.includes(id) && RESERVED_PAGE_IDS.some((reserved) => caseKey(reserved) === caseKey(id)) ? [{ kind: "page-id-reserved", page: id }] : [];
}

// The problems of a new page. Source: ../SchemeServe.Core at 247c7db46. SER is
// QSA/BLL/QuestionSetSerializerService.cs.
// - An id that exists: Core does not check at save (QSA/BLL/QuestionSetsService.cs:341-474 checks form names only).
//   But the quote keys the pages by id in a Dictionary, and Add throws on a repeat id
//   (SchemeServe.QuoteApi/DAL/ValidationData.cs:79, SchemeServe.QuoteApi/Models/Validation/TriggersAndValidation.cs:16).
//   The save also finds a page trigger's page by the first page with the id (SER:1437-1450, :1468-1477), and the read
//   gives each page every trigger that names its id (QSA/Models/SchemeServeObjects/TemplateParser.cs:196-221). The
//   match is exact, as these are.
// - An id with whitespace: [Required] refuses an id that is only white space (QuestionPage.cs:31-32). Core has no
//   rule for white space inside an id. Assist refuses it, as the spec decides ("Add a page, and changes in order"),
//   with the white space test that Core uses for a form name (QuestionSetsService.cs:397).
// - A reserved id: see RESERVED_PAGE_IDS.
// - The position: the save writes a post-quote page to PostQuotePages and each other page to QuestionPages
//   (SER:1407-1414). The read gives the question pages first, then the post-quote pages (SER:135-138). A new page is
//   not a post-quote page, so a place after any post-quote page reads back in another place.
function checkAddPage(change: AddPage, set: QuestionSet): ChangeProblem[] {
  const problems: ChangeProblem[] = [];
  const { questionPageId: id } = change.page;
  const pages = set.questionPages;
  if (pages.some((page) => page.questionPageId === id)) problems.push({ kind: "page-id-exists", page: id });
  if (hasWhiteSpace(id)) problems.push({ kind: "page-id-has-whitespace", page: id });
  if (RESERVED_PAGE_IDS.includes(id)) problems.push({ kind: "page-id-reserved", page: id });
  if (change.after === null) return problems;
  const afterIndex = pages.findIndex((page) => page.questionPageId === change.after);
  if (afterIndex === -1) problems.push({ kind: "after-page-not-found", after: change.after });
  else if (pages.slice(0, afterIndex + 1).some((page) => page.isPostQuote)) {
    problems.push({ kind: "page-after-post-quote", page: id, after: change.after });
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

// The problems of a risk group insurer change. Source: ../SchemeServe.Core at 247c7db46. QSD is
// QSA/DAL/QuestionSetsData.cs.
// - The risk group: Publish finds the record of each risk group by its name, with an exact match, and takes the first
//   one (QSD:478). So the name must name one risk group of the set, with the case as the set has it.
// - The insurer: the name must name one insurer of the scheme's loaded list (resolveInsurer). The model never gives an
//   id. An empty name means that the request names no insurer. An incomplete or failed list blocks this change only.
function checkSetInsurer(change: SetInsurer, set: QuestionSet, insurers: InsurerList | undefined): ChangeProblem[] {
  const problems: ChangeProblem[] = [];
  const { riskGroup, insurerName } = change;
  const groups = set.riskGroups.filter((group) => group.name === riskGroup);
  if (groups.length === 0) problems.push({ kind: "risk-group-not-found", riskGroup });
  else if (groups.length > 1) problems.push({ kind: "risk-group-repeated", riskGroup });
  const match = resolveInsurer(insurerName, insurers);
  if (!match.ok) {
    if (match.reason === "empty") problems.push({ kind: "insurer-name-empty" });
    else if (match.reason === "not-read") problems.push({ kind: "insurers-not-read", riskGroup });
    else if (match.reason === "not-found") problems.push({ kind: "insurer-not-found", insurerName });
    else problems.push({ kind: "insurer-name-repeated", insurerName });
  }
  return problems;
}

// True when the loaded scheme list has an insurer with the name, with the match of resolveInsurer.
function sameNameOnScheme(name: string, schemeInsurers: InsurerList): boolean {
  const match = resolveInsurer(name, schemeInsurers);
  return match.ok || match.reason === "repeated";
}

// The problems of an add of an account insurer to the scheme. Plan: docs/specs/done/slice-2-scheme-edit-plan.md,
// Task 25.
// - The name must name one insurer of the account's loaded list (resolveInsurer). Assist cannot create an insurer.
//   Core's list holds the insurers of the user's master account that are not deleted (InsurersApi/DAL/InsurersDb.cs:56-57).
// - The scheme's list must be loaded, because part 3 shows its names before and after, and the insurer must not be on
//   it. No other scheme insurer may have the same name, because a later set of the insurer could then not tell the two
//   apart. Core adds a scheme insurer with no check for a row that exists (InsurersApi/DAL/SchemeInsurersData.cs:28-36).
// An empty name gives only its own problem.
function checkAddInsurer(change: AddInsurer, schemeInsurers: InsurerList | undefined, accountInsurers: InsurerList | undefined): ChangeProblem[] {
  const { insurerName } = change;
  const match = resolveInsurer(insurerName, accountInsurers);
  if (!match.ok && match.reason === "empty") return [{ kind: "insurer-name-empty" }];
  const problems: ChangeProblem[] = [];
  if (!match.ok) {
    if (match.reason === "not-read") problems.push({ kind: "account-insurers-not-read" });
    else if (match.reason === "not-found") problems.push({ kind: "insurer-not-in-account", insurerName });
    else problems.push({ kind: "account-insurer-name-repeated", insurerName });
  }
  if (schemeInsurers?.status !== "loaded") problems.push({ kind: "scheme-insurers-not-read" });
  else if (match.ok && insurerById(match.insurer.insurerId, schemeInsurers) !== undefined) problems.push({ kind: "insurer-already-on-scheme", insurerName });
  // A scheme insurer with another id and the same name (one or more): after the add, resolveInsurer would find more than
  // one insurer with the name, so each later set of that insurer would be blocked as "repeated".
  else if (match.ok && sameNameOnScheme(match.insurer.name, schemeInsurers)) problems.push({ kind: "insurer-name-on-scheme", insurerName });
  return problems;
}

// The problems of a set after a risk group insurer change, against the set before it. The apply changes only
// defaultInsurer of the named risk group, so this guard proves it on the result:
// - Each other risk group, and each other field of the named risk group, is the same. So Main is never renamed: a
//   rename makes Publish post a new risk group, and Publish never deletes Main (QSD:478-492, :525-531).
// - The new defaultInsurer is the id of an insurer on the scheme's loaded list. Core does not check it: the save
//   writes any int (QSA/BLL/QuestionSetSerializerService.cs:1330), and the risk group API takes any int
//   (SchemeServe.RiskGroupsApi/Models/RiskGroup.cs:19).
export function checkRiskGroupEdit(before: QuestionSet, after: QuestionSet, riskGroup: string, insurers: InsurerList | undefined): ChangeProblem[] {
  const index = before.riskGroups.findIndex((group) => group.name === riskGroup);
  const was = before.riskGroups[index];
  const now = after.riskGroups[index];
  const same =
    was !== undefined &&
    now !== undefined &&
    before.riskGroups.length === after.riskGroups.length &&
    before.riskGroups.every((group, at) => at === index || sameJson(group, after.riskGroups[at])) &&
    sameJson({ ...was, defaultInsurer: 0 }, { ...now, defaultInsurer: 0 });
  if (!same) return [{ kind: "risk-group-other-change", riskGroup }];
  return insurerById(now.defaultInsurer, insurers) === undefined ? [{ kind: "insurer-not-on-scheme", riskGroup }] : [];
}

// The problems of a parsed change against the set. An empty list means that the change can apply.
// nameIndex is buildNameIndex(set). The function does not apply the change.
// It checks the change only, not the rest of the set. Slice 2 runs the full check list on the set after the apply.
// lookups holds the ids of the loaded data lookups. A caller that has no list gives none, and then each change that
// sets a fileLookup gets the problem lookups-not-read.
// insurers is the scheme's insurer list. A caller that has no list gives none, and then each risk group insurer change
// gets the problem insurers-not-read. accountInsurers is the account's insurer list, for an add of an insurer to the
// scheme. A caller that has no list gives none, and then each add gets the problem account-insurers-not-read.
export function checkOneChange(
  change: OneChange | BuildOnlyChange,
  set: QuestionSet,
  nameIndex: NameIndex,
  lookups?: LoadedLookups,
  insurers?: InsurerList,
  accountInsurers?: InsurerList,
): ChangeProblem[] {
  if (change.op === "add-question") return checkAdd(change, set, nameIndex, lookups);
  if (change.op === "add-table") return checkAddTable(change, set, nameIndex);
  if (change.op === "add-page") return checkAddPage(change, set);
  if (change.op === "risk-group.set-insurer") return checkSetInsurer(change, set, insurers);
  if (change.op === "risk-group.clear-insurer") return [{ kind: "insurer-clear-not-allowed", riskGroup: change.riskGroup }];
  if (change.op === "scheme.add-insurer") return checkAddInsurer(change, insurers, accountInsurers);
  if (change.op === "not-scheme-edit") return [];
  if (change.op === "change-system-id") return checkChangeSystemId(change, set);
  if (change.op === "change-system-ids") return checkChangeSystemIds(change, set);
  const found = findQuestion(set, change.formName);
  if (found === undefined) return [{ kind: "question-not-found", formName: change.formName }];
  const { question, page } = found;
  const { formName } = change;
  switch (change.op) {
    case "update-question":
      // parseOneChange refuses a field that is not in UPDATE_FIELDS, so a parsed change holds only a listed field.
      if (change.field === "controlType") return checkTypeUpdate(formName, question, change.value, change.fileLookup, lookups);
      if (change.field === "fileLookup") return lookupProblems(formName, question.controlType, change.value, true, lookups);
      return [];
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
    case "update-column":
      return checkUpdateColumn(change, question);
    case "add-columns":
      return checkAddColumns(change, question, nameIndex);
    case "duplicate":
      return [];
  }
}

// The problems of a column update. Source: ../SchemeServe.Core at 247c7db46. SER is
// QSA/BLL/QuestionSetSerializerService.cs. TP is QSA/Models/SchemeServeObjects/TemplateParser.cs.
// - The control type: not to or from a multi-row, load, or discount type, as for a question. A column change sets no
//   lookup, so a lookup type is refused. The new type must be in Core's list for the parent type (permittedChildren in
//   control-types.ts). The column's own current type is always allowed, because Core saves a YesNo column as Radio
//   (SER:1155-1169), also in a TableControl, whose list has no Radio. A type that needs more than a type change
//   (COLUMN_TYPES_NEED_SETUP in control-types.ts) is refused. A change from a composite type is refused too: Core
//   reserves the part names "<column>_<suffix>" (QuestionSetsService.cs:446-456), and triggers or rules may still use
//   them. A select type needs options, as for a question.
// - The text: the save writes the column text as its Name and QuestionName (SER:1149-1153). The read takes the
//   FormName attribute when it exists, and the Name only when it does not (TP:392-399, :464-467). The apply keeps the
//   form name, so a text change never renames a column with a form name. A column with no form name would take the
//   new text as its name, and its triggers and rules would break. So a text change of such a column is refused.
function checkUpdateColumn(change: UpdateColumn, question: Question): ChangeProblem[] {
  const { formName, column: name } = change;
  const column = findColumn(question, name);
  if (column === undefined) return [{ kind: "column-not-found", formName, column: name }];
  if (change.field === "text" && isBlank(column.formName)) return [{ kind: "column-text-no-form-name", formName, column: name }];
  if (change.field !== "controlType") return [];
  const value = change.value;
  const type = parseControlType(value);
  if (type === null) return [{ kind: "unknown-control-type", controlType: value }];
  // The same type in another case is not a change. A column with an unknown type (null) always differs.
  const changes = parseControlType(column.controlType) !== type;
  if (changes && (isRowOrLoadType(column.controlType) || isRowOrLoadType(value))) {
    return [{ kind: "column-control-type-change-not-allowed", formName, column: name, controlType: value }];
  }
  if (changes && compositeSuffixes(column.controlType).length > 0) {
    return [{ kind: "column-composite-type-change", formName, column: name, controlType: parseControlType(column.controlType) ?? String(column.controlType) }];
  }
  if (changes && isLookupType(value)) return [{ kind: "column-lookup-type-not-allowed", formName, column: name, controlType: value }];
  const permitted = permittedChildren(question.controlType) ?? [];
  if (changes && !permitted.includes(type)) {
    return [{ kind: "column-type-not-permitted", formName, column: name, controlType: value, parentType: parseControlType(question.controlType) ?? question.controlType }];
  }
  if (changes && COLUMN_TYPES_NEED_SETUP.includes(type)) return [{ kind: "column-type-needs-setup", formName, column: name, controlType: value }];
  if (isSelect(value) && column.options.length === 0) return [{ kind: "column-no-options-for-type", formName, column: name, controlType: value }];
  return [];
}

// The problems of a control type update.
function checkTypeUpdate(formName: string, question: Question, value: string, fileLookup: string | undefined, lookups: LoadedLookups): ChangeProblem[] {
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
  // A change to a lookup type needs a lookup in the same change. The same type in another case is not a change, so
  // the question keeps its lookup. A change away from a lookup type needs none, and the apply clears the lookup.
  return lookupProblems(formName, value, fileLookup, changes && isLookupType(value), lookups);
}

// The system id that a change of a system id changes: the question form name, or "<question>_<column>".
export function oldSystemId(change: ChangeSystemId): string {
  return change.column === undefined ? change.formName : `${change.formName}_${change.column}`;
}

// The system id that a change of a system id gives: the new form name, or "<question>_<new column form name>".
export function newSystemId(change: ChangeSystemId): string {
  return change.column === undefined ? change.newName : `${change.formName}_${change.newName}`;
}

// A key for a match that ignores case. Core's answer match ignores case (docs/core-contract-questions.md:195).
function caseKey(name: string): string {
  return name.toUpperCase();
}

// Publish finds these two questions by name (QSD:296-336). QSD is QSA/DAL/QuestionSetsData.cs. Core reads the rate
// name through the database, so the match ignores case.
const PUBLISH_NAME_KEYS: ReadonlySet<string> = new Set(["IPT", "PolicyFee"].map(caseKey));

function isPublishName(name: string): boolean {
  return PUBLISH_NAME_KEYS.has(caseKey(name));
}

// The names that Core makes for the risk group modifiers: <Modifier>_<RiskGroup>, or the modifier form name when it
// ends with "_<RiskGroup>" (QSA/DAL/QuestionSetsData.cs:683-685, SER:1352-1357). SER is
// QSA/BLL/QuestionSetSerializerService.cs. These names belong to the modifier, not to a question.
export function modifierNames(set: QuestionSet): string[] {
  return set.riskGroups.flatMap((group) =>
    group.modifiers.flatMap((modifier) => {
      if (!modifier.formName || !group.name) return [];
      const suffix = `_${group.name}`;
      return [modifier.formName.endsWith(suffix) ? modifier.formName : `${modifier.formName}${suffix}`];
    }),
  );
}

// The rate names of Core fact 10 that Publish makes from a risk group id, and the names RISKGROUP_ID_<id>_*
// (QSD:496-515). docs/specs/doing/slice-15-system-id-change.md, Core fact 10. Core reads the rate name through the database, so the
// match ignores case.
const RISK_GROUP_RATE_NAME = /^(?:(?:Basic|Net|Commission|CommissionFromInsurer)_\d+|RISKGROUP_ID_\d+_.*)$/i;

// A test for a rate name: a risk group rate name, or the name of a risk group modifier of the set. Plan:
// docs/specs/doing/slice-15-system-id-change-plan.md, Task 10. IPT and PolicyFee have their own check.
function rateNameTest(set: QuestionSet): (name: string) => boolean {
  const modifierKeys = new Set(modifierNames(set).map(caseKey));
  return (name) => RISK_GROUP_RATE_NAME.test(name) || modifierKeys.has(caseKey(name));
}

// The first question with the form name, with its page index and its question index, as findQuestion finds it.
function findQuestionPlace(set: QuestionSet, formName: string): { question: Question; pageIndex: number; questionIndex: number } | undefined {
  for (const [pageIndex, page] of set.questionPages.entries()) {
    const questionIndex = page.questions.findIndex((item) => item.formName === formName);
    const question = page.questions[questionIndex];
    if (question) return { question, pageIndex, questionIndex };
  }
  return undefined;
}

// The problems of a change of a system id. Spec: docs/specs/doing/slice-15-system-id-change.md, "Checks before the
// proposal is ready". See systemIdProblems.
function checkChangeSystemId(change: ChangeSystemId, set: QuestionSet): ChangeProblem[] {
  return systemIdProblems([change], set)[0] ?? [];
}

// The place of the item that a change of a system id names: the question, and the column for a column change.
export type SystemIdPlace = { pageIndex: number; questionIndex: number; columnIndex: number | null };

// The place of the item that the change names, as findQuestion and findColumn find it, or undefined.
export function systemIdPlace(set: QuestionSet, change: ChangeSystemId): SystemIdPlace | undefined {
  const place = findQuestionPlace(set, change.formName);
  if (place === undefined) return undefined;
  const { question, pageIndex, questionIndex } = place;
  if (change.column === undefined) return { pageIndex, questionIndex, columnIndex: null };
  const column = findColumn(question, change.column);
  return column === undefined ? undefined : { pageIndex, questionIndex, columnIndex: question.columns.indexOf(column) };
}

// The problems of each change of a system id in a list, in the order of the list. The changes apply together. Source:
// ../SchemeServe.Core at 247c7db46. QSS is QSA/BLL/QuestionSetsService.cs.
// The check changes the names in a copy of the set and indexes the copy. The entries of each changed question, or of
// each changed column, are the new names. A change of a question also gives new names to its columns and its parts.
// - Each new name must pass Core's save check (QSS:341-472): no white space and no reserved name for a question name
//   and for a column name of a multi-row question, and no name that Core holds already. The save check and the
//   serializer each refuse a name that occurs twice (name-collisions.ts). A new name is not in the last saved set, so
//   Core's exemption for saved names does not apply.
// - Core compares names with case, but the answer match ignores case. So no new name may differ only in case from
//   another name of the copy. A change of the case of the item's own name is allowed.
// - The change must not touch IPT or PolicyFee, as the old system id or the new one. The match ignores case.
// - The change must not touch a rate name of Core fact 10, as an old name or a new name (rateNameTest).
// - The new system id must differ from the old one. A change of case only is allowed.
// A change that names no item, changes nothing, or has an empty name does not go into the copy.
// The copy is for the check only. The apply (system-id-apply.ts) also changes the references.
function systemIdProblems(changes: readonly ChangeSystemId[], set: QuestionSet): ChangeProblem[][] {
  const problems = changes.map((): ChangeProblem[] => []);
  const valid: { index: number; place: SystemIdPlace }[] = [];
  for (const [index, change] of changes.entries()) {
    const own = problems[index];
    const systemId = oldSystemId(change);
    const place = systemIdPlace(set, change);
    if (place === undefined) {
      own.push({ kind: "system-id-not-found", systemId });
      continue;
    }
    // A change of the case of the own name is a change. The same name is not.
    if (newSystemId(change) === systemId) {
      own.push({ kind: "system-id-unchanged", systemId });
      continue;
    }
    if (isPublishName(systemId)) own.push({ kind: "system-id-calculation-change", systemId });
    if (isPublishName(newSystemId(change))) own.push({ kind: "system-id-calculation-target", systemId, newName: newSystemId(change) });
    if (change.newName.length === 0) {
      own.push({ kind: "system-id-empty", systemId });
      continue;
    }
    valid.push({ index, place });
  }
  if (valid.length === 0) return problems;

  const copy = structuredClone(set);
  for (const { index, place } of valid) {
    const copyQuestion = copy.questionPages[place.pageIndex]?.questions[place.questionIndex];
    const copyColumn = place.columnIndex === null ? undefined : copyQuestion?.columns[place.columnIndex];
    if (copyColumn) copyColumn.formName = changes[index].newName;
    else if (copyQuestion) copyQuestion.formName = changes[index].newName;
  }
  const nameIndex = buildNameIndex(copy);
  // The change that gives the entry its new name: the change of its column, else the change of its question. An entry
  // that Core adds has a page index after the last page, so it has no change.
  const changeOf = (entry: NameEntry): number | undefined => {
    let byQuestion: number | undefined;
    for (const { index, place } of valid) {
      if (entry.pageIndex !== place.pageIndex || entry.questionIndex !== place.questionIndex) continue;
      if (place.columnIndex === null) byQuestion ??= index;
      else if (entry.columnIndex === place.columnIndex) return index;
    }
    return byQuestion;
  };
  const add = (index: number, problem: ChangeProblem) => problems[index].push(problem);
  const systemIdOf = (index: number) => oldSystemId(changes[index]);

  // A rate name before or after the change, of the item or of a name that follows it, such as a column of a question.
  // A column item has the full name <Q>_<C>. Each name gives one problem.
  const isRateName = rateNameTest(set);
  const before = buildNameIndex(set).entries;
  for (const { index, place } of valid) {
    const owned = before.filter(
      (entry) => entry.pageIndex === place.pageIndex && entry.questionIndex === place.questionIndex && (place.columnIndex === null || entry.columnIndex === place.columnIndex),
    );
    for (const rateName of new Set(owned.map((entry) => entry.name).filter(isRateName))) add(index, { kind: "system-id-rate-name-change", systemId: systemIdOf(index), rateName });
  }
  // The system id of each item after the changes. For a column item in a list, it has the new name of its question.
  const newSystemIds = new Map<number, string>();
  for (const { index, place } of valid) {
    const own = nameIndex.entries.find(
      (entry) =>
        entry.pageIndex === place.pageIndex &&
        entry.questionIndex === place.questionIndex &&
        (place.columnIndex === null ? entry.kind === "question" : entry.kind === "column" && entry.columnIndex === place.columnIndex),
    );
    if (own) newSystemIds.set(index, own.name);
  }
  const rateTargets = new Set<string>();
  for (const entry of nameIndex.entries) {
    const index = changeOf(entry);
    if (index === undefined || !isRateName(entry.name) || rateTargets.has(entry.name)) continue;
    rateTargets.add(entry.name);
    const newSystemId = newSystemIds.get(index);
    const follows = newSystemId !== undefined && newSystemId !== entry.name ? { newSystemId } : {};
    add(index, { kind: "system-id-rate-name-target", systemId: systemIdOf(index), newName: entry.name, ...follows });
  }

  for (const entry of nameIndex.entries) {
    const index = changeOf(entry);
    // Core checks a column name only for a multi-row question, and never checks a part name (QSS:376-401, :417-444).
    if (index === undefined || entry.kind === "composite" || (entry.kind === "column" && !entry.multiRow)) continue;
    if (hasWhiteSpace(entry.name)) add(index, { kind: "system-id-has-whitespace", systemId: systemIdOf(index), newName: entry.name });
    if (isReservedName(entry.name)) add(index, { kind: "system-id-reserved", systemId: systemIdOf(index), newName: entry.name });
  }

  const taken = new Set<string>();
  for (const { entry, first } of [...saveCheckCollisions(nameIndex), ...serializerCollisions(nameIndex)]) {
    const index = changeOf(entry) ?? changeOf(first);
    if (index !== undefined && !taken.has(entry.name)) {
      taken.add(entry.name);
      add(index, { kind: "system-id-exists", systemId: systemIdOf(index), newName: entry.name });
    }
  }

  // Each name of the copy by its key with no case, with the change that gave it, if any.
  const byKey = new Map<string, { name: string; index: number | undefined }[]>();
  for (const entry of [...nameIndex.entries, ...nameIndex.addedByCore]) {
    const key = caseKey(entry.name);
    const list = byKey.get(key) ?? [];
    list.push({ name: entry.name, index: changeOf(entry) });
    byKey.set(key, list);
  }
  const caseOnly = new Set<string>();
  for (const entry of nameIndex.entries) {
    const index = changeOf(entry);
    if (index === undefined || caseOnly.has(entry.name)) continue;
    const existing = byKey.get(caseKey(entry.name))?.find((other) => other.index !== index && other.name !== entry.name);
    if (existing === undefined) continue;
    caseOnly.add(entry.name);
    add(index, { kind: "system-id-case-only", systemId: systemIdOf(index), newName: entry.name, existing: existing.name });
  }
  return problems;
}

// The item numbers of each group of items with the same key, for each key that more than one item has.
function repeatedKeys(items: readonly SystemIdItem[], keyOf: (item: SystemIdItem) => string): { key: string; items: number[] }[] {
  const byKey = new Map<string, number[]>();
  for (const item of items) byKey.set(keyOf(item), [...(byKey.get(keyOf(item)) ?? []), item.item]);
  return [...byKey].filter(([, numbers]) => numbers.length > 1).map(([key, numbers]) => ({ key, items: numbers }));
}

// The problems of a group of changes of a system id. Plan: docs/specs/doing/slice-15-system-id-change-plan.md, Task 15.
// - Two items for the same system id, or two items that give the same new system id, block the group. Such items do
//   not go into the checks of the names. The new system id of a column item has the new name of its question when
//   another item changes that question.
// - systemIdProblems checks the other items together, on the set after all their changes. Each problem names its item.
function checkChangeSystemIds(change: ChangeSystemIds, set: QuestionSet): ChangeProblem[] {
  const questionNames = new Map<string, string>();
  for (const { change: item } of change.items) if (item.column === undefined && !questionNames.has(item.formName)) questionNames.set(item.formName, item.newName);
  const finalSystemId = (item: ChangeSystemId) => (item.column === undefined ? item.newName : `${questionNames.get(item.formName) ?? item.formName}_${item.newName}`);

  const problems: ChangeProblem[] = [];
  const repeated = new Set<number>();
  for (const group of repeatedKeys(change.items, (item) => oldSystemId(item.change))) {
    problems.push({ kind: "system-id-items-same-system-id", items: group.items, systemId: group.key });
    for (const n of group.items) repeated.add(n);
  }
  for (const group of repeatedKeys(change.items, (item) => finalSystemId(item.change))) {
    problems.push({ kind: "system-id-items-same-new-name", items: group.items, newName: group.key });
    for (const n of group.items) repeated.add(n);
  }
  const checked = change.items.filter((item) => !repeated.has(item.item));
  const itemProblems = systemIdProblems(checked.map((item) => item.change), set);
  checked.forEach((item, index) => {
    for (const problem of itemProblems[index] ?? []) problems.push({ kind: "system-id-item", item: item.item, problem });
  });
  return problems;
}
