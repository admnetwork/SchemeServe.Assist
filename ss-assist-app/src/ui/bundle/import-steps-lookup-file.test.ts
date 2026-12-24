import { describe, expect, it, vi } from "vitest";
import { fakeAccessToken, fakeFetch, header, json } from "../../../test/fake-fetch";
import { BLOCKED_UNITS, MANIFEST, OFFSET, RECORDS, RESOLVING, TARGET } from "../../../test/import-plan";
import { createApiClient, WRITE_TIMEOUT_MS } from "../../client/api";
import { openCookieSession } from "../../client/cookie-session";
import { FROMFILE_TRIES, FROMFILE_WAIT_MS, LOOKUP_UPLOAD_TIMEOUT_MS, lookupBodyBytes } from "../../client/data-lookups";
import { buildImportPlan, importProposal, NO_EDITS, planUnitKey } from "../../domain/bundle/import-plan";
import { emptyImportMap, entryOf, type ImportMap } from "../../domain/bundle/import-map";
import { buildMappings, mappingKey, reviewMappings } from "../../domain/bundle/mapping";
import type { BundleRecord, Manifest, ManifestUnit } from "../../domain/bundle/types";
import { importRuns, STEP_TEXT } from "./import-steps";

// Slice 10 Task 10: a held lookup whose create body is over the request size limit goes through the file route. The
// step uploads the create body as a raw file (POST /fileuploads/upload, FileUploadsApi/Controllers/FileUploadsController.cs:37-64),
// then sends POST /datalookups/fromfile with the two ids of the upload (DataLookupsApi/Controllers/DataLookupsController.cs:34-55).
// The tests set a small limit, so that the bodies stay small. A fake Core on dev gives every new record an id far from
// every source id. Every value is synthetic.

type Row = Record<string, unknown>;

const COLUMNS_2 = [
  { position: 0, name: "Code", dataType: "NVarChar" },
  { position: 1, name: "Label", dataType: "NVarChar" },
];
const ROWS = [
  { rowNumber: 1, items: ["A1", "Alpha"] },
  { rowNumber: 2, items: ["B2", "Beta"] },
  { rowNumber: 3, items: ["C3", "Gamma"] },
];
// Row 2 has fewer items than columns. Core drops such a row and gives no error (DataLookupsApi/DAL/DataLookupDb.cs:352-361).
const SHORT_ROWS = [ROWS[0], { rowNumber: 2, items: ["B2"] }, ROWS[2]];

function rates(rows: Row[] = ROWS, sourceId = 6, name = "Synth Rates"): BundleRecord {
  return {
    unit: { kind: "lookup", sourceId },
    sourceIds: [{ path: "dataLookupId", idKind: "lookup", sourceId }],
    body: { dataLookupId: sourceId, displayName: name, organiseDirectory: null, columns: COLUMNS_2, rows },
  };
}

// A second held lookup in the same batch, for the review fix: a short lookup must not stop the lookups after it.
const BANDS = rates(ROWS, 8, "Synth Bands");

// The body that POST /datalookups/ would get for lookup 6: the fields of the create, with no id.
function createBody(rows: Row[] = ROWS) {
  return { displayName: "Synth Rates", organiseDirectory: null, columns: COLUMNS_2, rows };
}

// The manifest of the fixture with each held lookup of `held` in lookups-1.json.
function manifestOf(held: readonly BundleRecord[]): Manifest {
  return {
    ...MANIFEST,
    units: [...held.map((record) => ({ kind: "lookup", sourceId: record.unit.sourceId, batch: "lookups-1.json" }) as ManifestUnit), ...MANIFEST.units],
    references: [...MANIFEST.references, ...held.map((record) => ({ kind: "lookup" as const, sourceId: record.unit.sourceId, name: String((record.body as Row).displayName), held: true }))],
  };
}
const MANIFEST_6 = manifestOf([rates()]);
const LEFT_OUT = [...BLOCKED_UNITS, planUnitKey({ kind: "lookup", sourceId: 5 }), planUnitKey({ kind: "template", sourceId: 31 })];
const STEP_KEY = "lookups:lookups-1.json";

