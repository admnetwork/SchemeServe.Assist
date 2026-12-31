import { describe, expect, it } from "vitest";
import { BLOCKED_UNITS, COLUMNS, keyOf, MANIFEST, RECORDS, RESOLVING, TARGET } from "../../../test/import-plan";
import { joinLookupParts } from "./batch";
import { buildImportPlan, NO_EDITS, planUnitKey, type ImportEdits } from "./import-plan";
import { addEntry, emptyImportMap } from "./import-map";
import { LARGE_LOOKUP_TEXT, LOOKUP_POST_MAX_BYTES, LOOKUP_ROWS_STEP, lookupCreateBytes, manualLookupsOf } from "./large-lookups";
import { buildMappings, columnReadsNeeded, reviewMappings, type MappingChoice, type MappingTarget } from "./mapping";
import type { BundleRecord } from "./types";

// Slice 19 Task 28: a lookup that is too large to send. The tests set a small limit. Synthetic data only.

const part = (rows: unknown[], at?: number, parts?: number): BundleRecord => ({
  unit: { kind: "lookup", sourceId: 6, ...(at === undefined ? {} : { part: at, parts }) },
  sourceIds: [],
  body: { dataLookupId: 6, displayName: 'Synth "é" 😀', organiseDirectory: null, columns: COLUMNS, rows },
});
const rows = (from: number, count: number) => Array.from({ length: count }, (_, at) => ({ rowNumber: from + at, items: [`Zoë, "${from + at}"\n`, null] }));
const wholeBytes = (records: BundleRecord[]) => {
  const joined = records.length === 1 ? { ok: true as const, body: records[0].body } : joinLookupParts(records);
  if (!joined.ok) throw new Error("no join");
  const { dataLookupId: _id, ...body } = joined.body as Record<string, unknown>;
  return new TextEncoder().encode(JSON.stringify(body)).byteLength;
};

describe("lookupCreateBytes", () => {
  it.each([
    ["no row", [part([])]],
    ["one row", [part(rows(1, 1))]],
    ["rows of more than one step", [part(rows(1, 2 * LOOKUP_ROWS_STEP + 3))]],
    ["parts in another order", [part(rows(4, 3), 1, 2), part(rows(1, 3), 0, 2)]],
    ["a part with no row", [part([], 0, 3), part(rows(1, 3), 1, 3), part([], 2, 3)]],
  ])("gives the bytes of the joined create body: %s", (_name, records) => {
    expect(lookupCreateBytes(records)).toBe(wholeBytes(records));
  });

  it("has a limit of 25 MB, under the server default of about 30 MB", () => {
    expect(LOOKUP_POST_MAX_BYTES).toBe(25 * 1024 * 1024);
  });
});

const TOWNS = keyOf("lookup", 5);
const TOWNS_BYTES = lookupCreateBytes(RECORDS.filter(({ unit }) => unit.kind === "lookup" && unit.sourceId === 5));

function planWith(lookupPostMaxBytes: number, { choices = [], edits = {}, map }: { choices?: [string, MappingChoice][]; edits?: Partial<ImportEdits>; map?: ReturnType<typeof emptyImportMap> } = {}) {
  const target = { ...TARGET, lookupPostMaxBytes };
  const review = reviewMappings(buildMappings(MANIFEST, RECORDS, target), new Map([...RESOLVING, ...choices]), target);
  const plan = buildImportPlan({ manifest: MANIFEST, records: RECORDS, review, environment: "dev", targetInsurers: TARGET.insurers, settingsReadable: true, edits: { ...NO_EDITS, leftOutUnits: BLOCKED_UNITS, ...edits }, ...(map ? { map } : {}) });
  return { review, plan, towns: review.mappings.find(({ key }) => key === TOWNS)! };
}
const keys = (plan: ReturnType<typeof planWith>["plan"]) => plan.steps.map(({ key }) => key);
const check = (plan: ReturnType<typeof planWith>["plan"], id: string) => plan.checks.find((item) => item.id === id);

