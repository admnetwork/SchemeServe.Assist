import { describe, expect, it } from "vitest";
import { COLUMN_TYPES_NEED_SETUP, CONTROL_TYPES, PERMITTED_MULTI_PAGE_CHILDREN, PERMITTED_TABLE_CHILDREN } from "../question-set/control-types";
import { LOOKUP_TYPES } from "./lookups";
import { CHANGES_SCHEMA, ONE_CHANGE_SCHEMA } from "./one-change-schema";
import { COLUMN_FIELDS, NOT_SCHEME_EDIT_REASONS, OPS, QUOTE_TYPE_FLAGS, UPDATE_FIELDS, parseChanges, parseOneChange } from "./one-change";

type Schema = Record<string, unknown>;

function variants(): readonly Schema[] {
  return ONE_CHANGE_SCHEMA.anyOf;
}

function props(schema: Schema): Record<string, Schema> {
  return schema.properties as Record<string, Schema>;
}

function opOf(variant: Schema): string | undefined {
  return (props(variant).op?.enum as string[] | undefined)?.[0];
}

function variantsOf(op: string): Schema[] {
  return variants().filter((variant) => opOf(variant) === op);
}

// The variant of update-question whose field enum holds the field.
function updateOf(field: string): Schema {
  const found = variantsOf("update-question").find((variant) => (props(variant).field?.enum as string[]).includes(field));
  if (found === undefined) throw new Error(`No update-question variant for ${field}.`);
  return found;
}

// Each object schema in the tree, the root included.
function objects(schema: unknown): Schema[] {
  if (Array.isArray(schema)) return schema.flatMap(objects);
  if (typeof schema !== "object" || schema === null) return [];
  const record = schema as Schema;
  const own = record.type === "object" && record.properties !== undefined ? [record] : [];
  return [...own, ...Object.values(record).flatMap(objects)];
}

// Each keyword of each schema node in the tree. The keys of a properties map are field names, not keywords.
function keywords(schema: unknown): Set<string> {
  const found = new Set<string>();
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (typeof node !== "object" || node === null) return;
    for (const [key, value] of Object.entries(node)) {
      found.add(key);
      if (key === "properties") Object.values(value as Schema).forEach(visit);
      else if (key === "items" || key === "anyOf") visit(value);
    }
  };
  visit(schema);
  return found;
}

// The depth of object nesting: the root is 1.
function depth(schema: unknown): number {
  if (Array.isArray(schema)) return Math.max(0, ...schema.map(depth));
  if (typeof schema !== "object" || schema === null) return 0;
  const record = schema as Schema;
  const own = record.type === "object" && record.properties !== undefined ? 1 : 0;
  return own + Math.max(0, ...Object.values(record).map(depth));
}

// One value that the schema node allows, made from the node: the first enum value, the first anyOf branch, a
// string "A", false, an empty list, or an object with each required field.
function sample(node: Schema): unknown {
  if (Array.isArray(node.anyOf)) return sample(node.anyOf[0] as Schema);
  if (Array.isArray(node.enum)) return node.enum[0];
  switch (node.type) {
    case "string":
      return "A";
    case "boolean":
      return false;
    case "null":
      return null;
    case "array":
      return [sample(node.items as Schema)];
    case "object":
      return Object.fromEntries(Object.entries(props(node)).map(([key, value]) => [key, sample(value)]));
    default:
      throw new Error("A schema node has no type that sample knows.");
  }
}

