import { describe, expect, it } from "vitest";
import { CONTROL_TYPES } from "../question-set/control-types";
import { ONE_CHANGE_SCHEMA } from "./one-change-schema";
import { OPS, UPDATE_FIELDS, parseOneChange } from "./one-change";

type Schema = Record<string, unknown>;

function variants(): readonly Schema[] {
  return ONE_CHANGE_SCHEMA.anyOf;
}

function props(schema: Schema): Record<string, Schema> {
  return schema.properties as Record<string, Schema>;
}

// Each object schema in the tree, the root included.
function objects(schema: unknown): Schema[] {
  if (Array.isArray(schema)) return schema.flatMap(objects);
  if (typeof schema !== "object" || schema === null) return [];
  const record = schema as Schema;
  const own = record.type === "object" && record.properties !== undefined ? [record] : [];
  return [...own, ...Object.values(record).flatMap(objects)];
}

describe("ONE_CHANGE_SCHEMA", () => {
  it("is an object schema with one variant for each op, and update-question split by the type of its value", () => {
    expect(ONE_CHANGE_SCHEMA.type).toBe("object");
    // The schema is the E1 prompt. Slice 2 Task 3 adds the new ops, the field infoText, the quote-type flags, and
    // fileLookup to it, and to E1.
    const notYetInSchema = new Set([
      "remove-question",
      "update-option",
      "infoText",
      "showOnFirstPremiumQuote",
      "showOnMtaQuote",
      "showOnRenewalQuote",
      "fileLookup",
    ]);
    const ops = variants().flatMap((variant) => props(variant).op?.enum as string[]);
    expect(new Set(ops)).toEqual(new Set(OPS.filter((op) => !notYetInSchema.has(op))));
    const fields = variants()
      .filter((variant) => (props(variant).op?.enum as string[])[0] === "update-question")
      .flatMap((variant) => props(variant).field?.enum as string[]);
    expect(new Set(fields)).toEqual(new Set(UPDATE_FIELDS.filter((field) => !notYetInSchema.has(field))));
  });

  it("allows no extra field and requires every field of each object, so strict mode can use it", () => {
    const all = objects(ONE_CHANGE_SCHEMA).filter((schema) => schema !== ONE_CHANGE_SCHEMA);
    expect(all.length).toBeGreaterThan(6);
    for (const schema of all) {
      expect(schema.additionalProperties).toBe(false);
      expect(new Set(schema.required as string[])).toEqual(new Set(Object.keys(props(schema))));
    }
  });

  it("lists the control types of Core for a new question and for a type update", () => {
    const add = variants().find((variant) => (props(variant).op?.enum as string[])[0] === "add-question");
    const question = props(add ?? {}).question ?? {};
    expect(props(question).controlType?.enum).toEqual([...CONTROL_TYPES]);
    const typeUpdate = variants().find((variant) => (props(variant).field?.enum as string[] | undefined)?.includes("controlType"));
    expect(props(typeUpdate ?? {}).value?.enum).toEqual([...CONTROL_TYPES]);
  });

  it("gives after as a form name that is not empty or null, as parseOneChange reads it", () => {
    const add = variants().find((variant) => (props(variant).op?.enum as string[])[0] === "add-question") ?? {};
    expect(props(add).after).toEqual({ anyOf: [{ type: "string", minLength: 1 }, { type: "null" }] });
    const change = (after: unknown) => ({ op: "add-question", page: "P", after, question: { formName: "A", controlType: "Text", text: "", required: false, options: [] } });
    // Each value that the schema allows parses. The empty string, which the schema refuses, does not parse.
    expect(parseOneChange(change(null)).ok).toBe(true);
    expect(parseOneChange(change("B")).ok).toBe(true);
    expect(parseOneChange(change("")).ok).toBe(false);
  });

  it("gives minLength 1 to each string that parseOneChange needs to be not empty", () => {
    const add = variants().find((variant) => (props(variant).op?.enum as string[])[0] === "add-question") ?? {};
    expect(props(add).page?.minLength).toBe(1);
    expect(props(props(add).question ?? {}).formName?.minLength).toBe(1);
    for (const variant of variants()) {
      if (props(variant).formName !== undefined) expect(props(variant).formName?.minLength).toBe(1);
    }
  });

  it("gives required and the required update as booleans", () => {
    const add = variants().find((variant) => (props(variant).op?.enum as string[])[0] === "add-question") ?? {};
    expect(props(props(add).question ?? {}).required?.type).toBe("boolean");
    const requiredUpdate = variants().find((variant) => (props(variant).field?.enum as string[] | undefined)?.includes("required")) ?? {};
    expect(props(requiredUpdate).field?.enum).toEqual(["required"]);
    expect(props(requiredUpdate).value?.type).toBe("boolean");
  });
});
