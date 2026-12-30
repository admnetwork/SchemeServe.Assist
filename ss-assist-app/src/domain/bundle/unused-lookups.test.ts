import { describe, expect, it } from "vitest";
import { MANIFEST, plan, RECORDS, TARGET } from "../../../test/import-plan";
import { buildImportPlan, NO_EDITS } from "./import-plan";
import { buildMappings, mappingKey, reviewMappings } from "./mapping";
import type { BundleRecord, Manifest } from "./types";
import { clearUnusedLookups, unreadLookupIds } from "./unused-lookups";

// A lookup that a rule of the question set names and does not use, and that the export could not read. Synthetic data.

const UNREAD = new Set(["874"]);
const TOKEN = "DATALOOKUP_ID_874";

function page(rule: Record<string, unknown>): BundleRecord {
  return {
    unit: { kind: "page", sourceId: "p-9" },
    sourceIds: [{ path: "questionTriggers.0.rules.0.testParameter", idKind: "lookup", sourceId: 874, match: TOKEN, at: 0 }],
    body: { name: "Extra", questionTriggers: [{ rules: [{ testQuestionName: "Moored", testValue: "Yes", testParameter: TOKEN, testType: "EQUAL", testValueType: "String", ...rule }] }] },
  };
}

const manifestWith = (more: object): Manifest => ({
  ...MANIFEST,
  references: [...MANIFEST.references, { kind: "lookup", sourceId: 874, name: "", held: false, reason: "x", code: "lookup:forbidden", ...more }],
});

describe("clearUnusedLookups", () => {
  it("sends the lookup of a rule that tests for text empty, removes its slot, and keeps the source record", () => {
    const record = page({});
    const out = clearUnusedLookups(record, UNREAD);
    expect(out.sourceIds).toEqual([]);
    expect(out.unusedLookups).toEqual([{ path: "questionTriggers.0.rules.0.testParameter", sourceId: 874 }]);
    expect(out.body).toMatchObject({ questionTriggers: [{ rules: [{ testParameter: null, testValue: "Yes", testType: "EQUAL" }] }] });
    expect(JSON.stringify(record.body)).toContain(TOKEN);
  });

  it("keeps the slot when the rule uses the lookup, has no text test value, or names it in the test value", () => {
    for (const rule of [{ testValueType: "Lookup" }, { testValueType: undefined }, { testValue: null }, { testValue: TOKEN }, { testParameter: `${TOKEN}[COL_2]` }]) {
      const record = page(rule);
      expect(clearUnusedLookups(record, UNREAD)).toBe(record);
    }
  });

  it("keeps the slot of a lookup that the export could read or that the bundle holds", () => {
    expect(unreadLookupIds(manifestWith({})).has("874")).toBe(true);
    expect(unreadLookupIds(manifestWith({ code: "lookup:not-found" })).has("874")).toBe(true);
    expect(unreadLookupIds(manifestWith({ code: undefined, reason: undefined })).has("874")).toBe(false);
    expect(unreadLookupIds(manifestWith({ held: true })).has("874")).toBe(false);
  });
});

describe("the import with an unused lookup", () => {
  const manifest = manifestWith({});
  const planFor = (extra: BundleRecord) => {
    const records = [...RECORDS, extra];
    const withUnit = { ...manifest, units: [...manifest.units, { kind: "page" as const, sourceId: "p-9", batch: manifest.units.find(({ kind }) => kind === "page")?.batch ?? "" }] };
    const mappings = buildMappings(withUnit, records, TARGET);
    return { mappings, built: buildImportPlan({ manifest: withUnit, records, review: reviewMappings(mappings, new Map(), TARGET), environment: "dev", targetInsurers: TARGET.insurers, settingsReadable: true, edits: NO_EDITS }) };
  };

  it("needs no mapping, does not leave the page out, and says so in the question set step", () => {
    const { mappings, built } = planFor(clearUnusedLookups(page({}), UNREAD));
    expect(mappings.some(({ key }) => key === mappingKey("lookup", 874))).toBe(false);
    expect(built.leftOut.some(({ key }) => key.includes("p-9"))).toBe(false);
    expect(JSON.stringify(built.steps.flatMap(({ notes }) => notes ?? []))).toMatch(/lookup of 1 display or validation rule empty.*lookup 874/);
  });

  it("still leaves out a page that uses the lookup", () => {
    const { mappings, built } = planFor(page({ testValueType: "Lookup" }));
    expect(mappings.find(({ key }) => key === mappingKey("lookup", 874))?.state).toBe("broken");
    expect(built.leftOut.some(({ key }) => key.includes("p-9"))).toBe(true);
  });

  it("does not change a bundle with no such rule", () => {
    expect(plan().steps.flatMap(({ notes }) => notes ?? []).join(" ")).not.toMatch(/display or validation rule/);
  });
});
