import { describe, expect, it } from "vitest";
import { BUILT_ORIGIN, builtBundle } from "../../../test/built-bundle";
import { checkBundle } from "./check";
import { sha256Hex } from "./hash";
import { buildManifest, MANIFEST_FILE } from "./manifest";
import { SCHEME_LEFT_OUT_TEXT } from "./scheme-record";
import { BUNDLE_FORMAT, KIND_OF_UNIT, type BatchFile, type BundleRecord, type Manifest, type ManifestRating } from "./types";

// Synthetic bundle. No value comes from inputs/.
const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
const decode = (bytes: Uint8Array | undefined): unknown => JSON.parse(new TextDecoder().decode(bytes));

async function wholeBundle(): Promise<Map<string, Uint8Array>> {
  const result = await buildManifest({
    bundleId: "b-1",
    source: { environment: "live", schemeId: 501, schemeName: "Synth Home", questionSetVersion: "saved", readAt: "2026-11-27T10:00:00Z" },
    scheme: {
      primaryCategory: { sourceId: 4, name: "Synth Category" },
      insurers: [
        { sourceId: 7, name: "Synth Insurer", prefix: "SYN", policyRefPrefix: "SYNP", fullname: "Synth Insurer Limited", regulator: null, tradeDeclaration: null },
      ],
    },
    cut: { kinds: ["question-set", "rules"], riskGroups: [{ sourceId: 11, name: "Buildings" }], insurers: [] },
    batches: [
      {
        file: "question-set-1.json",
        dependsOn: [],
        records: [
          { unit: { kind: "question-set", sourceId: 900 }, sourceIds: [], body: {} },
          { unit: { kind: "page", sourceId: "p-1" }, sourceIds: [{ path: "riskGroupId", idKind: "risk-group", sourceId: 11 }], body: {} },
        ],
      },
      {
        file: "rules-1.json",
        dependsOn: ["question-set-1.json"],
        records: [
          {
            unit: { kind: "rule", sourceId: 42 },
            sourceIds: [
              { path: "conditions.0.actionTypeId", idKind: "action-type", sourceId: 8, name: "SetReferral" },
              { path: "conditions.0.testValue", idKind: "lookup", sourceId: 3, match: "3", at: 3 },
            ],
            body: { conditions: [{ actionTypeId: 8, testValue: "13,3" }] },
          },
        ],
      },
    ],
    references: [
      { kind: "lookup", sourceId: 3, name: "Synth Postcodes", held: false },
      { kind: "risk-group", sourceId: 11, name: "Buildings", held: true },
      { kind: "action-type", sourceId: 8, name: "SetReferral", held: false },
    ],
    unmoved: [],
  });
  if (!result.ok) throw new Error("expected a manifest");
  return new Map(result.files);
}

function manifestOf(files: Map<string, Uint8Array>): Manifest {
  return decode(files.get(MANIFEST_FILE)) as Manifest;
}

function withManifest(files: Map<string, Uint8Array>, change: (manifest: Manifest) => unknown): Map<string, Uint8Array> {
  return new Map(files).set(MANIFEST_FILE, encode(change(manifestOf(files))));
}

// Replace a batch file and give the manifest its new size and hash, so that only the content differs.
async function withBatch(files: Map<string, Uint8Array>, batch: BatchFile): Promise<Map<string, Uint8Array>> {
  const bytes = encode(batch);
  const sha256 = await sha256Hex(bytes);
  const next = new Map(files).set(batch.file, bytes);
  return withManifest(next, (manifest) => ({
    ...manifest,
    batches: manifest.batches.map((entry) =>
      entry.file === batch.file
        ? { ...entry, bytes: bytes.byteLength, sha256, unitCount: batch.records.length, kinds: [...new Set(batch.records.map(({ unit }) => KIND_OF_UNIT[unit.kind]))] }
        : entry,
    ),
  }));
}

function batchOf(files: Map<string, Uint8Array>, file: string): BatchFile {
  return decode(files.get(file)) as BatchFile;
}