describe("The review and the plan", () => {
  it("sends the rows of a lookup at the limit", () => {
    const { plan, towns } = planWith(TOWNS_BYTES);
    expect(towns.tooLarge).toBeUndefined();
    expect(towns.create).toEqual({ kind: "lookup" });
    expect(keys(plan)).toEqual(expect.arrayContaining(["lookups:lookups-1.json", "lookups:lookups-2.json"]));
    expect(plan.largeLookups).toBeUndefined();
    expect(check(plan, "import:large-lookups")?.state).toBe("passed");
  });

  it("creates a lookup one byte over the limit empty, and no step adds its rows", () => {
    const { plan, towns } = planWith(TOWNS_BYTES - 1);
    expect(towns.tooLarge).toEqual({ bytes: TOWNS_BYTES });
    expect(towns.create).toEqual({ kind: "empty-lookup", columns: COLUMNS, manual: true });
    expect(towns.reason).toBe("No lookup with this name on dev.");
    expect(keys(plan)).toContain("empty-lookups");
    expect(keys(plan).filter((key) => key.startsWith("lookups:"))).toEqual([]);
    // It is a warning, not a block, and the units that use the lookup stay in the import.
    const found = check(plan, "import:large-lookups");
    expect(found).toMatchObject({ level: "warn", state: "failed" });
    expect(found?.findings).toHaveLength(1);
    expect(found?.findings[0].message).toContain("Lookup Synth Towns (2 rows, 0.0 MB): Assist creates it empty, and you upload its rows in SchemeServe after the import. Used by ");
    expect(check(plan, "import:empty-lookups")?.findings.map(({ message }) => message).join()).not.toContain("Synth Towns");
    expect(plan.leftOut.map(({ key }) => key)).toEqual(planWith(TOWNS_BYTES).plan.leftOut.map(({ key }) => key));
    expect(plan.largeLookups).toMatchObject([{ key: TOWNS, name: "Synth Towns", rows: 2, bytes: TOWNS_BYTES }]);
    expect(LARGE_LOOKUP_TEXT.beforeConfirm(plan.largeLookups!)).toMatch(/^1 lookup is too large for Assist to send: Synth Towns \(2 rows, 0\.0 MB\)\. Assist creates it empty/);
  });

  it("does not create the empty lookup when the person leaves the lookup out", () => {
    const { plan } = planWith(TOWNS_BYTES - 1, { edits: { leftOutUnits: [...BLOCKED_UNITS, planUnitKey({ kind: "lookup", sourceId: 5 })] } });
    expect(plan.largeLookups).toBeUndefined();
  });

  it("maps a large lookup to one on the target as before", () => {
    const { plan, towns } = planWith(TOWNS_BYTES - 1, { choices: [[TOWNS, { kind: "use", target: TARGET.lookups[1] }]] });
    expect(towns.create).toBeUndefined();
    expect(plan.largeLookups).toBeUndefined();
  });

  it("has no step and no warning for a large lookup that an earlier run created", () => {
    const map = addEntry(emptyImportMap(MANIFEST.bundleId, "dev"), { key: TOWNS, idKind: "lookup", sourceId: 5, name: "Synth Towns", targetId: 2005, how: "created" });
    const { plan } = planWith(TOWNS_BYTES - 1, { map });
    expect(keys(plan).filter((key) => key.startsWith("lookups:"))).toEqual([]);
    expect(plan.largeLookups).toBeUndefined();
  });
});