describe("ONE_CHANGE_SCHEMA", () => {
  it("has a variant for each op of parseOneChange, and a variant for each field of update-question", () => {
    expect(ONE_CHANGE_SCHEMA.type).toBe("object");
    expect(new Set(variants().map(opOf))).toEqual(new Set(OPS));
    const fields = variantsOf("update-question").flatMap((variant) => props(variant).field?.enum as string[]);
    expect(new Set(fields)).toEqual(new Set(UPDATE_FIELDS));
  });

  it("gives each op the fields that parseOneChange allows for it", () => {
    const keys = (op: string) => variantsOf(op).map((variant) => Object.keys(props(variant)).sort());
    const question = ["formName", "controlType", "text", "required", "options", ...QUOTE_TYPE_FLAGS];
    expect(keys("add-question")).toEqual([
      ["after", "op", "page", "question"],
      ["after", "op", "page", "question"],
    ]);
    const addQuestions = variantsOf("add-question").map((variant) => Object.keys(props(props(variant).question ?? {})).sort());
    expect(addQuestions).toEqual([[...question].sort(), [...question, "fileLookup"].sort()]);
    expect(keys("remove-question")).toEqual([["formName", "op"]]);
    expect(keys("add-option")).toEqual([["formName", "op", "option"]]);
    expect(keys("update-option")).toEqual([["formName", "key", "op", "value"]]);
    expect(keys("duplicate")).toEqual([["formName", "op", "reason"]]);
    expect(keys("add-page")).toEqual([["after", "op", "page"]]);
    // Slice 15 Task 5: one variant for a question and one for a column, because a strict mode has no optional field.
    expect(keys("change-system-id")).toEqual([
      ["formName", "newName", "op"],
      ["column", "formName", "newName", "op"],
    ]);
    const page = props(props(variantsOf("add-page")[0] ?? {}).page ?? {});
    expect(Object.keys(page).sort()).toEqual(["pageTitle", "questionPageId", "stubTitle", ...QUOTE_TYPE_FLAGS].sort());
    for (const variant of variantsOf("update-question")) {
      // Only a change of the control type to a lookup type carries fileLookup beside its field.
      const lookup = (props(variant).value?.enum as string[] | undefined)?.every((type) => (LOOKUP_TYPES as readonly string[]).includes(type)) ?? false;
      expect(Object.keys(props(variant)).sort()).toEqual(lookup ? ["field", "fileLookup", "formName", "op", "value"] : ["field", "formName", "op", "value"]);
    }
  });

  it("allows only values that parseOneChange reads, for each variant", () => {
    for (const variant of variants()) {
      const value = sample(variant);
      expect(parseOneChange(value), JSON.stringify(value)).toEqual({ ok: true, change: value });
    }
  });

  it("allows no extra field and requires every field of each object, so strict mode can use it", () => {
    const all = objects(ONE_CHANGE_SCHEMA).filter((schema) => schema !== ONE_CHANGE_SCHEMA);
    expect(all.length).toBeGreaterThan(12);
    for (const schema of all) {
      expect(schema.additionalProperties).toBe(false);
      expect(new Set(schema.required as string[])).toEqual(new Set(Object.keys(props(schema))));
    }
  });

  // The E1 run of 2026-11-26 sent a schema with these keywords, with response_format and strict on, and 30 of 30
  // replies were valid (docs/model-results.md). The schema adds no other keyword, such as oneOf, const, pattern,
  // format, $ref, or default.
  it("uses only the keywords that the strict E1 run of 2026-11-26 accepted", () => {
    const allowed = new Set(["type", "description", "properties", "required", "additionalProperties", "anyOf", "enum", "items", "minLength"]);
    expect([...keywords(ONE_CHANGE_SCHEMA)].filter((key) => !allowed.has(key))).toEqual([]);
  });

  it("nests objects no more than 4 deep", () => {
    // The root, the variant, the new question, and its option.
    expect(depth(ONE_CHANGE_SCHEMA)).toBeLessThanOrEqual(4);
  });

  it("splits the control types between a question with no lookup and a lookup question", () => {
    const lookupTypes: readonly string[] = LOOKUP_TYPES;
    const others = CONTROL_TYPES.filter((type) => !lookupTypes.includes(type));
    const [plain, lookup] = variantsOf("add-question").map((variant) => props(variant).question ?? {});
    expect(props(plain ?? {}).controlType?.enum).toEqual(others);
    expect(props(lookup ?? {}).controlType?.enum).toEqual([...LOOKUP_TYPES]);
    expect(props(lookup ?? {}).fileLookup).toEqual({ type: "string", minLength: 1 });
    const typeUpdates = variantsOf("update-question").filter((variant) => (props(variant).field?.enum as string[])[0] === "controlType");
    expect(typeUpdates.map((variant) => props(variant).value?.enum)).toEqual([others, [...LOOKUP_TYPES]]);
  });

  it("gives after as a form name that is not empty or null, as parseOneChange reads it", () => {
    for (const add of variantsOf("add-question")) expect(props(add).after).toEqual({ anyOf: [{ type: "string", minLength: 1 }, { type: "null" }] });
    const change = (after: unknown) => ({ op: "add-question", page: "P", after, question: { formName: "A", controlType: "Text", text: "", required: false, options: [] } });
    // Each value that the schema allows parses. The empty string, which the schema refuses, does not parse.
    expect(parseOneChange(change(null)).ok).toBe(true);
    expect(parseOneChange(change("B")).ok).toBe(true);
    expect(parseOneChange(change("")).ok).toBe(false);
  });

  it("gives minLength 1 to each string that parseOneChange needs to be not empty", () => {
    for (const add of variantsOf("add-question")) {
      expect(props(add).page?.minLength).toBe(1);
      expect(props(props(add).question ?? {}).formName?.minLength).toBe(1);
    }
    for (const variant of variants()) {
      if (props(variant).formName !== undefined) expect(props(variant).formName?.minLength).toBe(1);
    }
    expect(props(updateOf("fileLookup")).value).toEqual({ type: "string", minLength: 1 });
    expect(props(updateOf("controlType")).value?.type).toBe("string");
  });

  it("gives required and the quote-type flags as booleans, on a new question and on an update", () => {
    for (const add of variantsOf("add-question")) {
      const question = props(props(add).question ?? {});
      for (const field of ["required", ...QUOTE_TYPE_FLAGS]) expect(question[field]?.type, field).toBe("boolean");
    }
    expect(props(updateOf("required")).field?.enum).toEqual(["required"]);
    expect(props(updateOf("showOnMtaQuote")).field?.enum).toEqual([...QUOTE_TYPE_FLAGS]);
    for (const field of ["required", ...QUOTE_TYPE_FLAGS]) expect(props(updateOf(field)).value?.type, field).toBe("boolean");
  });

  it("gives add-page a page id, a title, and a short title that are not empty, the three flags, and after as a page id or null", () => {
    const [variant] = variantsOf("add-page");
    const page = props(props(variant ?? {}).page ?? {});
    for (const field of ["questionPageId", "pageTitle", "stubTitle"]) expect(page[field], field).toEqual({ type: "string", minLength: 1 });
    for (const flag of QUOTE_TYPE_FLAGS) expect(page[flag]?.type, flag).toBe("boolean");
    expect(props(variant ?? {}).after).toEqual({ anyOf: [{ type: "string", minLength: 1 }, { type: "null" }] });
  });

  it("gives change-system-id a new name that is not empty, and a column that is not empty", () => {
    for (const variant of variantsOf("change-system-id")) {
      expect(props(variant).newName).toEqual({ type: "string", minLength: 1 });
      if (props(variant).column !== undefined) expect(props(variant).column).toEqual({ type: "string", minLength: 1 });
    }
  });

  it("gives the three text fields of update-question one variant with a string value", () => {
    expect(props(updateOf("infoText")).field?.enum).toEqual(["text", "helpText", "infoText"]);
    expect(props(updateOf("infoText")).value).toEqual({ type: "string" });
  });

  // Plan: docs/specs/doing/slice-2a-feedback-from-user-plan.md, Task 3.
  it("gives update-column a variant for each column field, with the question form name and the column form name", () => {
    const columnVariants = variantsOf("update-column");
    const fields = columnVariants.flatMap((variant) => props(variant).field?.enum as string[]);
    expect(new Set(fields)).toEqual(new Set(COLUMN_FIELDS));
    expect(fields).toHaveLength(COLUMN_FIELDS.length);
    for (const variant of columnVariants) {
      expect(Object.keys(props(variant)).sort()).toEqual(["column", "field", "formName", "op", "value"]);
      expect(props(variant).formName).toEqual({ type: "string", minLength: 1 });
      expect(props(variant).column).toEqual({ type: "string", minLength: 1 });
    }
    const columnOf = (field: string) => columnVariants.find((variant) => (props(variant).field?.enum as string[]).includes(field)) ?? {};
    // A column change sets no lookup, so its control type is never a lookup type. The types are those that Core permits
    // in a MultiPage, which holds each type that it permits in a TableControl (review R1). A type that needs more than a
    // type change is not in the list (slice 2a Task 4).
    const refused: readonly string[] = [...LOOKUP_TYPES, ...COLUMN_TYPES_NEED_SETUP];
    expect(PERMITTED_TABLE_CHILDREN.every((type) => PERMITTED_MULTI_PAGE_CHILDREN.includes(type))).toBe(true);
    expect(props(columnOf("controlType")).value?.enum).toEqual(PERMITTED_MULTI_PAGE_CHILDREN.filter((type) => !refused.includes(type)));
    expect(COLUMN_TYPES_NEED_SETUP).toEqual(["DvlaLookup", "EmployersReferenceNumber", "Address", "ePostcode_Address_Lookup", "ApiCallback", "PostcodePerilsData"]);
    for (const field of ["required", ...QUOTE_TYPE_FLAGS]) expect(props(columnOf(field)).value?.type, field).toBe("boolean");
    expect(props(columnOf("text")).value).toEqual({ type: "string" });
  });
});

