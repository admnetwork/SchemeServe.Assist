import { describe, expect, it } from "vitest";
import { CLIENT_TYPES, COVER_FIELDS, STATES } from "./facts";
import { MAPPING_SCHEMA } from "./mapping-schema";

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

const FACT = { id: "fact-1", topic: "cover", label: "Start date", value: "1 June 2026", source: "submission", quote: "1 June 2026" };

describe("MAPPING_SCHEMA", () => {
  // The E1 run of 2026-11-26 sent a schema with these keywords, with response_format and strict on, and every reply was
  // valid (docs/model-results.md). The schema adds no other keyword, such as oneOf, const, pattern, format, or $ref.
  it("uses only the keywords that the strict E1 run of 2026-11-26 accepted", () => {
    const allowed = new Set(["type", "description", "properties", "required", "additionalProperties", "anyOf", "enum", "items", "minLength"]);
    expect([...keywords(MAPPING_SCHEMA)].filter((key) => !allowed.has(key))).toEqual([]);
  });

  it("accepts a mapping of each disposition state and each destination kind", () => {
    const mapping = {
      facts: [FACT],
      dispositions: [
        { factId: "fact-1", state: "mapped", destination: { kind: "question", name: "Start_Date" }, value: "2026-06-01", conversion: "Date as yyyy-MM-dd." },
        { factId: "fact-1", state: "mapped", destination: { kind: "part", name: "Insured", part: "Surname" }, value: "Grey" },
        { factId: "fact-1", state: "mapped", destination: { kind: "cell", table: "Claims", column: "Amount", row: 0 }, value: "1200" },
        { factId: "fact-1", state: "mapped", destination: { kind: "client", type: "Address" }, value: [{ part: "AddressLine1", value: "1 Test Row" }, { part: "Postcode", value: "ZZ1 1ZZ" }] },
        { factId: "fact-1", state: "mapped", destination: { kind: "cover", field: "inceptionDate" }, value: "2026-06-01" },
        { factId: "fact-1", state: "not mapped", reason: "No question asks it." },
        { factId: "fact-1", state: "needs clarification", question: "Which option fits?", destination: { kind: "question", name: "MP_Roof" } },
        { factId: "fact-1", state: "needs clarification", question: "Which question?" },
        { factId: "fact-1", state: "not relevant", reason: "A greeting." },
        { factId: "fact-1", state: "replaced", reason: "A later fact.", replacedBy: "fact-2" },
      ],
    };
    expect(matches(MAPPING_SCHEMA, mapping)).toBe(true);
  });

  it("refuses an extra field, an unknown state, and an unknown destination kind", () => {
    expect(matches(MAPPING_SCHEMA, { facts: [], dispositions: [], schemeId: 1 })).toBe(false);
    expect(matches(MAPPING_SCHEMA, { facts: [{ ...FACT, caseId: "9" }], dispositions: [] })).toBe(false);
    expect(matches(MAPPING_SCHEMA, { facts: [FACT], dispositions: [{ factId: "fact-1", state: "guessed", reason: "x" }] })).toBe(false);
    expect(matches(MAPPING_SCHEMA, { facts: [FACT], dispositions: [{ factId: "fact-1", state: "mapped", destination: { kind: "agent", name: "x" }, value: "x" }] })).toBe(false);
  });

  it("gives a composite value as a list of parts, each with every field required, and no object of optional parts", () => {
    const fact = { id: "fact-1", topic: "client", label: "Address", value: "1 Test Row, ZZ1 1ZZ", source: "submission", quote: "1 Test Row, ZZ1 1ZZ" };
    const withValue = (value: unknown) => ({ facts: [fact], dispositions: [{ factId: "fact-1", state: "mapped", destination: { kind: "client", type: "Address" }, value }] });
    expect(matches(MAPPING_SCHEMA, withValue([{ part: "Postcode", value: "ZZ1 1ZZ" }]))).toBe(true);
    // Strict mode gives null for an optional field. The list has no optional field, so no part can be null.
    expect(matches(MAPPING_SCHEMA, withValue({ AddressLine1: "1 Test Row", AddressLine2: null }))).toBe(false);
    expect(matches(MAPPING_SCHEMA, withValue([{ part: "Postcode" }]))).toBe(false);
    expect(matches(MAPPING_SCHEMA, withValue([{ part: "NotASuffix", value: "x" }]))).toBe(false);
    // Every object of the schema requires each of its fields, except the optional fields that parseMapping reads as absent.
    const optional = new Set(["part", "conversion", "destination"]);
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
    visit(MAPPING_SCHEMA);
  });

  it("names every state, client type, and cover field of the evidence contract", () => {
    const text = JSON.stringify(MAPPING_SCHEMA);
    for (const label of [...STATES, ...CLIENT_TYPES, ...COVER_FIELDS]) expect(text).toContain(JSON.stringify(label));
  });

  it("allows no field for an id other than a fact id", () => {
    const text = JSON.stringify(MAPPING_SCHEMA);
    for (const name of ["schemeId", "caseId", "clientId", "agentId", "questionSetId"]) expect(text).not.toContain(name);
  });
});
