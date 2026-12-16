import { describe, expect, it } from "vitest";
import { BUILT_ORIGIN, builtInput } from "../../../test/built-bundle";
import { sha256Hex } from "./hash";
import { buildManifest, MANIFEST_FILE, type BuildManifestInput } from "./manifest";
import { SCHEME_LEFT_OUT_TEXT } from "./scheme-record";
import { BUNDLE_FORMAT, type BatchFile, type BundleRecord, type BundleSource, type Manifest } from "./types";

// Synthetic records. No value comes from inputs/.
function record(fields: Partial<BundleRecord> & Pick<BundleRecord, "unit">): BundleRecord {
  return { sourceIds: [], body: {}, ...fields };
}

type ExportInput = Extract<BuildManifestInput, { source: BundleSource }>;

function input(fields: Partial<ExportInput> = {}): ExportInput {
  return {
    bundleId: "b-1",
    source: {
      environment: "live",
      schemeId: 501,
      schemeName: "Synth Home",
      questionSetVersion: "published",
      readAt: "2026-11-27T10:00:00Z",
    },
    scheme: {
      primaryCategory: { sourceId: 4, name: "Synth Category" },
      insurers: [
        {
          sourceId: 7,
          name: "Synth Insurer",
          prefix: "SYN",
          policyRefPrefix: "SYNP",
          fullname: "Synth Insurer Limited",
          regulator: null,
          tradeDeclaration: "Synth declaration",
        },
      ],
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
            sourceIds: [
              { path: "insurerId", idKind: "insurer", sourceId: 7 },
              { path: "conditions.0.conditionTypeId", idKind: "condition-type", sourceId: 12, name: "Equals" },
              { path: "actions.0.parameters.0.value", idKind: "template", sourceId: 31, match: "DOCUMENTTEMPLATE_ID_31", at: 0 },
            ],
            body: { description: "Synth rule", insurerId: 7, conditions: [{ conditionTypeId: 12 }], actions: [{ parameters: [{ value: "DOCUMENTTEMPLATE_ID_31" }] }] },
          }),
        ],
      },
    ],
    references: [
      { kind: "insurer", sourceId: 7, name: "Synth Insurer", held: false },
      { kind: "condition-type", sourceId: 12, name: "Equals", held: false },
    ],
    unmoved: [{ kind: "rule", sourceId: 43, reason: "Synth reason" }],
    ...fields,
  };
}

function decode(bytes: Uint8Array): unknown {
  return JSON.parse(new TextDecoder().decode(bytes));
}