describe("checkBundle", () => {
  it("returns no problem and the manifest for a whole bundle", async () => {
    const files = await wholeBundle();
    const result = await checkBundle(files);
    expect(result.problems).toEqual([]);
    expect(result.manifest).toEqual(manifestOf(files));
  });

  it("ignores a file that the manifest does not list, such as the summary", async () => {
    const files = (await wholeBundle()).set("summary.md", new TextEncoder().encode("# Synth"));
    expect((await checkBundle(files)).problems).toEqual([]);
  });

  it("accepts a reference-only lookup, which has no unit and no batch", async () => {
    const files = withManifest(await wholeBundle(), (manifest) => ({
      ...manifest,
      references: [...manifest.references, { kind: "lookup", sourceId: 3399, name: "Big list", held: false, lookup: { columns: [{ position: 0, name: "Code" }], rowCount: 400000 } }],
    }));
    expect((await checkBundle(files)).problems).toEqual([]);
  });

  it("refuses a bundle with no manifest", async () => {
    const files = await wholeBundle();
    files.delete(MANIFEST_FILE);
    expect(await checkBundle(files)).toEqual({ problems: [{ kind: "missing-file", file: MANIFEST_FILE }], manifest: undefined });
  });

  it("refuses a manifest that is not JSON", async () => {
    const files = (await wholeBundle()).set(MANIFEST_FILE, new TextEncoder().encode("{"));
    expect(await checkBundle(files)).toEqual({ problems: [{ kind: "malformed-manifest" }], manifest: undefined });
  });

  it.each([
    ["an unknown version", { ...BUNDLE_FORMAT, version: BUNDLE_FORMAT.version + 1 }],
    ["an unknown format name", { ...BUNDLE_FORMAT, name: "other-bundle" }],
    ["no format", undefined],
  ])("refuses %s", async (_label, format) => {
    const files = withManifest(await wholeBundle(), (manifest) => ({ ...manifest, format }));
    expect(await checkBundle(files)).toEqual({ problems: [{ kind: "unknown-format" }], manifest: undefined });
  });

  it.each([
    ["no units list", (manifest: Manifest) => ({ ...manifest, units: undefined })],
    ["a unit of an unknown kind", (manifest: Manifest) => ({ ...manifest, units: [{ kind: "claim", sourceId: 1, batch: "rules-1.json" }] })],
    ["a batch with no hash", (manifest: Manifest) => ({ ...manifest, batches: manifest.batches.map(({ sha256: _, ...rest }) => rest) })],
    ["a source with an unknown environment", (manifest: Manifest) => ({ ...manifest, source: { ...manifest.source, environment: "prod" } })],
    ["a reference with no held mark", (manifest: Manifest) => ({ ...manifest, references: [{ kind: "lookup", sourceId: 3, name: "X" }] })],
    [
      "a reference-only lookup with no row count",
      (manifest: Manifest) => ({ ...manifest, references: [{ kind: "lookup", sourceId: 3, name: "X", held: false, lookup: { columns: [] } }] }),
    ],
    [
      "lookup columns on a reference that is not a lookup",
      (manifest: Manifest) => ({ ...manifest, references: [{ kind: "insurer", sourceId: 3, name: "X", held: false, lookup: { columns: [], rowCount: 0 } }] }),
    ],
    ["no scheme", (manifest: Manifest) => ({ ...manifest, scheme: undefined })],
    [
      "a scheme with no primary category name",
      (manifest: Manifest) => ({ ...manifest, scheme: { ...manifest.scheme, primaryCategory: { sourceId: 4 } } }),
    ],
    [
      "an insurer with no prefix",
      (manifest: Manifest) => ({
        ...manifest,
        scheme: { ...manifest.scheme, insurers: manifest.scheme.insurers.map(({ prefix: _, ...rest }) => rest) },
      }),
    ],
    [
      "a reference with an unknown reason code",
      (manifest: Manifest) => ({ ...manifest, references: [{ kind: "lookup", sourceId: 3, name: "Synth", held: false, reason: "Text.", code: "lookup:made-up" }] }),
    ],
    [
      "an unmoved item with a reason code that is not text",
      (manifest: Manifest) => ({ ...manifest, unmoved: [{ kind: "lookup", sourceId: 3, reason: "Text.", code: 7 }] }),
    ],
  ])("refuses a manifest with %s", async (_label, change) => {
    const files = withManifest(await wholeBundle(), change);
    expect(await checkBundle(files)).toEqual({ problems: [{ kind: "malformed-manifest" }], manifest: undefined });
  });

  it("refuses a missing batch file", async () => {
    const files = await wholeBundle();
    files.delete("rules-1.json");
    expect((await checkBundle(files)).problems).toEqual([{ kind: "missing-file", file: "rules-1.json" }]);
  });

  it("refuses a changed batch file", async () => {
    const files = await wholeBundle();
    const bytes = files.get("rules-1.json");
    if (!bytes) throw new Error("expected the file");
    const changed = bytes.slice();
    changed[changed.length - 2] = changed[changed.length - 2] === 0x20 ? 0x09 : 0x20;
    files.set("rules-1.json", changed);
    expect((await checkBundle(files)).problems).toEqual([{ kind: "changed-hash", file: "rules-1.json" }]);
  });

  it("refuses a batch file whose size is not the size in the manifest", async () => {
    const files = await wholeBundle();
    const manifest = manifestOf(files);
    const entry = manifest.batches.find((batch) => batch.file === "rules-1.json");
    if (!entry) throw new Error("expected the batch");
    entry.bytes += 1;
    files.set(MANIFEST_FILE, encode(manifest));
    expect((await checkBundle(files)).problems).toEqual([{ kind: "size-mismatch", file: "rules-1.json" }]);
  });

  it("refuses a batch file that is not a batch", async () => {
    const files = await wholeBundle();
    const batch = batchOf(files, "rules-1.json");
    const next = await withBatch(files, { ...batch, records: [{ unit: { kind: "rule" } }] } as unknown as BatchFile);
    expect((await checkBundle(next)).problems).toEqual([{ kind: "malformed-batch", file: "rules-1.json" }]);
  });

  it("refuses a batch file from another bundle", async () => {
    const files = await wholeBundle();
    const next = await withBatch(files, { ...batchOf(files, "rules-1.json"), bundleId: "b-2" });
    expect((await checkBundle(next)).problems).toEqual([{ kind: "other-bundle", file: "rules-1.json" }]);
  });

  it("refuses a unit whose batch the manifest does not list", async () => {
    const files = withManifest(await wholeBundle(), (manifest) => ({
      ...manifest,
      units: manifest.units.map((unit) => (unit.kind === "rule" ? { ...unit, batch: "rules-9.json" } : unit)),
    }));
    expect((await checkBundle(files)).problems).toEqual([
      { kind: "unit-without-batch", unit: { kind: "rule", sourceId: 42 } },
      { kind: "unlisted-unit", file: "rules-1.json", unit: { kind: "rule", sourceId: 42 } },
    ]);
  });

  it("refuses a unit that its batch file does not hold", async () => {
    const files = await wholeBundle();
    const next = await withBatch(files, { ...batchOf(files, "rules-1.json"), records: [] });
    expect((await checkBundle(next)).problems).toEqual([{ kind: "unit-without-batch", unit: { kind: "rule", sourceId: 42 } }]);
  });

  it("refuses a unit that the manifest lists in two batches", async () => {
    const files = withManifest(await wholeBundle(), (manifest) => ({
      ...manifest,
      units: [...manifest.units, { kind: "rule", sourceId: 42, batch: "question-set-1.json" }],
    }));
    expect((await checkBundle(files)).problems).toEqual([
      { kind: "unit-in-two-batches", unit: { kind: "rule", sourceId: 42 }, batches: ["rules-1.json", "question-set-1.json"] },
    ]);
  });

  it("refuses a unit that two batch files hold", async () => {
    const files = await wholeBundle();
    const set = batchOf(files, "question-set-1.json");
    const rule = batchOf(files, "rules-1.json").records[0];
    const next = await withBatch(files, { ...set, records: [...set.records, rule] });
    expect((await checkBundle(next)).problems).toEqual([
      { kind: "unit-in-two-batches", unit: { kind: "rule", sourceId: 42 }, batches: ["question-set-1.json", "rules-1.json"] },
    ]);
  });

  it("refuses a unit that a batch file holds and the manifest does not list", async () => {
    const files = withManifest(await wholeBundle(), (manifest) => ({
      ...manifest,
      units: manifest.units.filter((unit) => unit.kind !== "rule"),
    }));
    expect((await checkBundle(files)).problems).toEqual([
      { kind: "unlisted-unit", file: "rules-1.json", unit: { kind: "rule", sourceId: 42 } },
    ]);
  });

  it("refuses a dependency on a batch that the manifest does not list", async () => {
    const files = withManifest(await wholeBundle(), (manifest) => ({
      ...manifest,
      batches: manifest.batches.map((batch) => (batch.file === "rules-1.json" ? { ...batch, dependsOn: ["lookups-1.json"] } : batch)),
    }));
    expect((await checkBundle(files)).problems).toEqual([
      { kind: "unknown-dependency", file: "rules-1.json", dependsOn: "lookups-1.json" },
    ]);
  });

  it.each([
    ["itself", ["rules-1.json"]],
    ["a later batch", ["rules-1.json"]],
  ])("refuses a batch that depends on %s", async (label, dependsOn) => {
    const files = withManifest(await wholeBundle(), (manifest) => ({
      ...manifest,
      batches: manifest.batches.map((batch) =>
        label === "itself"
          ? batch.file === "rules-1.json"
            ? { ...batch, dependsOn }
            : batch
          : batch.file === "question-set-1.json"
            ? { ...batch, dependsOn }
            : batch,
      ),
    }));
    const file = label === "itself" ? "rules-1.json" : "question-set-1.json";
    expect((await checkBundle(files)).problems).toEqual([{ kind: "dependency-order", file, dependsOn: "rules-1.json" }]);
  });

  it.each([
    ["a name that is not text", { path: "x", idKind: "lookup", sourceId: 3, name: 3 }],
    ["an empty match", { path: "x", idKind: "lookup", sourceId: 3, match: "", at: 0 }],
    ["a match with no offset", { path: "conditions.0.testValue", idKind: "lookup", sourceId: 3, match: "3" }],
    ["an offset with no match", { path: "conditions.0.testValue", idKind: "lookup", sourceId: 3, at: 3 }],
    ["a negative offset", { path: "conditions.0.testValue", idKind: "lookup", sourceId: 3, match: "3", at: -1 }],
    ["an offset that is not a whole number", { path: "conditions.0.testValue", idKind: "lookup", sourceId: 3, match: "3", at: 1.5 }],
  ])("refuses an id slot with %s", async (_label, slot) => {
    const files = await wholeBundle();
    const batch = batchOf(files, "rules-1.json");
    const next = await withBatch(files, { ...batch, records: [{ ...batch.records[0], sourceIds: [slot] }] } as unknown as BatchFile);
    expect((await checkBundle(next)).problems).toEqual([{ kind: "malformed-batch", file: "rules-1.json" }]);
  });

  it.each([
    ["other text at the offset", { at: 0 }],
    ["an offset past the end of the text", { at: 4 }],
    ["a path to no value", { path: "conditions.1.testValue" }],
    ["a path to a value that is not text", { path: "conditions.0" }],
  ])("refuses a text id slot with %s", async (_label, change) => {
    const files = await wholeBundle();
    const batch = batchOf(files, "rules-1.json");
    const [record] = batch.records;
    const slot = { path: "conditions.0.testValue", idKind: "lookup" as const, sourceId: 3, match: "3", at: 3, ...change };
    const next = await withBatch(files, { ...batch, records: [{ ...record, sourceIds: [slot] }] });
    expect((await checkBundle(next)).problems).toEqual([
      { kind: "slot-mismatch", file: "rules-1.json", unit: { kind: "rule", sourceId: 42 }, path: slot.path },
    ]);
  });

  it("accepts the id at its offset, apart from the same digits in a larger number", async () => {
    const files = await wholeBundle();
    const batch = batchOf(files, "rules-1.json");
    const [record] = batch.records;
    const body = { conditions: [{ testValue: "13,3" }] };
    const slot = { path: "conditions.0.testValue", idKind: "lookup" as const, sourceId: 3, match: "3", at: 3 };
    const next = await withBatch(files, { ...batch, records: [{ ...record, sourceIds: [slot], body }] });
    expect((await checkBundle(next)).problems).toEqual([]);
  });

  it("returns every problem of a bundle, by kind", async () => {
    const files = await wholeBundle();
    files.delete("question-set-1.json");
    const bytes = files.get("rules-1.json");
    if (!bytes) throw new Error("expected the file");
    files.set("rules-1.json", new Uint8Array([...bytes, 0x20]));
    expect((await checkBundle(files)).problems).toEqual([
      { kind: "missing-file", file: "question-set-1.json" },
      { kind: "changed-hash", file: "rules-1.json" },
    ]);
  });

  it.each([
    ["a unit count", (batch: Manifest["batches"][number]) => ({ ...batch, unitCount: batch.unitCount + 1 })],
    ["a kind", (batch: Manifest["batches"][number]) => ({ ...batch, kinds: ["question-set"] })],
    ["no kind", (batch: Manifest["batches"][number]) => ({ ...batch, kinds: [] })],
  ])("refuses a batch whose manifest entry has %s that the batch file does not have", async (_label, change) => {
    const files = withManifest(await wholeBundle(), (manifest) => ({
      ...manifest,
      batches: manifest.batches.map((batch) => (batch.file === "rules-1.json" ? change(batch) : batch)),
    }));
    expect((await checkBundle(files)).problems).toEqual([{ kind: "batch-mismatch", file: "rules-1.json" }]);
  });

  it("refuses a manifest with batch limits that are not whole positive numbers", async () => {
    const files = withManifest(await wholeBundle(), (manifest) => ({ ...manifest, limits: { maxRules: 0, maxBytes: 10, maxLookupRows: 5 } }));
    expect(await checkBundle(files)).toEqual({ problems: [{ kind: "malformed-manifest" }], manifest: undefined });
  });
});

