import { describe, expect, it } from "vitest";
import { CONTROL_TYPES } from "../question-set/control-types";
import { ONE_CHANGE_SCHEMA } from "./one-change-schema";
import { OPS, UPDATE_FIELDS } from "./one-change";

type Schema = Record<string, unknown>;

function variants(): Schema[] {
  return ONE_CHANGE_SCHEMA.anyOf as Schema[];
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
    const ops = variants().flatMap((variant) => props(variant).op?.enum as string[]);
    expect(new Set(ops)).toEqual(new Set(OPS));
    const fields = variants()
      .filter((variant) => (props(variant).op?.enum as string[])[0] === "update-question")
      .flatMap((variant) => props(variant).field?.enum as string[]);
    expect(new Set(fields)).toEqual(new Set(UPDATE_FIELDS));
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

  it("gives after as a form name or null, and required and the required update as booleans", () => {
    const add = variants().find((variant) => (props(variant).op?.enum as string[])[0] === "add-question") ?? {};
    expect(props(add).after?.type).toEqual(["string", "null"]);
    expect(props(props(add).question ?? {}).required?.type).toBe("boolean");
    const requiredUpdate = variants().find((variant) => (props(variant).field?.enum as string[] | undefined)?.includes("required")) ?? {};
    expect(props(requiredUpdate).field?.enum).toEqual(["required"]);
    expect(props(requiredUpdate).value?.type).toBe("boolean");
  });
});
