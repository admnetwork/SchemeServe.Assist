import { describe, expect, it } from "vitest";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { BLOCKED_UNITS, COLUMNS, MANIFEST, OFFSET, RECORDS, RESOLVING, TARGET } from "../../../test/import-plan";
import { createApiClient } from "../../client/api";
import { openCookieSession } from "../../client/cookie-session";
import { buildImportPlan, importProposal, NO_EDITS, planUnitKey, type ImportEdits } from "../../domain/bundle/import-plan";
import { emptyImportMap, entryOf, type ImportMap } from "../../domain/bundle/import-map";
import { buildMappings, mappingKey, reviewMappings } from "../../domain/bundle/mapping";
import type { BundleRecord, Manifest, ManifestUnit } from "../../domain/bundle/types";
import { runSteps } from "../useConfirm";
import { importRuns, STEP_TEXT } from "./import-steps";

// Slice 7 Task 10: the steps for insurers, the scheme, lookups, and endorsements. A fake Core on dev gives every new
// record an id far from every source id, and the target items of the fixture differ from their source ids by OFFSET.
// So a leaked source id fails a test. Every value here is synthetic.

type Row = Record<string, unknown>;
type Failure = (method: string, path: string, body: Row | undefined) => Response | undefined;

const SOURCE_IDS = new Set([0, 3, 5, 6, 7, 9, 11, 12, 14, 16, 21, 22, 31, 501, 900].filter((id) => id !== 0));

function makeSession() {
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
  if (!opened.ok) throw new Error("no session");
  return opened.session;
}

// A fake Core with the target of the fixture: insurers 1007 and 1050, lookups 1003 and 1099.
function fakeCore(fail: Failure = () => undefined) {
  const insurers = new Map<number, Row>([
    [7 + OFFSET, { insurerId: 7 + OFFSET, name: "Synth Insurer" }],
    [50 + OFFSET, { insurerId: 50 + OFFSET, name: "Other Re" }],
  ]);
  const schemes = new Map<number, Row>();
  const lookups = new Map<number, Row>([
    [3 + OFFSET, { dataLookupId: 3 + OFFSET, displayName: "Synth Postcodes", columns: COLUMNS, rows: [] }],
    [99 + OFFSET, { dataLookupId: 99 + OFFSET, displayName: "Synth Other", columns: COLUMNS, rows: [] }],
  ]);
  const endorsements = new Map<number, Row>();
  let next = 70001;
  const posts: { path: string; body: Row }[] = [];
  const page = (items: Row[]) => json(200, { skip: 0, size: 100, totalItemCount: items.length, items });
  const fake = fakeFetch(async (url, init) => {
    const { pathname, searchParams } = new URL(url);
    const method = init.method ?? "GET";
    const body = init.body === undefined ? undefined : (JSON.parse(String(init.body)) as Row);
    const failed = fail(method, pathname, body);
    if (method === "POST" && body) posts.push({ path: pathname, body });
    if (failed) return failed;
    const one = (store: Map<number, Row>, id: string) => {
      const record = store.get(Number(id));
      return record ? json(200, record) : json(404, {});
    };
    let match: RegExpExecArray | null;
    if (method === "POST") {
      const id = next++;
      if (!body) return json(400, {});
      if (pathname === "/insurers/") insurers.set(id, { ...body, insurerId: id });
      else if (pathname === "/schemes/") schemes.set(id, { ...body, schemeId: id, accountId: 4471 });
      else if (pathname === "/datalookups/") lookups.set(id, { ...body, dataLookupId: id });
      else if (pathname === "/endorsements/") endorsements.set(id, { ...body, endorsementLibId: id });
      else return json(404, {});
      const store = { "/insurers/": insurers, "/schemes/": schemes, "/datalookups/": lookups, "/endorsements/": endorsements }[pathname];
      return json(200, store?.get(id));
    }
    if ((match = /^\/insurers\/(\d+)$/.exec(pathname))) return one(insurers, match[1]);
    if ((match = /^\/schemes\/(\d+)$/.exec(pathname))) return one(schemes, match[1]);
    if ((match = /^\/endorsements\/(\d+)$/.exec(pathname))) return one(endorsements, match[1]);
    if ((match = /^\/datalookups\/(\d+)$/.exec(pathname))) {
      const record = lookups.get(Number(match[1]));
      if (!record) return json(404, {});
      const rows = record.rows as unknown[];
      const size = Number(searchParams.get("Size") ?? rows.length);
      return json(200, { ...record, rows: rows.slice(0, size), ...(rows.length > 0 ? { rowCount: rows.length } : {}) });
    }
    if (pathname === "/schemes/") {
      const search = (searchParams.get("Search") ?? "").toLowerCase();
      return page([...schemes.values()].filter((item) => String(item.name).toLowerCase().includes(search)).map(({ schemeId, name }) => ({ schemeId, name })));
    }
    if (pathname === "/datalookups/") {
      const search = (searchParams.get("search") ?? "").toLowerCase();
      return page([...lookups.values()].filter((item) => String(item.displayName).toLowerCase().includes(search)).map(({ dataLookupId, displayName }) => ({ dataLookupId, displayName })));
    }
    if (pathname === "/endorsements/") {
      const scheme = Number(searchParams.get("Schemes"));
      return page([...endorsements.values()].filter((item) => item.schemeId === scheme));
    }
    return json(404, {});
  });
  const api = createApiClient(makeSession(), { fetch: fake.fetch });
  return { api, fake, posts, insurers, schemes, lookups, endorsements };
}

