import { describe, expect, it } from "vitest";
import { CLIENT_TYPES, COVER_FIELDS, STATES } from "./facts";
import { EXTRACTION_SCHEMA, UNIT_SCHEMA, unitSchema } from "./mapping-schema";

type Schema = Record<string, unknown>;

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

// A small check of a value against the schema, with the keywords that the schema uses.
function matches(schema: Schema, value: unknown): boolean {
  if (Array.isArray(schema.anyOf)) return (schema.anyOf as Schema[]).some((item) => matches({ ...item }, value));
  if (Array.isArray(schema.enum) && !(schema.enum as unknown[]).includes(value)) return false;
  switch (schema.type) {
    case "string":
      return typeof value === "string" && value.length >= ((schema.minLength as number | undefined) ?? 0);
    case "integer":
      return typeof value === "number" && Number.isInteger(value);
    case "array":
      return Array.isArray(value) && value.every((item) => matches(schema.items as Schema, item));
    case "object": {
      if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
      const properties = (schema.properties ?? {}) as Record<string, Schema>;
      const fields = value as Record<string, unknown>;
      if (!((schema.required ?? []) as string[]).every((key) => key in fields)) return false;
      return Object.entries(fields).every(([key, item]) => (properties[key] === undefined ? schema.additionalProperties !== false : matches(properties[key]!, item)));
    }
    default:
      return false;
  }
}

const UNIT_STATES = STATES.filter((state) => state !== "not mapped");

describe("UNIT_SCHEMA", () => {
  // The E1 run of 2026-11-26 sent a schema with these keywords, with response_format and strict on, and every reply was
  // valid (docs/model-results.md). The schema adds no other keyword, such as oneOf, const, pattern, format, or $ref.
  it("uses only the keywords that the strict E1 run of 2026-11-26 accepted", () => {
    const allowed = new Set(["type", "description", "properties", "required", "additionalProperties", "anyOf", "enum", "items", "minLength"]);
    expect([...keywords(UNIT_SCHEMA)].filter((key) => !allowed.has(key))).toEqual([]);
    expect([...keywords(EXTRACTION_SCHEMA)].filter((key) => !allowed.has(key))).toEqual([]);
  });

  it("accepts the dispositions of a unit, of each state that a unit gives and each destination kind, and no list of facts", () => {
    const reply = {
      dispositions: [
        { factId: "fact-1", state: "mapped", destination: { kind: "question", name: "Start_Date" }, value: "2026-06-01", conversion: "Date as yyyy-MM-dd." },
        { factId: "fact-1", state: "mapped", destination: { kind: "part", name: "Insured", part: "Surname" }, value: "Grey" },
        { factId: "fact-1", state: "mapped", destination: { kind: "cell", table: "Claims", column: "Amount", row: 0 }, value: "1200" },
        { factId: "fact-1", state: "mapped", destination: { kind: "client", type: "Address" }, value: [{ part: "AddressLine1", value: "1 Test Row" }, { part: "Postcode", value: "ZZ1 1ZZ" }] },
        { factId: "fact-1", state: "mapped", destination: { kind: "cover", field: "inceptionDate" }, value: "2026-06-01" },
        { factId: "fact-1", state: "needs clarification", question: "Which option fits?", destination: { kind: "question", name: "MP_Roof" } },
        { factId: "fact-1", state: "needs clarification", question: "Which question?" },
        { factId: "fact-1", state: "not relevant", reason: "A greeting." },
        { factId: "fact-1", state: "replaced", reason: "A later fact.", replacedBy: "fact-2" },
      ],
    };
    expect(matches(UNIT_SCHEMA, reply)).toBe(true);
    expect(matches(UNIT_SCHEMA, { ...reply, facts: [] })).toBe(false);
  });

  it("refuses an extra field, the state not mapped, an unknown state, and an unknown destination kind", () => {
    expect(matches(UNIT_SCHEMA, { dispositions: [], schemeId: 1 })).toBe(false);
    expect(matches(UNIT_SCHEMA, { dispositions: [{ factId: "fact-1", state: "not mapped", reason: "x" }] })).toBe(false);
    expect(matches(UNIT_SCHEMA, { dispositions: [{ factId: "fact-1", state: "guessed", reason: "x" }] })).toBe(false);
    expect(matches(UNIT_SCHEMA, { dispositions: [{ factId: "fact-1", state: "mapped", destination: { kind: "agent", name: "x" }, value: "x" }] })).toBe(false);
  });

  it("gives a composite value as a list of parts, each with every field required, and no object of optional parts", () => {
    const withValue = (value: unknown) => ({ dispositions: [{ factId: "fact-1", state: "mapped", destination: { kind: "client", type: "Address" }, value }] });
    expect(matches(UNIT_SCHEMA, withValue([{ part: "Postcode", value: "ZZ1 1ZZ" }]))).toBe(true);
    // Strict mode gives null for an optional field. The list has no optional field, so no part can be null.
    expect(matches(UNIT_SCHEMA, withValue({ AddressLine1: "1 Test Row", AddressLine2: null }))).toBe(false);
    expect(matches(UNIT_SCHEMA, withValue([{ part: "Postcode" }]))).toBe(false);
    expect(matches(UNIT_SCHEMA, withValue([{ part: "NotASuffix", value: "x" }]))).toBe(false);
    // Every object of the schema requires each of its fields, except the optional fields that the parsers read as absent.
    const optional = new Set(["part", "conversion", "destination", "label", "quoteMore"]);
    const visit = (node: unknown): void => {
      if (Array.isArray(node)) return node.forEach(visit);
      if (typeof node !== "object" || node === null) return;
      const record = node as Schema;
      if (record.type === "object" && record.properties !== undefined) {
        const missing = Object.keys(record.properties as Schema).filter((key) => !(record.required as string[]).includes(key));
        expect(missing.filter((key) => !optional.has(key))).toEqual([]);
      }
      Object.values(record).forEach(visit);
    };
    visit(UNIT_SCHEMA);
    visit(EXTRACTION_SCHEMA);
  });

  it("names every state that a unit gives, each client type, and each cover field", () => {
    const text = JSON.stringify(UNIT_SCHEMA);
    for (const label of [...UNIT_STATES, ...CLIENT_TYPES, ...COVER_FIELDS]) expect(text).toContain(JSON.stringify(label));
  });

  it("allows no field for an id other than a fact id", () => {
    for (const schema of [UNIT_SCHEMA, EXTRACTION_SCHEMA]) {
      const text = JSON.stringify(schema);
      for (const name of ["schemeId", "caseId", "clientId", "agentId", "questionSetId"]) expect(text).not.toContain(name);
    }
  });
});

