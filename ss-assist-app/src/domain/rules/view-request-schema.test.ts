import { describe, expect, it } from "vitest";
import { GROUP_BY_VALUES, SHOW_VALUES } from "./filter";
import { RULE_CHECK_IDS, VIEW_REQUEST_KINDS, type ViewRequest } from "./view-request";
import { VIEW_REQUEST_SCHEMA } from "./view-request-schema";
import { accepts, kindOf, modeOf, variantOf, variants, type Variant } from "../../../test/view-request-schema-check";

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
    expect(keys("test")).toEqual(["caseId", "includeOff", "includeRuleId", "insurer", "kind", "status"]);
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
    expect(required("test")).toEqual(["caseId", "kind"]);
    expect(required("search")).toEqual(["kind", "text"]);
    expect(required("not-understood")).toEqual(["kind", "reason"]);
  });

  it("gives show and groupBy the values of the rules view", () => {
    const filter = variants.find((variant) => kindOf(variant) === "filter")!;
    expect(filter.properties.show?.enum).toEqual([...SHOW_VALUES]);
    expect(filter.properties.groupBy?.enum).toEqual([...GROUP_BY_VALUES]);
  });
});
