import { describe, expect, it } from "vitest";
import { fakeCore, type Failure, type Row } from "../../../test/fake-core";
import { json } from "../../../test/fake-fetch";
import { BLOCKED_UNITS, COLUMNS, MANIFEST, RECORDS, RESOLVING, TARGET } from "../../../test/import-plan";
import { addEntry, emptyImportMap, entryOf, type ImportMap } from "../../domain/bundle/import-map";
import { buildImportPlan, importProposal, NO_EDITS } from "../../domain/bundle/import-plan";
import { lookupCreateBytes, manualLookupsOf } from "../../domain/bundle/large-lookups";
import { buildMappings, mappingKey, reviewMappings, type MappingTarget } from "../../domain/bundle/mapping";
import type { BundleRecord, Manifest, ManifestUnit } from "../../domain/bundle/types";
import { runSteps } from "../useConfirm";
import { importRuns, STEP_TEXT, type MissingItem } from "./import-steps";

// Slice 19 Task 28: an import with a lookup that is too large to send (Synth Towns, in two parts). The tests set a small
// limit. Every value is synthetic.

const TOWNS = mappingKey("lookup", 5);
const TOWNS_BYTES = lookupCreateBytes(RECORDS.filter(({ unit }) => unit.kind === "lookup" && unit.sourceId === 5));
const SMALL: Partial<MappingTarget> = { lookupPostMaxBytes: TOWNS_BYTES - 1 };

type Core = ReturnType<typeof fakeCore>;
const targetOf = (core: Core, change: Partial<MappingTarget>): MappingTarget => {
  const list = (store: Map<number, Row>) => [...store].map(([id, { name, displayName }]) => ({ id, name: String(name ?? displayName) }));
  return { ...TARGET, insurers: list(core.insurers), lookups: list(core.lookups), lookupColumns: new Map([...core.lookups].map(([id, { columns }]) => [id, columns as unknown[]])), ...change };
};

// One Confirm, with a new mapping of the bundle to the present target. `skip` leaves out steps.
async function confirm(core: Core, { map = emptyImportMap(MANIFEST.bundleId, "dev"), planMap = map, change = SMALL, target = targetOf(core, change), records = RECORDS, manifest = MANIFEST, skip = () => false }: { map?: ImportMap; planMap?: ImportMap; change?: Partial<MappingTarget>; target?: MappingTarget; records?: BundleRecord[]; manifest?: Manifest; skip?: (key: string) => boolean } = {}) {
  const review = reviewMappings(buildMappings(manifest, records, target), new Map(RESOLVING), target);
  const schemeInsurers = map.entries.some(({ idKind }) => idKind === "scheme") ? [...core.insurers.keys()] : undefined;
  const plan = buildImportPlan({ manifest, records, review, environment: "dev", targetInsurers: target.insurers, settingsReadable: true, edits: { ...NO_EDITS, leftOutUnits: BLOCKED_UNITS }, map: planMap, ...(schemeInsurers ? { schemeInsurers } : {}) });
  const proposal = importProposal(plan, { manifest, accountId: 4471, sources: [], notRead: [] });
  const missing: MissingItem[] = [];
  const rows = new Map<number, number>();
  const before = core.posts.length;
  const runs = importRuns({
    readOnly: false,
    writes: core.api,
    reads: core.api,
    plan,
    manifest,
    records,
    review,
    target,
    map,
    onMap: () => true,
    onMissing: (item) => missing.push(item),
    onLookupRows: (id, count) => rows.set(id, count),
    settingsReadable: true,
    sleep: () => Promise.resolve(),
  });
  if (!runs.ok) throw new Error(runs.reason);
  const { result } = await runSteps(proposal.change.steps, runs.runs, (step) => step.included && !skip(plan.steps.find(({ n }) => n === step.n)!.key));
  return { plan, result, missing, rows, map: runs.map(), posts: core.posts.slice(before), manual: manualLookupsOf(review.mappings, runs.map(), (id) => rows.get(id)) };
}
// The states of the steps that the import includes. Publish is off by default.
const states = ({ plan, result }: Awaited<ReturnType<typeof confirm>>) => [...new Set(result.steps.filter(({ n }) => plan.steps.find((step) => step.n === n)?.included).map(({ state }) => state))];
const names = (posts: Core["posts"]) => posts.filter(({ path }) => path === "/datalookups/").map(({ body }) => String(body.displayName)).sort();
const paths = (posts: Core["posts"]) => new Set(posts.map(({ path }) => path.replace(/\d+/g, "{id}")));