// The parts of one unit, such as the row batches of a large lookup, are a set: parts 0 to n-1, each once, with the same
// part count n, and no part-less unit of the same kind and source id. buildManifest and checkBundle share the check.
describe("the parts of a unit", () => {
  const part = (index: number | undefined, parts: number | undefined): BundleRecord => ({
    unit: { kind: "lookup", sourceId: 3301, ...(index === undefined ? {} : { part: index }), ...(parts === undefined ? {} : { parts }) },
    sourceIds: [],
    body: { rows: [] },
  });

  async function partsBundle(records: BundleRecord[]) {
    return buildManifest({
      bundleId: "b-parts",
      source: { environment: "live", schemeId: 501, schemeName: "Synth Home", questionSetVersion: "saved", readAt: "2026-11-27T10:00:00Z" },
      scheme: { primaryCategory: { sourceId: 4, name: "" }, insurers: [] },
      cut: { kinds: ["lookups"], riskGroups: [], insurers: [] },
      batches: records.map((record, index) => ({ file: `lookups-${index + 1}.json`, dependsOn: [], records: [record] })),
      references: [],
      unmoved: [],
    });
  }

  const problem = { kind: "unit-parts", unit: { kind: "lookup", sourceId: 3301 } };

  it("accepts parts 0 to n-1 with the part count, and records the count in the manifest", async () => {
    const result = await partsBundle([part(0, 2), part(1, 2)]);
    if (!result.ok) throw new Error(`expected a manifest, got ${JSON.stringify(result.problems)}`);
    expect(result.manifest.units).toEqual([
      { kind: "lookup", sourceId: 3301, part: 0, parts: 2, batch: "lookups-1.json" },
      { kind: "lookup", sourceId: 3301, part: 1, parts: 2, batch: "lookups-2.json" },
    ]);
    expect((await checkBundle(result.files)).problems).toEqual([]);
  });

  it.each([
    ["a missing part", [part(0, 3), part(2, 3)]],
    ["a part past the count", [part(0, 2), part(2, 2)]],
    ["parts that do not agree on the count", [part(0, 2), part(1, 3)]],
    ["a part with no count", [part(0, 2), part(1, undefined)]],
    ["the same unit with and without a part", [part(0, 1), part(undefined, undefined)]],
    ["a count with no part", [part(undefined, 2)]],
  ])("buildManifest refuses %s", async (_label, records) => {
    expect(await partsBundle(records)).toEqual({ ok: false, problems: [problem] });
  });

  it.each([
    ["a missing part", (units: Manifest["units"]) => units.map((unit) => ({ ...unit, parts: 3 }))],
    ["the same unit with and without a part", (units: Manifest["units"]) => [...units, { kind: "lookup" as const, sourceId: 3301, batch: "lookups-2.json" }]],
  ])("checkBundle refuses %s", async (_label, change) => {
    const result = await partsBundle([part(0, 2), part(1, 2)]);
    if (!result.ok) throw new Error("expected a manifest");
    const files = withManifest(new Map(result.files), (manifest) => ({ ...manifest, units: change(manifest.units) }));
    expect((await checkBundle(files)).problems).toContainEqual(problem);
  });
});