// The description of each destination kind in the schema, by kind.
function destinationDescriptions(schema: unknown): Map<string, string> {
  const found = new Map<string, string>();
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (typeof node !== "object" || node === null) return;
    const kind = ((node as Schema).properties as Record<string, Schema> | undefined)?.kind?.enum as string[] | undefined;
    if (kind !== undefined && typeof (node as Schema).description === "string") found.set(kind[0]!, (node as Schema).description as string);
    Object.values(node).forEach(visit);
  };
  visit(schema);
  return found;
}

// Nic's decision of 2026-11-27, after the real E3 run: the model gave a question destination for 205 columns of the
// multi-row question MP. A question with a parent in the context is a column, and takes only a cell destination.
describe("UNIT_SCHEMA: a column of a multi-row question", () => {
  it("says in the question destination that a question with a parent takes a cell destination, never a question destination", () => {
    const descriptions = destinationDescriptions(UNIT_SCHEMA);
    const question = descriptions.get("question") ?? "";
    expect(question).toContain("parent");
    expect(question).toContain("column of a multi-row question");
    expect(question).toContain("cell destination");
    const cell = descriptions.get("cell") ?? "";
    expect(cell).toContain("parent");
  });
});

describe("EXTRACTION_SCHEMA", () => {
  it("accepts a list of facts with a quote, a value, and an optional label, and no id", () => {
    expect(matches(EXTRACTION_SCHEMA, { facts: [{ quote: "Roof: thatch", value: "thatch", label: "Roof" }, { quote: "x", value: "" }] })).toBe(true);
    expect(matches(EXTRACTION_SCHEMA, { facts: [{ id: "fact-1", quote: "x", value: "x" }] })).toBe(false);
    expect(matches(EXTRACTION_SCHEMA, { facts: [{ quote: "", value: "x" }] })).toBe(false);
    expect(matches(EXTRACTION_SCHEMA, { facts: [], dispositions: [] })).toBe(false);
  });

  // Task 9j: a fact can give the next pieces of its quote. The field is optional, so strict mode can give it as null.
  it("accepts the next pieces of a quote as an optional list of text", () => {
    expect(matches(EXTRACTION_SCHEMA, { facts: [{ quote: "12 Mill Lane", quoteMore: ["Northtown NT1 2AB"], value: "12 Mill Lane, Northtown, NT1 2AB" }] })).toBe(true);
    expect(matches(EXTRACTION_SCHEMA, { facts: [{ quote: "12 Mill Lane", quoteMore: [""], value: "x" }] })).toBe(false);
    expect(matches(EXTRACTION_SCHEMA, { facts: [{ quote: "12 Mill Lane", quoteMore: "Northtown", value: "x" }] })).toBe(false);
    const fact = (EXTRACTION_SCHEMA.properties as Record<string, { items: { required: string[] } }>).facts.items;
    expect(fact.required).toEqual(["quote", "value"]);
  });
});