async function built(fields: Partial<ExportInput> = {}) {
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
    expect(manifest.scheme).toEqual(input().scheme);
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
          sourceIds: [
            { path: "insurerId", idKind: "insurer", sourceId: 7 },
            { path: "conditions.0.conditionTypeId", idKind: "condition-type", sourceId: 12, name: "Equals" },
            { path: "actions.0.parameters.0.value", idKind: "template", sourceId: 31, match: "DOCUMENTTEMPLATE_ID_31", at: 0 },
          ],
          body: { description: "Synth rule", insurerId: 7, conditions: [{ conditionTypeId: 12 }], actions: [{ parameters: [{ value: "DOCUMENTTEMPLATE_ID_31" }] }] },
        },
      ],
    });
  });

  it("keeps the part of a unit that splits over batches", async () => {
    const { manifest } = await built({
      cut: { kinds: ["lookups"], riskGroups: [], insurers: [] },
      batches: [
        { file: "lookups-1.json", dependsOn: [], records: [record({ unit: { kind: "lookup", sourceId: 3, part: 0, parts: 2 } })] },
        { file: "lookups-2.json", dependsOn: [], records: [record({ unit: { kind: "lookup", sourceId: 3, part: 1, parts: 2 } })] },
      ],
    });
    expect(manifest.units).toEqual([
      { kind: "lookup", sourceId: 3, part: 0, parts: 2, batch: "lookups-1.json" },
      { kind: "lookup", sourceId: 3, part: 1, parts: 2, batch: "lookups-2.json" },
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

  // The same check as checkBundle runs on import, so that export refuses a bad slot before any file is made.
  it("refuses a text id slot whose text at the offset differs from its match", async () => {
    const unit = { kind: "rule", sourceId: 42 } as const;
    const slot = { path: "conditions.0.testValue", idKind: "lookup" as const, sourceId: 3, match: "3", at: 0 };
    const result = await buildManifest(
      input({
        batches: [{ file: "a.json", dependsOn: [], records: [record({ unit, sourceIds: [slot], body: { conditions: [{ testValue: "13,3" }] } })] }],
      }),
    );
    expect(result).toEqual({ ok: false, problems: [{ kind: "slot-mismatch", file: "a.json", unit, path: "conditions.0.testValue" }] });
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
    const fields: (keyof Manifest)[] = ["format", "bundleId", "source", "scheme", "cut", "units", "batches", "references", "unmoved"];
    expect(Object.keys(manifest).sort()).toEqual([...fields].sort());
    expect(Object.keys(manifest.source ?? {}).sort()).toEqual(["environment", "questionSetVersion", "readAt", "schemeId", "schemeName"]);
  });

  it("copies only the known fields of the source, the scheme, the cut, the references, the unmoved list, and the id slots", async () => {
    const extra = { userName: "synth.user", account: 99, token: "synth-token" };
    const plain = input();
    const result = await buildManifest(
      input({
        source: { ...plain.source, ...extra },
        scheme: {
          primaryCategory: { ...plain.scheme.primaryCategory, ...extra },
          insurers: plain.scheme.insurers.map((insurer) => ({ ...insurer, ...extra })),
          ...extra,
        },
        cut: {
          kinds: plain.cut.kinds,
          riskGroups: [{ sourceId: 11, name: "Buildings", ...extra }],
          insurers: [{ sourceId: 7, name: "Synth Insurer", ...extra }],
          ...extra,
        },
        references: plain.references.map((reference) => ({ ...reference, ...extra })),
        unmoved: plain.unmoved.map((item) => ({ ...item, ...extra })),
        batches: [
          {
            file: "a.json",
            dependsOn: [],
            records: [
              { unit: { kind: "rule", sourceId: 1, ...extra }, sourceIds: [{ path: "insurerId", idKind: "insurer", sourceId: 7, ...extra }], body: { insurerId: 7 } },
            ],
          },
        ],
      } as unknown as Partial<ExportInput>),
    );
    if (!result.ok) throw new Error("expected a manifest");
    const manifestKeys = keysOf(result.manifest);
    const batchBytes = result.files.get("a.json");
    const batch = batchBytes && (decode(batchBytes) as BatchFile);
    const batchKeys = keysOf(batch?.records.map(({ unit, sourceIds }) => ({ unit, sourceIds })));
    for (const key of Object.keys(extra)) {
      expect(manifestKeys).not.toContain(key);
      expect(batchKeys).not.toContain(key);
    }
    expect(result.manifest.cut.riskGroups).toEqual([{ sourceId: 11, name: "Buildings" }]);
  });

  it("keeps the secondary category, the fields, the settings, and the left-out items of the scheme (Task 10a)", async () => {
    const plain = input();
    const scheme = {
      ...plain.scheme,
      secondaryCategory: { sourceId: 9, name: "" },
      fields: [
        { name: "description", value: "Synthetic shop cover" },
        { name: "emailOnCreation", value: true },
      ],
      settings: [{ key: "DaysQuoteValid", value: "30" }],
      leftOut: [{ item: "field" as const, name: "schemeSetLiveById", code: "scheme:user-id" as const, reason: SCHEME_LEFT_OUT_TEXT["scheme:user-id"] }],
    };
    const { manifest } = await built({ scheme });
    expect(manifest.scheme).toEqual(scheme);
  });

  it("copies only the known fields of the scheme fields, settings, and left-out items, and no field the create does not take", async () => {
    const extra = { userName: "synth.user", account: 99, token: "synth-token" };
    const plain = input();
    const { manifest } = await built({
      scheme: {
        ...plain.scheme,
        secondaryCategory: { sourceId: 9, name: "", ...extra },
        fields: [
          { name: "lcid", value: 2057, ...extra },
          { name: "schemeSetLiveById", value: 70808 },
          { name: "accountId", value: 70202 },
        ],
        settings: [
          { key: "DaysQuoteValid", value: "30", ...extra },
          { key: "DaysQuoteValid", value: "60" },
          { key: "Synth key; drop", value: "1" },
          { key: "DefaultStatusChangeAllEmailTo", value: "team@example.test" },
          { key: "QuoteMetaDescription", value: "a synth.person@example.test" },
        ],
        leftOut: [
          { item: "field", name: "schemeSetLiveById", code: "scheme:user-id", reason: "**Synth** reason", ...extra },
          { item: "field", name: "x", code: "scheme:other", reason: "Synth reason" },
        ],
      },
    } as unknown as Partial<ExportInput>);
    for (const key of Object.keys(extra)) expect(keysOf(manifest)).not.toContain(key);
    expect(manifest.scheme.fields).toEqual([{ name: "lcid", value: 2057 }]);
    // Review R1 and R2: only the settings that the export may write, once each, and the reason from the code.
    expect(manifest.scheme.settings).toEqual([{ key: "DaysQuoteValid", value: "30" }]);
    expect(manifest.scheme.leftOut).toEqual([{ item: "field", name: "schemeSetLiveById", code: "scheme:user-id", reason: SCHEME_LEFT_OUT_TEXT["scheme:user-id"] }]);
    expect(JSON.stringify(manifest)).not.toContain("example.test");
    expect(JSON.stringify(manifest)).not.toContain("70808");
    expect(JSON.stringify(manifest)).not.toContain("70202");
  });

  it.each([
    ["itself", [{ file: "a.json", dependsOn: ["a.json"] }], { kind: "dependency-order", file: "a.json", dependsOn: "a.json" }],
    [
      "a later batch",
      [
        { file: "a.json", dependsOn: ["b.json"] },
        { file: "b.json", dependsOn: [] },
      ],
      { kind: "dependency-order", file: "a.json", dependsOn: "b.json" },
    ],
  ])("refuses a batch that depends on %s", async (_label, batches, problem) => {
    const result = await buildManifest(
      input({
        batches: batches.map((batch, index) => ({ ...batch, records: [record({ unit: { kind: "rule", sourceId: index } })] })),
      }),
    );
    expect(result).toEqual({ ok: false, problems: [problem] });
  });

  it("keeps the insurers of held templates with their known fields only, and gives none for a scheme with none (slice 10 Task 12)", async () => {
    const plain = input();
    const other = { sourceId: 9, name: "Spare Insurer", prefix: "SPA", policyRefPrefix: "SPAP", fullname: "Spare Insurer Limited", regulator: null, tradeDeclaration: null };
    const { manifest } = await built({ scheme: { ...plain.scheme, templateInsurers: [{ ...other, createdById: 70808 } as typeof other] } });
    expect(manifest.scheme.templateInsurers).toEqual([other]);
    expect((await built()).manifest.scheme).not.toHaveProperty("templateInsurers");
  });

  it("records the batch limits of the export in the manifest", async () => {
    const limits = { maxRules: 3, maxBytes: 4096, maxLookupRows: 10 };
    const result = await buildManifest(input({ limits }));
    if (!result.ok) throw new Error("expected a manifest");
    expect(result.manifest.limits).toEqual(limits);
  });
});

// Slice 11 Task 9: a built bundle has an origin in place of the source. An export keeps its manifest.
describe("buildManifest: the origin", () => {
  it("writes the origin of a built bundle and no source", async () => {
    const result = await buildManifest(builtInput());
    if (!result.ok) throw new Error("expected a manifest");
    expect(result.manifest.origin).toEqual(BUILT_ORIGIN);
    expect(result.manifest).not.toHaveProperty("source");
  });

  it("copies only the known fields of the origin", async () => {
    const extra = { userName: "synth.user", token: "synth-token" };
    const origin = { ...BUILT_ORIGIN, ...extra, reference: { ...BUILT_ORIGIN.reference, ...extra } };
    const result = await buildManifest({ ...builtInput(), origin } as BuildManifestInput);
    if (!result.ok) throw new Error("expected a manifest");
    expect(result.manifest.origin).toEqual(BUILT_ORIGIN);
  });

  it("keeps the fields of an export in their order, with no origin", async () => {
    const result = await buildManifest(input());
    if (!result.ok) throw new Error("expected a manifest");
    const written = JSON.parse(new TextDecoder().decode(result.files.get(MANIFEST_FILE))) as Record<string, unknown>;
    expect(Object.keys(written)).toEqual(["format", "bundleId", "source", "scheme", "cut", "units", "batches", "references", "unmoved"]);
  });
});
