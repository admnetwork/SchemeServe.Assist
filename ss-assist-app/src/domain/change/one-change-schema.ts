import { COLUMN_TYPES_NEED_SETUP, CONTROL_TYPES, PERMITTED_MULTI_PAGE_CHILDREN } from "../question-set/control-types";
import { LOOKUP_TYPES } from "./lookups";
import { NOT_SCHEME_EDIT_REASONS, newColumnTypes } from "./one-change";

// The JSON schema of one change (one-change.ts). It is the one source of the schema for the prompt and for the
// tools and response_format output methods of the model adapter.
//
// The schema has the ops and the fields of parseOneChange. It is a little stricter, so that a strict output mode can
// use it:
// - Each object allows no extra field and requires every field. A strict mode has no optional field.
// - A new question always has options and the three quote-type flags. A question with no options has an empty list,
//   and a flag that shows the question is true. parseOneChange accepts both. A new page also always has the flags.
// - Each string that parseOneChange needs to be not empty has minLength 1. An option key also has it.
// - A control type is one of Core's types. A lookup type and only a lookup type carries fileLookup, so a new
//   question and a control type update each have one variant for the lookup types and one for the other types.
// The root is an object with one variant for each op. update-question and update-column have one variant for each
// type of value.
// The keywords are only those of the strict E1 run of 2026-11-26 (docs/model-results.md).

const text = { type: "string" } as const;
const name = { type: "string", minLength: 1 } as const;
const boolean = { type: "boolean" } as const;

const lookupTypes: readonly string[] = LOOKUP_TYPES;
const plainControlType = { type: "string", enum: CONTROL_TYPES.filter((type) => !lookupTypes.includes(type)) } as const;
const lookupControlType = { type: "string", enum: [...LOOKUP_TYPES] } as const;
// The column types that Core permits in a MultiPage, with no lookup type and no type that needs more than a type change
// (COLUMN_TYPES_NEED_SETUP, slice 2a Task 4). The TableControl list is a part of it, and checkOneChange refuses a type
// that the parent type does not permit (review R1 of slice 2a Task 3).
const refusedColumnTypes: readonly string[] = [...LOOKUP_TYPES, ...COLUMN_TYPES_NEED_SETUP];
const columnControlType = { type: "string", enum: PERMITTED_MULTI_PAGE_CHILDREN.filter((type) => !refusedColumnTypes.includes(type)) } as const;

function object(properties: Record<string, unknown>, description?: string): Record<string, unknown> {
  return {
    type: "object",
    ...(description === undefined ? {} : { description }),
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  };
}

function op(value: string): Record<string, unknown> {
  return { type: "string", enum: [value] };
}

function field(...values: string[]): Record<string, unknown> {
  return { type: "string", enum: values };
}

const option = object({ key: name, value: text });

const flags = { showOnFirstPremiumQuote: boolean, showOnMtaQuote: boolean, showOnRenewalQuote: boolean };

const question = object({ formName: name, controlType: plainControlType, text, required: boolean, options: { type: "array", items: option }, ...flags });

const lookupQuestion = object({
  formName: name,
  controlType: lookupControlType,
  text,
  required: boolean,
  options: { type: "array", items: option },
  ...flags,
  fileLookup: name,
});

// A new page always has the three quote-type flags. A flag that shows the page is true.
const newPage = object({ questionPageId: name, pageTitle: name, stubTitle: name, ...flags });

// A form name or a page id that is not empty, or null for the start.
const after = { anyOf: [name, { type: "null" }] };

const place = { op: op("add-question"), page: name, after };

