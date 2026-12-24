import { describe, expect, it } from "vitest";
import {
  BatchOrderError,
  batchOverLimit,
  DEFAULT_BATCH_LIMITS,
  MIN_BATCH_BYTES,
  isBatchLimits,
  joinLookupParts,
  planBatches,
  type BatchLimits,
  type BatchPlanInput,
} from "./batch";
import { checkBundle } from "./check";
import { buildManifest, encodeBatchFile } from "./manifest";
import { unitKeyText, type BatchFile, type BundleRecord, type Manifest, type SourceId, type SourceIdSlot } from "./types";

// Batches. Plan: docs/specs/doing/slice-7-scheme-export-import-plan.md, Task 5. Spec: "Cuts and batches".
// Synthetic data only. Each kind of id has its own range: lookups 3301+, endorsements 2201+, rules 4001+, risk groups
// 11+, scheme 101. The large cuts are made in code from a seeded generator, so that each run checks the same cuts.

const BUNDLE_ID = "b-batch-1";

const SOURCE = { environment: "live", schemeId: 101, schemeName: "Synth Shop", questionSetVersion: "saved", readAt: "2026-11-27T10:00:00.000Z" } as const;

// A small pseudo-random generator with a seed (mulberry32), so that a failed case can run again.
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

// Text with characters of one, two, three, and four bytes in UTF-8, and characters that JSON escapes.
const ALPHABET = ["a", "Z", "7", " ", "é", "€", "😀", '"', "\\", "\n"];

function text(next: () => number, longest: number): string {
  const length = Math.floor(next() * (longest + 1));
  let value = "";
  for (let index = 0; index < length; index += 1) value += ALPHABET[Math.floor(next() * ALPHABET.length)];
  return value;
}

function pick<T>(next: () => number, list: readonly T[]): T {
  return list[Math.floor(next() * list.length)];
}

function lookupRecord(id: number, rows: unknown[]): BundleRecord {
  return {
    unit: { kind: "lookup", sourceId: id },
    sourceIds: [{ path: "dataLookupId", idKind: "lookup", sourceId: id }],
    body: { displayName: `Synth list ${id}`, organiseDirectory: null, columns: [{ position: 1, name: "Code", dataType: "nvarchar" }], rows },
  };
}

function endorsementRecord(id: number, size: string): BundleRecord {
  return {
    unit: { kind: "endorsement", sourceId: id },
    sourceIds: [
      { path: "endorsementLibId", idKind: "endorsement", sourceId: id },
      { path: "schemeId", idKind: "scheme", sourceId: 101 },
    ],
    body: { schemeId: 101, insurerId: 0, title: `END${id}`, body: size, type: "Conditions", identifier: `END${id}` },
  };
}

type Generated = { input: BatchPlanInput; ruleRefs: Map<string, { lookups: SourceId[]; endorsements: SourceId[]; riskGroups: SourceId[] }> };