describe("An import with a lookup that is too large to send", () => {
  it("creates the lookup empty in one write, with no upload, and runs each other step", async () => {
    const core = fakeCore();
    const run = await confirm(core);
    expect(states(run)).toEqual(["done"]);
    const towns = run.posts.filter(({ body }) => body.displayName === "Synth Towns");
    expect(towns.map(({ path, body }) => [path, body])).toEqual([["/datalookups/", { displayName: "Synth Towns", organiseDirectory: null, columns: COLUMNS, rows: [] }]]);
    expect(run.posts.some(({ path }) => path.includes("fromfile"))).toBe(false);
    expect([...paths(run.posts)]).toEqual(expect.arrayContaining(["/questionsets/scheme/{id}/", "/rules/"]));
    const id = entryOf(run.map, TOWNS)?.targetId;
    expect(entryOf(run.map, TOWNS)).toMatchObject({ how: "created" });
    expect(run.manual).toMatchObject([{ name: "Synth Towns", targetId: id, rows: 2, rowsNow: 0 }]);
    // The question that uses the lookup has the new id.
    const set = run.posts.find(({ path }) => /^\/questionsets\/scheme\/\d+\/$/.test(path))!.body;
    expect(JSON.stringify(set)).toContain(`"fileLookup":"${id}"`);
  });

  it("creates nothing twice after the person uploads the rows, does not call the lookup missing, and keeps the rows", async () => {
    const core = fakeCore();
    const first = await confirm(core);
    const id = entryOf(first.map, TOWNS)!.targetId;
    const uploaded = [{ rowNumber: 1, items: ["A"] }, { rowNumber: 2, items: ["B"] }];
    core.lookups.set(id, { ...core.lookups.get(id), rows: uploaded });
    const later = await confirm(core, { map: first.map });
    expect(names(later.posts)).toEqual([]);
    expect(later.posts.filter(({ path }) => ["/schemes/", "/endorsements/", "/rules/", "/insurers/"].includes(path))).toEqual([]);
    expect(later.missing).toEqual([]);
    expect(states(later).filter((state) => state !== "done")).toEqual([]);
    expect(core.lookups.get(id)?.rows).toEqual(uploaded);
  });

  it("continues the import that stopped at the large lookups, and creates nothing twice", async () => {
    const core = fakeCore();
    // The earlier run made the insurer, the scheme, the small lookups, the endorsements, and the templates. The large lookup
    // stopped it before the question set and the rules. No entry of the map names that lookup.
    const first = await confirm(core, { skip: (key) => /^(empty-lookups|question-set|publish|rules)/.test(key) });
    expect(entryOf(first.map, TOWNS)).toBeUndefined();
    expect(entryOf(first.map, mappingKey("endorsement", 21))).toBeDefined();
    // One small lookup is there from that run.
    const flood = 71001;
    core.lookups.set(flood, { dataLookupId: flood, displayName: "Synth Flood", columns: COLUMNS, rows: [] });
    const map = addEntry(first.map, { key: mappingKey("lookup", 14), idKind: "lookup", sourceId: 14, name: "Synth Flood", targetId: flood, how: "created" });

    const second = await confirm(core, { map });
    expect(names(second.posts)).toEqual(["Synth Towns"]);
    expect([...paths(second.posts)].filter((path) => ["/insurers/", "/schemes/", "/endorsements/", "/documenttemplates/"].includes(path))).toEqual([]);
    expect([...paths(second.posts)]).toEqual(expect.arrayContaining(["/questionsets/scheme/{id}/", "/rules/"]));
    expect(states(second).filter((state) => state !== "done")).toEqual([]);
    expect(second.missing).toEqual([]);
    expect(second.manual.map(({ name }) => name)).toEqual(["Synth Towns"]);

    const third = await confirm(core, { map: second.map });
    expect(names(third.posts)).toEqual([]);
  });

  it("does not create the empty lookup when a lookup with the name is there and no map names it", async () => {
    const core = fakeCore();
    const target = targetOf(core, SMALL);
    core.lookups.set(80011, { dataLookupId: 80011, displayName: "Synth Towns", columns: COLUMNS, rows: [] });
    const run = await confirm(core, { change: target });
    expect(run.posts.filter(({ body }) => body.displayName === "Synth Towns")).toEqual([]);
    expect(states(run)).toContain("outcome unknown");
  });
});