describe("manualLookupsOf", () => {
  const entry = { key: TOWNS, idKind: "lookup" as const, sourceId: 5, name: "Synth Towns", targetId: 2005 };
  const mapWith = (how: "created" | "matched") => addEntry(emptyImportMap(MANIFEST.bundleId, "dev"), { ...entry, how });
  const list = (map = mapWith("created"), now?: number, choices: [string, MappingChoice][] = [], limit = TOWNS_BYTES - 1) => manualLookupsOf(planWith(limit, { choices }).review.mappings, map, () => now);

  it("lists a lookup that an import created empty for its size, until the target has the rows of the bundle", () => {
    expect(list()).toMatchObject([{ name: "Synth Towns", targetId: 2005, rows: 2 }]);
    expect(list(undefined, 0)).toMatchObject([{ rowsNow: 0 }]);
    expect(list(undefined, 1)).toMatchObject([{ rowsNow: 1 }]);
    expect(list(undefined, 2)).toEqual([]);
  });

  it("does not list a lookup below the limit, one that is not on the target, and one that the person emptied", () => {
    expect(list(undefined, 0, [], TOWNS_BYTES)).toEqual([]);
    expect(list(emptyImportMap(MANIFEST.bundleId, "dev"))).toEqual([]);
    expect(list(undefined, 0, [[TOWNS, { kind: "create", empty: true }]])).toEqual([]);
  });

  // The review found this: the create gave a 500, the lookup was there later, and the next mapping matched it by name.
  describe("with a lookup of the same name on the target", () => {
    const on = (id: number, name = "Synth Towns"): MappingTarget => ({ ...TARGET, lookupPostMaxBytes: TOWNS_BYTES - 1, lookups: [...TARGET.lookups, { id, name }], lookupColumns: new Map([...TARGET.lookupColumns, [id, COLUMNS], [1099, COLUMNS]]) });
    const listOn = (target: MappingTarget, map: ReturnType<typeof mapWith> | undefined, now?: number, choices: [string, MappingChoice][] = []) =>
      manualLookupsOf(reviewMappings(buildMappings(MANIFEST, RECORDS, target), new Map(choices), target).mappings, map, () => now);

    it("lists a matched lookup when its row count differs from the bundle, with a map and with a lost map", () => {
      for (const map of [mapWith("matched"), undefined]) {
        expect(listOn(on(2005), map, 0)).toMatchObject([{ targetId: 2005, rows: 2, rowsNow: 0 }]);
        expect(listOn(on(2005), map, 2)).toEqual([]);
      }
    });

    it("lists it with no count when Assist does not know the count", () => {
      const [found] = listOn(on(2005), mapWith("matched"));
      expect(found).toMatchObject({ targetId: 2005, rows: 2 });
      expect(found).not.toHaveProperty("rowsNow");
    });

    it("does not list a lookup that the person mapped to another one", () => {
      const other = { id: 1099, name: "Synth Other" };
      expect(listOn(on(2005), undefined, 0, [[TOWNS, { kind: "use", target: other }]])).toEqual([]);
      // A later session has the choice in the import map only.
      const map = addEntry(emptyImportMap(MANIFEST.bundleId, "dev"), { ...entry, targetId: 1099, how: "matched" });
      expect(listOn(on(2005), map, 0)).toEqual([]);
      expect(listOn({ ...TARGET, lookupPostMaxBytes: TOWNS_BYTES - 1 }, map, 0)).toEqual([]);
    });
  });

  describe("when the batches of the lookup are not loaded", () => {
    const FILES = ["lookups-1.json", "lookups-2.json"];
    const records = RECORDS.filter(({ unit }) => unit.kind !== "lookup");
    const manifest = { ...MANIFEST, batches: MANIFEST.batches.map((batch) => ({ ...batch, bytes: 100 })) };
    const target = (limit: number): MappingTarget => ({ ...TARGET, lookupPostMaxBytes: limit, lookups: [...TARGET.lookups, { id: 2005, name: "Synth Towns" }], lookupColumns: new Map([[2005, COLUMNS]]) });
    const listOf = (now: number | undefined, limit = 150, map = mapWith("created")) => manualLookupsOf(reviewMappings(buildMappings(manifest, records, target(limit)), new Map(), target(limit)).mappings, map, () => now);

    it("lists a lookup with no row on the target, and names the batches to load", () => {
      expect(listOf(0)).toMatchObject([{ name: "Synth Towns", targetId: 2005, rowsNow: 0, notLoaded: FILES }]);
      expect(listOf(0)[0]).not.toHaveProperty("rows");
      expect(listOf(undefined)).toMatchObject([{ notLoaded: FILES }]);
    });

    it("does not list one with rows, one that is not in the import map, and one whose batches are below the limit", () => {
      expect(listOf(2)).toEqual([]);
      expect(listOf(0, 150, emptyImportMap(MANIFEST.bundleId, "dev"))).toEqual([]);
      expect(listOf(0, 200)).toEqual([]);
    });

    it("reads the row count of such a lookup", () => {
      expect(columnReadsNeeded(manifest, target(150).lookups, records, 150)).toContain(2005);
      expect(columnReadsNeeded(manifest, target(200).lookups, records, 200)).not.toContain(2005);
    });
  });
});
