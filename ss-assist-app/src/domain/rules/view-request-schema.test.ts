import { describe, expect, it } from "vitest";
import casesJson from "../../../eval/e5/cases.json";
import type { E5Case } from "../../../eval/e5/score";
import { GROUP_BY_VALUES, SHOW_VALUES } from "./filter";
import { RULE_CHECK_IDS, VIEW_REQUEST_KINDS, type ViewRequest } from "./view-request";
import { VIEW_REQUEST_SCHEMA } from "./view-request-schema";

type Variant = { type: string; description?: string; properties: Record<string, Record<string, unknown>>; required: string[]; additionalProperties: boolean };

const variants = VIEW_REQUEST_SCHEMA.anyOf as unknown as Variant[];

function kindOf(variant: Variant): string {
  return (variant.properties.kind?.enum as string[])[0]!;
}

function modeOf(variant: Variant): string | undefined {
  return (variant.properties.mode?.enum as string[] | undefined)?.[0];
}

// The variant of a request: the same kind, and for insurer-change the same mode.
function variantOf(request: ViewRequest): Variant | undefined {
  return variants.find((variant) => kindOf(variant) === request.kind && (request.kind !== "insurer-change" || modeOf(variant) === request.mode));
}

// A small check of the keywords that the schema uses: type, enum, anyOf, properties, required, additionalProperties.
function matches(schema: Record<string, unknown>, value: unknown): boolean {
  if (Array.isArray(schema.anyOf)) return (schema.anyOf as Record<string, unknown>[]).some((item) => matches(item, value));
  if (Array.isArray(schema.enum) && !(schema.enum as unknown[]).includes(value)) return false;
  switch (schema.type) {
    case "string":
      return typeof value === "string" && value.length >= ((schema.minLength as number | undefined) ?? 0);
    case "integer":
      return typeof value === "number" && Number.isInteger(value);
    case "boolean":
      return typeof value === "boolean";
    case "null":
      return value === null;
    default:
      return false;
  }
}

function accepts(variant: Variant, request: ViewRequest): boolean {
  const fields = request as Record<string, unknown>;
  if (!variant.required.every((key) => key in fields)) return false;
  return Object.entries(fields).every(([key, value]) => variant.properties[key] !== undefined && matches(variant.properties[key]!, value));
}

describe("VIEW_REQUEST_SCHEMA", () => {
  it("is an object with one variant for each kind, and two for insurer-change", () => {
    expect(VIEW_REQUEST_SCHEMA.type).toBe("object");
    expect(variants.map(kindOf)).toEqual([...VIEW_REQUEST_KINDS.slice(0, 5), "insurer-change", ...VIEW_REQUEST_KINDS.slice(5)]);
    expect(variants.filter((variant) => kindOf(variant) === "insurer-change").map(modeOf)).toEqual(["run-off", "add"]);
  });

  it("allows no extra field in any variant, and requires kind", () => {
    for (const variant of variants) {
      expect(variant.type).toBe("object");
      expect(variant.additionalProperties).toBe(false);
      expect(variant.required).toContain("kind");
      expect(typeof variant.description).toBe("string");
    }
  });

  it("has the fields of parseViewRequest for each kind", () => {
    const keys = (kind: string, mode?: string) =>
      Object.keys(variants.find((variant) => kindOf(variant) === kind && modeOf(variant) === mode)!.properties).sort();
    expect(keys("search")).toEqual(["kind", "text"]);
    expect(keys("filter")).toEqual(["groupBy", "insurer", "kind", "recordType", "show", "status", "text"]);
    expect(keys("open-rule")).toEqual(["kind", "ruleId"]);
    expect(keys("compare-insurers")).toEqual(["kind", "left", "right"]);
    expect(keys("compare-schemes")).toEqual(["kind", "otherSchemeId"]);
    expect(keys("insurer-change", "run-off")).toEqual(["from", "kind", "mode"]);
    expect(keys("insurer-change", "add")).toEqual(["from", "kind", "mode", "to"]);
    expect(keys("test")).toEqual(["caseRecordId", "includeOff", "includeRuleId", "insurer", "kind", "status"]);
    expect(keys("open-warnings")).toEqual(["checkId", "kind"]);
    expect(keys("not-understood")).toEqual(["kind", "reason"]);
  });

  it("gives open-warnings an optional check id with the ids of the six rule checks", () => {
    const openWarnings = variants.find((variant) => kindOf(variant) === "open-warnings")!;
    expect(openWarnings.required).toEqual(["kind"]);
    expect(openWarnings.properties.checkId).toEqual({ type: "string", enum: [...RULE_CHECK_IDS] });
  });

  it("leaves the optional fields of filter and test out of required, because a filter null clears a control", () => {
    const required = (kind: string) => variants.find((variant) => kindOf(variant) === kind)!.required.sort();
    expect(required("filter")).toEqual(["kind"]);
    expect(required("test")).toEqual(["caseRecordId", "kind"]);
    expect(required("search")).toEqual(["kind", "text"]);
    expect(required("not-understood")).toEqual(["kind", "reason"]);
  });

  it("gives show and groupBy the values of the rules view", () => {
    const filter = variants.find((variant) => kindOf(variant) === "filter")!;
    expect(filter.properties.show?.enum).toEqual([...SHOW_VALUES]);
    expect(filter.properties.groupBy?.enum).toEqual([...GROUP_BY_VALUES]);
  });

  it("accepts each expected and accepted answer of the E5 cases", () => {
    const cases = casesJson as E5Case[];
    for (const c of cases) {
      for (const answer of [c.expected, ...(c.accept ?? [])]) {
        const variant = variantOf(answer);
        expect(variant, c.id).toBeDefined();
        expect(accepts(variant!, answer), c.id).toBe(true);
      }
    }
  });
});