// Slice 7 Task 12: a later batch loads as a subset: manifest.json and only the batch files to run now. With the subset
// option, an absent batch file is not a problem, but each loaded file still gets every check, and a split lookup must
// load whole.
describe("a subset of the batch files (Task 12)", () => {
  it("accepts the manifest with some batch files, and still refuses a missing file without the option", async () => {
    const files = await wholeBundle();
    files.delete("question-set-1.json");
    expect((await checkBundle(files, { subset: true })).problems).toEqual([]);
    expect((await checkBundle(files)).problems).toEqual([{ kind: "missing-file", file: "question-set-1.json" }]);
  });

  it("accepts the manifest alone", async () => {
    const files = await wholeBundle();
    files.delete("question-set-1.json");
    files.delete("rules-1.json");
    const check = await checkBundle(files, { subset: true });
    expect(check.problems).toEqual([]);
    expect(check.manifest?.bundleId).toBe("b-1");
  });

  it("checks the hash and the size of each loaded file", async () => {
    const files = await wholeBundle();
    files.delete("question-set-1.json");
    const bytes = files.get("rules-1.json");
    if (!bytes) throw new Error("expected the file");
    files.set("rules-1.json", new Uint8Array([...bytes, 0x20]));
    expect((await checkBundle(files, { subset: true })).problems).toEqual([{ kind: "changed-hash", file: "rules-1.json" }]);
  });

  it("refuses a split lookup with a part that is not loaded, and accepts it with all parts or with none", async () => {
    const part = (index: number): BundleRecord => ({ unit: { kind: "lookup", sourceId: 3301, part: index, parts: 2 }, sourceIds: [], body: { rows: [] } });
    const result = await buildManifest({
      bundleId: "b-parts",
      source: { environment: "live", schemeId: 501, schemeName: "Synth Home", questionSetVersion: "saved", readAt: "2026-11-27T10:00:00Z" },
      scheme: { primaryCategory: { sourceId: 4, name: "" }, insurers: [] },
      cut: { kinds: ["lookups"], riskGroups: [], insurers: [] },
      batches: [
        { file: "lookups-1.json", dependsOn: [], records: [part(0)] },
        { file: "lookups-2.json", dependsOn: [], records: [part(1)] },
        { file: "lookups-3.json", dependsOn: [], records: [{ unit: { kind: "lookup", sourceId: 3302 }, sourceIds: [], body: { rows: [] } }] },
      ],
      references: [],
      unmoved: [],
    });
    if (!result.ok) throw new Error("expected a manifest");
    const partial = new Map(result.files);
    partial.delete("lookups-2.json");
    expect((await checkBundle(partial, { subset: true })).problems).toEqual([{ kind: "missing-file", file: "lookups-2.json" }]);
    const none = new Map(result.files);
    none.delete("lookups-1.json");
    none.delete("lookups-2.json");
    expect((await checkBundle(none, { subset: true })).problems).toEqual([]);
    expect((await checkBundle(new Map(result.files), { subset: true })).problems).toEqual([]);
  });
});

