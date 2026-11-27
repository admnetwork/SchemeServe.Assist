import { describe, expect, it } from "vitest";
import { sha256Hex } from "./hash";
import { buildManifest, MANIFEST_FILE, type BuildManifestInput } from "./manifest";
import { BUNDLE_FORMAT, type BatchFile, type BundleRecord, type Manifest } from "./types";

// Synthetic records. No value comes from inputs/.
function record(fields: Partial<BundleRecord> & Pick<BundleRecord, "unit">): BundleRecord {
  return { sourceIds: [], body: {}, ...fields };
}

function input(fields: Partial<BuildManifestInput> = {}): BuildManifestInput {
  return {
    bundleId: "b-1",
    source: {
      environment: "live",
      schemeId: 501,
      schemeName: "Synth Home",
      questionSetVersion: "published",
      readAt: "2026-11-27T10:00:00Z",
    },
    cut: { kinds: ["question-set", "rules"], riskGroups: [], insurers: [] },
    batches: [
      {
        file: "question-set-1.json",
        dependsOn: [],
        records: [
          record({ unit: { kind: "question-set", sourceId: 900 }, body: { formName: "SynthForm" } }),
          record({ unit: { kind: "page", sourceId: "p-1" }, body: { name: "Main" } }),
        ],
      },
      {
        file: "rules-1.json",
        dependsOn: ["question-set-1.json"],
        records: [
          record({
            unit: { kind: "rule", sourceId: 42 },
            sourceIds: [{ path: "insurerId", idKind: "insurer", sourceId: 7 }],
            body: { description: "Synth rule" },
          }),
        ],
      },
    ],
    references: [{ kind: "insurer", sourceId: 7, name: "Synth Insurer", held: false }],
    unmoved: [{ kind: "rule", sourceId: 43, reason: "Synth reason" }],
    ...fields,
  };
}

function decode(bytes: Uint8Array): unknown {
  return JSON.parse(new TextDecoder().decode(bytes));
}

async function built(fields: Partial<BuildManifestInput> = {}) {
  const result = await buildManifest(input(fields));
  if (!result.ok) throw new Error("expected a manifest");
  return result;
}

function keysOf(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(keysOf);
  if (value !== null && typeof value === "object") {
    return Object.entries(value).flatMap(([key, inner]) => [key, ...keysOf(inner)]);
  }
  return [];
}