function guid(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

type Failure = (method: string, path: string, body: Row | undefined) => Response | undefined;

// A fake Core with the lookups of the fixture's target: 1003 and 1099.
function fakeCore(fail: Failure = () => undefined) {
  const lookups = new Map<number, Row>([
    [3 + OFFSET, { dataLookupId: 3 + OFFSET, displayName: "Synth Postcodes", columns: [{ position: 0, name: "Postcode", dataType: "nvarchar" }], rows: [] }],
    [99 + OFFSET, { dataLookupId: 99 + OFFSET, displayName: "Synth Other", columns: [], rows: [] }],
  ]);
  const uploads = new Map<string, { name: string | null; type: string | null; bytes: Uint8Array }>();
  const calls: { method: string; path: string; body?: Row }[] = [];
  let next = 70001;
  let uploadCount = 0;
  // Core's create: it drops a row with fewer items than columns.
  const create = (body: Row): Row => {
    const columns = body.columns as unknown[];
    const kept = (body.rows as Row[]).filter((row) => (row.items as unknown[]).length >= columns.length);
    const id = next++;
    const record = { ...body, rows: kept, dataLookupId: id };
    lookups.set(id, record);
    return record;
  };
  const page = (items: Row[]) => json(200, { skip: 0, size: 100, totalItemCount: items.length, items });
  const fake = fakeFetch(async (url, init) => {
    const { pathname, searchParams } = new URL(url);
    const method = init.method ?? "GET";
    const raw = init.body instanceof Blob ? init.body : undefined;
    const body = init.body === undefined || raw ? undefined : (JSON.parse(String(init.body)) as Row);
    calls.push({ method, path: pathname, ...(body ? { body } : {}) });
    const failed = fail(method, pathname, body);
    if (failed) return failed;
    if (method === "POST" && pathname === "/fileuploads/upload" && raw) {
      uploadCount += 1;
      const ids = { correlationId: guid(uploadCount), messageId: guid(500 + uploadCount) };
      uploads.set(ids.messageId, { name: header(init, "file-name") ?? null, type: header(init, "content-type") ?? null, bytes: new Uint8Array(await raw.arrayBuffer()) });
      return json(202, { ...ids, correlationUri: "https://api.dev.schemeserve.com/logs/status/x", messageUri: "https://api.dev.schemeserve.com/logs/status/x/y" });
    }
    if (method === "POST" && pathname === "/datalookups/fromfile" && body) {
      const upload = uploads.get(String(body.fileUploadMessageId));
      if (!upload) return json(404, { title: "No file upload found with corresponding CorrelationId/MessageId", status: 404 });
      return json(200, create(JSON.parse(new TextDecoder().decode(upload.bytes)) as Row));
    }
    if (method === "POST" && pathname === "/datalookups/" && body) return json(200, create(body));
    let match: RegExpExecArray | null;
    if (method === "GET" && (match = /^\/datalookups\/(\d+)$/.exec(pathname))) {
      const record = lookups.get(Number(match[1]));
      if (!record) return json(404, {});
      const rows = record.rows as unknown[];
      const size = Number(searchParams.get("Size") ?? rows.length);
      return json(200, { ...record, rows: rows.slice(0, size), ...(rows.length > 0 ? { rowCount: rows.length } : {}) });
    }
    if (method === "GET" && (pathname === "/datalookups/" || pathname === "/datalookups")) {
      const search = (searchParams.get("search") ?? "").toLowerCase();
      return page([...lookups.values()].filter((item) => String(item.displayName).toLowerCase().includes(search)).map(({ dataLookupId, displayName }) => ({ dataLookupId, displayName })));
    }
    return json(404, {});
  });
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
  if (!opened.ok) throw new Error("no session");
  return { api: createApiClient(opened.session, { fetch: fake.fetch }), calls, lookups, uploads, fake };
}

function setup(held: readonly BundleRecord[]) {
  const manifest = manifestOf(held);
  const records = [...held, ...RECORDS];
  const review = reviewMappings(buildMappings(manifest, records, TARGET), new Map(RESOLVING), TARGET);
  const plan = buildImportPlan({ manifest, records, review, environment: "dev", targetInsurers: TARGET.insurers, settingsReadable: true, edits: { ...NO_EDITS, leftOutUnits: LEFT_OUT } });
  const proposal = importProposal(plan, { manifest, accountId: 4471, sources: [], notRead: [] });
  return { plan, proposal, review, records, manifest };
}

// Runs only the lookups step of lookups-1.json. The other steps do not touch lookup 6.
async function runLookups(core: ReturnType<typeof fakeCore>, limit: number, record: BundleRecord | readonly BundleRecord[] = rates()) {
  const built = setup(Array.isArray(record) ? record : [record as BundleRecord]);
  let map: ImportMap = emptyImportMap(MANIFEST_6.bundleId, "dev");
  const sleeps: number[] = [];
  const details: string[] = [];
  const runs = importRuns({
    readOnly: false,
    writes: core.api,
    reads: core.api,
    plan: built.plan,
    manifest: built.manifest,
    records: built.records,
    review: built.review,
    target: TARGET,
    map,
    onMap: (next) => {
      map = next;
      return true;
    },
    onProgress: (item) => {
      if (item.detail) details.push(item.detail);
    },
    settingsReadable: true,
    lookupPostMaxBytes: limit,
    sleep: async (ms) => void sleeps.push(ms),
  });
  if (!runs.ok) throw new Error(runs.reason);
  const at = built.plan.steps.findIndex((step) => step.key === STEP_KEY);
  expect(at).toBeGreaterThanOrEqual(0);
  const outcome = await runs.runs[at].run();
  return { outcome, map: runs.map(), sleeps, details };
}

const sizeOf = (rows: Row[] = ROWS) => lookupBodyBytes(createBody(rows)).byteLength;
const posts = (core: ReturnType<typeof fakeCore>, path: string) => core.calls.filter((call) => call.method === "POST" && call.path === path);
const nameReads = (core: ReturnType<typeof fakeCore>) => core.calls.filter((call) => call.method === "GET" && (call.path === "/datalookups/" || call.path === "/datalookups"));

describe("importRuns: the lookup route by the size of the body (slice 10 Task 10)", () => {
  it("sends a body at the limit to POST /datalookups/, with no upload", async () => {
    const core = fakeCore();
    const { outcome, map } = await runLookups(core, sizeOf());
    expect(outcome.state).toBe("done");
    expect(posts(core, "/datalookups/").map(({ body }) => body)).toEqual([createBody()]);
    expect(posts(core, "/fileuploads/upload")).toEqual([]);
    expect(posts(core, "/datalookups/fromfile")).toEqual([]);
    expect(entryOf(map, mappingKey("lookup", 6))).toMatchObject({ how: "created", targetId: 70001 });
  });

  it("uploads a body one byte over the limit as a raw file, then creates the lookup from the file", async () => {
    const core = fakeCore();
    const { outcome, map } = await runLookups(core, sizeOf() - 1);
    expect(outcome.state).toBe("done");
    expect(posts(core, "/datalookups/")).toEqual([]);
    // The upload comes first, then the create from the file.
    const writes = core.calls.filter((call) => call.method === "POST").map(({ path }) => path);
    expect(writes).toEqual(["/fileuploads/upload", "/datalookups/fromfile"]);
    const [upload] = [...core.uploads.values()];
    expect(upload.type).toBe("application/octet-stream");
    expect(upload.name).toMatch(/\.json$/);
    // The file is the same create body that POST /datalookups/ would get, byte for byte, with no source id.
    expect(upload.bytes).toEqual(lookupBodyBytes(createBody()));
    expect(JSON.parse(new TextDecoder().decode(upload.bytes))).toEqual(createBody());
    expect(new TextDecoder().decode(upload.bytes)).not.toContain("dataLookupId");
    // Not a multipart form.
    const sent = core.fake.calls.find(({ url }) => new URL(url).pathname === "/fileuploads/upload");
    expect(sent?.init.body).toBeInstanceOf(Blob);
    expect(posts(core, "/datalookups/fromfile")[0].body).toEqual({ fileUploadCorrelationId: guid(1), fileUploadMessageId: guid(501) });
    expect(entryOf(map, mappingKey("lookup", 6))).toMatchObject({ how: "created", targetId: 70001 });
    // The result says that the lookup went as a file, with the ids of the upload.
    expect(outcome.message).toContain(STEP_TEXT.fileRoute("Synth Rates", sizeOf(), { correlationId: guid(1), messageId: guid(501) }));
    // The read-back compares the columns and the row count.
    expect(outcome.readBack).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: "Lookup Synth Rates: rowCount", intended: 3, readBack: 3, matches: true }),
        expect.objectContaining({ field: "Lookup Synth Rates: columns", matches: true }),
      ]),
    );
  });

  it("waits and sends the create from the file again on the not-finished 400, then reads back", async () => {
    let refusals = 2;
    const core = fakeCore((method, path) =>
      method === "POST" && path === "/datalookups/fromfile" && refusals-- > 0 ? json(400, { title: "File hasn't finished uploading yet. Try again shortly", status: 400 }) : undefined,
    );
    const { outcome, sleeps, map } = await runLookups(core, sizeOf() - 1);
    expect(outcome.state).toBe("done");
    expect(posts(core, "/datalookups/fromfile")).toHaveLength(3);
    expect(posts(core, "/fileuploads/upload")).toHaveLength(1);
    expect(sleeps).toEqual([FROMFILE_WAIT_MS, FROMFILE_WAIT_MS]);
    expect(entryOf(map, mappingKey("lookup", 6))?.how).toBe("created");
  });

  it("fails, not created, after five not-finished answers, with no read by name after them", async () => {
    const core = fakeCore((method, path) => (method === "POST" && path === "/datalookups/fromfile" ? json(400, { title: "File hasn't finished uploading yet. Try again shortly", status: 400 }) : undefined));
    const { outcome, map } = await runLookups(core, sizeOf() - 1);
    expect(outcome.state).toBe("failed");
    expect(posts(core, "/datalookups/fromfile")).toHaveLength(FROMFILE_TRIES);
    expect(outcome.message).toContain(STEP_TEXT.notFinished("lookup Synth Rates", FROMFILE_TRIES));
    expect(outcome.message).toContain(guid(1));
    expect(outcome.message).toContain(guid(501));
    // One read by name before the create, none after it: Core creates nothing before the status check passes.
    expect(nameReads(core)).toHaveLength(1);
    expect(entryOf(map, mappingKey("lookup", 6))).toBeUndefined();
  });

  it("never sends the create from the file again after another failure, and reads by name as slice 7 does", async () => {
    const core = fakeCore((method, path, body) => {
      if (method !== "POST" || path !== "/datalookups/fromfile" || !body) return undefined;
      core.lookups.set(80009, { dataLookupId: 80009, displayName: "Synth Rates", columns: COLUMNS_2, rows: ROWS });
      return json(500, {});
    });
    const { outcome, map } = await runLookups(core, sizeOf() - 1);
    expect(posts(core, "/datalookups/fromfile")).toHaveLength(1);
    expect(nameReads(core)).toHaveLength(2);
    expect(outcome.state).not.toBe("done");
    expect(outcome.message).toMatch(/80009/);
    expect(entryOf(map, mappingKey("lookup", 6))?.targetId).toBe(80009);
  });

  it("fails, not created, when the upload fails, and sends no create from the file", async () => {
    const core = fakeCore((method, path) => (method === "POST" && path === "/fileuploads/upload" ? json(500, {}) : undefined));
    const { outcome, map } = await runLookups(core, sizeOf() - 1);
    expect(outcome.state).toBe("failed");
    expect(outcome.message).toMatch(/upload/);
    expect(outcome.message).toMatch(/was not created/);
    expect(posts(core, "/datalookups/fromfile")).toEqual([]);
    expect(entryOf(map, mappingKey("lookup", 6))).toBeUndefined();
  });

  it("fails the step and names both counts when SchemeServe drops a short row", async () => {
    const core = fakeCore();
    const { outcome, map } = await runLookups(core, sizeOf(SHORT_ROWS) - 1, rates(SHORT_ROWS));
    expect(posts(core, "/datalookups/fromfile")).toHaveLength(1);
    expect(outcome.state).toBe("failed");
    expect(outcome.message).toContain(STEP_TEXT.rowCount("Synth Rates", 3, 2));
    // The lookup is on the target, so the map keeps it and a later run does not create it again.
    expect(entryOf(map, mappingKey("lookup", 6))?.targetId).toBe(70001);
  });

  // Review of Task 10, Required: a short count fails the step at its end, as the read-back difference of slice 7 did.
  // It does not stop the lookups after it.
  it("creates every lookup of the step when the first one is short, then fails the step with the count note", async () => {
    const core = fakeCore();
    const { outcome, map } = await runLookups(core, 1_000_000, [rates(SHORT_ROWS), BANDS]);
    expect(posts(core, "/datalookups/").map(({ body }) => body?.displayName)).toEqual(["Synth Rates", "Synth Bands"]);
    expect(entryOf(map, mappingKey("lookup", 6))?.how).toBe("created");
    expect(entryOf(map, mappingKey("lookup", 8))?.how).toBe("created");
    expect(outcome.state).toBe("failed");
    expect(outcome.check).toBe("differs");
    expect(outcome.message).toContain(STEP_TEXT.rowCount("Synth Rates", 3, 2));
    expect(outcome.message).not.toContain(STEP_TEXT.rowCount("Synth Bands", 3, 3));
  });

  // Review of Task 10, optional 1: the upload comes after the read by name, so a stop of that read uploads nothing.
  it("uploads nothing when the read by name before the create stops the step", async () => {
    const core = fakeCore();
    // A lookup of the same name that neither the map nor the mapping review knows.
    core.lookups.set(80011, { dataLookupId: 80011, displayName: "Synth Rates", columns: COLUMNS_2, rows: [] });
    const { outcome } = await runLookups(core, sizeOf() - 1);
    expect(outcome.state).toBe("outcome unknown");
    expect(posts(core, "/fileuploads/upload")).toEqual([]);
    expect(posts(core, "/datalookups/fromfile")).toEqual([]);
  });

  it("reads by name once, before the upload, and not after a failed upload", async () => {
    const core = fakeCore((method, path) => (method === "POST" && path === "/fileuploads/upload" ? json(500, {}) : undefined));
    const { outcome } = await runLookups(core, sizeOf() - 1);
    expect(outcome.state).toBe("failed");
    expect(outcome.message).toContain("SchemeServe did not confirm the upload of the file of lookup Synth Rates.");
    expect(nameReads(core)).toHaveLength(1);
    const order = core.calls.map(({ method, path }) => `${method} ${path}`);
    expect(order.indexOf("POST /fileuploads/upload")).toBeGreaterThan(order.findIndex((call) => call.startsWith("GET /datalookups")));
  });

  // Review of Task 10, optional 2: a large upload gets a longer time limit than WRITE_TIMEOUT_MS.
  it("gives the upload of the file the longer time limit, and the create from the file the normal one", async () => {
    const timeouts: number[] = [];
    const original = AbortSignal.timeout.bind(AbortSignal);
    const spy = vi.spyOn(AbortSignal, "timeout").mockImplementation((ms: number) => {
      timeouts.push(ms);
      return original(ms);
    });
    try {
      const core = fakeCore();
      const { outcome } = await runLookups(core, sizeOf() - 1);
      expect(outcome.state).toBe("done");
    } finally {
      spy.mockRestore();
    }
    expect(LOOKUP_UPLOAD_TIMEOUT_MS).toBe(10 * 60 * 1000);
    expect(timeouts).toEqual([LOOKUP_UPLOAD_TIMEOUT_MS, WRITE_TIMEOUT_MS]);
  });
});