export const ONE_CHANGE_SCHEMA = {
  type: "object",
  anyOf: [
    object(
      { ...place, question },
      "Add a new question to a page. after is the form name of the question before it, or null for the start of the page.",
    ),
    object({ ...place, question: lookupQuestion }, "Add a new lookup question to a page. fileLookup is the id of a listed data lookup."),
    object(
      { op: op("update-question"), formName: name, field: field("text", "helpText", "infoText"), value: text },
      "Change the text, the help text, or the info text of one question.",
    ),
    object({ op: op("update-question"), formName: name, field: field("required"), value: boolean }, "Make one question required or optional."),
    object(
      { op: op("update-question"), formName: name, field: field("showOnFirstPremiumQuote", "showOnMtaQuote", "showOnRenewalQuote"), value: boolean },
      "Show or skip one question on one quote type.",
    ),
    object(
      { op: op("update-question"), formName: name, field: field("controlType"), value: plainControlType },
      "Change the control type of one question to a type that is not a lookup type.",
    ),
    object(
      { op: op("update-question"), formName: name, field: field("controlType"), value: lookupControlType, fileLookup: name },
      "Change the control type of one question to a lookup type, with the id of a listed data lookup.",
    ),
    object(
      { op: op("update-question"), formName: name, field: field("fileLookup"), value: name },
      "Change only the data lookup of one lookup question.",
    ),
    object({ op: op("remove-question"), formName: name }, "Remove one question."),
    object({ op: op("add-option"), formName: name, option }, "Add one option to a select question."),
    object(
      { op: op("update-option"), formName: name, key: name, value: text },
      "Change the value of the option with this key. The key does not change.",
    ),
    // Slice 2a Task 3. formName is the form name of the multi-row question, and column the form name of its column.
    // A column change sets no lookup, so its control type is never a lookup type.
    object(
      { op: op("update-column"), formName: name, column: name, field: field("text", "helpText", "infoText"), value: text },
      "Change the text, the help text, or the info text of one column of a TableControl or MultiPage question.",
    ),
    object(
      { op: op("update-column"), formName: name, column: name, field: field("required"), value: boolean },
      "Make one column of a TableControl or MultiPage question required or optional.",
    ),
    object(
      { op: op("update-column"), formName: name, column: name, field: field("showOnFirstPremiumQuote", "showOnMtaQuote", "showOnRenewalQuote"), value: boolean },
      "Show or skip one column of a TableControl or MultiPage question on one quote type.",
    ),
    object(
      { op: op("update-column"), formName: name, column: name, field: field("controlType"), value: columnControlType },
      "Change the control type of one column of a TableControl or MultiPage question to a type that the question permits for a column. A TableControl permits fewer types than a MultiPage.",
    ),
    object({ op: op("duplicate"), formName: name, reason: text }, "The request asks for a question that exists. Name it and make no change."),
    object(
      { op: op("add-page"), page: newPage, after },
      "Add a new page with no questions. after is the id of the page before it, or null for the start of the question set.",
    ),
    // The insurer name may be empty, so that a request that names no insurer gives a change that code blocks.
    object(
      { op: op("risk-group.set-insurer"), riskGroup: name, insurerName: text },
      "Set the insurer of one risk group. riskGroup is the exact name of a listed risk group. insurerName is the insurer name that the request gives, or empty text when the request names no insurer.",
    ),
    // Assist does not clear an insurer. Code always blocks this change.
    object(
      { op: op("risk-group.clear-insurer"), riskGroup: name },
      "The request asks to clear or remove the insurer of one risk group. riskGroup is the exact name of a listed risk group. Assist shows a blocking issue.",
    ),
    // Plan Task 25. The insurer name may be empty, as for risk-group.set-insurer.
    object(
      { op: op("scheme.add-insurer"), insurerName: text },
      "Add one insurer of the account to the scheme. insurerName is the insurer name that the request gives, or empty text when the request names no insurer.",
    ),
    // Task T3b. The request is not a change to the question set. The reason is one of a closed list, so no model text
    // goes to the person. parseChanges reads this item only as the one item of its list.
    object(
      { op: op("not-scheme-edit"), reason: field(...NOT_SCHEME_EDIT_REASONS) },
      "The request is not a change to the question set. reason says what the request is: submission, quote, case, or other. Make no change.",
    ),
    // Slice 15 Task 5. A strict mode has no optional field, so a question and a column each have a variant.
    object(
      { op: op("change-system-id"), formName: name, newName: name },
      "Change the system id of one question. formName is its system id. newName is its new system id.",
    ),
    object(
      { op: op("change-system-id"), formName: name, column: name, newName: name },
      "Change the system id of one column of a TableControl or MultiPage question. column is the formName of the column. newName is the new formName of the column only, with no question part.",
    ),
  ],
} as const satisfies Record<string, unknown>;

// A new column of a table of the type (newColumnTypes).
function newColumnSchema(tableType: string): Record<string, unknown> {
  return object({ formName: name, controlType: field(...newColumnTypes(tableType)), text, required: boolean, options: { type: "array", items: option }, ...flags });
}

// The variants of add-table (slice 11 Task 26): one for each table type, so that a strict reply cannot hold a column type
// that the table does not permit. A question and all its columns are one change, so a table is never without columns.
// keyColumn, linkText, and rowLimit are null when the source gives no value. ONE_CHANGE_SCHEMA does not hold these
// variants, because the chat does not add a table.
export function addTableVariants(): Record<string, unknown>[] {
  const orNull = (value: Record<string, unknown>) => ({ anyOf: [value, { type: "null" }] });
  return ["MultiPage", "TableControl"].map((type) => {
    const settings = { keyColumn: orNull(name), linkText: orNull(name), rowLimit: orNull({ type: "integer" }) };
    const table = object({ formName: name, controlType: field(type), text, required: boolean, ...flags, ...settings, columns: { type: "array", items: newColumnSchema(type) } });
    return object({ op: op("add-table"), page: name, after, question: table }, `Add a new ${type} question to a page, with all its columns.`);
  });
}

// The variant of add-columns (slice 11 Task 28). A schema cannot know the type of the table that formName names, so a
// column has the types of a MultiPage, which include the types of a TableControl. checkOneChange refuses a type that the
// table does not permit. ONE_CHANGE_SCHEMA does not hold this variant, because the chat does not add a column.
export function addColumnsVariant(): Record<string, unknown> {
  return object({ op: op("add-columns"), formName: name, after, columns: { type: "array", items: newColumnSchema("MultiPage") } }, "Add columns to a table that exists. formName is the form name of the table.");
}

// The JSON schema of the reply of the model: an ordered list of changes (parseChanges in one-change.ts). Plan:
// docs/specs/done/slice-2-scheme-edit-plan.md, Task 23. A strict mode needs an object at the top, so the list is the
// field changes. Each item is one change with the variants above, unchanged. The schema has no minItems, because the
// strict E1 run did not use that keyword. parseChanges refuses an empty list.
export const CHANGES_SCHEMA = object({ changes: { type: "array", items: ONE_CHANGE_SCHEMA } });