describe("buildManifest", () => {
  it("lists every unit with the one batch that holds it", async () => {
    const { manifest } = await built();
    expect(manifest.units).toEqual([
      { kind: "question-set", sourceId: 900, batch: "question-set-1.json" },
      { kind: "page", sourceId: "p-1", batch: "question-set-1.json" },
      { kind: "rule", sourceId: 42, batch: "rules-1.json" },
    ]);
  });

  it("keeps the format, the bundle id, the source, the cut, the references, and the unmoved list", async () => {
    const { manifest } = await built();
    expect(manifest.format).toEqual(BUNDLE_FORMAT);
    expect(manifest.bundleId).toBe("b-1");
    expect(manifest.source).toEqual(input().source);
    expect(manifest.cut).toEqual(input().cut);
    expect(manifest.references).toEqual(input().references);
    expect(manifest.unmoved).toEqual(input().unmoved);
  });

  it("gives each batch its file, kinds, unit count, byte size, hash, and dependencies", async () => {
    const { manifest, files } = await built();
    const rules = files.get("rules-1.json");
    expect(rules).toBeDefined();
    if (!rules) return;
    expect(manifest.batches[1]).toEqual({
      file: "rules-1.json",
      kinds: ["rules"],
      unitCount: 1,
      bytes: rules.byteLength,
      sha256: await sha256Hex(rules),
      dependsOn: ["question-set-1.json"],
    });
    expect(manifest.batches[0]).toMatchObject({ file: "question-set-1.json", kinds: ["question-set"], unitCount: 2 });
  });

  it("gives the manifest and each batch file as bytes", async () => {
    const { manifest, files } = await built();
    expect([...files.keys()]).toEqual([MANIFEST_FILE, "question-set-1.json", "rules-1.json"]);
    const manifestBytes = files.get(MANIFEST_FILE);
    expect(manifestBytes && decode(manifestBytes)).toEqual(manifest);
  });

  it("keeps each source id in its own field, apart from the record body", async () => {
    const { files } = await built();
    const bytes = files.get("rules-1.json");
    const batch = bytes && (decode(bytes) as BatchFile);
    expect(batch).toEqual({
      format: BUNDLE_FORMAT,
      bundleId: "b-1",
      file: "rules-1.json",
      records: [
        {
          unit: { kind: "rule", sourceId: 42 },
          sourceIds: [{ path: "insurerId", idKind: "insurer", sourceId: 7 }],
          body: { description: "Synth rule" },
        },
      ],
    });
  });

  it("keeps the part of a unit that splits over batches", async () => {
    const { manifest } = await built({
      cut: { kinds: ["lookups"], riskGroups: [], insurers: [] },
      batches: [
        { file: "lookups-1.json", dependsOn: [], records: [record({ unit: { kind: "lookup", sourceId: 3, part: 1 } })] },
        { file: "lookups-2.json", dependsOn: [], records: [record({ unit: { kind: "lookup", sourceId: 3, part: 2 } })] },
      ],
    });
    expect(manifest.units).toEqual([
      { kind: "lookup", sourceId: 3, part: 1, batch: "lookups-1.json" },
      { kind: "lookup", sourceId: 3, part: 2, batch: "lookups-2.json" },
    ]);
  });

  it("refuses a unit in two batches", async () => {
    const result = await buildManifest(
      input({
        batches: [
          { file: "a.json", dependsOn: [], records: [record({ unit: { kind: "rule", sourceId: 42 } })] },
          { file: "b.json", dependsOn: [], records: [record({ unit: { kind: "rule", sourceId: 42 } })] },
        ],
      }),
    );
    expect(result).toEqual({
      ok: false,
      problems: [{ kind: "unit-in-two-batches", unit: { kind: "rule", sourceId: 42 }, batches: ["a.json", "b.json"] }],
    });
  });

  it("refuses a unit twice in one batch", async () => {
    const unit = { kind: "rule", sourceId: 42 } as const;
    const result = await buildManifest(
      input({ batches: [{ file: "a.json", dependsOn: [], records: [record({ unit }), record({ unit })] }] }),
    );
    expect(result).toEqual({ ok: false, problems: [{ kind: "unit-in-two-batches", unit, batches: ["a.json", "a.json"] }] });
  });

  it("tells a numeric source id from the same digits as text", async () => {
    const result = await buildManifest(
      input({
        batches: [
          {
            file: "a.json",
            dependsOn: [],
            records: [record({ unit: { kind: "page", sourceId: 5 } }), record({ unit: { kind: "page", sourceId: "5" } })],
          },
        ],
      }),
    );
    expect(result.ok).toBe(true);
  });

  it("refuses two batches with one file name, the manifest file name, and an unknown dependency", async () => {
    const result = await buildManifest(
      input({
        batches: [
          { file: "a.json", dependsOn: ["c.json"], records: [record({ unit: { kind: "rule", sourceId: 1 } })] },
          { file: "a.json", dependsOn: [], records: [record({ unit: { kind: "rule", sourceId: 2 } })] },
          { file: MANIFEST_FILE, dependsOn: [], records: [record({ unit: { kind: "rule", sourceId: 3 } })] },
        ],
      }),
    );
    expect(result).toEqual({
      ok: false,
      problems: [
        { kind: "duplicate-file", file: "a.json" },
        { kind: "duplicate-file", file: MANIFEST_FILE },
        { kind: "unknown-dependency", file: "a.json", dependsOn: "c.json" },
      ],
    });
  });

  it("has no field for a user name, an account, or a token", async () => {
    const { manifest } = await built();
    const forbidden = /user|account|token|email|password|login/i;
    expect(keysOf(manifest).filter((key) => forbidden.test(key))).toEqual([]);
  });

  it("gives a manifest whose type has only the spec's fields", async () => {
    const { manifest } = await built();
    const fields: (keyof Manifest)[] = ["format", "bundleId", "source", "cut", "units", "batches", "references", "unmoved"];
    expect(Object.keys(manifest).sort()).toEqual([...fields].sort());
    expect(Object.keys(manifest.source).sort()).toEqual(["environment", "questionSetVersion", "readAt", "schemeId", "schemeName"]);
  });
});
