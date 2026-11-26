import { describe, expect, it } from "vitest";
import { CASE_REQUEST_KINDS } from "./case-request";
import { CASE_REQUEST_SCHEMA } from "./case-request-schema";
import { CASE_DATE_TYPES, CASE_TYPES, READ_ONLY_STATUSES, TARGET_STATUSES } from "./statuses";

type Variant = { type: string; description?: string; properties: Record<string, Record<string, unknown>>; required: string[]; additionalProperties: boolean };

const variants = CASE_REQUEST_SCHEMA.anyOf as unknown as Variant[];
const kindOf = (variant: Variant) => (variant.properties.kind?.enum as string[])[0]!;
const variant = (kind: string) => variants.find((item) => kindOf(item) === kind)!;

describe("CASE_REQUEST_SCHEMA", () => {
  it("is an object with one variant for each kind, in the order of the kinds", () => {
    expect(CASE_REQUEST_SCHEMA.type).toBe("object");
    expect(variants.map(kindOf)).toEqual([...CASE_REQUEST_KINDS]);
  });

  it("allows no extra field in any variant, requires kind, and describes each variant", () => {
    for (const item of variants) {
      expect(item.type).toBe("object");
      expect(item.additionalProperties).toBe(false);
      expect(item.required).toContain("kind");
      expect(typeof item.description).toBe("string");
    }
  });

  it("has the fields and the required fields of parseCaseRequest for each kind", () => {
    const keys = (kind: string) => Object.keys(variant(kind).properties).sort();
    const required = (kind: string) => [...variant(kind).required].sort();
    expect(keys("list-scheme-cases")).toEqual(["dateType", "from", "kind", "statuses", "to", "types"]);
    expect(required("list-scheme-cases")).toEqual(["kind"]);
    expect(keys("search-clients")).toEqual(["kind", "text"]);
    expect(required("search-clients")).toEqual(["kind", "text"]);
    expect(keys("open-case")).toEqual(["caseId", "kind"]);
    expect(required("open-case")).toEqual(["caseId", "kind"]);
    expect(keys("propose-status")).toEqual(["caseId", "kind", "status"]);
    expect(required("propose-status")).toEqual(["kind", "status"]);
    expect(keys("none")).toEqual(["kind", "reason"]);
    expect(required("none")).toEqual(["kind", "reason"]);
  });

  it("gives the list all 12 statuses, the status proposal the 10 targets, and the type and date type fields the labels of Core", () => {
    const list = variant("list-scheme-cases").properties;
    expect(list.statuses).toEqual({ type: "array", items: { type: "string", enum: [...TARGET_STATUSES, ...READ_ONLY_STATUSES] } });
    expect(list.types).toEqual({ type: "array", items: { type: "string", enum: [...CASE_TYPES] } });
    expect(list.dateType).toEqual({ type: "string", enum: [...CASE_DATE_TYPES] });
    expect(variant("propose-status").properties.status).toEqual({ type: "string", enum: [...TARGET_STATUSES] });
  });

  it("uses only the keywords of the strict E1 run", () => {
    const allowed = new Set(["type", "description", "properties", "required", "additionalProperties", "anyOf", "enum", "items", "minLength"]);
    const walk = (node: unknown): void => {
      if (Array.isArray(node)) return node.forEach(walk);
      if (typeof node !== "object" || node === null) return;
      for (const [key, value] of Object.entries(node)) {
        expect(allowed.has(key)).toBe(true);
        if (key === "properties") Object.values(value as Record<string, unknown>).forEach(walk);
        else if (typeof value === "object") walk(value);
      }
    };
    walk(CASE_REQUEST_SCHEMA);
  });
});