// One generated cut: lookups with rows, endorsements, an optional question set, and rules that refer to them.
function generate(seed: number): Generated {
  const next = random(seed);
  const limits: BatchLimits = {
    maxRules: 1 + Math.floor(next() * 7),
    maxBytes: MIN_BATCH_BYTES + Math.floor(next() * 3500),
    maxLookupRows: 1 + Math.floor(next() * 40),
  };
  const lookupIds = Array.from({ length: Math.floor(next() * 5) }, (_value, index) => 3301 + index);
  const lookups = lookupIds.map((id) =>
    lookupRecord(
      id,
      Array.from({ length: Math.floor(next() * 80) }, (_value, index) => ({ rowNumber: index + 1, items: [`K${index}`, text(next, 40)] })),
    ),
  );
  const endorsementIds = Array.from({ length: Math.floor(next() * 12) }, (_value, index) => 2201 + index);
  const endorsements = endorsementIds.map((id) => endorsementRecord(id, text(next, 600)));
  const riskGroups = [11, 12, 13].slice(0, Math.floor(next() * 4));
  const hasSet = next() < 0.7;
  const questionSet = hasSet
    ? {
        records: [
          { unit: { kind: "question-set" as const, sourceId: 101 }, sourceIds: riskGroups.map((id, index) => ({ path: `riskGroups.${index}.id`, idKind: "risk-group" as const, sourceId: id, name: `Group ${id}` })), body: { formName: text(next, 30) } },
          ...Array.from({ length: 1 + Math.floor(next() * 6) }, (_value, index): BundleRecord => {
            const lookupId = lookupIds.length > 0 && next() < 0.4 ? pick(next, lookupIds) : undefined;
            return {
              unit: { kind: "page", sourceId: `Page${index}` },
              sourceIds: lookupId === undefined ? [] : [{ path: "questions.0.fileLookup", idKind: "lookup", sourceId: lookupId }],
              body: { name: `Page${index}`, questions: [{ name: text(next, 200), ...(lookupId === undefined ? {} : { fileLookup: lookupId }) }] },
            };
          }),
        ],
        riskGroups,
      }
    : undefined;
  const ruleRefs: Generated["ruleRefs"] = new Map();
  const rules = Array.from({ length: Math.floor(next() * 60) }, (_value, index) => {
    const id = 4001 + index;
    const slots: SourceIdSlot[] = [{ path: "schemeId", idKind: "scheme", sourceId: 101 }];
    const body: Record<string, unknown> = { schemeId: 101, description: text(next, 300) };
    const refs = { lookups: [] as SourceId[], endorsements: [] as SourceId[], riskGroups: [] as SourceId[] };
    // A lookup id in a test value, as an id inside text, and a lookup that the cut does not hold.
    if (next() < 0.5) {
      const lookupId = next() < 0.8 && lookupIds.length > 0 ? pick(next, lookupIds) : 3399;
      body.testValue = `9,${lookupId}`;
      slots.push({ path: "testValue", idKind: "lookup", sourceId: lookupId, match: String(lookupId), at: 2 });
      refs.lookups.push(lookupId);
    }
    if (next() < 0.4) {
      const riskGroup = pick(next, [11, 12, 13]);
      slots.push({ path: "riskGroupId", idKind: "risk-group", sourceId: riskGroup });
      refs.riskGroups.push(riskGroup);
    }
    const endorsements = endorsementIds.length > 0 && next() < 0.5 ? [pick(next, endorsementIds)] : [];
    if (next() < 0.1) endorsements.push(2299);
    refs.endorsements.push(...endorsements);
    const record: BundleRecord = { unit: { kind: "rule", sourceId: id }, sourceIds: slots, body };
    ruleRefs.set(unitKeyText(record.unit), refs);
    return { record, endorsements };
  });
  return { input: { bundleId: BUNDLE_ID, limits, lookups, endorsements, ...(questionSet ? { questionSet } : {}), rules }, ruleRefs };
}

async function manifestOf(input: BatchPlanInput) {
  const result = await buildManifest({
    bundleId: input.bundleId,
    source: SOURCE,
    scheme: { primaryCategory: { sourceId: 4, name: "" }, insurers: [] },
    cut: { kinds: ["question-set", "rules", "endorsements", "lookups"], riskGroups: [], insurers: [] },
    batches: planBatches(input),
    references: [],
    unmoved: [],
    limits: input.limits,
    // The check needs one entry for each rating unit. The fields other than the id do not matter here.
    ratings: (input.ratings ?? []).map(({ unit }) => ({ sourceId: unit.sourceId, insurerId: 5, riskGroupId: 11, recordType: "First Premium", tables: 1, rows: 1, expired: false })),
  });
  if (!result.ok) throw new Error(`expected a manifest, got ${JSON.stringify(result.problems)}`);
  return result;
}