// The review of slice 7 Task 8: a reason code is optional, so that a version-1 bundle from before the codes still loads.
describe("reason codes", () => {
  it("accepts a known code on a reference and on an unmoved item, and a bundle with no codes", async () => {
    const files = withManifest(await wholeBundle(), (manifest) => ({
      ...manifest,
      unmoved: [...manifest.unmoved, { kind: "lookup", sourceId: 99, reason: "Text.", code: "lookup:forbidden" }],
    }));
    expect((await checkBundle(files)).problems).toEqual([]);
    expect((await checkBundle(await wholeBundle())).problems).toEqual([]);
  });
});

// Slice 7 Task 10a: the base fields and the settings of the scheme. They are optional, so that a version-1 bundle from
// before Task 10a still loads.
describe("the scheme fields and settings", () => {
  const extras = {
    secondaryCategory: { sourceId: 9, name: "" },
    fields: [
      { name: "description", value: "Synthetic shop cover" },
      { name: "lcid", value: 2057 },
      { name: "allowMonthly", value: true },
    ],
    settings: [
      { key: "DaysQuoteValid", value: "30" },
      { key: "RatingVersion", value: null },
    ],
    leftOut: [{ item: "field", name: "schemeSetLiveById", code: "scheme:user-id", reason: SCHEME_LEFT_OUT_TEXT["scheme:user-id"] }],
  };

  const withScheme = async (scheme: Record<string, unknown>) =>
    withManifest(await wholeBundle(), (manifest) => ({ ...manifest, scheme: { ...manifest.scheme, ...scheme } }));

  it("accepts the set-live date and the shared mark as fields (Nic, 2026-11-30)", async () => {
    const fields = [
      { name: "isSharedScheme", value: true },
      { name: "schemeSetLiveDate", value: "2026-02-02T00:00:00" },
    ];
    expect((await checkBundle(await withScheme({ fields }))).problems).toEqual([]);
  });

  it("accepts a scheme with fields, settings, and left-out items, and a scheme with none", async () => {
    expect((await checkBundle(await withScheme(extras))).problems).toEqual([]);
    expect((await checkBundle(await wholeBundle())).problems).toEqual([]);
  });

  it.each([
    ["a field that the create does not take", { fields: [{ name: "schemeSetLiveById", value: 70808 }] }],
    ["the set-live date as a number", { fields: [{ name: "schemeSetLiveDate", value: 1 }] }],
    ["a field that Core sets", { fields: [{ name: "accountId", value: 70202 }] }],
    ["a field of the wrong type", { fields: [{ name: "lcid", value: "2057" }] }],
    ["a text field as a number", { fields: [{ name: "description", value: 1 }] }],
    ["a field twice", { fields: [{ name: "lcid", value: 2057 }, { name: "lcid", value: 1033 }] }],
    ["fields as an object", { fields: { lcid: 2057 } }],
    ["a setting value that is a number", { settings: [{ key: "DaysQuoteValid", value: 30 }] }],
    ["a setting with no key", { settings: [{ value: "30" }] }],
    ["a left-out item with an unknown code", { leftOut: [{ item: "field", name: "x", code: "scheme:other", reason: "Text." }] }],
    ["a left-out item of an unknown kind", { leftOut: [{ item: "rule", name: "x", code: "scheme:user-id", reason: SCHEME_LEFT_OUT_TEXT["scheme:user-id"] }] }],
    // Review R2: the reason must be the fixed text of its code, so that no record text reaches summary.md.
    ["a left-out reason that is not the text of its code", { leftOut: [{ item: "field", name: "x", code: "scheme:user-id", reason: "**Click** <a href=x>here</a>" }] }],
    // Review R1: checkBundle takes only what the export may write.
    // A key that SchemesApi does not define is kept (Nic, 2026-11-30), but only as a plain name.
    ["a setting key that is not a plain name", { settings: [{ key: "Synth key; drop", value: "1" }] }],
    ["the email setting", { settings: [{ key: "DefaultStatusChangeAllEmailTo", value: "x" }] }],
    ["the template setting", { settings: [{ key: "DocumentTemplateForDD", value: "1" }] }],
    ["the finance provider setting", { settings: [{ key: "FinanceProvider", value: "x" }] }],
    ["a setting value with an email address", { settings: [{ key: "QuoteMetaDescription", value: "a synth.person@example.test" }] }],
    ["a setting key twice", { settings: [{ key: "DaysQuoteValid", value: "30" }, { key: "DaysQuoteValid", value: "60" }] }],
    ["a text field with an email address", { fields: [{ name: "description", value: "Ask synth.person@example.test" }] }],
    ["a secondary category with no name", { secondaryCategory: { sourceId: 9 } }],
  ])("refuses %s", async (_label, scheme) => {
    expect(await checkBundle(await withScheme(scheme))).toEqual({ problems: [{ kind: "malformed-manifest" }], manifest: undefined });
  });
});