// T9f (Nic, 2026-11-27): a clarification can name a calculation that code makes. The schema stays strict, and the
// name is one of a closed set.
describe("UNIT_SCHEMA: the calculation of a clarification", () => {
  const clarification = (conversion: unknown) => ({
    dispositions: [{ factId: "fact-1", state: "needs clarification", question: "Which band?", destination: { kind: "question", name: "AgeBand" }, conversion }],
  });

  it("accepts each name of the closed set, and no other text", () => {
    expect(matches(UNIT_SCHEMA, clarification("age at inception"))).toBe(true);
    expect(matches(UNIT_SCHEMA, clarification("years since"))).toBe(true);
    expect(matches(UNIT_SCHEMA, clarification("age today"))).toBe(false);
  });
});

// Task 9h (E3 run 5, 2026-11-27): GLM 5.3 wrote fact ids as "1" and "11", not "fact-1" and "fact-11". The schema of
// each call lists the fact ids of its unit in an enum, so that strict mode refuses any other id (Nic, 2026-11-27).
describe("unitSchema: the fact ids of one unit", () => {
  // The schema of each disposition branch, by its state.
  function branches(schema: Schema): Map<string, Schema> {
    const dispositions = (schema.properties as Record<string, Schema>).dispositions!;
    const items = (dispositions.items as Schema).anyOf as Schema[];
    return new Map(items.map((item) => [((item.properties as Record<string, Schema>).state!.enum as string[])[0]!, item.properties as Schema]));
  }

  it("gives factId of each state, and replacedBy, an enum of exactly the fact ids of the unit", () => {
    const ids = ["fact-1", "fact-3", "fact-11"];
    const schema = unitSchema(ids);
    const found = branches(schema);
    expect([...found.keys()].sort()).toEqual([...UNIT_STATES].sort());
    for (const properties of found.values()) expect((properties as Record<string, Schema>).factId).toEqual({ type: "string", enum: ids });
    expect((found.get("replaced") as Record<string, Schema>).replacedBy).toEqual({ type: "string", enum: ids });
  });

  it("refuses a fact id or a replacement that is not an id of the unit, such as a bare number", () => {
    const schema = unitSchema(["fact-1", "fact-2"]);
    expect(matches(schema, { dispositions: [{ factId: "fact-1", state: "not relevant", reason: "x" }] })).toBe(true);
    expect(matches(schema, { dispositions: [{ factId: "1", state: "not relevant", reason: "x" }] })).toBe(false);
    expect(matches(schema, { dispositions: [{ factId: "fact-3", state: "not relevant", reason: "x" }] })).toBe(false);
    expect(matches(schema, { dispositions: [{ factId: "fact-1", state: "replaced", reason: "x", replacedBy: "fact-2" }] })).toBe(true);
    expect(matches(schema, { dispositions: [{ factId: "fact-1", state: "replaced", reason: "x", replacedBy: "2" }] })).toBe(false);
  });

  it("keeps the rest of the unit schema, and uses only the keywords of the strict E1 run", () => {
    const schema = unitSchema(["fact-1"]);
    const allowed = new Set(["type", "description", "properties", "required", "additionalProperties", "anyOf", "enum", "items", "minLength"]);
    expect([...keywords(schema)].filter((key) => !allowed.has(key))).toEqual([]);
    const free = (value: unknown) => JSON.stringify(value).replaceAll('{"type":"string","enum":["fact-1"]}', '{"type":"string","minLength":1}');
    expect(free(schema)).toBe(JSON.stringify(UNIT_SCHEMA));
  });

  it("refuses a unit with no fact, because an empty enum is not a schema that strict mode can take", () => {
    expect(() => unitSchema([])).toThrow();
  });
});