function recordsOf(files: { get(name: string): Uint8Array | undefined }, file: string): BundleRecord[] {
  const bytes = files.get(file);
  if (!bytes) throw new Error(`no file ${file}`);
  return (JSON.parse(new TextDecoder().decode(bytes)) as BatchFile).records;
}

// The batches that hold a unit of this kind and source id, with every part.
function holders(manifest: Manifest, kind: string, sourceId: SourceId): string[] {
  return [...new Set(manifest.units.filter((unit) => unit.kind === kind && unit.sourceId === sourceId).map((unit) => unit.batch))];
}

const SEEDS = Array.from({ length: 120 }, (_value, index) => index + 1);

describe("planBatches over generated cuts", () => {
  it.each(SEEDS)("puts every unit in exactly one batch, keeps each batch under the limits, and keeps dependency order (seed %i)", async (seed) => {
    const { input, ruleRefs } = generate(seed);
    const { manifest, files } = await manifestOf(input);
    const { limits } = input;

    // Every batch file passes the whole-bundle check, which also checks dependency order.
    expect((await checkBundle(files)).problems).toEqual([]);
    const order = manifest.batches.map((batch) => batch.file);
    for (const [index, batch] of manifest.batches.entries()) {
      for (const dependency of batch.dependsOn) expect(order.indexOf(dependency)).toBeLessThan(index);
    }

    // Every input unit is in exactly one batch. A split lookup has parts 0 to n-1, each in exactly one batch.
    const listed = new Map<string, number>();
    for (const unit of manifest.units) listed.set(unitKeyText(unit), (listed.get(unitKeyText(unit)) ?? 0) + 1);
    expect([...listed.values()].every((count) => count === 1)).toBe(true);
    const whole = [...input.endorsements, ...(input.questionSet?.records ?? []), ...input.rules.map(({ record }) => record)];
    for (const record of whole) expect(listed.get(unitKeyText(record.unit))).toBe(1);
    for (const lookup of input.lookups) {
      const units = manifest.units.filter((unit) => unit.kind === "lookup" && unit.sourceId === lookup.unit.sourceId);
      if (units.length === 1 && units[0].part === undefined) continue;
      expect(units.map((unit) => unit.part).sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual(units.map((_unit, index) => index));
      expect(units.every((unit) => unit.parts === units.length)).toBe(true);
    }
    expect(manifest.units).toHaveLength(manifest.batches.reduce((sum, batch) => sum + batch.unitCount, 0));

    // No batch is over a limit unless one unit alone is, or it is the question set, which saves whole.
    for (const batch of manifest.batches) {
      if (batch.kinds.includes("rules")) expect(batch.unitCount).toBeLessThanOrEqual(limits.maxRules);
      const alone = batch.unitCount === 1 || batch.kinds.includes("question-set");
      if (!alone) expect(batch.bytes).toBeLessThanOrEqual(limits.maxBytes);
      expect(batchOverLimit(batch, limits)).toBe(batch.bytes > limits.maxBytes);
    }

    // An over-limit batch holds one unit that is over the limit alone. For a lookup part, that unit is one row.
    for (const batch of manifest.batches) {
      if (!batchOverLimit(batch, limits) || batch.kinds.includes("question-set")) continue;
      expect(batch.unitCount).toBe(1);
      const [record] = recordsOf(files, batch.file);
      if (record.unit.part !== undefined) expect((record.body as { rows: unknown[] }).rows).toHaveLength(1);
    }

    // Greedy packing: the first unit of the next batch of a kind does not fit in the batch before it.
    const kindOf = (file: string) => file.replace(/-\d+\.json$/, "");
    for (const [index, batch] of manifest.batches.entries()) {
      const after = manifest.batches[index + 1];
      if (!after || kindOf(after.file) !== kindOf(batch.file)) continue;
      const [first] = recordsOf(files, after.file);
      const firstBytes = new TextEncoder().encode(JSON.stringify(first)).byteLength;
      const full = batch.kinds.includes("rules") && batch.unitCount >= limits.maxRules;
      expect(full || batch.bytes + 1 + firstBytes > limits.maxBytes, `${after.file} could start in ${batch.file}`).toBe(true);
    }

    // A lookup part holds at most the row limit, unless the lookup has fewer rows than the limit.
    for (const batch of manifest.batches.filter((item) => item.kinds.includes("lookups"))) {
      for (const record of recordsOf(files, batch.file)) {
        if (record.unit.part !== undefined) expect(((record.body as { rows: unknown[] }).rows).length).toBeLessThanOrEqual(limits.maxLookupRows);
      }
    }

    // A rule batch depends on each batch that holds a lookup, an endorsement, or a risk group that its rules name.
    for (const batch of manifest.batches.filter((item) => item.kinds.includes("rules"))) {
      const needed = new Set<string>();
      for (const record of recordsOf(files, batch.file)) {
        const refs = ruleRefs.get(unitKeyText(record.unit));
        for (const id of refs?.lookups ?? []) for (const file of holders(manifest, "lookup", id)) needed.add(file);
        for (const id of refs?.endorsements ?? []) for (const file of holders(manifest, "endorsement", id)) needed.add(file);
        const setHolds = (id: SourceId) => input.questionSet?.riskGroups.includes(id) ?? false;
        for (const id of refs?.riskGroups ?? []) if (setHolds(id)) needed.add("question-set-1.json");
      }
      expect([...batch.dependsOn].sort()).toEqual([...needed].sort());
    }
  });

  it.each(SEEDS.slice(0, 40))("does not change any body or slot, and the parts of a split lookup join back to the same rows (seed %i)", async (seed) => {
    const { input } = generate(seed);
    const { files, manifest } = await manifestOf(input);
    const byKey = new Map<string, BundleRecord>();
    for (const batch of manifest.batches) for (const record of recordsOf(files, batch.file)) byKey.set(unitKeyText(record.unit), record);
    const whole = [...input.endorsements, ...(input.questionSet?.records ?? []), ...input.rules.map(({ record }) => record)];
    for (const record of whole) expect(byKey.get(unitKeyText(record.unit))).toEqual(record);
    for (const lookup of input.lookups) {
      const parts = [...byKey.values()].filter((record) => record.unit.kind === "lookup" && record.unit.sourceId === lookup.unit.sourceId);
      if (parts.length === 1 && parts[0].unit.part === undefined) {
        expect(parts[0]).toEqual(lookup);
        continue;
      }
      for (const part of parts) expect(part.sourceIds).toEqual(lookup.sourceIds);
      expect(joinLookupParts(parts.reverse())).toEqual({ ok: true, body: lookup.body });
    }
  });
});

describe("planBatches", () => {
  const rule = (id: number, slots: SourceIdSlot[] = [], body: Record<string, unknown> = {}) => ({
    record: { unit: { kind: "rule" as const, sourceId: id }, sourceIds: slots, body },
    endorsements: [] as SourceId[],
  });

  it("names the batches of each kind in order, from 1, and gives one batch for each kind under the default limits", () => {
    const batches = planBatches({
      bundleId: BUNDLE_ID,
      limits: DEFAULT_BATCH_LIMITS,
      lookups: [lookupRecord(3301, [{ rowNumber: 1, items: ["A"] }])],
      endorsements: [endorsementRecord(2201, "Body")],
      questionSet: { records: [{ unit: { kind: "question-set", sourceId: 101 }, sourceIds: [], body: {} }], riskGroups: [] },
      rules: [rule(4001), rule(4002)],
    });
    expect(batches.map((batch) => batch.file)).toEqual(["lookups-1.json", "endorsements-1.json", "question-set-1.json", "rules-1.json"]);
  });

  it("splits the rules into batches of the rule limit", () => {
    const batches = planBatches({
      bundleId: BUNDLE_ID,
      limits: { ...DEFAULT_BATCH_LIMITS, maxRules: 2 },
      lookups: [],
      endorsements: [],
      rules: [rule(4001), rule(4002), rule(4003), rule(4004), rule(4005)],
    });
    expect(batches.map((batch) => [batch.file, batch.records.map((record) => record.unit.sourceId)])).toEqual([
      ["rules-1.json", [4001, 4002]],
      ["rules-2.json", [4003, 4004]],
      ["rules-3.json", [4005]],
    ]);
  });

  it("gives a rule larger than the size limit its own batch", async () => {
    const big = "x".repeat(5000);
    const input: BatchPlanInput = {
      bundleId: BUNDLE_ID,
      limits: { ...DEFAULT_BATCH_LIMITS, maxBytes: 2000 },
      lookups: [],
      endorsements: [],
      rules: [rule(4001), rule(4002, [], { description: big }), rule(4003)],
    };
    expect(planBatches(input).map((batch) => batch.records.map((record) => record.unit.sourceId))).toEqual([[4001], [4002], [4003]]);
    const { manifest } = await manifestOf(input);
    expect(manifest.batches.map((batch) => batchOverLimit(batch, input.limits))).toEqual([false, true, false]);
  });

  it("splits a lookup over the row limit into parts, and its row batches join back to the same rows", async () => {
    const rows = Array.from({ length: 7 }, (_value, index) => ({ rowNumber: index + 1, items: [`K${index}`, `Value ${index}`] }));
    const lookup = lookupRecord(3301, rows);
    const input: BatchPlanInput = { bundleId: BUNDLE_ID, limits: { ...DEFAULT_BATCH_LIMITS, maxLookupRows: 3 }, lookups: [lookup], endorsements: [], rules: [] };
    const { manifest, files } = await manifestOf(input);
    expect(manifest.units).toEqual([
      { kind: "lookup", sourceId: 3301, part: 0, parts: 3, batch: "lookups-1.json" },
      { kind: "lookup", sourceId: 3301, part: 1, parts: 3, batch: "lookups-1.json" },
      { kind: "lookup", sourceId: 3301, part: 2, parts: 3, batch: "lookups-1.json" },
    ]);
    const parts = recordsOf(files, "lookups-1.json");
    expect(parts.map((part) => (part.body as { rows: unknown[] }).rows.length)).toEqual([3, 3, 1]);
    expect(joinLookupParts(parts)).toEqual({ ok: true, body: lookup.body });
  });

  it("splits a lookup over the size limit into row batches, each under the limit", async () => {
    const rows = Array.from({ length: 40 }, (_value, index) => ({ rowNumber: index + 1, items: [`K${index}`, "y".repeat(100)] }));
    const lookup = lookupRecord(3301, rows);
    const limits = { ...DEFAULT_BATCH_LIMITS, maxBytes: 1500 };
    const { manifest, files } = await manifestOf({ bundleId: BUNDLE_ID, limits, lookups: [lookup], endorsements: [], rules: [] });
    expect(manifest.batches.length).toBeGreaterThan(1);
    for (const batch of manifest.batches) expect(batch.bytes).toBeLessThanOrEqual(limits.maxBytes);
    // Each later part depends on the batches of the earlier parts, so import reads the parts in order.
    expect(manifest.batches[1].dependsOn).toEqual([manifest.batches[0].file]);
    const parts = manifest.batches.flatMap((batch) => recordsOf(files, batch.file));
    expect(joinLookupParts(parts)).toEqual({ ok: true, body: lookup.body });
  });

  it("puts a lookup row that is over the size limit alone in a batch of its own", async () => {
    const rows = ["small", "y".repeat(3000), "small"].map((text, index) => ({ rowNumber: index + 1, items: [`K${index}`, text] }));
    const lookup = lookupRecord(3301, rows);
    const limits = { ...DEFAULT_BATCH_LIMITS, maxBytes: 1500 };
    const { manifest, files } = await manifestOf({ bundleId: BUNDLE_ID, limits, lookups: [lookup], endorsements: [], rules: [] });
    const over = manifest.batches.filter((batch) => batchOverLimit(batch, limits));
    expect(over).toHaveLength(1);
    const records = recordsOf(files, over[0].file);
    expect(records.map(({ body }) => (body as { rows: unknown[] }).rows)).toEqual([[rows[1]]]);
    expect(joinLookupParts(manifest.batches.flatMap((batch) => recordsOf(files, batch.file)))).toEqual({ ok: true, body: lookup.body });
  });

  it("keeps the question set in one batch over the size limit, because SchemeServe saves the whole set at once", () => {
    const pages: BundleRecord[] = Array.from({ length: 5 }, (_value, index) => ({ unit: { kind: "page", sourceId: `Page${index}` }, sourceIds: [], body: { text: "z".repeat(1000) } }));
    const batches = planBatches({
      bundleId: BUNDLE_ID,
      limits: { ...DEFAULT_BATCH_LIMITS, maxBytes: 1024 },
      lookups: [],
      endorsements: [],
      questionSet: { records: [{ unit: { kind: "question-set", sourceId: 101 }, sourceIds: [], body: {} }, ...pages], riskGroups: [] },
      rules: [],
    });
    expect(batches.map((batch) => [batch.file, batch.records.length])).toEqual([["question-set-1.json", 6]]);
  });
});

describe("joinLookupParts", () => {
  const part = (index: number, parts: number, rows: unknown[], displayName = "Synth list"): BundleRecord => ({
    unit: { kind: "lookup", sourceId: 3301, part: index, parts },
    sourceIds: [{ path: "dataLookupId", idKind: "lookup", sourceId: 3301 }],
    body: { displayName, organiseDirectory: null, columns: [], rows },
  });

  // A part can hold up to the row limit, 250,000 rows. A spread of so many rows into push() throws RangeError in V8.
  it("joins parts that each hold 250,000 rows", () => {
    const rows = Array.from({ length: DEFAULT_BATCH_LIMITS.maxLookupRows }, (_value, index) => ({ rowNumber: index + 1, items: [`R${index}`] }));
    const joined = joinLookupParts([part(0, 2, rows), part(1, 2, rows)]);
    if (!joined.ok) throw new Error("expected the joined body");
    expect((joined.body as { rows: unknown[] }).rows).toHaveLength(2 * DEFAULT_BATCH_LIMITS.maxLookupRows);
  });

  it("refuses a missing part, a part of another lookup, and parts whose other fields differ", () => {
    expect(joinLookupParts([part(0, 3, [1]), part(2, 3, [3])])).toEqual({ ok: false });
    expect(joinLookupParts([part(0, 2, [1]), { ...part(1, 2, [2]), unit: { kind: "lookup", sourceId: 3302, part: 1, parts: 2 } }])).toEqual({ ok: false });
    expect(joinLookupParts([part(0, 2, [1]), part(1, 2, [2], "Other")])).toEqual({ ok: false });
  });
});

describe("isBatchLimits", () => {
  it("accepts whole positive limits and refuses others", () => {
    expect(isBatchLimits(DEFAULT_BATCH_LIMITS)).toBe(true);
    expect(DEFAULT_BATCH_LIMITS).toEqual({ maxRules: 500, maxBytes: 20 * 1024 * 1024, maxLookupRows: 250000 });
    expect(isBatchLimits({ ...DEFAULT_BATCH_LIMITS, maxRules: 0 })).toBe(false);
    expect(isBatchLimits({ ...DEFAULT_BATCH_LIMITS, maxBytes: 1.5 })).toBe(false);
    expect(isBatchLimits({ ...DEFAULT_BATCH_LIMITS, maxLookupRows: Number.NaN })).toBe(false);
    expect(isBatchLimits({ ...DEFAULT_BATCH_LIMITS, maxBytes: MIN_BATCH_BYTES - 1 })).toBe(false);
    expect(isBatchLimits({ ...DEFAULT_BATCH_LIMITS, maxBytes: MIN_BATCH_BYTES })).toBe(true);
  });

  it("keeps the smallest size limit above the bytes of an empty batch file with a random bundle id and a long name", () => {
    const empty = encodeBatchFile("123e4567-e89b-12d3-a456-426614174000", "endorsements-999999.json", []).byteLength;
    expect(empty).toBeLessThan(MIN_BATCH_BYTES);
  });
});

describe("planBatches dependency order", () => {
  it("refuses a record that needs an item that only a later batch holds, apart from a later part of its own lookup", () => {
    // A lookup record with a slot of a risk group that only the question set holds. The question set comes after the
    // lookups, so the lookup batch would need a later batch.
    const lookup = lookupRecord(3301, [{ rowNumber: 1, items: ["A"] }]);
    const odd: BundleRecord = { ...lookup, sourceIds: [...lookup.sourceIds, { path: "riskGroupId", idKind: "risk-group", sourceId: 11 }] };
    const input: BatchPlanInput = {
      bundleId: BUNDLE_ID,
      limits: DEFAULT_BATCH_LIMITS,
      lookups: [odd],
      endorsements: [],
      questionSet: { records: [{ unit: { kind: "question-set", sourceId: 101 }, sourceIds: [], body: {} }], riskGroups: [11] },
      rules: [],
    };
    expect(() => planBatches(input)).toThrow(BatchOrderError);
    try {
      planBatches(input);
    } catch (error) {
      expect(error).toMatchObject({ file: "lookups-1.json", dependsOn: "question-set-1.json" });
    }
  });
});

// Templates in their own batches. Plan: Task 13. Templates 8401+, with small synthetic base64 text.
describe("planBatches and templates", () => {
  function templateRecord(id: number, base64: string): BundleRecord {
    return {
      unit: { kind: "template", sourceId: id },
      sourceIds: [
        { path: "documentTemplateId", idKind: "template", sourceId: id },
        { path: "schemeId", idKind: "scheme", sourceId: 101 },
      ],
      body: { schemeId: 101, insurerId: 0, name: `Synth template ${id}`, type: "DOCX", file: { fileExtension: "docx", size: (base64.length * 3) / 4, base64 } },
    };
  }

  it("puts the templates after the endorsements and before the question set, and the set and the rules depend on them", () => {
    const set: BundleRecord = {
      unit: { kind: "question-set", sourceId: 101 },
      sourceIds: [{ path: "privacyDocumentTemplateId", idKind: "template", sourceId: 8401, match: "8401", at: 0 }],
      body: { privacyDocumentTemplateId: "8401" },
    };
    const batches = planBatches({
      bundleId: BUNDLE_ID,
      limits: DEFAULT_BATCH_LIMITS,
      lookups: [],
      endorsements: [endorsementRecord(2201, "Body")],
      templates: [templateRecord(8401, "AAAA"), templateRecord(8402, "AAAA")],
      questionSet: { records: [set], riskGroups: [] },
      rules: [
        // A rule that names template 8402 by DocumentName only.
        { record: { unit: { kind: "rule", sourceId: 4001 }, sourceIds: [], body: {} }, endorsements: [], templates: [8402] },
        { record: { unit: { kind: "rule", sourceId: 4002 }, sourceIds: [], body: {} }, endorsements: [] },
      ],
    });
    expect(batches.map((batch) => [batch.file, batch.dependsOn])).toEqual([
      ["endorsements-1.json", []],
      ["templates-1.json", []],
      ["question-set-1.json", ["templates-1.json"]],
      ["rules-1.json", ["templates-1.json"]],
    ]);
  });

  it("counts the base64 text against the size limit, and gives a template larger than the limit its own batch", async () => {
    const big = "A".repeat(4000);
    const input: BatchPlanInput = {
      bundleId: BUNDLE_ID,
      limits: { ...DEFAULT_BATCH_LIMITS, maxBytes: 2000 },
      lookups: [],
      endorsements: [],
      templates: [templateRecord(8401, "AAAA"), templateRecord(8402, big), templateRecord(8403, "AAAA"), templateRecord(8404, "AAAA")],
      rules: [],
    };
    const batches = planBatches(input);
    expect(batches.map((batch) => [batch.file, batch.records.map((record) => record.unit.sourceId)])).toEqual([
      ["templates-1.json", [8401]],
      ["templates-2.json", [8402]],
      ["templates-3.json", [8403, 8404]],
    ]);
    const { manifest } = await manifestOf(input);
    for (const batch of manifest.batches) {
      if (batch.file === "templates-2.json") expect(batch.bytes).toBeGreaterThan(4000);
      else expect(batch.bytes).toBeLessThanOrEqual(2000);
    }
  });
});

describe("planBatches and ratings (slice 12 Task 1)", () => {
  // A rating with a slot for a lookup and a risk group, so that its batch depends on the lookup and the set batches.
  function ratingRecord(id: number, value: string): BundleRecord {
    return {
      unit: { kind: "rating", sourceId: id },
      sourceIds: [
        { path: "riskGroupId", idKind: "risk-group", sourceId: 11 },
        { path: "tables.0.rows.0.actions.0.parameter", idKind: "lookup", sourceId: 3301, match: "3301", at: 5 },
      ],
      body: { ratingId: id, riskGroupId: 11, tables: [{ runIndex: 0, rows: [{ conditions: [], actions: [{ name: "SetRateFromLookup", parameter: "Area|3301", value }] }] }] },
    };
  }

  const set = { records: [{ unit: { kind: "question-set" as const, sourceId: 101 }, sourceIds: [], body: {} }], riskGroups: [11] };

  it("puts the ratings last, after the rules, and each rating batch depends on the lookups and the set that it names", () => {
    const batches = planBatches({
      bundleId: BUNDLE_ID,
      limits: DEFAULT_BATCH_LIMITS,
      lookups: [lookupRecord(3301, [{ rowNumber: 1, items: ["A"] }])],
      endorsements: [],
      questionSet: set,
      rules: [{ record: { unit: { kind: "rule", sourceId: 4001 }, sourceIds: [], body: {} }, endorsements: [] }],
      ratings: [ratingRecord(6101, "1"), ratingRecord(6102, "2")],
    });
    expect(batches.map((batch) => [batch.file, batch.dependsOn])).toEqual([
      ["lookups-1.json", []],
      ["question-set-1.json", []],
      ["rules-1.json", []],
      ["ratings-1.json", ["lookups-1.json", "question-set-1.json"]],
    ]);
  });

  it("gives a rating larger than the size limit its own batch, whole, with no parts", async () => {
    const big = "9".repeat(5000);
    const input: BatchPlanInput = {
      bundleId: BUNDLE_ID,
      limits: { ...DEFAULT_BATCH_LIMITS, maxBytes: 2000, maxLookupRows: 1 },
      lookups: [],
      endorsements: [],
      rules: [],
      ratings: [ratingRecord(6101, "1"), ratingRecord(6102, big), ratingRecord(6103, "1")],
    };
    const batches = planBatches(input);
    expect(batches.map((batch) => [batch.file, batch.records.map((record) => record.unit)])).toEqual([
      ["ratings-1.json", [{ kind: "rating", sourceId: 6101 }]],
      ["ratings-2.json", [{ kind: "rating", sourceId: 6102 }]],
      ["ratings-3.json", [{ kind: "rating", sourceId: 6103 }]],
    ]);
    expect(batches[1].records[0].body).toEqual(ratingRecord(6102, big).body);
    const { manifest, files } = await manifestOf(input);
    expect(manifest.batches.map((batch) => batchOverLimit(batch, input.limits))).toEqual([false, true, false]);
    expect((await checkBundle(files)).problems).toEqual([]);
  });
});