// Slice 10 Task 12: the insurers of held templates that are not on the source scheme. The list is optional, so that a
// version-1 bundle from before Task 12 still loads.
describe("the insurers of held templates", () => {
  const OTHER = { sourceId: 9, name: "Spare Insurer", prefix: "SPA", policyRefPrefix: "SPAP", fullname: "Spare Insurer Limited", regulator: null, tradeDeclaration: null };
  const withScheme = async (scheme: Record<string, unknown>) =>
    withManifest(await wholeBundle(), (manifest) => ({ ...manifest, scheme: { ...manifest.scheme, ...scheme } }));

  it("accepts a bundle with the list, and a bundle from before the list", async () => {
    expect((await checkBundle(await withScheme({ templateInsurers: [OTHER] }))).problems).toEqual([]);
    expect((await checkBundle(await wholeBundle())).manifest?.scheme).not.toHaveProperty("templateInsurers");
  });

  it.each([
    ["an insurer with no prefix", { templateInsurers: [{ ...OTHER, prefix: undefined }] }],
    ["a list that is not a list", { templateInsurers: OTHER }],
  ])("refuses %s", async (_label, scheme) => {
    expect(await checkBundle(await withScheme(scheme))).toEqual({ problems: [{ kind: "malformed-manifest" }], manifest: undefined });
  });
});