// The fixture of Task 8 with a whole held lookup 6 in lookups-1.json. The split lookup 5 is left out, with the units
// that the plan blocks.
const RATES: BundleRecord = {
  unit: { kind: "lookup", sourceId: 6 },
  sourceIds: [{ path: "dataLookupId", idKind: "lookup", sourceId: 6 }],
  body: { displayName: "Synth Rates", organiseDirectory: null, columns: COLUMNS, rows: [{ rowNumber: 1, items: ["A1"] }, { rowNumber: 2, items: ["B2"] }] },
};
const RECORDS_6 = [RATES, ...RECORDS];
const MANIFEST_6: Manifest = {
  ...MANIFEST,
  units: [{ kind: "lookup", sourceId: 6, batch: "lookups-1.json" } as ManifestUnit, ...MANIFEST.units],
  references: [...MANIFEST.references, { kind: "lookup", sourceId: 6, name: "Synth Rates", held: true }],
};
const LEFT_OUT = [...BLOCKED_UNITS, planUnitKey({ kind: "lookup", sourceId: 5 })];

function setup(edits: Partial<ImportEdits> = {}, records: BundleRecord[] = RECORDS_6, manifest: Manifest = MANIFEST_6) {
  const review = reviewMappings(buildMappings(manifest, records, TARGET), new Map(RESOLVING), TARGET);
  const plan = buildImportPlan({ manifest, records, review, environment: "dev", targetInsurers: TARGET.insurers, edits: { ...NO_EDITS, leftOutUnits: LEFT_OUT, ...edits } });
  const proposal = importProposal(plan, { manifest, accountId: 4471, sources: [], notRead: [] });
  return { review, plan, proposal, manifest, records };
}

async function run(core: ReturnType<typeof fakeCore>, setupResult = setup(), map: ImportMap = emptyImportMap(MANIFEST.bundleId, "dev")) {
  const saved: ImportMap[] = [];
  const progress: string[] = [];
  const built = importRuns({
    writes: core.api,
    reads: core.api,
    plan: setupResult.plan,
    manifest: setupResult.manifest,
    records: setupResult.records,
    review: setupResult.review,
    map,
    onMap: (next) => saved.push(next),
    onProgress: (item) => progress.push(`${item.n} ${item.done}/${item.total}`),
  });
  if (!built.ok) throw new Error(built.reason);
  const { result } = await runSteps(setupResult.proposal.change.steps, built.runs, (step) => step.included);
  const stateOf = (key: string) => {
    const step = setupResult.plan.steps.find((item) => item.key === key);
    return result.steps.find((item) => item.n === step?.n);
  };
  return { result, saved, progress, map: built.map(), stateOf, runs: built.runs };
}

