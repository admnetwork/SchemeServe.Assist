import { describe, expect, it } from "vitest";
import { checkBundle } from "./check";
import { buildManifest, MANIFEST_FILE, type BuildManifestInput } from "./manifest";
import { slotProblems } from "./slots";
import type { BundleRecord, SourceIdSlot } from "./types";

// The shared slot check of buildManifest and checkBundle. Plan: docs/specs/doing/slice-7-scheme-export-import-plan.md,
// "Id switching, for every task", and the spec, "The bundle".
// - A slot with no `match` names the whole value at `path`. When the body holds a value there, it must equal the
//   source id. A slot of an id that Core sets on create names a field that the body no longer holds.
// - Two text slots on one path whose ranges overlap are refused.
// Synthetic records. No value comes from inputs/.

function rule(sourceIds: SourceIdSlot[], body: unknown): BundleRecord {
  return { unit: { kind: "rule", sourceId: 42 }, sourceIds, body };
}

function input(records: BundleRecord[]): BuildManifestInput {
  return {
    bundleId: "b-slots-1",
    source: { environment: "dev", schemeId: 501, schemeName: "Synth Home", questionSetVersion: "saved", readAt: "2026-11-27T10:00:00Z" },
    scheme: { primaryCategory: { sourceId: 4, name: "" }, insurers: [] },
    cut: { kinds: ["rules"], riskGroups: [], insurers: [] },
    batches: [{ file: "rules-1.json", dependsOn: [], records }],
    references: [],
    unmoved: [],
  };
}

describe("a slot with no match", () => {
  it("fits when the body holds the source id at the path", () => {
    expect(slotProblems("rules-1.json", [rule([{ path: "insurerId", idKind: "insurer", sourceId: 7 }], { insurerId: 7 })])).toEqual([]);
  });

  it("fits when the body no longer holds the field, as for an id that Core sets on create", () => {
    expect(slotProblems("rules-1.json", [rule([{ path: "ruleId", idKind: "rule", sourceId: 42 }], { insurerId: 7 })])).toEqual([]);
  });

  it("does not fit when the body holds another value at the path", () => {
    expect(slotProblems("rules-1.json", [rule([{ path: "insurerId", idKind: "insurer", sourceId: 7 }], { insurerId: 8 })])).toEqual([
      { kind: "slot-mismatch", file: "rules-1.json", unit: { kind: "rule", sourceId: 42 }, path: "insurerId" },
    ]);
  });

  it("does not fit when the body holds the same digits as text, because a number and text are different ids", () => {
    expect(slotProblems("rules-1.json", [rule([{ path: "insurerId", idKind: "insurer", sourceId: 7 }], { insurerId: "7" })])).toHaveLength(1);
  });

  it("does not fit when the body holds null at the path", () => {
    expect(slotProblems("rules-1.json", [rule([{ path: "insurerId", idKind: "insurer", sourceId: 7 }], { insurerId: null })])).toHaveLength(1);
  });
});

describe("two text slots on one path", () => {
  const text = "DATALOOKUP_ID_13,3";

  it("fit when their ranges do not overlap", () => {
    const slots: SourceIdSlot[] = [
      { path: "testValue", idKind: "lookup", sourceId: 13, match: "DATALOOKUP_ID_13", at: 0 },
      { path: "testValue", idKind: "lookup", sourceId: 3, match: "3", at: 17 },
    ];
    expect(slotProblems("rules-1.json", [rule(slots, { testValue: text })])).toEqual([]);
  });

  it("are refused when their ranges overlap", () => {
    const slots: SourceIdSlot[] = [
      { path: "testValue", idKind: "lookup", sourceId: 13, match: "DATALOOKUP_ID_13", at: 0 },
      { path: "testValue", idKind: "lookup", sourceId: 13, match: "13", at: 14 },
    ];
    expect(slotProblems("rules-1.json", [rule(slots, { testValue: text })])).toEqual([
      { kind: "slot-overlap", file: "rules-1.json", unit: { kind: "rule", sourceId: 42 }, path: "testValue" },
    ]);
  });

  it("on different paths never overlap", () => {
    const slots: SourceIdSlot[] = [
      { path: "a", idKind: "lookup", sourceId: 13, match: "13", at: 0 },
      { path: "b", idKind: "lookup", sourceId: 13, match: "13", at: 0 },
    ];
    expect(slotProblems("rules-1.json", [rule(slots, { a: "13", b: "13" })])).toEqual([]);
  });
});

describe("buildManifest and checkBundle", () => {
  it("buildManifest refuses a whole-value slot whose value differs, and an overlap", async () => {
    const result = await buildManifest(
      input([
        rule(
          [
            { path: "insurerId", idKind: "insurer", sourceId: 7 },
            { path: "testValue", idKind: "lookup", sourceId: 13, match: "DATALOOKUP_ID_13", at: 0 },
            { path: "testValue", idKind: "lookup", sourceId: 1, match: "1", at: 14 },
          ],
          { insurerId: 9, testValue: "DATALOOKUP_ID_13" },
        ),
      ]),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.problems.map((problem) => problem.kind).sort()).toEqual(["slot-mismatch", "slot-overlap"]);
  });

  it("checkBundle refuses a batch whose whole-value slot differs from the body", async () => {
    const built = await buildManifest(input([rule([{ path: "insurerId", idKind: "insurer", sourceId: 7 }], { insurerId: 7 })]));
    if (!built.ok) throw new Error("expected a bundle");
    const batch = JSON.parse(new TextDecoder().decode(built.files.get("rules-1.json"))) as { records: BundleRecord[] };
    (batch.records[0].body as Record<string, unknown>).insurerId = 8;
    const bytes = new TextEncoder().encode(JSON.stringify(batch));
    // Keep the hash whole, so that only the slot check can find the change.
    const manifest = built.manifest;
    const { sha256Hex } = await import("./hash");
    manifest.batches[0].sha256 = await sha256Hex(bytes);
    manifest.batches[0].bytes = bytes.byteLength;
    const files = new Map([
      [MANIFEST_FILE, new TextEncoder().encode(JSON.stringify(manifest))],
      ["rules-1.json", bytes],
    ]);
    expect((await checkBundle(files)).problems).toEqual([
      { kind: "slot-mismatch", file: "rules-1.json", unit: { kind: "rule", sourceId: 42 }, path: "insurerId" },
    ]);
  });
});