// Slice 11 Task 9: a built bundle has an origin in place of the source.
describe("the origin of a built bundle", () => {
  it("accepts a built bundle, with its origin and no source", async () => {
    const { files } = await builtBundle();
    const result = await checkBundle(files);
    expect(result.problems).toEqual([]);
    expect(result.manifest?.origin).toEqual(BUILT_ORIGIN);
    expect(result.manifest).not.toHaveProperty("source");
  });

  it("accepts a bundle from before the origin, which has a source only", async () => {
    const result = await checkBundle(await wholeBundle());
    expect(result.problems).toEqual([]);
    expect(result.manifest).not.toHaveProperty("origin");
  });

  it.each([
    ["a source and an origin", { source: { environment: "labs", schemeId: 501, schemeName: "Synth Home", questionSetVersion: "saved", readAt: "2026-12-16T10:00:00Z" } }],
    ["no source and no origin", { origin: undefined }],
    ["an origin of an unknown kind", { origin: { ...BUILT_ORIGIN, kind: "copied" } }],
    ["an origin with no file name", { origin: { ...BUILT_ORIGIN, file: "" } }],
    ["an origin with an unknown file kind", { origin: { ...BUILT_ORIGIN, fileKind: "email" } }],
    ["an origin with no scheme name", { origin: { ...BUILT_ORIGIN, schemeName: undefined } }],
    ["an origin with no build time", { origin: { ...BUILT_ORIGIN, builtAt: undefined } }],
    ["a reference bundle that is not an object", { origin: { ...BUILT_ORIGIN, reference: null } }],
    ["an origin with no scheme id of the reference bundle", { origin: { ...BUILT_ORIGIN, reference: { bundleId: "b-reference-1" } } }],
    ["a bundle id that is the id of its reference bundle", { origin: { ...BUILT_ORIGIN, reference: { ...BUILT_ORIGIN.reference, bundleId: "b-built-1" } } }],
  ])("refuses %s", async (_label, change) => {
    const { files } = await builtBundle("b-built-1");
    expect(await checkBundle(withManifest(files, (manifest) => ({ ...manifest, ...change })))).toEqual({ problems: [{ kind: "malformed-manifest" }], manifest: undefined });
  });

  // Slice 11 Task 15: the reference scheme is optional.
  it("accepts a built bundle with no reference bundle", async () => {
    const { files } = await builtBundle("b-built-1");
    const { reference: _reference, ...origin } = BUILT_ORIGIN;
    expect((await checkBundle(withManifest(files, (manifest) => ({ ...manifest, origin })))).problems).toEqual([]);
  });

  // The scheme key of the import map is the bundle id of a built bundle.
  it.each([
    ["an empty", ""],
    ["a blank", "  "],
  ])("refuses %s bundle id", async (_label, bundleId) => {
    const { files } = await builtBundle(bundleId);
    expect(await checkBundle(files)).toEqual({ problems: [{ kind: "malformed-manifest" }], manifest: undefined });
  });
});