// Every id-like value of every POST body.
function idValues(value: unknown, key = "", into: number[] = []): number[] {
  if (Array.isArray(value)) for (const item of value) idValues(item, key, into);
  else if (typeof value === "object" && value !== null) for (const [name, item] of Object.entries(value)) idValues(item, name, into);
  else if (/(?:Id|Ids|^insurers)$/.test(key) && (typeof value === "number" || (typeof value === "string" && /^\d+$/.test(value)))) into.push(Number(value));
  return into;
}

describe("importRuns: a whole run", () => {
  it("is ready on the fixture", () => {
    expect(setup().plan.ready).toBe(true);
  });

  it("creates the insurer, the scheme, the lookups, and the endorsements in order, with no source id in any write body", async () => {
    const core = fakeCore();
    const { result, stateOf } = await run(core);
    expect(core.posts.map(({ path }) => path)).toEqual(["/insurers/", "/schemes/", "/datalookups/", "/datalookups/", "/endorsements/", "/endorsements/"]);
    for (const { path, body } of core.posts) {
      for (const id of idValues(body)) expect(SOURCE_IDS.has(id) && id !== 4, `${path} ${id}`).toBe(false);
    }
    expect(stateOf("insurers")?.state).toBe("done");
    expect(stateOf("scheme")?.state).toBe("done");
    expect(stateOf("empty-lookups")?.state).toBe("done");
    expect(stateOf("lookups:lookups-1.json")?.state).toBe("done");
    expect(stateOf("endorsements:endorsements-1.json")?.state).toBe("done");
    expect(result.readBack.length).toBeGreaterThan(0);
    expect(result.readBack.filter(({ matches }) => !matches)).toEqual([]);
  });

  it("creates the scheme with the chosen insurers, the same primary category, and no source id", async () => {
    const core = fakeCore();
    const { map } = await run(core);
    const scheme = core.posts.find(({ path }) => path === "/schemes/")?.body;
    const created = entryOf(map, mappingKey("insurer", 9))?.targetId;
    expect(scheme).toEqual({ name: "Synth Home", primaryCategoryId: 4, insurers: [7 + OFFSET, created], colourRef: "" });
    expect(scheme).not.toHaveProperty("schemeId");
    expect(scheme).not.toHaveProperty("accountId");
  });

  it("creates the endorsements under the new scheme and the mapped insurers", async () => {
    const core = fakeCore();
    const { map } = await run(core);
    const schemeId = entryOf(map, mappingKey("scheme", 501))?.targetId;
    const bodies = core.posts.filter(({ path }) => path === "/endorsements/").map(({ body }) => body);
    expect(bodies.map(({ schemeId: id, insurerId, identifier }) => [id, insurerId, identifier])).toEqual([
      [schemeId, 7 + OFFSET, "END1"],
      [schemeId, entryOf(map, mappingKey("insurer", 9))?.targetId, "END2"],
    ]);
  });

  it("uses the matched lookup again, creates the held lookup with its rows, and the reference-only lookup with its columns and no rows", async () => {
    const core = fakeCore();
    const { map } = await run(core);
    const lookupBodies = core.posts.filter(({ path }) => path === "/datalookups/").map(({ body }) => body);
    expect(lookupBodies.map(({ displayName }) => displayName).sort()).toEqual(["Synth Flood", "Synth Rates"]);
    expect(lookupBodies.find(({ displayName }) => displayName === "Synth Flood")).toEqual({ displayName: "Synth Flood", organiseDirectory: null, columns: COLUMNS, rows: [] });
    expect(lookupBodies.find(({ displayName }) => displayName === "Synth Rates")?.rows).toHaveLength(2);
    expect(entryOf(map, mappingKey("lookup", 3))).toMatchObject({ targetId: 3 + OFFSET, how: "matched" });
    expect(entryOf(map, mappingKey("lookup", 6))).toMatchObject({ how: "created" });
  });

  it("puts each new id in the import map before the next write, and saves the map each time", async () => {
    const core = fakeCore();
    const { saved, map } = await run(core);
    // The map saves once for the matched items, then once for each of the six creates.
    expect(saved).toHaveLength(7);
    expect(saved[1].entries.some(({ key }) => key === mappingKey("insurer", 9))).toBe(true);
    expect(saved[2].entries.some(({ key }) => key === mappingKey("scheme", 501))).toBe(true);
    for (const entry of map.entries) expect(Object.keys(entry).sort()).toEqual(["how", "idKind", "key", "name", "sourceId", "targetId"]);
  });

  it("shows the progress of each step by count", async () => {
    const { progress } = await run(fakeCore());
    expect(progress).toEqual(expect.arrayContaining(["1 0/1", "1 1/1", "6 0/2", "6 2/2"]));
  });

  it("does not run the question set, Publish, or the rules, which come in a later task", async () => {
    const core = fakeCore();
    const { stateOf, runs } = await run(core);
    const { plan } = setup();
    for (const key of ["question-set:question-set-1.json", "rules:rules-1.json"]) {
      expect(stateOf(key)?.state, key).toBe("not run");
      const index = plan.steps.findIndex((step) => step.key === key);
      expect(await runs[index].run(), key).toEqual({ state: "not run", message: STEP_TEXT.laterTask });
    }
    expect(core.posts.some(({ path }) => path.startsWith("/questionsets") || path.startsWith("/rules"))).toBe(false);
  });
});