// The reply of the model is an object with an ordered list of changes, because strict mode needs an object at the top.
// Plan: docs/specs/done/slice-2-scheme-edit-plan.md, Task 23.
describe("CHANGES_SCHEMA", () => {
  it("is an object with one field, changes, a list of the one-change variants", () => {
    expect(CHANGES_SCHEMA).toEqual({
      type: "object",
      properties: { changes: { type: "array", items: ONE_CHANGE_SCHEMA } },
      required: ["changes"],
      additionalProperties: false,
    });
  });

  it("allows only values that parseChanges reads, for each variant", () => {
    // The not-scheme-edit variant is the only item of its list. The test below reads it alone.
    for (const variant of variants().filter((item) => opOf(item) !== "not-scheme-edit")) {
      const value = { changes: [sample(variant), sample(variant)] };
      expect(parseChanges(value), JSON.stringify(value)).toEqual({ ok: true, changes: value.changes });
    }
  });

  // Task T3b: a typed request that is not a scheme edit.
  it("has one not-scheme-edit variant with a reason from the closed list, which parseChanges reads alone", () => {
    const [variant, ...others] = variantsOf("not-scheme-edit");
    expect(others).toEqual([]);
    expect(variant).toMatchObject({
      properties: { op: { type: "string", enum: ["not-scheme-edit"] }, reason: { type: "string", enum: [...NOT_SCHEME_EDIT_REASONS] } },
      required: ["op", "reason"],
      additionalProperties: false,
    });
    for (const reason of NOT_SCHEME_EDIT_REASONS) {
      const value = { changes: [{ op: "not-scheme-edit", reason }] };
      expect(parseChanges(value)).toEqual({ ok: true, changes: value.changes });
    }
  });

  it("uses only the keywords that the strict E1 run of 2026-11-26 accepted", () => {
    const allowed = new Set(["type", "description", "properties", "required", "additionalProperties", "anyOf", "enum", "items", "minLength"]);
    expect([...keywords(CHANGES_SCHEMA)].filter((key) => !allowed.has(key))).toEqual([]);
  });

  it("nests objects no more than 4 deep", () => {
    // The root, the variant, the new question, and its option.
    expect(depth(CHANGES_SCHEMA)).toBeLessThanOrEqual(4);
  });
});