describe("ratings (slice 12 Task 1)", () => {
  const rating: ManifestRating = {
    sourceId: 6101,
    insurerId: 7,
    riskGroupId: 11,
    recordType: "Renewal",
    effectiveToDate: "2026-01-01T00:00:00",
    tables: 1,
    rows: 2,
    expired: true,
  };

  async function ratingBundle(ratings: ManifestRating[] = [rating]): Promise<Map<string, Uint8Array>> {
    const result = await buildManifest({
      bundleId: "b-r",
      source: { environment: "labs", schemeId: 501, schemeName: "Synth Home", questionSetVersion: "published", readAt: "2026-12-18T10:00:00Z" },
      scheme: { primaryCategory: { sourceId: 4, name: "Synth Category" }, insurers: [] },
      cut: { kinds: ["ratings"], riskGroups: [], insurers: [] },
      batches: [
        {
          file: "ratings-1.json",
          dependsOn: [],
          records: [
            {
              unit: { kind: "rating", sourceId: 6101 },
              sourceIds: [
                { path: "insurerId", idKind: "insurer", sourceId: 7 },
                { path: "riskGroupId", idKind: "risk-group", sourceId: 11 },
              ],
              body: { insurerId: 7, riskGroupId: 11, tables: [] },
            },
          ],
        },
      ],
      references: [],
      unmoved: [],
      ratings,
    });
    if (!result.ok) throw new Error("expected a manifest");
    return new Map(result.files);
  }

  it("accepts a bundle with ratings, and the manifest lists each rating", async () => {
    const check = await checkBundle(await ratingBundle());
    expect(check.problems).toEqual([]);
    expect(check.manifest?.ratings).toEqual([rating]);
    expect(check.manifest?.batches.map((batch) => batch.kinds)).toEqual([["ratings"]]);
  });

  it("writes no ratings list when the bundle has no ratings", async () => {
    const files = await wholeBundle();
    expect(manifestOf(files)).not.toHaveProperty("ratings");
    expect((await checkBundle(files)).problems).toEqual([]);
  });

  it("refuses a rating unit with no rating entry", async () => {
    expect((await checkBundle(await ratingBundle([]))).problems).toEqual([{ kind: "malformed-manifest" }]);
  });

  it("refuses a rating entry with no rating unit", async () => {
    const files = await ratingBundle([rating, { ...rating, sourceId: 6102 }]);
    expect((await checkBundle(files)).problems).toEqual([{ kind: "malformed-manifest" }]);
  });

  it("refuses a rating entry with a missing field or the same rating twice", async () => {
    const files = await ratingBundle();
    const { expired: _expired, ...noMark } = rating;
    for (const ratings of [[noMark], [{ ...rating, tables: -1 }], [rating, rating]]) {
      const changed = withManifest(files, (manifest) => ({ ...manifest, ratings }));
      expect((await checkBundle(changed)).problems).toEqual([{ kind: "malformed-manifest" }]);
    }
  });
});