describe("importRuns: a failure part way", () => {
  it("stops the step at a failed endorsement, lists what exists, and runs no dependent step", async () => {
    let endorsementPosts = 0;
    const core = fakeCore((method, path) => (method === "POST" && path === "/endorsements/" && ++endorsementPosts === 2 ? json(500, {}) : undefined));
    const { stateOf, map } = await run(core);
    const step = stateOf("endorsements:endorsements-1.json");
    expect(step?.state).toBe("outcome unknown");
    expect(step?.message).toMatch(/END1/);
    expect(step?.message).toMatch(/END2/);
    expect(entryOf(map, mappingKey("endorsement", 21))).toBeDefined();
    expect(entryOf(map, mappingKey("endorsement", 22))).toBeUndefined();
  });

  it("continues from the import map on a second run and creates nothing again", async () => {
    let endorsementPosts = 0;
    const core = fakeCore((method, path) => (method === "POST" && path === "/endorsements/" && ++endorsementPosts === 2 ? json(500, {}) : undefined));
    const first = await run(core);
    const before = core.posts.length;
    const second = await run(core, setup(), first.map);
    const again = core.posts.slice(before);
    expect(again.map(({ path, body }) => `${path} ${String(body.identifier ?? body.name ?? body.displayName)}`)).toEqual(["/endorsements/ END2"]);
    expect(second.stateOf("scheme")?.state).toBe("done");
    expect(second.stateOf("endorsements:endorsements-1.json")?.state).toBe("done");
    expect(second.result.readBack.filter(({ matches }) => !matches)).toEqual([]);
  });

  it("stops when an item of the import map is not on the target, and does not create it again", async () => {
    const core = fakeCore();
    const first = await run(core);
    const schemeId = entryOf(first.map, mappingKey("scheme", 501))?.targetId ?? 0;
    core.schemes.delete(schemeId);
    const before = core.posts.length;
    const second = await run(core, setup(), first.map);
    expect(core.posts.slice(before).some(({ path }) => path === "/schemes/")).toBe(false);
    expect(second.stateOf("scheme")?.state).toBe("failed");
    expect(second.stateOf("scheme")?.message).toMatch(String(schemeId));
    expect(second.stateOf("endorsements:endorsements-1.json")?.state).toBe("not run");
  });

  it("reads the schemes by name after a failed scheme create, keeps the scheme it finds, and never creates it again", async () => {
    let schemePosts = 0;
    const core = fakeCore((method, path, body) => {
      if (method !== "POST" || path !== "/schemes/" || ++schemePosts !== 1 || !body) return undefined;
      // Core created the scheme, then failed on a later part of the create.
      core.schemes.set(80001, { ...body, schemeId: 80001 });
      return json(500, {});
    });
    const first = await run(core);
    expect(first.stateOf("scheme")?.state).toBe("failed");
    expect(first.stateOf("scheme")?.message).toMatch(/80001/);
    expect(entryOf(first.map, mappingKey("scheme", 501))?.targetId).toBe(80001);
    expect(first.stateOf("endorsements:endorsements-1.json")?.state).toBe("not run");
    const second = await run(core, setup(), first.map);
    expect(core.posts.filter(({ path }) => path === "/schemes/")).toHaveLength(1);
    expect(second.stateOf("scheme")?.state).toBe("done");
    expect(second.stateOf("endorsements:endorsements-1.json")?.state).toBe("done");
  });

  it("refuses to create a scheme when the target has a scheme of the same name and the map has none", async () => {
    const core = fakeCore();
    core.schemes.set(80002, { schemeId: 80002, name: "Synth Home" });
    const { stateOf } = await run(core);
    expect(core.posts.some(({ path }) => path === "/schemes/")).toBe(false);
    expect(stateOf("scheme")?.state).toBe("failed");
    expect(stateOf("scheme")?.message).toMatch(/80002/);
  });

  it("reads the lookups by name after a failed lookup create, and keeps the lookup that it finds", async () => {
    const core = fakeCore((method, path, body) => {
      if (method !== "POST" || path !== "/datalookups/" || body?.displayName !== "Synth Rates") return undefined;
      core.lookups.set(80003, { ...body, dataLookupId: 80003 });
      return json(400, { title: "More than 250000 rows. Please include paging arguments", status: 400 });
    });
    const { stateOf, map } = await run(core);
    expect(entryOf(map, mappingKey("lookup", 6))?.targetId).toBe(80003);
    expect(stateOf("lookups:lookups-1.json")?.state).toBe("done");
    expect(core.posts.filter(({ body }) => body.displayName === "Synth Rates")).toHaveLength(1);
  });
});

