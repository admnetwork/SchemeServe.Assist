import { describe, expect, it } from "vitest";
import { endorsementCreateFields, endorsementCreateOpen, ENDORSEMENT_CREATE_TEXT } from "./endorsement-create-check";
import { planUnitKey } from "./import-plan";
import { mappingKey, type MappingReview, type ReviewedMapping } from "./mapping";
import type { BundleRecord } from "./types";

// Nic, 2026-12-04: an import stopped at the endorsement step, because SchemeServe refused a create with an empty body.
// Core requires title, body, and identifier (EndorsementsApi/Models/EndorsementLibs.cs:45-57). The plan now blocks such
// an endorsement before Confirm. Synthetic data only.

function record(sourceId: number, body: Record<string, unknown>): BundleRecord {
  return { unit: { kind: "endorsement", sourceId }, sourceIds: [], body: { insurerId: 7, type: "Conditions", ...body } };
}

function row(sourceId: number, state: ReviewedMapping["state"]): ReviewedMapping {
  return { key: mappingKey("endorsement", sourceId), idKind: "endorsement", sourceId, name: `SY${sourceId}`, state, byName: "create", candidates: [], held: true, problems: [], uses: [] } as ReviewedMapping;
}

function review(...mappings: ReviewedMapping[]): MappingReview {
  return { mappings, counts: { matched: 0, choice: 0, create: mappings.length, unresolved: 0, broken: 0 } } as MappingReview;
}

describe("endorsementCreateFields", () => {
  it("names each required field that is empty, null, or only spaces", () => {
    expect(endorsementCreateFields({ title: "T", body: "B", identifier: "SY1" })).toEqual([]);
    expect(endorsementCreateFields({ title: "T", body: "", identifier: "SY1" })).toEqual(["body"]);
    expect(endorsementCreateFields({ title: "  ", body: null, identifier: "SY1" })).toEqual(["title", "body"]);
    expect(endorsementCreateFields({ title: "T", body: "B" })).toEqual(["identifier"]);
  });

  it("uses the white space rule of .NET: U+0085 is blank, and U+FEFF is not", () => {
    expect(endorsementCreateFields({ title: "T", body: "\u0085", identifier: "SY1" })).toEqual(["body"]);
    expect(endorsementCreateFields({ title: "\u2028 ", body: "B", identifier: "SY1" })).toEqual(["title"]);
    expect(endorsementCreateFields({ title: "T", body: "\uFEFF", identifier: "SY1" })).toEqual([]);
  });

  it("names a title over 4000 characters and an identifier over 25", () => {
    expect(endorsementCreateFields({ title: "x".repeat(4001), body: "B", identifier: "y".repeat(26) })).toEqual(["title", "identifier"]);
    expect(endorsementCreateFields({ title: "x".repeat(4000), body: "B", identifier: "y".repeat(25) })).toEqual([]);
  });
});

describe("endorsementCreateOpen", () => {
  it("opens the unit of a held endorsement to create with an empty body, with a reason", () => {
    const records = [record(1, { title: "Synth one", body: "", identifier: "SY1" }), record(2, { title: "Synth two", body: "Text", identifier: "SY2" })];
    const open = endorsementCreateOpen(records, review(row(1, "create"), row(2, "create")), planUnitKey);
    expect([...open.keys()]).toEqual([planUnitKey({ kind: "endorsement", sourceId: 1 })]);
    const need = open.get(planUnitKey({ kind: "endorsement", sourceId: 1 }));
    expect(need).toMatchObject({ idKind: "endorsement", sourceId: 1, name: "SY1", open: true });
    expect(need?.reason).toBe(ENDORSEMENT_CREATE_TEXT.empty("SY1", ["body"]));
    expect(need?.reason).toContain("leave it out");
  });

  it("does not open an endorsement that the import does not create", () => {
    const records = [record(1, { title: "Synth one", body: "", identifier: "SY1" })];
    expect(endorsementCreateOpen(records, review(row(1, "matched")), planUnitKey).size).toBe(0);
    expect(endorsementCreateOpen(records, review(), planUnitKey).size).toBe(0);
  });
});