describe("An empty lookup in the import map", () => {
  // The person presses Confirm again on the same review, after a later step failed.
  it("keeps the rows that the person uploaded, and does not compare them with 0", async () => {
    const core = fakeCore();
    const target = targetOf(core, SMALL);
    const first = await confirm(core, { target });
    const id = entryOf(first.map, TOWNS)!.targetId;
    core.lookups.set(id, { ...core.lookups.get(id), rows: [{ rowNumber: 1, items: ["A"] }, { rowNumber: 2, items: ["B"] }] });
    const again = await confirm(core, { target, map: first.map, planMap: emptyImportMap(MANIFEST.bundleId, "dev") });
    const step = again.result.steps.find(({ n }) => again.plan.steps.find((item) => item.n === n)?.key === "empty-lookups");
    expect(step?.state).toBe("done");
    expect(step?.message).not.toMatch(/the bundle has 0/);
    expect(again.rows.get(id)).toBe(2);
    expect(again.manual).toEqual([]);
  });

  it("is in the list when the create gave a 500 and the next mapping found the lookup by name", async () => {
    let fails = true;
    const core = fakeCore((method, path, body) => (fails && method === "POST" && path === "/datalookups/" && body?.displayName === "Synth Towns" ? json(500, {}) : undefined));
    const first = await confirm(core);
    expect(entryOf(first.map, TOWNS)).toBeUndefined();
    fails = false;
    core.lookups.set(80012, { dataLookupId: 80012, displayName: "Synth Towns", columns: COLUMNS, rows: [] });
    const second = await confirm(core, { map: first.map });
    expect(states(second)).toEqual(["done"]);
    expect(entryOf(second.map, TOWNS)).toMatchObject({ how: "matched", targetId: 80012 });
    expect(second.manual).toMatchObject([{ targetId: 80012 }]);
  });
});

// A row with fewer items than columns. Core drops such a row and gives no error (DataLookupsApi/DAL/DataLookupDb.cs:352-361).
describe("A lookup below the limit", () => {
  it("fails the step and names both counts when SchemeServe drops a row, and the map keeps the lookup", async () => {
    const dropOne: Failure = (method, path, body) => {
      if (method !== "POST" || path !== "/datalookups/" || body?.displayName !== "Synth Towns") return undefined;
      const record = { ...body, dataLookupId: 80009, rows: (body.rows as unknown[]).slice(1) };
      core.lookups.set(80009, record);
      return json(200, record);
    };
    const core = fakeCore(dropOne);
    const run = await confirm(core, { change: { lookupPostMaxBytes: TOWNS_BYTES } });
    const step = run.result.steps.find(({ state }) => state === "failed");
    expect(step?.message).toContain(STEP_TEXT.rowCount("Synth Towns", 2, 1));
    expect(entryOf(run.map, TOWNS)?.targetId).toBe(80009);
    expect(run.posts.filter(({ body }) => body.displayName === "Synth Towns").map(({ body }) => (body.rows as unknown[]).length)).toEqual([2]);
  });

  it("creates the lookups after a lookup with a dropped row", async () => {
    const second: BundleRecord = { unit: { kind: "lookup", sourceId: 8 }, sourceIds: [{ path: "dataLookupId", idKind: "lookup", sourceId: 8 }], body: { displayName: "Synth Bands", organiseDirectory: null, columns: COLUMNS, rows: [["C"]] } };
    const manifest: Manifest = {
      ...MANIFEST,
      units: [...MANIFEST.units, { kind: "lookup", sourceId: 8, batch: "lookups-1.json" } as ManifestUnit],
      references: [...MANIFEST.references, { kind: "lookup", sourceId: 8, name: "Synth Bands", held: true }],
    };
    const core = fakeCore((method, path, body) => {
      if (method !== "POST" || path !== "/datalookups/" || body?.displayName !== "Synth Towns") return undefined;
      const record = { ...body, dataLookupId: 80009, rows: (body.rows as unknown[]).slice(1) };
      core.lookups.set(80009, record);
      return json(200, record);
    });
    const at = RECORDS.findIndex(({ unit }) => unit.kind !== "lookup");
    const run = await confirm(core, { change: {}, manifest, records: [...RECORDS.slice(0, at), second, ...RECORDS.slice(at)] });
    const order = run.posts.filter(({ path }) => path === "/datalookups/").map(({ body }) => String(body.displayName));
    expect(order.indexOf("Synth Bands")).toBeGreaterThan(order.indexOf("Synth Towns"));
    expect(order.indexOf("Synth Towns")).toBeGreaterThanOrEqual(0);
    expect(entryOf(run.map, mappingKey("lookup", 8))).toMatchObject({ how: "created" });
    const step = run.result.steps.find(({ state }) => state === "failed");
    expect(step?.message).toContain(STEP_TEXT.rowCount("Synth Towns", 2, 1));
    expect(step?.message).not.toContain(STEP_TEXT.rowCount("Synth Bands", 1, 1));
  });
});