describe("importRuns: the checks before a write", () => {
  it("refuses a split lookup before any write of its step, because Core has no route that adds rows", async () => {
    const core = fakeCore();
    const { stateOf } = await run(core, setup({ leftOutUnits: BLOCKED_UNITS }));
    const step = stateOf("lookups:lookups-1.json");
    expect(step?.state).toBe("failed");
    expect(step?.message).toBe(STEP_TEXT.splitLookup("Synth Towns", 2));
    expect(core.posts.some(({ body }) => body.displayName === "Synth Towns" || body.displayName === "Synth Rates")).toBe(false);
  });

  it("refuses a write body with a source id that the map does not declare equal, and sends nothing for it", async () => {
    const records = RECORDS_6.map((record) =>
      record.unit.kind === "endorsement" && record.unit.sourceId === 22 ? { ...record, body: { ...(record.body as Row), body: "See DATALOOKUP_ID_3." } } : record,
    );
    const core = fakeCore();
    const { stateOf } = await run(core, setup({}, records));
    const step = stateOf("endorsements:endorsements-1.json");
    expect(step?.state).toBe("failed");
    expect(step?.message).toMatch(/source id/);
    expect(core.posts.filter(({ path }) => path === "/endorsements/").map(({ body }) => body.identifier)).toEqual(["END1"]);
  });

  it("refuses to start when the import map names another target for a matched item", () => {
    const core = fakeCore();
    const { plan, manifest, records, review } = setup();
    const map: ImportMap = {
      ...emptyImportMap(MANIFEST.bundleId, "dev"),
      entries: [{ key: mappingKey("insurer", 7), idKind: "insurer", sourceId: 7, name: "Synth Insurer", targetId: 50 + OFFSET, how: "matched" }],
    };
    const built = importRuns({ writes: core.api, reads: core.api, plan, manifest, records, review, map, onMap: () => {} });
    expect(built.ok).toBe(false);
  });

  it("refuses a map of another bundle or environment", () => {
    const core = fakeCore();
    const { plan, manifest, records, review } = setup();
    const built = importRuns({ writes: core.api, reads: core.api, plan, manifest, records, review, map: emptyImportMap(MANIFEST.bundleId, "labs"), onMap: () => {} });
    expect(built.ok).toBe(false);
  });
});
