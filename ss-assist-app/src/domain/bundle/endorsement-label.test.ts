import { describe, expect, it } from "vitest";
import { keyOf, MANIFEST, RECORDS, TARGET, variantPlan } from "../../../test/import-plan";
import { endorsementLabel } from "./endorsement-label";
import { buildMappings } from "./mapping";
import type { BundleRecord } from "./types";

// Slice 10 Task 2: the endorsement title next to its identifier (James's feedback, 2026-12-03). The label is
// "<identifier>: <title>". The title comes from the record, never from model text. Synthetic data only.

const TITLE = "Synth flood cover";

function withTitles(records: BundleRecord[], titles: Record<number, unknown>): BundleRecord[] {
  return records.map((record) =>
    record.unit.kind === "endorsement" && Object.hasOwn(titles, record.unit.sourceId as number)
      ? { ...record, body: { ...(record.body as Record<string, unknown>), title: titles[record.unit.sourceId as number] } }
      : record,
  );
}

describe("endorsementLabel", () => {
  it("gives the identifier and the title", () => {
    expect(endorsementLabel("LEI001A", "Flood exclusion")).toBe("LEI001A: Flood exclusion");
  });

  it("gives the identifier only when the endorsement has no title", () => {
    expect(endorsementLabel("LEI001A", undefined)).toBe("LEI001A");
    expect(endorsementLabel("LEI001A", "")).toBe("LEI001A");
    expect(endorsementLabel("LEI001A", "   ")).toBe("LEI001A");
    expect(endorsementLabel("LEI001A", null)).toBe("LEI001A");
    expect(endorsementLabel("LEI001A", 42)).toBe("LEI001A");
  });

  it("removes the spaces around the title", () => {
    expect(endorsementLabel("LEI001A", "  Flood exclusion ")).toBe("LEI001A: Flood exclusion");
  });
});

describe("buildMappings: the endorsement title", () => {
  it("keeps the title of a held endorsement from its record", () => {
    const mappings = buildMappings(MANIFEST, withTitles(RECORDS, { 21: TITLE, 22: undefined }), TARGET);
    const end1 = mappings.find(({ idKind, sourceId }) => idKind === "endorsement" && sourceId === 21);
    const end2 = mappings.find(({ idKind, sourceId }) => idKind === "endorsement" && sourceId === 22);
    expect(end1?.title).toBe(TITLE);
    expect(end2?.title).toBeUndefined();
  });

  it("gives no title for an endorsement that the bundle names by identifier only", () => {
    const end8 = buildMappings(MANIFEST, withTitles(RECORDS, { 21: TITLE }), TARGET).find(({ idKind, name }) => idKind === "endorsement" && name === "END8");
    expect(end8?.title).toBeUndefined();
  });
});

describe("buildImportPlan: the endorsement title", () => {
  it("names each endorsement of the endorsement step with its identifier and title", () => {
    const built = variantPlan({ records: (records) => withTitles(records, { 21: TITLE }) }, (key) => [[key("insurer", 9), { kind: "create" }]]);
    const step = built.steps.find(({ kind }) => kind === "endorsements");
    expect(step?.after).toEqual({ endorsements: [`END1: ${TITLE}`, "END2: Synth theft cover"] });
  });

  it("names a left-out endorsement with its identifier and title", () => {
    const built = variantPlan(
      { records: (records) => withTitles(records, { 22: "Synth theft cover" }) },
      () => [],
      () => ({ removedInsurers: [keyOf("insurer", 9)] }),
    );
    expect(built.leftOut.map(({ label }) => label)).toContain("Endorsement END2: Synth theft cover");
  });
});
