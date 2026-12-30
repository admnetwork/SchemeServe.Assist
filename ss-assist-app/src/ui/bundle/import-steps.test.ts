import { describe, expect, it } from "vitest";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { BLOCKED_UNITS, COLUMNS, extraRule, MANIFEST, OFFSET, RECORDS, RESOLVING, SCHEME_10A, SCHEME_FIELDS_10A, SCHEME_SETTINGS_10A, TARGET, TEMPLATE_31_BODY, TEMPLATE_BYTES } from "../../../test/import-plan";
import { acturisBundle } from "../../../test/acturis-bundle";
import { baseSet, makeUnits } from "../../../test/acturis-units";
import { buildFromUnits } from "../../domain/build/acturis-build";
import { BUILT_SCHEME, builtBundle, SOURCE_ID_TEXT } from "../../../test/built-bundle";
import { boundSession } from "../../../test/bound-session";
import { cookieLiveSession } from "../../../test/live-sessions";
import { createApiClient, type ApiClient } from "../../client/api";
import { openCookieSession } from "../../client/cookie-session";
import type { Session } from "../../client/session";
import { buildImportPlan, importProposal, NO_EDITS, PLAN_TEXT, planUnitKey, type ImportEdits } from "../../domain/bundle/import-plan";
import { addEntry, emptyImportMap, entryOf, importMapFile, isBatchDone, parseImportMap, type ImportMap } from "../../domain/bundle/import-map";
import { buildMappings, mappingKey, reviewMappings, type MappingChoice, type MappingTarget } from "../../domain/bundle/mapping";
import type { BundleRecord, Manifest, ManifestUnit } from "../../domain/bundle/types";
import { runSteps } from "../useConfirm";
import { importResultMarkdown } from "./import-result";
import { dependsOnItem, importRuns, readSchemeInsurers, STEP_TEXT, type ImportProgress, type MissingItem } from "./import-steps";
import { WITHOUT_SETTINGS_CODE } from "../../domain/bundle/settings-access";
import { withTemplatePicks } from "../../domain/bundle/template-pick";
import { referenceSettings } from "../../domain/build/reference-settings";
import { SCHEME_FIELDS, SCHEME_SETTING_KEYS } from "../../domain/bundle/scheme-record";
import { validSet } from "../../../test/question-set-builder";
import { ON_LOOKUPS } from "../../../test/lookup-choices";
import { ratingRecord } from "../../domain/bundle/ratings";
import { unzipSync } from "fflate";
import { RATING_FILES_TEXT, type RatingFiles } from "./rating-files-step";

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

// The two ids of an upload in the fake, as Guids. A counter makes each one new.
function guid(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

// The extension that Core gives each template type (DocumentTemplateTranslationService.cs:93-100).
const TYPE_EXTENSION: Record<string, string> = { PDF: "pdf", DOC: "doc", DOCX: "docx", QSD: "qsd" };

// A fake Core with the target of the fixture: insurers 1007 and 1050, lookups 1003 and 1099.
function fakeCore(fail: Failure = () => undefined, { now = () => 0, session = makeSession() }: { now?: () => number; session?: Session } = {}) {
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
  // The rules, as Core reads them again: each condition and action with its own id and its type name.
  const rules = new Map<number, Row>();
  // Changes the rule that Core stores, to test the read-back.
  const ruleStore: { change?: (rule: Row) => Row } = {};
  const ruleRecord = (body: Row, id: number): Row => {
    const record: Row = {
      ...body,
      ruleId: id,
      masterAccountId: 4471,
      conditions: ((body.conditions as Row[] | undefined) ?? []).map((item, at) => ({ ...item, conditionId: id * 10 + at, conditionTypeName: "Synth Type" })),
      actions: ((body.actions as Row[] | undefined) ?? []).map((item, at) => ({ ...item, actionId: id * 10 + at, actionTypeName: "Synth Type" })),
    };
    return ruleStore.change ? ruleStore.change(record) : record;
  };
  // The templates, each with its file name when a file is attached. The file name is never a signed link here.
  const templates = new Map<number, Row>();
  // The uploads by message id: the file-name header and the bytes.
  const uploads = new Map<string, { name: string; bytes: Uint8Array }>();
  // The saved and the published question set of each scheme, and the risk group records. The save writes the file
  // only. Publish creates a risk group record for each new name and deletes the others but Main
  // (QuestionSetsApi/DAL/QuestionSetsData.cs:123-131, :467-500, :520-531).
  const savedSets = new Map<number, Row>();
  const publishedSets = new Map<number, Row>();
  const riskGroupRecords: Row[] = [];
  // Changes the set that the save gives back, to test the read-back.
  const saveRead: { change?: (set: Row) => Row } = {};
  let next = 70001;
  let uploadCount = 0;
  const posts: { path: string; body: Row; at: number }[] = [];
  const page = (items: Row[]) => json(200, { skip: 0, size: 100, totalItemCount: items.length, items });
  const fake = fakeFetch(async (url, init) => {
    const { pathname, searchParams } = new URL(url);
    const method = init.method ?? "GET";
    const raw = init.body instanceof Blob ? init.body : undefined;
    const body = init.body === undefined ? undefined : raw ? { fileName: new Headers(init.headers).get("file-name"), size: raw.size } : (JSON.parse(String(init.body)) as Row);
    const failed = fail(method, pathname, body);
    if (method === "POST" && body) posts.push({ path: pathname, body, at: now() });
    if (failed) return failed;
    let found: RegExpExecArray | null;
    if (method === "POST" && pathname === "/fileuploads/upload" && raw) {
      uploadCount += 1;
      const ids = { correlationId: guid(uploadCount), messageId: guid(500 + uploadCount) };
      uploads.set(ids.messageId, { name: String(body?.fileName), bytes: new Uint8Array(await raw.arrayBuffer()) });
      return json(202, { ...ids, correlationUri: "https://api.dev.schemeserve.com/logs/status/x", messageUri: "https://api.dev.schemeserve.com/logs/status/x/y" });
    }
    if (method === "POST" && (found = /^\/documenttemplates\/(\d+):uploaddocument$/.exec(pathname))) {
      const template = templates.get(Number(found[1]));
      if (!template) return json(404, {});
      const upload = uploads.get(String(body?.fileUploadMessageId));
      if (!upload) return json(404, {});
      if (!upload.name.endsWith(`.${String(template.fileExtension)}`)) return json(400, { title: "Invalid file upload for Document ID", status: 400 });
      const history = Number(template.history) + 1;
      templates.set(template.documentTemplateId as number, { ...template, history, file: upload.bytes });
      return json(202, { status: "Complete" });
    }
    // A set as Core reads it: the risk-group ids come from the records with the same name, else 0 (SER:146-178).
    const setRead = (schemeId: number, set: Row, questionSetId: number) => ({
      schemeId,
      questionSetId,
      ...set,
      riskGroups: ((set.riskGroups as Row[] | undefined) ?? []).map((group) => ({
        ...group,
        id: (riskGroupRecords.find((record) => record.schemeId === schemeId && record.name === group.name)?.riskGroupId as number | undefined) ?? 0,
      })),
    });
    if (method === "POST" && (found = /^\/questionsets\/scheme\/(\d+)\/$/.exec(pathname)) && body) {
      const schemeId = Number(found[1]);
      savedSets.set(schemeId, structuredClone(body));
      const read = setRead(schemeId, body, 0);
      return json(200, saveRead.change ? saveRead.change(read) : read);
    }
    if (method === "POST" && (found = /^\/questionsets\/scheme\/(\d+):publish$/.exec(pathname))) {
      const schemeId = Number(found[1]);
      const set = savedSets.get(schemeId);
      if (!set) return json(404, {});
      const names = ((set.riskGroups as Row[] | undefined) ?? []).map((group) => String(group.name));
      for (const name of names) {
        if (!riskGroupRecords.some((record) => record.schemeId === schemeId && record.name === name)) riskGroupRecords.push({ riskGroupId: next++, schemeId, name, defaultInsurer: 0 });
      }
      for (let at = riskGroupRecords.length - 1; at >= 0; at--) {
        const record = riskGroupRecords[at];
        if (record.schemeId === schemeId && record.name !== "Main" && !names.includes(String(record.name))) riskGroupRecords.splice(at, 1);
      }
      const questionSetId = next++;
      publishedSets.set(schemeId, { set: structuredClone(set), questionSetId });
      return json(200, setRead(schemeId, set, questionSetId));
    }
    if (method === "GET" && (found = /^\/questionsets\/scheme\/(\d+)\/(saved|published)$/.exec(pathname))) {
      const schemeId = Number(found[1]);
      if (found[2] === "saved") {
        const set = savedSets.get(schemeId);
        return set ? json(200, setRead(schemeId, set, 0)) : json(404, {});
      }
      const published = publishedSets.get(schemeId);
      return published ? json(200, setRead(schemeId, published.set as Row, published.questionSetId as number)) : json(404, {});
    }
    if (method === "GET" && (found = /^\/riskgroups\/scheme\/(\d+)$/.exec(pathname))) {
      return json(200, riskGroupRecords.filter((record) => record.schemeId === Number(found?.[1])));
    }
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
      else if (pathname === "/documenttemplates/") templates.set(id, { ...body, documentTemplateId: id, fileExtension: TYPE_EXTENSION[String(body.type)], history: 0, masterAccountId: 4471 });
      else if (pathname === "/rules/") rules.set(id, ruleRecord(body, id));
      else return json(404, {});
      const store = { "/insurers/": insurers, "/schemes/": schemes, "/datalookups/": lookups, "/endorsements/": endorsements, "/documenttemplates/": templates, "/rules/": rules }[pathname];
      return json(200, store?.get(id));
    }
    if ((match = /^\/insurers\/(\d+)$/.exec(pathname))) return one(insurers, match[1]);
    if ((match = /^\/schemes\/(\d+)$/.exec(pathname))) return one(schemes, match[1]);
    if ((match = /^\/endorsements\/(\d+)$/.exec(pathname))) return one(endorsements, match[1]);
    if ((match = /^\/rules\/(\d+)$/.exec(pathname))) return one(rules, match[1]);
    // GET /rules?Schemes={id}: every rule of the scheme in one bare list (src/client/rules.ts).
    if (pathname === "/rules/") return json(200, [...rules.values()].filter((item) => item.schemeId === Number(searchParams.get("Schemes"))));
    if ((match = /^\/documenttemplates\/(\d+)$/.exec(pathname))) {
      const record = templates.get(Number(match[1]));
      if (!record) return json(404, {});
      const { file, ...rest } = record;
      return json(200, { ...rest, ...(file ? { fileUrl: `https://schemeservedevuk.blob.core.windows.net/archive/t_${String(record.history)}.pdf?sig=synthetic` } : {}) });
    }
    if (pathname === "/documenttemplates/") {
      const scheme = Number(searchParams.get("Schemes"));
      return page([...templates.values()].filter((item) => item.schemeId === scheme).map(({ documentTemplateId, name, insurerId, type }) => ({ documentTemplateId, name, insurerId, type })));
    }
    if ((match = /^\/datalookups\/(\d+)$/.exec(pathname))) {
      const record = lookups.get(Number(match[1]));
      if (!record) return json(404, {});
      const rows = record.rows as unknown[];
      const size = Number(searchParams.get("Size") ?? rows.length);
      return json(200, { ...record, rows: rows.slice(0, size), ...(rows.length > 0 ? { rowCount: rows.length } : {}) });
    }
    if (pathname === "/insurers/") return page([...insurers.values()].map(({ insurerId, name }) => ({ insurerId, name })));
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
  const api = createApiClient(session, { fetch: fake.fetch });
  return { api, fake, posts, insurers, schemes, lookups, endorsements, templates, uploads, session, savedSets, publishedSets, riskGroupRecords, saveRead, rules, ruleRecord, ruleStore };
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
// Template 31 is left out here, so that the tests of Task 10 keep their writes. The tests of Task 14 put it back.
const TEMPLATE_31 = planUnitKey({ kind: "template", sourceId: 31 });
const LEFT_OUT = [...BLOCKED_UNITS, planUnitKey({ kind: "lookup", sourceId: 5 }), TEMPLATE_31];
const WITH_TEMPLATES = LEFT_OUT.filter((key) => key !== TEMPLATE_31);

function setup(
  edits: Partial<ImportEdits> = {},
  records: BundleRecord[] = RECORDS_6,
  manifest: Manifest = MANIFEST_6,
  { target = TARGET, choices = [], settingsReadable = true, environment = "dev" }: { target?: MappingTarget; choices?: [string, MappingChoice][]; settingsReadable?: boolean; environment?: "dev" | "live" } = {},
) {
  const review = reviewMappings(buildMappings(manifest, records, target), new Map([...RESOLVING, ...choices]), target);
  const plan = buildImportPlan({ manifest, records, review, environment, targetInsurers: target.insurers, settingsReadable, edits: { ...NO_EDITS, leftOutUnits: LEFT_OUT, ...edits } });
  const proposal = importProposal(plan, { manifest, accountId: 4471, sources: [], notRead: [] });
  return { review, plan, proposal, manifest, records, target };
}

type RunOptions = { reads?: ApiClient; onProgress?: (progress: ImportProgress) => void; onRatingFiles?: (files: RatingFiles) => void; writes?: ApiClient; onMapSaved?: (map: ImportMap) => boolean; only?: ReadonlySet<string>; writeGapMs?: number; now?: () => number; sleep?: (ms: number) => Promise<void>; lastWrite?: { at?: number }; settingsReadable?: boolean };

async function run(core: ReturnType<typeof fakeCore>, setupResult = setup(), map: ImportMap = emptyImportMap(MANIFEST.bundleId, "dev"), options: RunOptions = {}) {
  const saved: ImportMap[] = [];
  const progress: string[] = [];
  const details: string[] = [];
  const missing: MissingItem[] = [];
  const built = importRuns({
    readOnly: false,
    writes: core.api,
    reads: core.api,
    plan: setupResult.plan,
    manifest: setupResult.manifest,
    records: setupResult.records,
    review: setupResult.review,
    target: setupResult.target,
    map,
    onMap: (next) => {
      saved.push(next);
      return options.onMapSaved ? options.onMapSaved(next) : true;
    },
    onProgress: (item) => {
      progress.push(`${item.n} ${item.done}/${item.total}`);
      if (item.detail) details.push(item.detail);
    },
    onMissing: (item) => missing.push(item),
    settingsReadable: true,
    ...options,
  });
  if (!built.ok) throw new Error(built.reason);
  const { result } = await runSteps(setupResult.proposal.change.steps, built.runs, (step) => step.included);
  const stateOf = (key: string) => {
    const step = setupResult.plan.steps.find((item) => item.key === key);
    return result.steps.find((item) => item.n === step?.n);
  };
  return { result, saved, progress, details, missing, map: built.map(), stateOf, runs: built.runs };
}

// Every id-like value of every POST body. The condition and action types keep their id by a recorded rule
// (SAME_ID_KINDS), so their keys are not read.
function idValues(value: unknown, key = "", into: number[] = []): number[] {
  if (key === "conditionTypeId" || key === "actionTypeId") return into;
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
    // Task 11 adds the save of the question set and the three kept rules.
    expect(core.posts.map(({ path }) => path.replace(/\d+/, "{id}"))).toEqual([
      "/insurers/",
      "/schemes/",
      "/datalookups/",
      "/datalookups/",
      "/endorsements/",
      "/endorsements/",
      "/questionsets/scheme/{id}/",
      "/rules/",
      "/rules/",
      "/rules/",
    ]);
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

  // Slice 13 Task 4: each write of an import on live, in order. Each one goes to live, and none changes an existing rule.
  it("on live, sends each write to live, and changes no existing rule", async () => {
    const core = fakeCore(undefined, { session: cookieLiveSession() });
    const built = setup({ leftOutUnits: WITH_TEMPLATES }, RECORDS_6, MANIFEST_6, { environment: "live" });
    const { result } = await run(core, built, emptyImportMap(MANIFEST.bundleId, "live"));
    expect(result.steps.filter(({ state }) => state !== "done" && state !== "not run")).toEqual([]);
    const writes = core.fake.calls.filter(({ init }) => (init.method ?? "GET") !== "GET");
    expect(writes.map(({ url, init }) => `${init.method} ${new URL(url).pathname.replace(/\d+/, "{id}")}`)).toEqual([
      "POST /insurers/",
      "POST /schemes/",
      "POST /datalookups/",
      "POST /datalookups/",
      "POST /endorsements/",
      "POST /endorsements/",
      "POST /fileuploads/upload",
      "POST /documenttemplates/",
      "POST /documenttemplates/{id}:uploaddocument",
      "POST /questionsets/scheme/{id}/",
      "POST /rules/",
      "POST /rules/",
      "POST /rules/",
      "POST /rules/",
    ]);
    expect(core.fake.calls.every(({ url }) => url.startsWith("https://api.schemeserve.com/"))).toBe(true);
  });

  it("gives no step in a read-only session", () => {
    const core = fakeCore();
    const { plan, manifest, records, review, target } = setup();
    const built = importRuns({ readOnly: true, writes: core.api, reads: core.api, plan, manifest, records, review, target, map: emptyImportMap(MANIFEST.bundleId, "dev"), onMap: () => true, settingsReadable: true });
    expect(built).toEqual({ ok: false, reason: STEP_TEXT.readOnly });
    expect(core.fake.calls).toEqual([]);
  });

  it("creates a held lookup that the person empties with its columns and no rows, in one write", async () => {
    const core = fakeCore();
    const { stateOf } = await run(core, setup({}, RECORDS_6, MANIFEST_6, { choices: [[mappingKey("lookup", 5), { kind: "create", empty: true }]] }));
    const lookups = core.posts.filter(({ path }) => path === "/datalookups/");
    expect(lookups.map(({ body }) => (body as { displayName: string }).displayName).sort()).toEqual(["Synth Flood", "Synth Rates", "Synth Towns"]);
    const towns = lookups.find(({ body }) => (body as { displayName: string }).displayName === "Synth Towns")?.body as { columns: unknown; rows: unknown[] };
    expect(towns.columns).toEqual(COLUMNS);
    expect(towns.rows).toEqual([]);
    expect(stateOf("empty-lookups")?.state).toBe("done");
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
    // The map saves once for the matched items, then once for each of the six creates, and once for the save of the
    // question set and for each of the three rules (Task 11). Task 12 adds one save for each batch that the run
    // completed, with no new entry.
    const batchSaves = saved.filter((item, at) => at > 0 && item.entries.length === saved[at - 1].entries.length);
    expect(saved.length - batchSaves.length).toBe(11);
    expect(batchSaves.length).toBe(map.batches?.length);
    expect(saved[1].entries.some(({ key }) => key === mappingKey("insurer", 9))).toBe(true);
    expect(saved[2].entries.some(({ key }) => key === mappingKey("scheme", 501))).toBe(true);
    for (const entry of map.entries) expect(Object.keys(entry).sort()).toEqual(["how", "idKind", "key", "name", "sourceId", "targetId"]);
  });

  it("shows the progress of each step by count", async () => {
    const { progress } = await run(fakeCore());
    expect(progress).toEqual(expect.arrayContaining(["1 0/1", "1 1/1", "6 0/2", "6 2/2"]));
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
    // The rules waited for the endorsements, so the second run creates them for the first time (Task 11).
    const again = core.posts.slice(before).filter(({ path }) => path !== "/rules/");
    expect(again.map(({ path, body }) => `${path} ${String(body.identifier ?? body.name ?? body.displayName)}`)).toEqual(["/endorsements/ END2"]);
    expect(second.stateOf("scheme")?.state).toBe("done");
    expect(second.stateOf("endorsements:endorsements-1.json")?.state).toBe("done");
    expect(second.result.readBack.filter(({ matches }) => !matches)).toEqual([]);
  });

  it("stops when an item of the import map is not on the target, does not create it again, and names it as missing", async () => {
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
    expect(second.missing).toEqual([expect.objectContaining({ key: mappingKey("scheme", 501), targetId: schemeId })]);
  });

  it("creates one missing item again on its own run, with the checks of a create, and updates the map (Nic, 2026-11-30)", async () => {
    const core = fakeCore();
    const first = await run(core);
    const key = mappingKey("lookup", 6);
    const old = entryOf(first.map, key)?.targetId ?? 0;
    core.lookups.delete(old);
    const posts = core.posts.length;
    const calls = core.fake.calls.length;
    const again = await run(core, setup(), first.map, { only: new Set([key]) });
    expect(core.posts.slice(posts).map(({ path, body }) => `${path} ${String(body.displayName)}`)).toEqual(["/datalookups/ Synth Rates"]);
    const next = entryOf(again.map, key)?.targetId;
    expect(next).toBeDefined();
    expect(next).not.toBe(old);
    // Every other item is skipped with no read: the read by name before the create, and the read-back of the new id.
    const reads = core.fake.calls.slice(calls).filter(({ init }) => (init.method ?? "GET") === "GET").map(({ url }) => new URL(url).pathname);
    expect(reads).toEqual(["/datalookups/", `/datalookups/${String(next)}`]);
    for (const key of ["insurers", "scheme", "empty-lookups", "lookups:lookups-1.json", "endorsements:endorsements-1.json"]) expect(again.stateOf(key)?.state, key).toBe("done");
  });

  it("refuses to create the scheme again while the map holds items that depend on it (re-review 2)", async () => {
    const core = fakeCore();
    const first = await run(core);
    const key = mappingKey("scheme", 501);
    core.schemes.delete(entryOf(first.map, key)?.targetId ?? 0);
    const { plan, manifest, records, review, target } = setup();
    const built = importRuns({ readOnly: false, settingsReadable: true, writes: core.api, reads: core.api, plan, manifest, records, review, target, map: first.map, onMap: () => {}, only: new Set([key]) });
    expect(built.ok).toBe(false);
    if (!built.ok) {
      expect(built.reason).toMatch(/END1/);
      expect(built.reason).toMatch(/new import map/);
    }
  });

  it("refuses to create an insurer again while the map holds the scheme that names it (re-review 2)", async () => {
    const core = fakeCore();
    const first = await run(core);
    const { plan, manifest, records, review, target } = setup();
    const built = importRuns({ readOnly: false, settingsReadable: true, writes: core.api, reads: core.api, plan, manifest, records, review, target, map: first.map, onMap: () => {}, only: new Set([mappingKey("insurer", 9)]) });
    expect(built.ok).toBe(false);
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

describe("importRuns: a lookup in parts (Nic, 2026-11-30)", () => {
  it("joins the parts and sends them in one create, then reads back the row count", async () => {
    const core = fakeCore();
    const { stateOf, map, details } = await run(core, setup({ leftOutUnits: BLOCKED_UNITS }));
    const towns = core.posts.filter(({ body }) => body.displayName === "Synth Towns");
    expect(towns).toHaveLength(1);
    expect(towns[0].body.rows).toEqual([["A"], ["B"]]);
    expect(stateOf("lookups:lookups-1.json")?.state).toBe("done");
    expect(stateOf("lookups:lookups-2.json")?.state).toBe("done");
    expect(entryOf(map, mappingKey("lookup", 5))).toMatchObject({ how: "created" });
    expect(details).toEqual(expect.arrayContaining([STEP_TEXT.sending("Synth Towns", 2)]));
  });

  it("finds the joined lookup by name after Core's 400 above 250,000 rows, and checks its row count", async () => {
    const core = fakeCore((method, path, body) => {
      if (method !== "POST" || path !== "/datalookups/" || body?.displayName !== "Synth Towns") return undefined;
      core.lookups.set(80004, { ...body, dataLookupId: 80004 });
      return json(400, { title: "More than 250000 rows. Please include paging arguments", status: 400 });
    });
    const { stateOf, map } = await run(core, setup({ leftOutUnits: BLOCKED_UNITS }));
    expect(entryOf(map, mappingKey("lookup", 5))?.targetId).toBe(80004);
    expect(stateOf("lookups:lookups-1.json")?.state).toBe("done");
  });
});

describe("importRuns: no second copy after an unknown outcome (review R1)", () => {
  it("keeps an insurer that a failed create left, found by name after the failure", async () => {
    const core = fakeCore((method, path, body) => {
      if (method !== "POST" || path !== "/insurers/" || !body) return undefined;
      core.insurers.set(80005, { ...body, insurerId: 80005 });
      return json(500, {});
    });
    const first = await run(core);
    expect(first.stateOf("insurers")?.state).not.toBe("done");
    expect(entryOf(first.map, mappingKey("insurer", 9))?.targetId).toBe(80005);
    await run(core, setup(), first.map);
    expect(core.posts.filter(({ path }) => path === "/insurers/")).toHaveLength(1);
  });

  it("creates no insurer again when the read after the failure also failed", async () => {
    let failing = true;
    const core = fakeCore((method, path, body) => {
      if (failing && method === "GET" && path === "/insurers/" && core.posts.length > 0) return json(500, {});
      if (method !== "POST" || path !== "/insurers/" || !body) return undefined;
      core.insurers.set(80006, { ...body, insurerId: 80006 });
      return json(500, {});
    });
    const first = await run(core);
    expect(first.stateOf("insurers")?.state).toBe("outcome unknown");
    expect(entryOf(first.map, mappingKey("insurer", 9))).toBeUndefined();
    failing = false;
    const second = await run(core, setup(), first.map);
    expect(core.posts.filter(({ path }) => path === "/insurers/")).toHaveLength(1);
    expect(second.stateOf("insurers")?.state).toBe("outcome unknown");
    expect(second.stateOf("insurers")?.message).toMatch(/80006/);
  });

  it("creates no lookup again when the read after the failure also failed", async () => {
    let failed = false;
    const core = fakeCore((method, path, body) => {
      if (failed && method === "GET" && path === "/datalookups/") {
        failed = false;
        return json(500, {});
      }
      if (method !== "POST" || path !== "/datalookups/" || body?.displayName !== "Synth Rates") return undefined;
      core.lookups.set(80007, { ...body, dataLookupId: 80007 });
      failed = true;
      return json(500, {});
    });
    const first = await run(core);
    expect(first.stateOf("lookups:lookups-1.json")?.state).toBe("outcome unknown");
    expect(entryOf(first.map, mappingKey("lookup", 6))).toBeUndefined();
    const second = await run(core, setup(), first.map);
    expect(core.posts.filter(({ body }) => body.displayName === "Synth Rates")).toHaveLength(1);
    expect(second.stateOf("lookups:lookups-1.json")?.state).toBe("outcome unknown");
    expect(second.stateOf("lookups:lookups-1.json")?.message).toMatch(/80007/);
  });

  it("fails, not created, when SchemeServe refuses a lookup as too large (413), and names the size (re-review 3)", async () => {
    const core = fakeCore((method, path, body) => (method === "POST" && path === "/datalookups/" && body?.displayName === "Synth Rates" ? new Response("", { status: 413 }) : undefined));
    const calls = () => core.fake.calls.filter(({ url, init }) => (init.method ?? "GET") === "GET" && new URL(url).pathname === "/datalookups/").length;
    const { stateOf } = await run(core);
    const step = stateOf("lookups:lookups-1.json");
    expect(step?.state).toBe("failed");
    expect(step?.message).toMatch(/413/);
    expect(step?.message).toMatch(/MB/);
    // The empty lookup reads once before its create, and Synth Rates once before. No read after the 413.
    expect(calls()).toBe(2);
  });

  it("fails, not created, when the client refuses the create as an auth route before the send, with no read after it", async () => {
    const core = fakeCore();
    // The client refuses an auth route before the send (client/api.ts). The insurer create path never is one, so a
    // client that answers "auth-route" for it simulates that refusal.
    const writes = {
      ...core.api,
      post: (path: string, body?: unknown, options?: object) => (path === "/insurers" ? Promise.resolve({ ok: false, kind: "auth-route" }) : core.api.post(path, body, options as never)),
    } as ApiClient;
    const reads = () => core.fake.calls.filter(({ url, init }) => (init.method ?? "GET") === "GET" && new URL(url).pathname === "/insurers/").length;
    const { stateOf } = await run(core, setup(), undefined, { writes });
    const step = stateOf("insurers");
    expect(step?.state).toBe("failed");
    expect(step?.message).toMatch(/It was not created\./);
    expect(core.posts.filter(({ path }) => path === "/insurers/")).toHaveLength(0);
    // The read by name before the create, and none after it.
    expect(reads()).toBe(1);
  });

  it("fails, not created, on a 400 that Core gives before the create, with no read after it", async () => {
    const core = fakeCore((method, path, body) =>
      method === "POST" && path === "/datalookups/" && body?.displayName === "Synth Rates" ? json(400, { title: "Column names cannot contain the ']' character.", status: 400 }) : undefined,
    );
    const { stateOf } = await run(core);
    expect(stateOf("lookups:lookups-1.json")?.state).toBe("failed");
    expect(core.fake.calls.filter(({ url, init }) => (init.method ?? "GET") === "GET" && new URL(url).pathname === "/datalookups/")).toHaveLength(2);
  });

  it("still creates a lookup that the person chose to create beside a same-name lookup with other columns", async () => {
    const other = [{ position: 0, name: "Other", dataType: "nvarchar" }];
    const target: MappingTarget = {
      ...TARGET,
      lookups: [...TARGET.lookups, { id: 77 + OFFSET, name: "Synth Rates" }],
      lookupColumns: new Map([...TARGET.lookupColumns, [77 + OFFSET, other]]),
    };
    const core = fakeCore();
    core.lookups.set(77 + OFFSET, { dataLookupId: 77 + OFFSET, displayName: "Synth Rates", columns: other, rows: [] });
    const { stateOf } = await run(core, setup({}, RECORDS_6, MANIFEST_6, { target, choices: [[mappingKey("lookup", 6), { kind: "create" }]] }));
    expect(stateOf("lookups:lookups-1.json")?.state).toBe("done");
    expect(core.posts.filter(({ body }) => body.displayName === "Synth Rates")).toHaveLength(1);
  });

  it("stops the endorsement step when the new scheme has an endorsement of the same identifier and insurer that the map does not have", async () => {
    const core = fakeCore();
    const first = await run(core);
    const schemeId = entryOf(first.map, mappingKey("scheme", 501))?.targetId;
    const lost: ImportMap = { ...first.map, entries: first.map.entries.filter(({ key }) => key !== mappingKey("endorsement", 21)) };
    const before = core.posts.length;
    const second = await run(core, setup(), lost);
    expect(core.posts.slice(before)).toEqual([]);
    const step = second.stateOf("endorsements:endorsements-1.json");
    expect(step?.state).toBe("outcome unknown");
    expect(step?.message).toMatch(/END1/);
    expect(schemeId).toBeDefined();
  });
});

describe("importRuns: the run as a whole", () => {
  it("waits the write gap from the last write of the run before every create, across steps", async () => {
    let clock = 0;
    const core = fakeCore(() => undefined, { now: () => clock });
    await run(core, setup(), undefined, {
      writeGapMs: 1000,
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
      },
    });
    const times = core.posts.map(({ at }) => at);
    // Six creates, the save of the question set, and three rules (Task 11).
    expect(times).toHaveLength(10);
    for (let at = 1; at < times.length; at += 1) expect(times[at] - times[at - 1]).toBeGreaterThanOrEqual(1000);
  });

  it("keeps the write gap across runs when the caller shares the last write (re-review 5)", async () => {
    let clock = 0;
    const core = fakeCore(() => undefined, { now: () => clock });
    const lastWrite: { at?: number } = {};
    const timing = { writeGapMs: 1000, now: () => clock, sleep: async (ms: number) => void (clock += ms), lastWrite };
    const first = await run(core, setup(), undefined, timing);
    const key = mappingKey("lookup", 6);
    core.lookups.delete(entryOf(first.map, key)?.targetId ?? 0);
    const before = core.posts.length;
    await run(core, setup(), first.map, { ...timing, only: new Set([key]) });
    expect(core.posts[before].at - core.posts[before - 1].at).toBeGreaterThanOrEqual(1000);
  });

  it("sends no write after a sign-out during the run", async () => {
    const core = fakeCore((method, path) => {
      if (method === "POST" && path === "/insurers/") queueMicrotask(() => core.session.signOut());
      return undefined;
    });
    await run(core);
    const methods = core.fake.calls.map(({ init }) => init.method ?? "GET");
    expect(methods.filter((method) => method === "POST")).toHaveLength(1);
  });

  it("marks each lookup created empty in the result, and names each unit that uses it (review R2)", async () => {
    const { stateOf } = await run(fakeCore());
    const message = stateOf("empty-lookups")?.message ?? "";
    expect(message).toMatch(/empty/);
    expect(message).toMatch(/Synth Flood/);
    expect(message).toMatch(/Rule 44/);
  });

  it("refuses a scheme name that starts with [, and sends nothing", async () => {
    const core = fakeCore();
    const { stateOf } = await run(core, setup({ schemeName: "[Synth] Home" }));
    expect(stateOf("scheme")?.state).toBe("failed");
    expect(core.posts.some(({ path }) => path === "/schemes/")).toBe(false);
  });
});

describe("importRuns: the checks before a write", () => {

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
    const built = importRuns({ readOnly: false, settingsReadable: true, writes: core.api, reads: core.api, plan, manifest, records, review, target: TARGET, map, onMap: () => {} });
    expect(built.ok).toBe(false);
  });

  it("refuses a map of another bundle or environment", () => {
    const core = fakeCore();
    const { plan, manifest, records, review } = setup();
    const built = importRuns({ readOnly: false, settingsReadable: true, writes: core.api, reads: core.api, plan, manifest, records, review, target: TARGET, map: emptyImportMap(MANIFEST.bundleId, "labs"), onMap: () => {} });
    expect(built.ok).toBe(false);
  });
});

// Task 10a: the fields and the settings of the source scheme go in the scheme create, and the read-back compares them.
describe("importRuns: the fields and settings of the scheme (Task 10a)", () => {
  const MANIFEST_10A: Manifest = { ...MANIFEST_6, scheme: SCHEME_10A };
  // The fields of SchemeBase that Core leaves out of the read when they hold the default of their type
  // (DefaultValueHandling.Ignore, SchemesApi/Models/Schemes/Scheme.cs:13-94). isPremiumFinance and isSharedScheme have
  // no such attribute (:53-54).
  const ALWAYS_READ = new Set(["isPremiumFinance", "isSharedScheme", "name", "insurers", "schemeId", "accountId", "primaryCategoryId", "schemeSettings"]);
  // The nullable decimals (Scheme.cs:51-52, :59-60): Ignore leaves out null only, so a 0 is in the read.
  const NULLABLE = new Set(["initialMonthlyPercentage", "monthlyMaxPremium"]);
  // Core's read of a created scheme: a false flag, a 0 number, a null text, and "" leave the read, and the settings go
  // only to a reader that can see them (BLL/SchemeSettingsService.cs:27-37).
  function coreRead(record: Row, { settings = true, change = {} }: { settings?: boolean; change?: Row } = {}): Row {
    const read: Row = {};
    for (const [key, value] of Object.entries({ ...record, ...change })) {
      if (NULLABLE.has(key) ? value === null : !ALWAYS_READ.has(key) && (value === false || value === 0 || value === null || value === "")) continue;
      read[key] = value;
    }
    read.schemeSettings = settings ? (record.schemeSettings ?? []) : [];
    return read;
  }
  function coreWith(view: (record: Row) => Row) {
    const holder: { core?: ReturnType<typeof fakeCore> } = {};
    holder.core = fakeCore((method, path) => {
      const match = /^\/schemes\/(\d+)$/.exec(path);
      const record = match ? holder.core?.schemes.get(Number(match[1])) : undefined;
      return method === "GET" && record ? json(200, view(record)) : undefined;
    });
    return holder.core;
  }
  const schemeBody = (core: ReturnType<typeof fakeCore>) => core.posts.find(({ path }) => path === "/schemes/")?.body;

  it("sends each field and setting of the bundle, colourRef, and the secondary category by the same id, and no source id", async () => {
    const core = coreWith((record) => coreRead(record));
    const setupResult = setup({}, RECORDS_6, MANIFEST_10A);
    const { stateOf, map } = await run(core, setupResult);
    const body = schemeBody(core);
    const created = entryOf(map, mappingKey("insurer", 9))?.targetId;
    expect(body).toEqual({
      name: "Synth Home",
      primaryCategoryId: 4,
      secondaryCategoryId: 3,
      insurers: [7 + OFFSET, created],
      ...Object.fromEntries(SCHEME_FIELDS_10A.map(({ name, value }) => [name, value])),
      // Shared on the source, sent as not shared (Nic, 2026-11-30).
      isSharedScheme: false,
      schemeSettings: SCHEME_SETTINGS_10A,
    });
    for (const key of ["schemeId", "accountId", "masterAccountId", "currencyCode", "salesTypeComputed", "sharedToMasterAccountId", "schemeSetLiveById", "createdById", "createdDate"]) {
      expect(body).not.toHaveProperty(key);
    }
    expect(stateOf("scheme")?.state).toBe("done");
  });

  it("reads back each field and setting, and takes a value that Core leaves out of the read as its default", async () => {
    const core = coreWith((record) => coreRead(record));
    const { result, stateOf } = await run(core, setup({}, RECORDS_6, MANIFEST_10A));
    expect(stateOf("scheme")?.state).toBe("done");
    const fields = result.readBack.filter(({ field }) => field.startsWith("Scheme")).map(({ field }) => field);
    for (const { name } of SCHEME_FIELDS_10A) expect(fields).toContain(`Scheme: ${name}`);
    for (const { key } of SCHEME_SETTINGS_10A) expect(fields).toContain(`Scheme setting: ${key}`);
    expect(fields).toContain("Scheme: secondaryCategoryId");
    expect(result.readBack.filter(({ matches }) => !matches)).toEqual([]);
  });

  it("fails the step on a field or a setting that differs, and names the field and the key with no value", async () => {
    const core = coreWith((record) => {
      const read = coreRead(record, { change: { allowMonthly: false, description: "Changed text" } });
      read.schemeSettings = [{ key: "DaysQuoteValid", value: "60" }, ...SCHEME_SETTINGS_10A.slice(1)];
      return read;
    });
    const { stateOf } = await run(core, setup({}, RECORDS_6, MANIFEST_10A));
    const step = stateOf("scheme");
    expect(step?.state).toBe("failed");
    expect(step?.message).toContain("allowMonthly");
    expect(step?.message).toContain("description");
    expect(step?.message).toContain("DaysQuoteValid");
    expect(step?.message).not.toContain("Changed text");
    expect(step?.message).not.toContain("60");
  });

  it("takes an absent lcid on read as 0, not as 2057: Ignore compares with default(int) (review R1)", async () => {
    const core = coreWith((record) => {
      const read = coreRead(record);
      delete read.lcid;
      return read;
    });
    const { stateOf } = await run(core, setup({}, RECORDS_6, MANIFEST_10A));
    expect(stateOf("scheme")?.state).toBe("failed");
    expect(stateOf("scheme")?.message).toContain("Scheme: lcid");
  });

  it("takes an absent nullable decimal on read as null only, so a sent 0 must be in the read (review O4)", async () => {
    const fields = [...SCHEME_FIELDS_10A, { name: "initialMonthlyPercentage", value: 0 }, { name: "monthlyMaxPremium", value: 0 }];
    const manifest: Manifest = { ...MANIFEST_10A, scheme: { ...SCHEME_10A, fields } };
    const kept = await run(coreWith((record) => coreRead(record)), setup({}, RECORDS_6, manifest));
    expect(kept.stateOf("scheme")?.state).toBe("done");
    const dropped = coreWith((record) => {
      const read = coreRead(record);
      delete read.initialMonthlyPercentage;
      delete read.monthlyMaxPremium;
      return read;
    });
    const { stateOf } = await run(dropped, setup({}, RECORDS_6, manifest));
    expect(stateOf("scheme")?.state).toBe("failed");
    expect(stateOf("scheme")?.message).toContain("Scheme: initialMonthlyPercentage");
    expect(stateOf("scheme")?.message).toContain("Scheme: monthlyMaxPremium");
  });

  it("checks each field and setting again when it builds the body (review O5)", async () => {
    const core = coreWith((record) => coreRead(record));
    const setupResult = setup({}, RECORDS_6, MANIFEST_10A);
    setupResult.plan.scheme.fields.push({ name: "accountId", value: 4471 }, { name: "schemeRef", value: "synth.person@example.test" });
    setupResult.plan.scheme.settings.push({ key: "FinanceProvider", value: "x" });
    await run(core, setupResult);
    const body = schemeBody(core);
    expect(body).not.toHaveProperty("accountId");
    expect(body).not.toHaveProperty("schemeRef");
    expect((body?.schemeSettings as { key: string }[]).map(({ key }) => key)).toEqual(SCHEME_SETTINGS_10A.map(({ key }) => key));
  });

  it("fails the step when a setting is absent on read and the user can read every setting", async () => {
    const core = coreWith((record) => coreRead(record, { settings: false }));
    const { stateOf } = await run(core, setup({}, RECORDS_6, MANIFEST_10A));
    expect(stateOf("scheme")?.state).toBe("failed");
    expect(stateOf("scheme")?.message).toContain("DaysQuoteValid");
  });

  it("refuses the scheme step before any write when the bundle has settings and the user is not an AdmSuperUser (review R2)", async () => {
    const core = coreWith((record) => coreRead(record, { settings: false }));
    const { stateOf } = await run(core, setup({}, RECORDS_6, MANIFEST_10A), undefined, { settingsReadable: false });
    expect(stateOf("scheme")?.state).toBe("failed");
    expect(stateOf("scheme")?.message).toContain(STEP_TEXT.settingsAccess);
    expect(core.posts.some(({ path }) => path === "/schemes/")).toBe(false);
  });

  it("creates a scheme with no settings for a user who is not an AdmSuperUser", async () => {
    const core = coreWith((record) => coreRead(record, { settings: false }));
    const manifest: Manifest = { ...MANIFEST_10A, scheme: { ...SCHEME_10A, settings: [] } };
    const { stateOf } = await run(core, setup({}, RECORDS_6, manifest, { settingsReadable: false }), undefined, { settingsReadable: false });
    expect(stateOf("scheme")?.state).toBe("done");
  });

  it("blocks Confirm in the proposal when the bundle has settings and the user is not an AdmSuperUser, unless the scheme step is left out (review R2)", () => {
    const blocked = setup({}, RECORDS_6, MANIFEST_10A, { settingsReadable: false }).plan;
    expect(blocked.ready).toBe(false);
    expect(blocked.issues.find(({ blocking }) => blocking)?.reason).toBe(STEP_TEXT.settingsAccess);
    expect(blocked.steps.find(({ kind }) => kind === "scheme")?.notes).toContain(STEP_TEXT.settingsAccess);
    expect(setup({}, RECORDS_6, MANIFEST_10A).plan.ready).toBe(true);
    const leftOut = setup({ leftOutSteps: ["scheme"] }, RECORDS_6, MANIFEST_10A, { settingsReadable: false }).plan;
    expect(leftOut.issues.some(({ reason }) => reason === STEP_TEXT.settingsAccess)).toBe(false);
  });

  // Slice 10 Task 3: the person outside AdmSuperUsers chose "Create the scheme without its settings" at load.
  it("creates the scheme with no setting, and the result lists each setting as left out with the reason code (slice 10 Task 3)", async () => {
    const core = coreWith((record) => coreRead(record, { settings: false }));
    const setupResult = setup({ withoutSettings: true }, RECORDS_6, MANIFEST_10A, { settingsReadable: false });
    expect(setupResult.plan.ready).toBe(true);
    const { result, stateOf, map } = await run(core, setupResult, undefined, { settingsReadable: false });
    expect(stateOf("scheme")?.state).toBe("done");
    expect(schemeBody(core)).not.toHaveProperty("schemeSettings");
    const message = stateOf("scheme")?.message ?? "";
    for (const { key } of SCHEME_SETTINGS_10A) expect(message).toContain(`Setting ${key} left out (${WITHOUT_SETTINGS_CODE})`);
    expect(message).not.toContain(STEP_TEXT.settingsAccess);
    const markdown = importResultMarkdown(setupResult.plan, { result, loadAgain: false }, map);
    for (const { key } of SCHEME_SETTINGS_10A) expect(markdown).toContain(`Setting ${key} left out (${WITHOUT_SETTINGS_CODE})`);
  });

  // Review of Task 3: no setting value reaches the step message or the result markdown. The values are distinct, because
  // "30" and "Synth" of SCHEME_SETTINGS_10A are also in other text of the fixture, such as the name Synth Home.
  it("puts no setting value in the step message or the result markdown (slice 10 Task 3)", async () => {
    const values = ["73916", "QvxSentinelLookup"];
    const manifest: Manifest = { ...MANIFEST_10A, scheme: { ...SCHEME_10A, settings: [{ key: "DaysQuoteValid", value: values[0] }, { key: "AddressLookup", value: values[1] }] } };
    const core = coreWith((record) => coreRead(record, { settings: false }));
    const setupResult = setup({ withoutSettings: true }, RECORDS_6, manifest, { settingsReadable: false });
    const { result, stateOf, map } = await run(core, setupResult, undefined, { settingsReadable: false });
    const message = stateOf("scheme")?.message ?? "";
    expect(message).toContain(`Setting DaysQuoteValid left out (${WITHOUT_SETTINGS_CODE})`);
    const markdown = importResultMarkdown(setupResult.plan, { result, loadAgain: false }, map);
    for (const value of values) {
      expect(message).not.toContain(value);
      expect(markdown).not.toContain(value);
      expect(JSON.stringify(core.posts)).not.toContain(value);
    }
  });

  it("sends no field outside the create's fields, and no setting that the export may not hold", async () => {
    const core = coreWith((record) => coreRead(record));
    const rogue: Manifest = {
      ...MANIFEST_10A,
      scheme: {
        ...SCHEME_10A,
        fields: [...SCHEME_FIELDS_10A, { name: "accountId", value: 4471 }, { name: "schemeSetLiveById", value: 77 }, { name: "schemeRef", value: "synth.person@example.test" }],
        settings: [...SCHEME_SETTINGS_10A, { key: "FinanceProvider", value: "x" }, { key: "Synth key; drop", value: "1" }],
      },
    };
    await run(core, setup({}, RECORDS_6, rogue));
    const body = schemeBody(core);
    expect(body).not.toHaveProperty("accountId");
    expect(body).not.toHaveProperty("schemeSetLiveById");
    expect(body).not.toHaveProperty("schemeRef");
    expect((body?.schemeSettings as { key: string }[]).map(({ key }) => key)).toEqual(SCHEME_SETTINGS_10A.map(({ key }) => key));
  });

  it("creates a scheme from a bundle with no fields or settings as before, with colourRef empty", async () => {
    const core = fakeCore();
    await run(core);
    expect(Object.keys(schemeBody(core) ?? {}).sort()).toEqual(["colourRef", "insurers", "name", "primaryCategoryId"]);
    expect(schemeBody(core)?.colourRef).toBe("");
  });

  it("shows the counts and each item left out on the scheme step of the proposal, and a note for an older bundle", () => {
    const step = setup({}, RECORDS_6, MANIFEST_10A).plan.steps.find(({ kind }) => kind === "scheme");
    expect(step?.notes).toEqual([
      "10 fields and 3 settings from the source.",
      `Field schemeSetLiveById left out: ${SCHEME_10A.leftOut?.[0].reason}`,
      `Setting FinanceProvider left out: ${SCHEME_10A.leftOut?.[1].reason}`,
    ]);
    expect(step?.after).toMatchObject({ secondaryCategoryId: 3, fields: 10, settings: 3 });
    const older = setup().plan.steps.find(({ kind }) => kind === "scheme");
    expect(older?.notes).toEqual([PLAN_TEXT.noSchemeSettings]);
  });
});

// Slice 7 Task 14: the template step. The template of the fixture is template 31 under insurer 7, with a small
// synthetic file. Core gives each new template an id far from every source id.
describe("importRuns: templates (Task 14)", () => {
  const withTemplates = (edits: Partial<ImportEdits> = {}, records: BundleRecord[] = RECORDS_6) => setup({ leftOutUnits: WITH_TEMPLATES, ...edits }, records);
  const templateRecord = (change: Record<string, unknown>) => RECORDS_6.map((record) => (record.unit.kind === "template" ? { ...record, body: { ...TEMPLATE_31_BODY, ...change } } : record));
  const templatePosts = (core: ReturnType<typeof fakeCore>) => core.posts.filter(({ path }) => path.startsWith("/documenttemplates") || path === "/fileuploads/upload");

  it("runs the template step after the endorsements and before the question set", () => {
    const keys = withTemplates().plan.steps.map(({ key }) => key);
    expect(keys.indexOf("templates:templates-1.json")).toBe(keys.indexOf("endorsements:endorsements-1.json") + 1);
    expect(keys.indexOf("question-set:question-set-1.json")).toBe(keys.indexOf("templates:templates-1.json") + 1);
  });

  it("uploads the file, creates the template on the new scheme under the mapped insurer, attaches the file, and reads it back", async () => {
    const core = fakeCore();
    const { stateOf, map, result } = await run(core, withTemplates());
    const schemeId = entryOf(map, mappingKey("scheme", 501))?.targetId;
    expect(templatePosts(core).map(({ path }) => path.replace(/\d+/, "{id}"))).toEqual(["/fileuploads/upload", "/documenttemplates/", "/documenttemplates/{id}:uploaddocument"]);
    const [upload, create, attach] = templatePosts(core);
    expect(upload.body).toEqual({ fileName: "documenttemplate.pdf", size: TEMPLATE_BYTES.byteLength });
    const { file: _file, schemeId: _scheme, insurerId: _insurer, ...settings } = TEMPLATE_31_BODY;
    expect(create.body).toEqual({ ...settings, schemeId, insurerId: 7 + OFFSET });
    const id = entryOf(map, mappingKey("template", 31))?.targetId;
    expect(id).toBeDefined();
    expect(attach.path).toBe(`/documenttemplates/${String(id)}:uploaddocument`);
    expect([...(core.uploads.values())][0].bytes).toEqual(TEMPLATE_BYTES);
    expect(stateOf("templates:templates-1.json")?.state).toBe("done");
    const rows = result.readBack.filter(({ field }) => field.startsWith("Template Schedule"));
    expect(rows.map(({ field }) => field)).toEqual(expect.arrayContaining(["Template Schedule: name", "Template Schedule: type", "Template Schedule: file"]));
    expect(rows.filter(({ matches }) => !matches)).toEqual([]);
  });

  // Slice 10 Task 12: template 31 is under insurer 60, which is not on the source scheme. The bundle holds its record.
  it("creates the insurer of a template that is not on the source scheme, keeps it off the new scheme, and creates the template under it", async () => {
    const spare = { sourceId: 60, name: "Spare Insurer", prefix: "SPA", policyRefPrefix: "SPAP", fullname: "Spare Insurer Limited", regulator: null, tradeDeclaration: null };
    const records = templateRecord({ insurerId: 60 }).map((record) =>
      record.unit.kind === "template" ? { ...record, sourceIds: record.sourceIds.map((slot) => (slot.path === "insurerId" ? { ...slot, sourceId: 60 } : slot)) } : record,
    );
    const manifest: Manifest = {
      ...MANIFEST_6,
      scheme: { ...MANIFEST_6.scheme, templateInsurers: [spare] },
      references: [...MANIFEST_6.references, { kind: "insurer", sourceId: 60, name: "Spare Insurer", held: true }],
    };
    const core = fakeCore();
    const { map, stateOf } = await run(core, setup({ leftOutUnits: WITH_TEMPLATES }, records, manifest, { choices: [[mappingKey("insurer", 60), { kind: "create" }]] }));
    const insurerPosts = core.posts.filter(({ path }) => path === "/insurers/").map(({ body }) => (body as { name: string }).name);
    expect(insurerPosts).toEqual(["Calder Re", "Spare Insurer"]);
    const spareId = entryOf(map, mappingKey("insurer", 60))?.targetId;
    expect(spareId).toBeDefined();
    expect(spareId).not.toBe(60);
    const scheme = core.posts.find(({ path }) => path === "/schemes/")?.body as { insurers: number[] };
    expect(scheme.insurers).not.toContain(spareId);
    const create = core.posts.find(({ path }) => path === "/documenttemplates/")?.body as { insurerId: number };
    expect(create.insurerId).toBe(spareId);
    expect(stateOf("insurers")?.state).toBe("done");
    expect(stateOf("templates:templates-1.json")?.state).toBe("done");
  });

  it("puts the source key and the new id of each template in the import map, at once, for Task 11", async () => {
    const core = fakeCore();
    const { map, saved } = await run(core, withTemplates());
    const entry = entryOf(map, mappingKey("template", 31));
    expect(entry).toMatchObject({ idKind: "template", sourceId: 31, name: "Schedule", how: "created" });
    expect(entry?.targetId).not.toBe(31);
    // The map with the template is saved before the attach.
    const attachAt = core.fake.calls.findIndex(({ url }) => url.includes(":uploaddocument"));
    expect(attachAt).toBeGreaterThan(-1);
    expect(saved.some((item) => entryOf(item, mappingKey("template", 31)) !== undefined)).toBe(true);
  });

  it("sends no source id in a template write body, and keeps insurer 0 as 0", async () => {
    const core = fakeCore();
    await run(core, withTemplates({}, templateRecord({ insurerId: 0 }).map((record) => (record.unit.kind === "template" ? { ...record, sourceIds: record.sourceIds.filter(({ idKind }) => idKind !== "insurer") } : record))));
    const create = core.posts.find(({ path }) => path === "/documenttemplates/");
    expect(create?.body.insurerId).toBe(0);
    for (const { path, body } of core.posts) for (const id of idValues(body)) expect(SOURCE_IDS.has(id) && id !== 4, `${path} ${id}`).toBe(false);
    expect(create?.body).not.toHaveProperty("documentTemplateId");
    expect(create?.body).not.toHaveProperty("file");
  });

  it.each<[string, Record<string, unknown>]>([
    ["a type of DOCX with a pdf file", { type: "DOCX" }],
    ["a type that Core does not know", { type: "XLSX" }],
    ["no type", { type: undefined }],
    ["a file extension in capitals", { file: { ...TEMPLATE_31_BODY.file, fileExtension: "PDF" } }],
  ])("refuses before the upload %s, and creates no template", async (_name, change) => {
    const core = fakeCore();
    const { stateOf, map } = await run(core, withTemplates({}, templateRecord(change)));
    expect(templatePosts(core)).toEqual([]);
    const step = stateOf("templates:templates-1.json");
    expect(step?.state).toBe("failed");
    expect(step?.message).toMatch(/Schedule/);
    expect(step?.message).toMatch(/extension/);
    expect(entryOf(map, mappingKey("template", 31))).toBeUndefined();
    expect(stateOf("question-set:question-set-1.json")?.state).toBe("not run");
  });

  // Slice 10 Task 13: the person sets the type of the template to that of its file.
  it("creates the template with the type of its file when the person sets it, attaches the file, and names the change", async () => {
    const core = fakeCore();
    const { stateOf, map, result } = await run(core, withTemplates({ templateTypes: [TEMPLATE_31] }, templateRecord({ type: "DOCX" })));
    expect(templatePosts(core).map(({ path }) => path.replace(/\d+/, "{id}"))).toEqual(["/fileuploads/upload", "/documenttemplates/", "/documenttemplates/{id}:uploaddocument"]);
    const [upload, create] = templatePosts(core);
    expect(upload.body).toEqual({ fileName: "documenttemplate.pdf", size: TEMPLATE_BYTES.byteLength });
    expect(create.body.type).toBe("PDF");
    const id = entryOf(map, mappingKey("template", 31))?.targetId;
    expect(core.templates.get(id as number)?.fileExtension).toBe("pdf");
    expect(core.templates.get(id as number)?.file).toEqual(TEMPLATE_BYTES);
    const step = stateOf("templates:templates-1.json");
    expect(step?.state).toBe("done");
    expect(step?.message).toMatch(/set the type of template Schedule from DOCX to PDF, the type of its file/);
    expect(result.readBack.find(({ field }) => field === "Template Schedule: type")).toMatchObject({ intended: "PDF", readBack: "PDF", matches: true });
  });

  it("refuses before the upload a type change that the plan did not offer", async () => {
    const core = fakeCore();
    const { stateOf } = await run(core, withTemplates({ templateTypes: [TEMPLATE_31] }, templateRecord({ type: "DOCX", file: { ...TEMPLATE_31_BODY.file, fileExtension: "qsd" } })));
    expect(templatePosts(core)).toEqual([]);
    expect(stateOf("templates:templates-1.json")?.state).toBe("failed");
  });

  // Review of Task 13: the step runs the offer again on the body. A change in the plan that code did not offer goes in
  // no write.
  it("refuses before the upload a type change in the plan for a body that has no offer", async () => {
    const core = fakeCore();
    const records = templateRecord({ type: "DOCX", file: { ...TEMPLATE_31_BODY.file, fileExtension: "qsd" } });
    const base = withTemplates({}, records);
    const forged = { ...base, plan: { ...base.plan, templateTypes: [{ key: TEMPLATE_31, name: "Schedule", from: "DOCX", to: "QSD", set: true }] } };
    const { stateOf } = await run(core, forged);
    expect(templatePosts(core)).toEqual([]);
    expect(stateOf("templates:templates-1.json")?.state).toBe("failed");
  });

  it("keeps the type of the bundle when the plan has a change for a body whose file matches its type", async () => {
    const core = fakeCore();
    const base = withTemplates();
    const forged = { ...base, plan: { ...base.plan, templateTypes: [{ key: TEMPLATE_31, name: "Schedule", from: "PDF", to: "DOC", set: true }] } };
    const { stateOf } = await run(core, forged);
    expect(core.posts.find(({ path }) => path === "/documenttemplates/")?.body.type).toBe("PDF");
    expect(stateOf("templates:templates-1.json")?.message ?? "").not.toMatch(/set the type/);
  });

  it("names the type change when a second run attaches the file to a template that an earlier run created with the type of the file", async () => {
    let attaches = 0;
    const core = fakeCore((method, path) => (method === "POST" && path.endsWith(":uploaddocument") && ++attaches === 1 ? json(500, {}) : undefined));
    const records = templateRecord({ type: "DOCX" });
    const first = await run(core, withTemplates({ templateTypes: [TEMPLATE_31] }, records));
    expect(first.stateOf("templates:templates-1.json")?.state).toBe("outcome unknown");
    const second = await run(core, withTemplates({ templateTypes: [TEMPLATE_31] }, records), first.map);
    const step = second.stateOf("templates:templates-1.json");
    expect(step?.state).toBe("done");
    expect(step?.message).toMatch(/set the type of template Schedule from DOCX to PDF, the type of its file/);
  });

  it("says that the target template already has the type of the file when the person removed the type change between runs", async () => {
    let attaches = 0;
    const core = fakeCore((method, path) => (method === "POST" && path.endsWith(":uploaddocument") && ++attaches === 1 ? json(500, {}) : undefined));
    const records = templateRecord({ type: "DOCX" });
    const first = await run(core, withTemplates({ templateTypes: [TEMPLATE_31] }, records));
    const before = core.posts.length;
    const second = await run(core, withTemplates({}, records), first.map);
    expect(core.posts.slice(before).filter(({ path }) => path.startsWith("/documenttemplates") || path === "/fileuploads/upload")).toEqual([]);
    const step = second.stateOf("templates:templates-1.json");
    expect(step?.state).toBe("failed");
    expect(step?.message).toMatch(/already has the type PDF, the type of its file/);
    expect(step?.message).not.toMatch(/needs the file extension/);
  });

  it("refuses before the upload a file whose bytes do not match its size", async () => {
    const core = fakeCore();
    const { stateOf } = await run(core, withTemplates({}, templateRecord({ file: { ...TEMPLATE_31_BODY.file, size: 99 } })));
    expect(templatePosts(core)).toEqual([]);
    expect(stateOf("templates:templates-1.json")?.state).toBe("failed");
  });

  it("fails as not created, and names the size, when the upload gets 413", async () => {
    const core = fakeCore((method, path) => (method === "POST" && path === "/fileuploads/upload" ? new Response("", { status: 413 }) : undefined));
    const { stateOf, map } = await run(core, withTemplates());
    expect(core.posts.some(({ path }) => path === "/documenttemplates/")).toBe(false);
    const step = stateOf("templates:templates-1.json");
    expect(step?.state).toBe("failed");
    expect(step?.message).toMatch(/413/);
    expect(step?.message).toMatch(/MB/);
    expect(step?.message).toMatch(/not created/);
    expect(entryOf(map, mappingKey("template", 31))).toBeUndefined();
  });

  it("stops before any template write when the new scheme has a template of the same name and insurer that the map does not have", async () => {
    const core = fakeCore();
    const first = await run(core);
    const schemeId = entryOf(first.map, mappingKey("scheme", 501))?.targetId ?? 0;
    core.templates.set(80010, { documentTemplateId: 80010, schemeId, insurerId: 7 + OFFSET, name: "Schedule", type: "PDF", fileExtension: "pdf", history: 0 });
    const second = await run(core, withTemplates(), first.map);
    expect(templatePosts(core)).toEqual([]);
    expect(second.stateOf("templates:templates-1.json")?.state).toBe("outcome unknown");
    expect(second.stateOf("templates:templates-1.json")?.message).toMatch(/80010/);
  });

  it("continues from the import map on a second run: it creates no template again, and reads the template and its file", async () => {
    const core = fakeCore();
    const first = await run(core, withTemplates());
    const before = core.posts.length;
    const second = await run(core, withTemplates(), first.map);
    expect(core.posts.slice(before)).toEqual([]);
    expect(second.stateOf("templates:templates-1.json")?.state).toBe("done");
    expect(second.stateOf("templates:templates-1.json")?.message).toMatch(/Already on the target/);
  });

  it("uploads and attaches the file on a second run when the template of the map has no file, and creates no template again", async () => {
    let attaches = 0;
    const core = fakeCore((method, path) => (method === "POST" && path.endsWith(":uploaddocument") && ++attaches === 1 ? json(500, {}) : undefined));
    const first = await run(core, withTemplates());
    expect(first.stateOf("templates:templates-1.json")?.state).toBe("outcome unknown");
    expect(entryOf(first.map, mappingKey("template", 31))).toBeDefined();
    const before = core.posts.length;
    const second = await run(core, withTemplates(), first.map);
    // The question set and the rules waited for the template step, so they go on the second run (Task 11).
    expect(core.posts.slice(before).map(({ path }) => path.replace(/\d+/, "{id}"))).toEqual([
      "/fileuploads/upload",
      "/documenttemplates/{id}:uploaddocument",
      "/questionsets/scheme/{id}/",
      "/rules/",
      "/rules/",
      "/rules/",
      "/rules/",
    ]);
    expect(second.stateOf("templates:templates-1.json")?.state).toBe("done");
  });

  it("names a template of the map that is not on the target as missing, and does not create it again", async () => {
    const core = fakeCore();
    const first = await run(core, withTemplates());
    const id = entryOf(first.map, mappingKey("template", 31))?.targetId ?? 0;
    core.templates.delete(id);
    const before = core.posts.length;
    const second = await run(core, withTemplates(), first.map);
    expect(core.posts.slice(before)).toEqual([]);
    expect(second.stateOf("templates:templates-1.json")?.state).toBe("failed");
    expect(second.missing).toEqual([expect.objectContaining({ key: mappingKey("template", 31), targetId: id })]);
  });

  it("fails the step when the read-back of the settings differs, and names the field with no value", async () => {
    const core = fakeCore((method, path) => {
      if (method !== "GET" || !/^\/documenttemplates\/\d+$/.test(path)) return undefined;
      const record = core.templates.get(Number(path.split("/")[2]));
      return record ? json(200, { ...record, file: undefined, enabled: false, fileUrl: "https://schemeservedevuk.blob.core.windows.net/archive/t.pdf?sig=s" }) : undefined;
    });
    const { stateOf } = await run(core, withTemplates());
    const step = stateOf("templates:templates-1.json");
    expect(step?.state).toBe("failed");
    expect(step?.message).toMatch(/enabled/);
    expect(stateOf("question-set:question-set-1.json")?.state).toBe("not run");
  });

  it("fails the step when the read-back has no file", async () => {
    const core = fakeCore((method, path) => (method === "POST" && path.endsWith(":uploaddocument") ? json(202, {}) : undefined));
    const { stateOf } = await run(core, withTemplates());
    const step = stateOf("templates:templates-1.json");
    expect(step?.state).toBe("failed");
    expect(step?.message).toMatch(/no file/);
  });

  // Review R2 of Task 14: the two writes that may have been sent when Core gives no clear answer.
  const timeout = () => {
    throw new DOMException("The write took too long.", "TimeoutError");
  };
  const leftBy = (core: ReturnType<typeof fakeCore>, ids: number[]) => (_method: string, _path: string, body: Row | undefined) => {
    for (const id of ids) core.templates.set(id, { ...body, documentTemplateId: id, fileExtension: "pdf", history: 0 });
  };

  it("keeps the one template that a failed create left, names the unused upload, and attaches only on the next run", async () => {
    let creates = 0;
    const core: ReturnType<typeof fakeCore> = fakeCore((method, path, body) => {
      if (method !== "POST" || path !== "/documenttemplates/" || ++creates !== 1) return undefined;
      leftBy(core, [80020])(method, path, body);
      return json(500, {});
    });
    const first = await run(core, withTemplates());
    const step = first.stateOf("templates:templates-1.json");
    expect(step?.state).toBe("outcome unknown");
    expect(step?.message).toMatch(/80020/);
    // The upload of the first run is not used. The message names its ids, so that someone can clean it up.
    expect(step?.message).toContain(guid(1));
    expect(step?.message).toContain(guid(501));
    expect(entryOf(first.map, mappingKey("template", 31))?.targetId).toBe(80020);
    const before = core.posts.length;
    const second = await run(core, withTemplates(), first.map);
    expect(core.posts.slice(before).map(({ path }) => path.replace(/scheme\/\d+/, "scheme/{id}"))).toEqual([
      "/fileuploads/upload",
      "/documenttemplates/80020:uploaddocument",
      "/questionsets/scheme/{id}/",
      "/rules/",
      "/rules/",
      "/rules/",
      "/rules/",
    ]);
    expect(second.stateOf("templates:templates-1.json")?.state).toBe("done");
  });

  it.each<[string, number[], () => Response]>([
    ["a timeout that left no template", [], timeout],
    ["a 500 that left no template", [], () => json(500, {})],
    ["a 500 that left two templates", [80021, 80022], () => json(500, {})],
  ])("gives outcome unknown after %s, puts no template in the map, and names the unused upload", async (_name, left, answer) => {
    const core: ReturnType<typeof fakeCore> = fakeCore((method, path, body) => {
      if (method !== "POST" || path !== "/documenttemplates/") return undefined;
      leftBy(core, left)(method, path, body);
      return answer();
    });
    const { stateOf, map } = await run(core, withTemplates());
    const step = stateOf("templates:templates-1.json");
    expect(step?.state).toBe("outcome unknown");
    expect(step?.message).toContain(guid(501));
    expect(entryOf(map, mappingKey("template", 31))).toBeUndefined();
    expect(core.posts.some(({ path }) => path.endsWith(":uploaddocument"))).toBe(false);
  });

  it("is done when a failed attach took effect: the read gives a file link", async () => {
    const core: ReturnType<typeof fakeCore> = fakeCore((method, path) => {
      const found = /^\/documenttemplates\/(\d+):uploaddocument$/.exec(path);
      if (method !== "POST" || !found) return undefined;
      const template = core.templates.get(Number(found[1]));
      if (template) core.templates.set(Number(found[1]), { ...template, history: 1, file: TEMPLATE_BYTES });
      return json(502, {});
    });
    const { stateOf, result } = await run(core, withTemplates());
    expect(stateOf("templates:templates-1.json")?.state).toBe("done");
    expect(result.readBack.filter(({ matches }) => !matches)).toEqual([]);
  });

  it("gives outcome unknown when a timeout on the attach left no file, and names the unused upload", async () => {
    const core = fakeCore((method, path) => (method === "POST" && path.endsWith(":uploaddocument") ? timeout() : undefined));
    const { stateOf, map } = await run(core, withTemplates());
    const step = stateOf("templates:templates-1.json");
    expect(step?.state).toBe("outcome unknown");
    expect(step?.message).toContain(guid(501));
    expect(entryOf(map, mappingKey("template", 31))).toBeDefined();
  });

  it("keeps the signed file link out of the outcome, the read-back, the saved maps, and the result download (review O3)", async () => {
    const core = fakeCore();
    const setupResult = withTemplates();
    const { result, saved, map, stateOf } = await run(core, setupResult);
    expect(stateOf("templates:templates-1.json")?.state).toBe("done");
    const texts = [JSON.stringify(result), JSON.stringify(result.readBack), ...saved.map((item) => JSON.stringify(item)), importResultMarkdown(setupResult.plan, { result, loadAgain: false }, map)];
    for (const text of texts) {
      expect(text).not.toContain("sig=");
      expect(text).not.toContain("blob.core.windows.net");
    }
  });

  it("waits the write gap before the upload, the create, and the attach", async () => {
    let clock = 0;
    const core = fakeCore(() => undefined, { now: () => clock });
    await run(core, withTemplates(), undefined, { writeGapMs: 1000, now: () => clock, sleep: async (ms) => void (clock += ms) });
    const times = core.posts.map(({ at }) => at);
    // Eight writes of Task 10 and 14, the save of the question set, and four rules (Task 11).
    expect(times).toHaveLength(14);
    for (let at = 1; at < times.length; at += 1) expect(times[at] - times[at - 1]).toBeGreaterThanOrEqual(1000);
  });
});

// Task 11: the question-set save, Publish, and the risk groups. SchemeServe writes the saved file on a save, and creates
// a risk group record, with its id, only on Publish (QuestionSetsApi/DAL/QuestionSetsData.cs:123-131, :467-500).
describe("importRuns: the question set and Publish (Task 11)", () => {
  const withTemplates = (edits: Partial<ImportEdits> = {}, records: BundleRecord[] = RECORDS_6) => setup({ leftOutUnits: WITH_TEMPLATES, ...edits }, records);
  const setPosts = (core: ReturnType<typeof fakeCore>) => core.posts.filter(({ path }) => path.startsWith("/questionsets/"));
  // A publish has no body, so core.posts does not hold it.
  const publishCalls = (core: ReturnType<typeof fakeCore>) => core.fake.calls.filter(({ url, init }) => init.method === "POST" && url.endsWith(":publish")).map(({ url }) => new URL(url).pathname);
  const pagesOf = (set: Row) => set.questionPages as Row[];

  it("saves the cut set on the new scheme, with the target template id in text, and only the fields that the save takes", async () => {
    const core = fakeCore();
    const { stateOf, map } = await run(core, withTemplates());
    const schemeId = entryOf(map, mappingKey("scheme", 501))?.targetId;
    const templateId = entryOf(map, mappingKey("template", 31))?.targetId;
    expect(setPosts(core).map(({ path }) => path)).toEqual([`/questionsets/scheme/${String(schemeId)}/`]);
    const body = setPosts(core)[0].body;
    // QuestionSetInput takes questionPages, pageTriggers, and riskGroups only (QuestionSetsApi/Models/QuestionSets/QuestionSetInput.cs:17-23).
    expect(Object.keys(body).sort()).toEqual(["questionPages", "riskGroups"]);
    expect(body.riskGroups).toEqual([{ name: "Buildings" }]);
    // Page p-1 needs lookup 5 and page p-2 the broken lookup 16, so both are left out.
    expect(pagesOf(body).map((page) => page.name)).toEqual(["Documents", "Main"]);
    expect(pagesOf(body)[0].questions).toEqual([{ name: "Doc", text: `DOCUMENTTEMPLATE_ID_${String(templateId)}` }]);
    expect(JSON.stringify(body)).not.toContain("DOCUMENTTEMPLATE_ID_31");
    expect(stateOf("question-set:question-set-1.json")?.state).toBe("done");
    expect(stateOf("question-set:question-set-1.json")?.check).toBe("matches");
  });

  it("reads back each page and question of the cut on the saved set", async () => {
    const core = fakeCore();
    const { result } = await run(core, withTemplates());
    const rows = result.readBack.filter(({ field }) => field.startsWith("Question set"));
    expect(rows.map(({ field }) => field)).toEqual(expect.arrayContaining(["Question set: page Documents", "Question set: page Main", "Question set: risk group Buildings"]));
    expect(rows.filter(({ matches }) => !matches)).toEqual([]);
  });

  it("does not publish while Publish is off, the default", async () => {
    const core = fakeCore();
    const { stateOf } = await run(core, withTemplates());
    expect(publishCalls(core)).toEqual([]);
    expect(stateOf("publish")?.state).toBe("not run");
  });

  it("fails the step when the read-back lacks a page or a question of the cut", async () => {
    const core = fakeCore();
    core.saveRead.change = (set) => ({ ...set, questionPages: pagesOf(set).filter((page) => page.name !== "Main") });
    const { stateOf } = await run(core, withTemplates());
    const step = stateOf("question-set:question-set-1.json");
    expect(step?.state).toBe("failed");
    expect(step?.message).toMatch(/Main/);
  });

  it("fails the step when a source template id remains in the saved set", async () => {
    const core = fakeCore();
    core.saveRead.change = (set) => ({ ...set, questionPages: [...pagesOf(set), { name: "Extra", questions: [{ name: "Old", text: "DOCUMENTTEMPLATE_ID_31" }] }] });
    const { stateOf } = await run(core, withTemplates());
    const step = stateOf("question-set:question-set-1.json");
    expect(step?.state).toBe("failed");
    expect(step?.message).toMatch(/template 31/);
  });

  // Nic, 2026-11-30: a set that names a held risk group by id in text saves in two passes. Save 1 leaves out the
  // parts that hold such an id, Publish 1 creates the risk groups, Assist reads their ids, Save 2 sends the whole set
  // with the ids, and the publish step publishes again.
  const withCommission = RECORDS_6.map((record) =>
    record.unit.sourceId === "p-4"
      ? {
          ...record,
          sourceIds: [{ path: "questions.1.formula", idKind: "risk-group" as const, sourceId: 11, match: "Commission_11", at: 0 }],
          body: { name: "Main", questions: [{ name: "Premium", formula: "1" }, { name: "Total", formula: "Commission_11" }, { name: "Tax", formula: "2" }] },
        }
      : record,
  );
  // The writes to the question set in order: S for a save, P for a publish.
  const setWrites = (core: ReturnType<typeof fakeCore>) =>
    core.fake.calls.filter(({ url, init }) => init.method === "POST" && new URL(url).pathname.startsWith("/questionsets/")).map(({ url }) => (url.endsWith(":publish") ? "P" : "S"));
  const mainOf = (body: Row) => pagesOf(body).find((page) => page.name === "Main") as Row;

  it("saves in two passes when the set names a held risk group by id, with Publish on although the person did not tick it", async () => {
    const core = fakeCore();
    const { stateOf, map } = await run(core, withTemplates({}, withCommission));
    expect(setWrites(core)).toEqual(["S", "P", "S", "P"]);
    const [first, second] = setPosts(core).map(({ body }) => body);
    // Save 1 leaves out the question that holds the risk-group id, and keeps the rest of the page.
    expect(mainOf(first).questions).toEqual([{ name: "Premium", formula: "1" }, { name: "Tax", formula: "2" }]);
    expect(JSON.stringify(first)).not.toContain("Commission_11");
    const groupId = entryOf(map, mappingKey("risk-group", 11))?.targetId;
    expect(groupId).toBe(core.riskGroupRecords.find(({ name }) => name === "Buildings")?.riskGroupId);
    expect(mainOf(second).questions).toEqual([{ name: "Premium", formula: "1" }, { name: "Total", formula: `Commission_${String(groupId)}` }, { name: "Tax", formula: "2" }]);
    expect(stateOf("question-set:question-set-1.json")?.state).toBe("done");
    expect(stateOf("publish")?.state).toBe("done");
  });

  it("records each pass in the import map, so that a second run repeats none of them", async () => {
    let saves = 0;
    const core = fakeCore((method, path) => (method === "POST" && /^\/questionsets\/scheme\/\d+\/$/.test(path) && ++saves === 2 ? json(400, { title: "Synthetic refusal" }) : undefined));
    const first = await run(core, withTemplates({}, withCommission));
    expect(first.stateOf("question-set:question-set-1.json")?.state).toBe("failed");
    expect(setWrites(core)).toEqual(["S", "P", "S"]);
    const second = await run(core, withTemplates({}, withCommission), first.map);
    expect(setWrites(core)).toEqual(["S", "P", "S", "S", "P"]);
    expect(second.stateOf("question-set:question-set-1.json")?.state).toBe("done");
    const third = await run(core, withTemplates({}, withCommission), second.map);
    expect(setWrites(core)).toHaveLength(5);
    expect(third.stateOf("publish")?.state).toBe("done");
  });

  it("does not publish a first save that failed its check, also on a second run (re-review R1)", async () => {
    const core = fakeCore();
    // Every first save reads back without the question Premium.
    core.saveRead.change = (set) => (JSON.stringify(set).includes("Commission_") ? set : { ...set, questionPages: pagesOf(set).map((page) => (page.name === "Main" ? { ...page, questions: [] } : page)) });
    const first = await run(core, withTemplates({}, withCommission));
    expect(first.stateOf("question-set:question-set-1.json")?.state).toBe("failed");
    expect(first.stateOf("question-set:question-set-1.json")?.message).toMatch(/question Premium on page Main/);
    const second = await run(core, withTemplates({}, withCommission), first.map);
    expect(setWrites(core)).toEqual(["S", "S"]);
    expect(second.stateOf("question-set:question-set-1.json")?.state).toBe("failed");
  });

  it("stops before any write when PageCalculation names a risk group by id outside every list (re-review O1, O2)", async () => {
    const calculation = RECORDS_6.map((record) =>
      record.unit.sourceId === "p-4"
        ? {
            ...record,
            sourceIds: [{ path: "pageTitle", idKind: "risk-group" as const, sourceId: 11, match: "Commission_11", at: 0 }],
            body: { questionPageId: "PageCalculation", name: "Main", pageTitle: "Commission_11", questions: [] },
          }
        : record,
    );
    const setupResult = withTemplates({}, calculation);
    const settings = setupResult.plan.blocked.find(({ label }) => label === "The question-set settings");
    expect(settings?.open[0].reason).toMatch(/PageCalculation/);
    expect(setupResult.plan.ready).toBe(false);
    const core = fakeCore();
    const { stateOf } = await run(core, setupResult);
    expect(setWrites(core)).toEqual([]);
    expect(stateOf("question-set:question-set-1.json")?.state).toBe("failed");
    expect(stateOf("question-set:question-set-1.json")?.message).toMatch(/PageCalculation/);
  });

  it("names each page that the first save leaves out whole", async () => {
    const titled = RECORDS_6.map((record) =>
      record.unit.sourceId === "p-4"
        ? { ...record, sourceIds: [{ path: "pageTitle", idKind: "risk-group" as const, sourceId: 11, match: "Commission_11", at: 0 }], body: { name: "Main", pageTitle: "Commission_11", questions: [] } }
        : record,
    );
    const core = fakeCore();
    const { stateOf } = await run(core, withTemplates({}, titled));
    expect(setWrites(core)).toEqual(["S", "P", "S", "P"]);
    expect(stateOf("question-set:question-set-1.json")?.message).toMatch(/first save left out page Commission_11/);
  });

  it("checks the second save like the first: a missing question fails the step", async () => {
    let saves = 0;
    const core = fakeCore((method, path) => {
      if (method === "POST" && /^\/questionsets\/scheme\/\d+\/$/.test(path)) saves += 1;
      return undefined;
    });
    core.saveRead.change = (set) => (saves === 2 ? { ...set, questionPages: pagesOf(set).map((page) => (page.name === "Main" ? { ...page, questions: [] } : page)) } : set);
    const { stateOf } = await run(core, withTemplates({}, withCommission));
    const step = stateOf("question-set:question-set-1.json");
    expect(step?.state).toBe("failed");
    expect(step?.message).toMatch(/question Total on page Main/);
    expect(setWrites(core)).toEqual(["S", "P", "S"]);
  });

  it("keeps the saved set on a second run: it reads the set and checks it, and does not save again", async () => {
    const core = fakeCore();
    const first = await run(core, withTemplates());
    const before = core.posts.length;
    const second = await run(core, withTemplates(), first.map);
    expect(core.posts.slice(before).filter(({ path }) => path.startsWith("/questionsets/"))).toEqual([]);
    expect(second.stateOf("question-set:question-set-1.json")?.state).toBe("done");
  });

  it("refuses to create a template again when the saved set names it, and allows a lookup that the set does not name", async () => {
    const core = fakeCore();
    const first = await run(core, withTemplates());
    await expect(run(core, withTemplates(), first.map, { only: new Set([mappingKey("template", 31)]) })).rejects.toThrow(/question-set Saved question set/);
    core.lookups.delete(entryOf(first.map, mappingKey("lookup", 6))?.targetId ?? 0);
    const again = await run(core, withTemplates(), first.map, { only: new Set([mappingKey("lookup", 6)]) });
    expect(entryOf(again.map, mappingKey("lookup", 6))).toBeDefined();
  });

  it("publishes when the person ticks it, reads back the published set, and puts each risk group in the import map by name", async () => {
    const core = fakeCore();
    const { stateOf, map } = await run(core, withTemplates({ publish: true }));
    const schemeId = entryOf(map, mappingKey("scheme", 501))?.targetId;
    expect(setPosts(core).map(({ path }) => path)).toEqual([`/questionsets/scheme/${String(schemeId)}/`]);
    expect(publishCalls(core)).toEqual([`/questionsets/scheme/${String(schemeId)}:publish`]);
    expect(stateOf("publish")?.state).toBe("done");
    const record = core.riskGroupRecords.find(({ name }) => name === "Buildings");
    const entry = entryOf(map, mappingKey("risk-group", 11));
    expect(entry).toMatchObject({ idKind: "risk-group", sourceId: 11, name: "Buildings", how: "created" });
    expect(entry?.targetId).toBe(record?.riskGroupId);
    expect(entry?.targetId).not.toBe(11);
  });

  it("does not publish again on a second run, and reads the published set and the risk groups again", async () => {
    const core = fakeCore();
    const first = await run(core, withTemplates({ publish: true }));
    expect(publishCalls(core)).toHaveLength(1);
    const second = await run(core, withTemplates({ publish: true }), first.map);
    expect(publishCalls(core)).toHaveLength(1);
    expect(second.stateOf("publish")?.state).toBe("done");
  });

  it("gives outcome unknown when the publish fails after it may have been sent", async () => {
    const core = fakeCore((method, path) => (method === "POST" && path.endsWith(":publish") ? json(500, {}) : undefined));
    const { stateOf, map } = await run(core, withTemplates({ publish: true }));
    expect(stateOf("publish")?.state).toBe("outcome unknown");
    expect(entryOf(map, mappingKey("risk-group", 11))).toBeUndefined();
  });

  it("fails the publish step when no risk group record has the name of a risk group of the set", async () => {
    const core = fakeCore((method, path) => {
      // Publish answers, and the risk group read finds no record.
      if (method === "GET" && path.startsWith("/riskgroups/")) return json(200, []);
      return undefined;
    });
    const { stateOf } = await run(core, withTemplates({ publish: true }));
    expect(stateOf("publish")?.state).toBe("failed");
    expect(stateOf("publish")?.message).toMatch(/Buildings/);
  });
});

// Task 11: the rules. Each rule is created on the new scheme with every id remapped (remap.ts), after the write check,
// and read back. The import map holds each created rule by its source id at once, so that a second run creates no
// rule again. Rules have no name, so after a create with no clear answer, Assist reads the rules of the new scheme and
// finds the rule by its content.
describe("importRuns: the rules (Task 11)", () => {
  const rulePosts = (core: ReturnType<typeof fakeCore>) => core.posts.filter(({ path }) => path === "/rules/");
  // The ids of a rule body, apart from the condition and action types, which keep their id (SAME_ID_KINDS).
  const ruleIds = (body: Row) => idValues({ ...body, conditions: [], actions: [] }).concat(
    ((body.conditions as Row[] | undefined) ?? []).flatMap((item) => idValues({ ...item, conditionTypeId: undefined })),
    ((body.actions as Row[] | undefined) ?? []).flatMap((item) => idValues({ ...item, actionTypeId: undefined })),
  );
  const r3 = (_method: string, path: string, body: Row | undefined) =>
    path === "/rules/" && body?.insurerId === 0 ? json(400, { errors: { InsurerId: ["The field InsurerId must be between 1 and 1.7976931348623157E+308."] } }) : undefined;

  it("creates each kept rule on the new scheme with target ids only, and reads it back", async () => {
    const core = fakeCore();
    const { stateOf, map, result } = await run(core);
    const schemeId = entryOf(map, mappingKey("scheme", 501))?.targetId;
    const bodies = rulePosts(core).map(({ body }) => body);
    // Rule 45 is blocked, and rule 46 needs the left-out template 31.
    expect(bodies.map(({ insurerId }) => insurerId)).toEqual([7 + OFFSET, entryOf(map, mappingKey("insurer", 9))?.targetId, 0]);
    for (const body of bodies) {
      expect(body.schemeId).toBe(schemeId);
      for (const id of ruleIds(body)) expect(SOURCE_IDS.has(id), `rule ${String(id)}`).toBe(false);
      expect(body).not.toHaveProperty("ruleId");
    }
    // The In_File test values hold the matched lookup and the lookup created empty. The types keep their id.
    expect((bodies[0].conditions as Row[])[0]).toEqual({ conditionTypeId: 4, testValue: String(3 + OFFSET) });
    expect((bodies[2].conditions as Row[])[0]).toEqual({ testValue: String(entryOf(map, mappingKey("lookup", 14))?.targetId) });
    // An endorsement and a document are named by text, which stays.
    expect(bodies[0].actions).toEqual([{ actionTypeId: 3, parameters: [{ name: "EndorsementValue", value: "END1/END8" }] }]);
    expect(stateOf("rules:rules-1.json")?.state).toBe("done");
    expect(stateOf("rules:rules-1.json")?.check).toBe("matches");
    const rows = result.readBack.filter(({ field }) => field.startsWith("Rule "));
    expect(rows.map(({ field }) => field)).toEqual(["Rule 42", "Rule 43", "Rule 44"]);
    expect(rows.every(({ matches }) => matches)).toBe(true);
  });

  it("puts each created rule in the import map by its source id, before the next create", async () => {
    const core = fakeCore();
    const { map, saved } = await run(core);
    for (const id of [42, 43, 44]) expect(entryOf(map, mappingKey("rule", id)), String(id)).toMatchObject({ idKind: "rule", sourceId: id, how: "created" });
    const ruleSaves = saved.filter((item) => item.entries.some(({ idKind }) => idKind === "rule"));
    // A save of a done batch after the last rule (Task 12) adds no rule.
    const counts = ruleSaves.map((item) => item.entries.filter(({ idKind }) => idKind === "rule").length);
    expect(counts.filter((count, at) => at === 0 || count !== counts[at - 1])).toEqual([1, 2, 3]);
  });

  it("keeps a rule under any insurer as 0, and lists it as not moved with the reason when SchemeServe refuses insurer 0 (R3)", async () => {
    const core = fakeCore(r3);
    const { stateOf, map } = await run(core);
    const step = stateOf("rules:rules-1.json");
    expect(rulePosts(core).map(({ body }) => body.insurerId)).toEqual([7 + OFFSET, entryOf(map, mappingKey("insurer", 9))?.targetId, 0]);
    expect(step?.state).toBe("done");
    expect(step?.message).toMatch(/Not moved: Rule 44: SchemeServe refused a rule under any insurer/);
    expect(entryOf(map, mappingKey("rule", 44))).toBeUndefined();
    expect(entryOf(map, mappingKey("rule", 43))).toBeDefined();
  });

  it("fails the step on any other refusal, and creates no later rule", async () => {
    const core = fakeCore((method, path, body) => (method === "POST" && path === "/rules/" && body?.insurerId === 7 + OFFSET ? json(400, { errors: { Priority: ["Bad"] } }) : undefined));
    const { stateOf } = await run(core);
    expect(stateOf("rules:rules-1.json")?.state).toBe("failed");
    expect(rulePosts(core)).toHaveLength(1);
  });

  it("continues from the import map on a second run, and creates no rule again", async () => {
    let posts = 0;
    const core = fakeCore((method, path) => (method === "POST" && path === "/rules/" && ++posts === 2 ? json(400, { errors: { Priority: ["Bad"] } }) : undefined));
    const first = await run(core);
    expect(first.stateOf("rules:rules-1.json")?.state).toBe("failed");
    const before = rulePosts(core).length;
    const second = await run(core, setup(), first.map);
    expect(rulePosts(core).slice(before).map(({ body }) => body.insurerId)).toEqual([entryOf(first.map, mappingKey("insurer", 9))?.targetId, 0]);
    expect(second.stateOf("rules:rules-1.json")?.state).toBe("done");
    expect(core.rules.size).toBe(3);
  });

  it("keeps the one rule that a failed create left, found by its content, and creates it no more", async () => {
    let posts = 0;
    const core: ReturnType<typeof fakeCore> = fakeCore((method, path, body) => {
      if (method !== "POST" || path !== "/rules/" || ++posts !== 1 || !body) return undefined;
      core.rules.set(80042, core.ruleRecord(body, 80042));
      return json(500, {});
    });
    const first = await run(core);
    const step = first.stateOf("rules:rules-1.json");
    expect(step?.state).toBe("outcome unknown");
    expect(step?.message).toMatch(/80042/);
    expect(entryOf(first.map, mappingKey("rule", 42))?.targetId).toBe(80042);
    await run(core, setup(), first.map);
    expect(core.rules.size).toBe(3);
  });

  it("gives outcome unknown, and creates no later rule, when a failed create left no rule that Assist can find", async () => {
    let posts = 0;
    const core = fakeCore((method, path) => (method === "POST" && path === "/rules/" && ++posts === 1 ? json(500, {}) : undefined));
    const { stateOf, map } = await run(core);
    expect(stateOf("rules:rules-1.json")?.state).toBe("outcome unknown");
    expect(rulePosts(core)).toHaveLength(1);
    expect(entryOf(map, mappingKey("rule", 42))).toBeUndefined();
  });

  // 2026-12-30: the token expired during a create, and the text did not say what to do.
  it("says that a new Confirm continues, when the sign-in expired during a create and Assist found no new rule, and it does", async () => {
    let posts = 0;
    const session: Session = boundSession();
    session.refresh = async () => true;
    const core = fakeCore((method, path) => (method === "POST" && path === "/rules/" && ++posts === 1 ? json(401, {}) : undefined), { session });
    const first = await run(core);
    expect(first.stateOf("rules:rules-1.json")?.message).toContain("The sign-in expired during the call. It is valid again now.");
    expect(first.stateOf("rules:rules-1.json")?.message).toContain("A new Confirm continues the run.");
    const second = await run(core, setup(), first.map);
    expect(second.stateOf("rules:rules-1.json")?.state).toBe("done");
    expect(core.rules.size).toBe(3);
  });

  it("does not say that a new Confirm continues, when Assist cannot tell if the create landed", async () => {
    let posted = false;
    const session: Session = boundSession();
    session.refresh = async () => true;
    const core = fakeCore((method, path) => {
      if (path !== "/rules/") return undefined;
      if (method === "POST") posted = true;
      return posted ? json(method === "POST" ? 401 : 500, {}) : undefined;
    }, { session });
    const { stateOf } = await run(core);
    expect(stateOf("rules:rules-1.json")?.message).toContain("The sign-in expired during the call.");
    expect(stateOf("rules:rules-1.json")?.message).not.toContain("A new Confirm");
  });

  it("stops before a create when the new scheme has a rule of the same content that the import map does not have", async () => {
    const core = fakeCore();
    const first = await run(core);
    const id = entryOf(first.map, mappingKey("rule", 43))?.targetId ?? 0;
    const lost = { ...first.map, entries: first.map.entries.filter(({ key }) => key !== mappingKey("rule", 43)) };
    const before = rulePosts(core).length;
    const second = await run(core, setup(), lost);
    expect(rulePosts(core).length).toBe(before);
    expect(second.stateOf("rules:rules-1.json")?.state).toBe("outcome unknown");
    expect(second.stateOf("rules:rules-1.json")?.message).toMatch(String(id));
  });

  it("names a rule of the map that is not on the target as missing, and does not create it again", async () => {
    const core = fakeCore();
    const first = await run(core);
    const id = entryOf(first.map, mappingKey("rule", 42))?.targetId ?? 0;
    core.rules.delete(id);
    const before = rulePosts(core).length;
    const second = await run(core, setup(), first.map);
    expect(rulePosts(core).length).toBe(before);
    expect(second.stateOf("rules:rules-1.json")?.state).toBe("failed");
    expect(second.missing).toEqual([expect.objectContaining({ key: mappingKey("rule", 42), targetId: id })]);
  });

  it("fails the step when the read-back of a rule differs, and names the rule", async () => {
    const core = fakeCore();
    core.ruleStore.change = (rule) => ({ ...rule, enabled: !rule.enabled });
    const { stateOf } = await run(core);
    const step = stateOf("rules:rules-1.json");
    expect(step?.state).toBe("failed");
    expect(step?.message).toMatch(/Rule 42/);
  });

  it("maps a risk-group id of a rule through the import map after Publish", async () => {
    const held = extraRule(49, 7, [{ path: "actions.0.parameters.0.value", idKind: "risk-group", sourceId: 11, match: "11", at: 0 }], {
      actions: [{ actionTypeId: 9, parameters: [{ name: "RiskGroup", value: "11" }] }],
    });
    const records = [...RECORDS_6, held.record];
    const manifest: Manifest = { ...MANIFEST_6, units: [...MANIFEST_6.units, held.unit] };
    const core = fakeCore();
    // Publish is required, so the person need not tick it (Nic, 2026-11-30).
    const { map, stateOf } = await run(core, setup({ leftOutUnits: WITH_TEMPLATES }, records, manifest));
    const groupId = entryOf(map, mappingKey("risk-group", 11))?.targetId;
    expect(groupId).toBeDefined();
    const body = rulePosts(core).find(({ body: item }) => JSON.stringify(item).includes("RiskGroup"))?.body;
    expect(body?.actions).toEqual([{ actionTypeId: 9, parameters: [{ name: "RiskGroup", value: String(groupId) }] }]);
    expect(stateOf("rules:rules-2.json")?.state).toBe("done");
  });

  it("waits the write gap between two rule creates", async () => {
    let clock = 0;
    const core = fakeCore(() => undefined, { now: () => clock });
    await run(core, setup(), undefined, { writeGapMs: 1000, now: () => clock, sleep: async (ms) => void (clock += ms) });
    const times = rulePosts(core).map(({ at }) => at);
    expect(times).toHaveLength(3);
    for (let at = 1; at < times.length; at += 1) expect(times[at] - times[at - 1]).toBeGreaterThanOrEqual(1000);
  });

  it("shows the progress of the rules step by count", async () => {
    const { progress } = await run(fakeCore());
    expect(progress).toEqual(expect.arrayContaining(["10 0/3", "10 1/3", "10 3/3"]));
  });
});

describe("importRuns: review fixes of Task 11", () => {
  it("stops the rules step before the next create when browser storage refuses the import map (review O5)", async () => {
    const core = fakeCore();
    const { result } = await run(core, setup(), undefined, { onMapSaved: (map) => !map.entries.some(({ idKind }) => idKind === "rule") });
    const rules = core.posts.filter(({ path }) => path === "/rules/");
    expect(rules).toHaveLength(1);
    const step = result.steps.find(({ n }) => n === setup().plan.steps.find(({ key }) => key === "rules:rules-1.json")?.n);
    expect(step?.state).toBe("failed");
    expect(step?.message).toMatch(/Download the import map/);
  });

  it("finds that a saved set names a missing item when one id is a number and the other is digits as text (review O6)", () => {
    const set: BundleRecord = { unit: { kind: "page", sourceId: "p-9" }, sourceIds: [{ path: "questions.0.text", idKind: "template", sourceId: 31, match: "DOCUMENTTEMPLATE_ID_31", at: 0 }], body: {} };
    const saved = { key: "s", idKind: "question-set" as const, sourceId: 900, name: "Saved question set", targetId: 70002, how: "created" as const };
    expect(dependsOnItem(saved, { key: "t", idKind: "template", sourceId: "31", name: "Schedule", targetId: 70007, how: "created" }, [set])).toBe(true);
    expect(dependsOnItem(saved, { key: "t", idKind: "template", sourceId: 32, name: "Other", targetId: 70008, how: "created" }, [set])).toBe(false);
  });
});

// Slice 7 Task 12: a later batch. Nic's decisions of 2026-12-01: the question set never splits, so a later batch never
// adds pages. The person loads manifest.json and only the batch files to run now. A batch that the import map records
// as done is skipped. The map records each batch that a run completed, and gives every target id of the earlier
// batches: the scheme, insurers, lookups, templates, and risk groups. Every target id differs from its source id.
describe("importRuns: a later batch (Task 12)", () => {
  // Rule 47 is in rules-3.json. It names every kind of id that an earlier batch creates: insurer 9 (created), lookup 5
  // (created from two parts), risk group 11 (created by Publish), and template 31 (created).
  const LATER: BundleRecord = {
    unit: { kind: "rule", sourceId: 47 },
    sourceIds: [
      { path: "ruleId", idKind: "rule", sourceId: 47 },
      { path: "insurerId", idKind: "insurer", sourceId: 9 },
      { path: "conditions.0.conditionTypeId", idKind: "condition-type", sourceId: 4, name: "Get Answer" },
      { path: "conditions.0.testValue", idKind: "lookup", sourceId: 5, match: "5", at: 0 },
      { path: "actions.0.parameters.0.value", idKind: "risk-group", sourceId: 11, match: "11", at: 0 },
      { path: "actions.1.parameters.0.value", idKind: "template", sourceId: 31, match: "DOCUMENTTEMPLATE_ID_31", at: 0 },
    ],
    body: {
      insurerId: 9,
      conditions: [{ conditionTypeId: 4, testValue: "5" }],
      actions: [
        { actionTypeId: 9, parameters: [{ name: "RiskGroup", value: "11" }] },
        { actionTypeId: 30, parameters: [{ name: "Template", value: "DOCUMENTTEMPLATE_ID_31" }] },
      ],
    },
  };
  // Rule 48 is in rules-4.json, under insurer 7 (matched). It needs lookups-1.json only.
  const RULE_48: BundleRecord = {
    unit: { kind: "rule", sourceId: 48 },
    sourceIds: [
      { path: "ruleId", idKind: "rule", sourceId: 48 },
      { path: "insurerId", idKind: "insurer", sourceId: 7 },
    ],
    body: { insurerId: 7, conditions: [], actions: [] },
  };
  // Rule 49 is in rules-4.json, under any insurer. It names insurer 7 in a parameter, outside its insurerId.
  const RULE_49: BundleRecord = {
    unit: { kind: "rule", sourceId: 49 },
    sourceIds: [
      { path: "ruleId", idKind: "rule", sourceId: 49 },
      { path: "insurerId", idKind: "insurer", sourceId: 0 },
      { path: "actions.0.parameters.0.value", idKind: "insurer", sourceId: 7, match: "7", at: 0 },
    ],
    body: { insurerId: 0, conditions: [], actions: [{ actionTypeId: 9, parameters: [{ name: "Insurer", value: "7" }] }] },
  };
  const LATER_MANIFEST: Manifest = {
    ...MANIFEST_6,
    units: [...MANIFEST_6.units, { kind: "rule", sourceId: 47, batch: "rules-3.json" }, { kind: "rule", sourceId: 48, batch: "rules-4.json" }, { kind: "rule", sourceId: 49, batch: "rules-4.json" }],
    batches: [
      ...MANIFEST_6.batches.map((batch, index) => ({ ...batch, sha256: String(index + 1).repeat(64) })),
      { file: "rules-3.json", kinds: [], unitCount: 1, bytes: 1, sha256: "f".repeat(64), dependsOn: ["lookups-1.json", "templates-1.json", "question-set-1.json"] },
      { file: "rules-4.json", kinds: [], unitCount: 2, bytes: 1, sha256: "e".repeat(64), dependsOn: ["lookups-1.json"] },
    ],
  };
  const RULES_2 = new Set([45, 46]);
  // Every batch but rules-2.json and rules-3.json.
  const FIRST = RECORDS_6.filter(({ unit }) => !(unit.kind === "rule" && RULES_2.has(unit.sourceId as number)));
  const rulePosts = (core: ReturnType<typeof fakeCore>, from = 0) => core.posts.slice(from).filter(({ path }) => path === "/rules/");
  const doneFiles = (map: ImportMap) => (map.batches ?? []).map(({ file }) => file).sort();

  // The person chose "Import only these batches" (review R1), unless a test says otherwise.
  function laterSetup(records: BundleRecord[], map: ImportMap | undefined, edits: Partial<ImportEdits> = {}, schemeInsurers?: readonly number[]) {
    const review = reviewMappings(buildMappings(LATER_MANIFEST, records, TARGET), new Map(RESOLVING), TARGET);
    const plan = buildImportPlan({
      manifest: LATER_MANIFEST,
      records,
      review,
      environment: "dev",
      targetInsurers: TARGET.insurers,
      settingsReadable: true,
      edits: { ...NO_EDITS, onlyLoaded: true, ...edits },
      ...(map ? { map } : {}),
      ...(schemeInsurers ? { schemeInsurers } : {}),
    });
    const proposal = importProposal(plan, { manifest: LATER_MANIFEST, accountId: 4471, sources: [], notRead: [] });
    return { review, plan, proposal, manifest: LATER_MANIFEST, records, target: TARGET };
  }

  // The first session: every batch but rules-2.json and rules-3.json, with Publish, so that risk group 11 gets its id.
  async function firstSession(core: ReturnType<typeof fakeCore>) {
    const first = laterSetup(FIRST, undefined, { publish: true });
    expect(first.plan.ready).toBe(true);
    return run(core, first, emptyImportMap(LATER_MANIFEST.bundleId, "dev"));
  }

  // The insurers of the scheme of the map, as the panel reads them for a later batch (review R3).
  async function insurersOf(core: ReturnType<typeof fakeCore>, map: ImportMap): Promise<number[]> {
    const read = await readSchemeInsurers(core.api, entryOf(map, mappingKey("scheme", 501))?.targetId ?? 0);
    if (!read.ok) throw new Error(read.reason);
    return read.ids;
  }

  // The map as a new session reads it: from the downloaded file, or from browser storage, as JSON text.
  const newSession = (map: ImportMap): ImportMap => {
    const read = parseImportMap(new TextDecoder().decode(importMapFile(map).bytes));
    if (!read) throw new Error("the map did not parse");
    return read;
  };

  it("records each batch that the run completed, by file name and the hash of its manifest entry", async () => {
    const { map } = await firstSession(fakeCore());
    expect(doneFiles(map)).toEqual(["endorsements-1.json", "lookups-1.json", "lookups-2.json", "question-set-1.json", "rules-1.json", "templates-1.json"]);
    for (const batch of LATER_MANIFEST.batches.filter(({ file }) => doneFiles(map).includes(file))) expect(isBatchDone(map, batch)).toBe(true);
  });

  // Slice 2a Task 16: the map records the batch total of the bundle, so that the rules view can say that an import of
  // the scheme did not finish.
  it("records the batch total of the bundle in the map", async () => {
    const { map, saved } = await firstSession(fakeCore());
    expect(map.total).toBe(LATER_MANIFEST.batches.length);
    expect(saved.every((item) => item.total === LATER_MANIFEST.batches.length)).toBe(true);
    expect(doneFiles(map).length).toBeLessThan(LATER_MANIFEST.batches.length);
  });

  it("records no batch with a step that failed or did not run, and no batch with a unit that the person left out", async () => {
    let endorsementPosts = 0;
    const core = fakeCore((method, path) => (method === "POST" && path === "/endorsements/" && ++endorsementPosts === 2 ? json(500, {}) : undefined));
    const failed = await run(core, laterSetup(FIRST, undefined, { publish: true }), emptyImportMap(LATER_MANIFEST.bundleId, "dev"));
    expect(doneFiles(failed.map)).toContain("lookups-1.json");
    expect(doneFiles(failed.map)).not.toContain("endorsements-1.json");
    expect(doneFiles(failed.map)).not.toContain("rules-1.json");
    const left = await run(fakeCore(), laterSetup(FIRST, undefined, { publish: true, leftOutUnits: [planUnitKey({ kind: "rule", sourceId: 43 })] }), emptyImportMap(LATER_MANIFEST.bundleId, "dev"));
    expect(doneFiles(left.map)).toContain("question-set-1.json");
    expect(doneFiles(left.map)).not.toContain("rules-1.json");
  });

  it("adds a second batch in a new session to the same scheme, with every id mapped through the stored import map", async () => {
    const core = fakeCore();
    const first = await firstSession(core);
    const map = newSession(first.map);
    const id = (idKind: Parameters<typeof mappingKey>[0], sourceId: number) => {
      const found = entryOf(map, mappingKey(idKind, sourceId))?.targetId;
      if (found === undefined) throw new Error(`no ${idKind} ${sourceId} in the map`);
      return found;
    };
    const before = core.posts.length;
    const second = laterSetup([LATER], map, {}, await insurersOf(core, map));
    expect(second.plan.ready).toBe(true);
    expect(second.plan.later).toEqual({ schemeId: id("scheme", 501), schemeName: "Synth Home", insurers: [7 + OFFSET, id("insurer", 9)] });
    expect(second.plan.steps.map(({ key }) => key)).toEqual(["rules:rules-3.json"]);
    const { stateOf, map: after } = await run(core, second, map);
    expect(stateOf("rules:rules-3.json")?.state).toBe("done");
    // No scheme, insurer, lookup, endorsement, template, or question-set write: only the rule.
    expect(core.posts.slice(before).map(({ path }) => path)).toEqual(["/rules/"]);
    const [{ body }] = rulePosts(core, before);
    expect(body.schemeId).toBe(id("scheme", 501));
    expect(body.insurerId).toBe(id("insurer", 9));
    expect(body.conditions).toEqual([{ conditionTypeId: 4, testValue: String(id("lookup", 5)) }]);
    expect(body.actions).toEqual([
      { actionTypeId: 9, parameters: [{ name: "RiskGroup", value: String(id("risk-group", 11)) }] },
      { actionTypeId: 30, parameters: [{ name: "Template", value: `DOCUMENTTEMPLATE_ID_${String(id("template", 31))}` }] },
    ]);
    const text = JSON.stringify(body);
    for (const source of ["\"5\"", "\"11\"", "DOCUMENTTEMPLATE_ID_31\""]) expect(text).not.toContain(source);
    expect(doneFiles(after)).toContain("rules-3.json");
    expect(entryOf(after, mappingKey("rule", 47))).toBeDefined();
  });

  it("skips the steps of each batch that the import map records as done, when the person loads it again", async () => {
    const core = fakeCore();
    const first = await firstSession(core);
    const before = core.posts.length;
    const again = laterSetup([...FIRST, LATER], newSession(first.map), {}, await insurersOf(core, first.map));
    expect(again.plan.steps.map(({ key }) => key)).toEqual(["rules:rules-3.json"]);
    await run(core, again, newSession(first.map));
    expect(core.posts.slice(before).map(({ path }) => path)).toEqual(["/rules/"]);
  });

  it("refuses a batch whose earlier batch is neither loaded nor done, and names each missing batch file", async () => {
    const none = laterSetup([LATER], undefined);
    expect(none.plan.ready).toBe(false);
    const issue = none.plan.issues.find(({ id }) => id === "import:earlier-batches");
    expect(issue?.blocking).toBe(true);
    expect(issue?.reason).toMatch(/rules-3\.json/);
    for (const file of ["lookups-1.json", "templates-1.json", "question-set-1.json"]) expect(issue?.reason).toContain(file);
    const first = await firstSession(fakeCore());
    const partial = newSession({ ...first.map, batches: (first.map.batches ?? []).filter(({ file }) => file !== "question-set-1.json") });
    const reason = laterSetup([LATER], partial).plan.issues.find(({ id }) => id === "import:earlier-batches")?.reason ?? "";
    expect(reason).toContain("question-set-1.json");
    expect(reason).not.toContain("templates-1.json");
  });

  it("refuses the import map of another bundle", async () => {
    const first = await firstSession(fakeCore());
    const other = laterSetup([LATER], { ...first.map, bundleId: "b-other" });
    expect(other.plan.ready).toBe(false);
    expect(other.plan.issues.find(({ id }) => id === "import:other-map")?.blocking).toBe(true);
    expect(other.plan.later).toBeUndefined();
  });

  it("refuses a target scheme that the import map does not record as created", async () => {
    const first = await firstSession(fakeCore());
    const matched = { ...first.map, entries: first.map.entries.map((entry) => (entry.idKind === "scheme" ? { ...entry, how: "matched" as const } : entry)) };
    const plan = laterSetup([LATER], matched).plan;
    expect(plan.ready).toBe(false);
    expect(plan.later).toBeUndefined();
    expect(plan.issues.find(({ id }) => id === "import:map-scheme")?.blocking).toBe(true);
    // A run of such a plan refuses too.
    const map = addEntry(emptyImportMap(LATER_MANIFEST.bundleId, "dev"), { key: mappingKey("scheme", 501), idKind: "scheme", sourceId: 501, name: "Synth Home", targetId: 88001, how: "matched" });
    expect(laterSetup([LATER], map).plan.issues.some(({ id }) => id === "import:map-scheme")).toBe(true);
  });

  // Review R1: a load with batch files that are neither loaded nor done needs the person's choice.
  it("names each batch file that is neither loaded nor done, and blocks until the person imports only the loaded batches", () => {
    const chosen = laterSetup(FIRST, undefined, { publish: true });
    expect(chosen.plan.notLoaded).toEqual(["rules-2.json", "rules-3.json", "rules-4.json"]);
    expect(chosen.plan.ready).toBe(true);
    expect(chosen.plan.checks.find(({ id }) => id === "import:not-loaded")?.findings.map(({ target }) => target)).toEqual(["rules-2.json", "rules-3.json", "rules-4.json"]);
    const open = laterSetup(FIRST, undefined, { publish: true, onlyLoaded: false });
    expect(open.plan.ready).toBe(false);
    const issue = open.plan.issues.find(({ id }) => id === "import:not-loaded");
    expect(issue?.blocking).toBe(true);
    expect(issue?.reason).toContain("rules-2.json, rules-3.json and rules-4.json");
    const all = setup();
    expect(all.plan.notLoaded).toEqual([]);
    expect(all.plan.issues.some(({ id }) => id === "import:not-loaded")).toBe(false);
  });

  // Review R2: the question-set batch ran without Publish, so the map has the saved set and no risk-group id.
  it("publishes the saved set and reads the risk-group ids by name before a later rule that names a risk group by id", async () => {
    const core = fakeCore();
    const QS_ONLY = new Set(["lookups-1.json", "lookups-2.json", "templates-1.json", "question-set-1.json"]);
    const batchOf = new Map(LATER_MANIFEST.units.map((unit) => [JSON.stringify([unit.kind, unit.sourceId, unit.part ?? null]), unit.batch]));
    const records = RECORDS_6.filter(({ unit }) => QS_ONLY.has(batchOf.get(JSON.stringify([unit.kind, unit.sourceId, unit.part ?? null])) ?? ""));
    const first = await run(core, laterSetup(records, undefined), emptyImportMap(LATER_MANIFEST.bundleId, "dev"));
    expect(core.publishedSets.size).toBe(0);
    expect(doneFiles(first.map)).toEqual(["lookups-1.json", "lookups-2.json", "question-set-1.json", "templates-1.json"]);
    expect(entryOf(first.map, mappingKey("risk-group", 11))).toBeUndefined();
    const map = newSession(first.map);
    const second = laterSetup([LATER], map, {}, await insurersOf(core, map));
    expect(second.plan.ready).toBe(true);
    expect(second.plan.steps.map(({ key }) => key)).toEqual(["publish", "rules:rules-3.json"]);
    const publish = second.plan.steps[0];
    expect(publish.included).toBe(true);
    expect(publish.required).toMatch(/Publish is required/);
    expect(second.plan.steps[1].dependsOn).toContain(publish.n);
    const before = core.posts.length;
    const { stateOf, map: after } = await run(core, second, map);
    expect(stateOf("publish")?.state).toBe("done");
    // The fake lists a POST with a body only. Publish has no body, so the published set proves it.
    expect(core.publishedSets.has(entryOf(map, mappingKey("scheme", 501))?.targetId ?? 0)).toBe(true);
    expect(core.posts.slice(before).map(({ path }) => path)).toEqual(["/rules/"]);
    const groupId = entryOf(after, mappingKey("risk-group", 11))?.targetId;
    expect(groupId).toBeDefined();
    const [{ body }] = rulePosts(core, before);
    expect((body.actions as Row[])[0]).toEqual({ actionTypeId: 9, parameters: [{ name: "RiskGroup", value: String(groupId) }] });
  });

  // Nic, 2026-12-04: a later batch got a Publish step for risk groups that only a left-out rule named, or that the
  // bundle does not hold. Publish cannot give such a group an id, and no kept unit needs it.
  it("adds no later Publish for a risk group that only a left-out rule names, or that the bundle does not hold", async () => {
    const core = fakeCore();
    const QS_ONLY = new Set(["lookups-1.json", "lookups-2.json", "templates-1.json", "question-set-1.json"]);
    const batchOf = new Map(LATER_MANIFEST.units.map((unit) => [JSON.stringify([unit.kind, unit.sourceId, unit.part ?? null]), unit.batch]));
    const records = RECORDS_6.filter(({ unit }) => QS_ONLY.has(batchOf.get(JSON.stringify([unit.kind, unit.sourceId, unit.part ?? null])) ?? ""));
    const first = await run(core, laterSetup(records, undefined), emptyImportMap(LATER_MANIFEST.bundleId, "dev"));
    const map = newSession(first.map);
    const insurers = await insurersOf(core, map);
    const left = laterSetup([LATER], map, { leftOutUnits: [planUnitKey({ kind: "rule", sourceId: 47 })] }, insurers);
    expect(left.plan.steps.map(({ key }) => key)).not.toContain("publish");
    const notHeld: BundleRecord = {
      ...LATER,
      sourceIds: LATER.sourceIds.map((slot) => (slot.idKind === "risk-group" ? { ...slot, sourceId: 999 } : slot)),
    };
    const other = laterSetup([notHeld], map, {}, insurers);
    expect(other.plan.steps.map(({ key }) => key)).not.toContain("publish");
  });

  // Review R3: a later batch keeps the insurers of the scheme that the first run created.
  it("does not put a matched insurer that the person removed in the import map", async () => {
    const { map } = await run(fakeCore(), setup({ removedInsurers: [mappingKey("insurer", 7)] }));
    expect(entryOf(map, mappingKey("insurer", 7))).toBeUndefined();
  });

  it("reads the insurers of the scheme of the map, and leaves out a later rule under any other insurer, with the reason", async () => {
    const core = fakeCore();
    const first = await firstSession(core);
    const map = newSession(first.map);
    const onScheme = await insurersOf(core, map);
    expect(onScheme).toEqual([7 + OFFSET, entryOf(map, mappingKey("insurer", 9))?.targetId]);
    // The scheme as if the first run had removed insurer 7.
    const without7 = onScheme.filter((id) => id !== 7 + OFFSET);
    const plan = laterSetup([LATER, RULE_48], map, {}, without7).plan;
    expect(plan.ready).toBe(true);
    const left = plan.leftOut.find(({ key }) => key === planUnitKey({ kind: "rule", sourceId: 48 }));
    expect(left?.by).toBe("insurer");
    expect(left?.reason).toMatch(/Synth Insurer/);
    expect(left?.reason).toMatch(new RegExp(String(entryOf(map, mappingKey("scheme", 501))?.targetId)));
    expect(plan.leftOut.some(({ key }) => key === planUnitKey({ kind: "rule", sourceId: 47 }))).toBe(false);
    const unread = laterSetup([LATER], map).plan;
    expect(unread.ready).toBe(false);
    expect(unread.issues.find(({ id }) => id === "import:scheme-insurers")?.blocking).toBe(true);
  });

  // Review O1: a batch whose units sit in a step of no batch, such as the empty-lookups step, waits for that step.
  it("records no batch whose lookup the failed empty-lookups step holds", async () => {
    const choices: [string, MappingChoice][] = [[mappingKey("lookup", 5), { kind: "create", empty: true }]];
    const towns = (method: string, path: string, body: Row | undefined) => (method === "POST" && path === "/datalookups/" && body?.displayName === "Synth Towns" ? json(400, {}) : undefined);
    const failed = await run(fakeCore(towns), setup({ leftOutUnits: BLOCKED_UNITS }, RECORDS_6, MANIFEST_6, { choices }));
    expect(failed.stateOf("empty-lookups")?.state).not.toBe("done");
    expect(doneFiles(failed.map)).not.toContain("lookups-1.json");
    expect(doneFiles(failed.map)).not.toContain("lookups-2.json");
    const passed = await run(fakeCore(), setup({ leftOutUnits: BLOCKED_UNITS }, RECORDS_6, MANIFEST_6, { choices }));
    expect(passed.stateOf("empty-lookups")?.state).toBe("done");
    expect(doneFiles(passed.map)).toContain("lookups-1.json");
  });

  // Re-review of Task 12: the check of the scheme insurers covers each insurer slot of a unit, not only insurerId.
  it("leaves out a later rule that names an insurer that is not on the scheme outside its insurerId", async () => {
    const core = fakeCore();
    const first = await firstSession(core);
    const map = newSession(first.map);
    const without7 = (await insurersOf(core, map)).filter((id) => id !== 7 + OFFSET);
    const plan = laterSetup([LATER, RULE_49], map, {}, without7).plan;
    const left = plan.leftOut.find(({ key }) => key === planUnitKey({ kind: "rule", sourceId: 49 }));
    expect(left?.by).toBe("insurer");
    expect(left?.reason).toMatch(/Synth Insurer/);
    expect(plan.ready).toBe(true);
    const kept = laterSetup([LATER, RULE_49], map, {}, await insurersOf(core, map)).plan;
    expect(kept.leftOut.some(({ key }) => key === planUnitKey({ kind: "rule", sourceId: 49 }))).toBe(false);
  });

  // Slice 10 Task 12, review: template 32 is in templates-2.json, under insurer 60. Insurer 60 is not on the source
  // scheme, so it is never on the scheme of the map. Its target id comes from the import map, a pick, or a create in this
  // run, never from the bundle.
  describe("a template of an insurer that is not on the source scheme", () => {
    const SPARE = { sourceId: 60, name: "Spare Insurer", prefix: "SPA", policyRefPrefix: "SPAP", fullname: "Spare Insurer Limited", regulator: null, tradeDeclaration: null };
    const TEMPLATE_32: BundleRecord = {
      unit: { kind: "template", sourceId: 32 },
      sourceIds: [
        { path: "documentTemplateId", idKind: "template", sourceId: 32 },
        { path: "schemeId", idKind: "scheme", sourceId: 501 },
        { path: "insurerId", idKind: "insurer", sourceId: 60 },
      ],
      body: { ...TEMPLATE_31_BODY, name: "Old schedule", insurerId: 60 },
    };
    const MANIFEST_T: Manifest = {
      ...LATER_MANIFEST,
      scheme: { ...LATER_MANIFEST.scheme, templateInsurers: [SPARE] },
      units: [...LATER_MANIFEST.units, { kind: "template", sourceId: 32, batch: "templates-2.json" }],
      batches: [...LATER_MANIFEST.batches, { file: "templates-2.json", kinds: [], unitCount: 1, bytes: 1, sha256: "d".repeat(64), dependsOn: [] }],
      references: [...LATER_MANIFEST.references, { kind: "template", sourceId: 32, name: "Old schedule", held: true }, { kind: "insurer", sourceId: 60, name: "Spare Insurer", held: true }],
    };
    const spareKey = mappingKey("insurer", 60);

    function templateSetup(map: ImportMap, schemeInsurers: readonly number[], choices: [string, MappingChoice][] = []) {
      const records = [TEMPLATE_32];
      const review = reviewMappings(buildMappings(MANIFEST_T, records, TARGET), new Map([...RESOLVING, ...choices]), TARGET);
      const plan = buildImportPlan({ manifest: MANIFEST_T, records, review, environment: "dev", targetInsurers: TARGET.insurers, settingsReadable: true, edits: { ...NO_EDITS, onlyLoaded: true }, map, schemeInsurers });
      const proposal = importProposal(plan, { manifest: MANIFEST_T, accountId: 4471, sources: [], notRead: [] });
      return { review, plan, proposal, manifest: MANIFEST_T, records, target: TARGET };
    }

    async function laterRun(choices: [string, MappingChoice][], change: (map: ImportMap) => ImportMap = (map) => map) {
      const core = fakeCore();
      const first = await firstSession(core);
      const map = change(newSession(first.map));
      const setupResult = templateSetup(map, await insurersOf(core, map), choices);
      const before = core.posts.length;
      const ran = await run(core, setupResult, map);
      return { core, setupResult, ran, posts: core.posts.slice(before), map };
    }

    const templateCreate = (posts: { path: string; body: Row }[]) => posts.find(({ path }) => path === "/documenttemplates/")?.body;

    it("uses the insurer that an earlier batch created, by the import map", async () => {
      const { setupResult, ran, posts } = await laterRun([], (map) => addEntry(map, { key: spareKey, idKind: "insurer", sourceId: 60, name: "Spare Insurer", targetId: 80060, how: "created" }));
      expect(setupResult.plan.leftOut.some(({ key }) => key === planUnitKey({ kind: "template", sourceId: 32 }))).toBe(false);
      expect(setupResult.plan.ready).toBe(true);
      expect(posts.map(({ path }) => path.replace(/\d+/, "{id}"))).not.toContain("/insurers/");
      expect(templateCreate(posts)?.insurerId).toBe(80060);
      expect(ran.stateOf("templates:templates-2.json")?.state).toBe("done");
    });

    it("uses the insurer that the person picks from the target", async () => {
      const { setupResult, ran, posts, map } = await laterRun([[spareKey, { kind: "use", target: { id: 50 + OFFSET, name: "Other Re" } }]]);
      expect(setupResult.plan.ready).toBe(true);
      expect(templateCreate(posts)?.insurerId).toBe(50 + OFFSET);
      expect(templateCreate(posts)?.schemeId).toBe(entryOf(map, mappingKey("scheme", 501))?.targetId);
      expect(ran.stateOf("templates:templates-2.json")?.state).toBe("done");
    });

    it("creates the insurer in the later batch, and adds it to no scheme", async () => {
      const { setupResult, ran, posts } = await laterRun([[spareKey, { kind: "create" }]]);
      expect(setupResult.plan.ready).toBe(true);
      expect(setupResult.plan.steps.map(({ key }) => key)).toEqual(["insurers", "templates:templates-2.json"]);
      expect(posts.map(({ path }) => path.replace(/\d+/, "{id}"))).toEqual(["/insurers/", "/fileuploads/upload", "/documenttemplates/", "/documenttemplates/{id}:uploaddocument"]);
      const created = entryOf(ran.map, spareKey)?.targetId;
      expect(created).toBeDefined();
      expect(created).not.toBe(60);
      expect(templateCreate(posts)?.insurerId).toBe(created);
    });

    it("does not show a create of an insurer that the import map already has, and uses the id of the map", async () => {
      const { setupResult, ran, posts } = await laterRun([[spareKey, { kind: "create" }]], (map) =>
        addEntry(map, { key: spareKey, idKind: "insurer", sourceId: 60, name: "Spare Insurer", targetId: 80060, how: "created" }),
      );
      expect(setupResult.plan.templateInsurers ?? []).toEqual([]);
      expect(setupResult.plan.steps.map(({ key }) => key)).toEqual(["templates:templates-2.json"]);
      expect(setupResult.plan.ready).toBe(true);
      expect(posts.map(({ path }) => path)).not.toContain("/insurers/");
      expect(templateCreate(posts)?.insurerId).toBe(80060);
      expect(ran.stateOf("templates:templates-2.json")?.state).toBe("done");
    });

    it("still leaves out a later rule under that insurer, because the rule needs the insurer on the scheme", async () => {
      const core = fakeCore();
      const first = await firstSession(core);
      const map = addEntry(newSession(first.map), { key: spareKey, idKind: "insurer", sourceId: 60, name: "Spare Insurer", targetId: 80060, how: "created" });
      const rule = { ...RULE_48, sourceIds: RULE_48.sourceIds.map((slot) => (slot.idKind === "insurer" ? { ...slot, sourceId: 60 } : slot)), body: { insurerId: 60, conditions: [], actions: [] } };
      const records = [TEMPLATE_32, rule];
      const review = reviewMappings(buildMappings(MANIFEST_T, records, TARGET), new Map(RESOLVING), TARGET);
      const plan = buildImportPlan({ manifest: MANIFEST_T, records, review, environment: "dev", targetInsurers: TARGET.insurers, settingsReadable: true, edits: { ...NO_EDITS, onlyLoaded: true }, map, schemeInsurers: await insurersOf(core, map) });
      expect(plan.leftOut.find(({ key }) => key === planUnitKey({ kind: "rule", sourceId: 48 }))?.by).toBe("insurer");
      expect(plan.leftOut.some(({ key }) => key === planUnitKey({ kind: "template", sourceId: 32 }))).toBe(false);
    });
  });
});

// A scheme that the import map names can be gone from the target, for example after a person deleted it. The read
// says so, so that the panel can offer a new import map in place of Read again.
describe("readSchemeInsurers", () => {
  const reads = (status: number) => ({ get: async () => ({ ok: false, kind: "http", status }) }) as never;

  it("marks a 404 as a scheme that is gone from the target", async () => {
    const read = await readSchemeInsurers(reads(404), 70002);
    expect(read).toEqual({ ok: false, gone: true, reason: "Assist could not read scheme 70002 on the target. SchemeServe returned status 404." });
  });

  it("does not mark another failure as gone", async () => {
    const read = await readSchemeInsurers(reads(500), 70002);
    expect(read.ok === false && read.gone).toBe(false);
  });
});

// Slice 10 Task 11: a held template that the person picked in place of template 777, which the bundle does not hold.
// The template step creates it. The import map then records 777 as matched to its new id, so that a later batch keeps
// one target for 777, and the question set holds that id.
describe("importRuns: a picked held template in the same run (slice 10 Task 11)", () => {
  const PAGE_5: BundleRecord = {
    unit: { kind: "page", sourceId: "p-5" },
    sourceIds: [{ path: "questions.0.downloadDocumentTemplateId", idKind: "template", sourceId: 777, match: "777", at: 0 }],
    body: { name: "Wording", questions: [{ name: "Docs", controlType: "DownloadDocument", downloadDocumentTemplateId: "777" }] },
  };
  const manifest: Manifest = {
    ...MANIFEST_6,
    units: [...MANIFEST_6.units, { kind: "page", sourceId: "p-5", batch: "question-set-1.json" }],
    references: [...MANIFEST_6.references, { kind: "template", sourceId: 777, name: "", held: false, reason: "x" }],
  };
  const records = [...RECORDS_6, PAGE_5];

  it("records the picked id as matched to the new id of the held template, and saves that id in the set", async () => {
    const choices = new Map<string, MappingChoice>([...RESOLVING, [mappingKey("template", 777), { kind: "held", key: mappingKey("template", 31) }]]);
    const review = withTemplatePicks(reviewMappings(buildMappings(manifest, records, TARGET), choices, TARGET), { kind: "new" });
    const plan = buildImportPlan({ manifest, records, review, environment: "dev", targetInsurers: TARGET.insurers, settingsReadable: true, edits: { ...NO_EDITS, leftOutUnits: WITH_TEMPLATES } });
    const proposal = importProposal(plan, { manifest, accountId: 4471, sources: [], notRead: [] });
    const core = fakeCore();
    const { map } = await run(core, { review, plan, proposal, manifest, records, target: TARGET });
    const templateId = entryOf(map, mappingKey("template", 31))?.targetId;
    expect(templateId).toBeDefined();
    expect(entryOf(map, mappingKey("template", 777))).toMatchObject({ how: "matched", targetId: templateId });
    const set = core.posts.find(({ path }) => path.startsWith("/questionsets/"))?.body as { questionPages: { name: string; questions: Row[] }[] };
    expect(set.questionPages.find(({ name }) => name === "Wording")?.questions[0].downloadDocumentTemplateId).toBe(String(templateId));
    expect(JSON.stringify(set)).not.toContain("777");
  });
});

// Slice 11 Task 9: a built bundle runs through the same steps. Every source id of the fixture matches SOURCE_ID_TEXT, so
// the test reads the whole text of each write body, not only the id keys.
describe("importRuns: a built bundle", () => {
  it("creates the scheme, the lookup, and the question set, with no source id in any write body", async () => {
    const { manifest, records } = await builtBundle("b-built-1");
    const core = fakeCore();
    const { result, map } = await run(core, setup({ leftOutUnits: [], publish: true }, records, manifest), emptyImportMap("b-built-1", "dev"));
    expect(result.steps.map(({ state }) => state)).toEqual(["done", "done", "done", "done"]);
    const schemeId = entryOf(map, mappingKey("scheme", "b-built-1"))?.targetId;
    const lookupId = entryOf(map, mappingKey("lookup", 8103))?.targetId;
    // Publish sends no body, so the fake does not record it.
    expect(core.posts.map(({ path }) => path)).toEqual(["/schemes/", "/datalookups/", `/questionsets/scheme/${schemeId}/`]);
    for (const { path, body } of core.posts) expect(JSON.stringify(body), path).not.toMatch(SOURCE_ID_TEXT);
    expect(core.posts[0].body).toMatchObject({ name: BUILT_SCHEME, primaryCategoryId: 4, insurers: [7 + OFFSET] });
    const set = core.posts[2].body as { questionPages: { questions: Row[] }[]; riskGroups: Row[] };
    expect(set.questionPages[0].questions[0].fileLookup).toBe(String(lookupId));
    expect(set.riskGroups[0].defaultInsurer).toBe(7 + OFFSET);
  });

  // Slice 11 Task 15: the hand-over step shows the settings of the reference scheme before the import.
  it("creates the scheme with each value that the hand-over step shows, and with no other value", async () => {
    const { manifest, records } = await builtBundle("b-built-1");
    const values = { flag: true, number: 12.5, integer: 12, date: "2026-01-01T00:00:00", text: "Synth" };
    const scheme = {
      ...manifest.scheme,
      fields: SCHEME_FIELDS.filter(([name]) => !["description", "schemeRef", "schemeSetLiveDate"].includes(name)).map(([name, kind]) => ({ name, value: values[kind] })),
      settings: [...SCHEME_SETTING_KEYS, "SynthNewKey"].map((key) => ({ key, value: "True" })),
    };
    const core = fakeCore();
    await run(core, setup({ leftOutUnits: [] }, records, { ...manifest, scheme }), emptyImportMap("b-built-1", "dev"));
    const { schemeSettings, name: _name, primaryCategoryId: _category, insurers: _insurers, ...fields } = core.posts[0].body as Row & { schemeSettings: { key: string; value: string }[] };
    const { open, other } = referenceSettings(scheme);
    const shown = [...open.flatMap(({ items }) => items), ...other].map(({ name, value }) => [name, value]);
    const sent = [...Object.entries(fields).map(([name, value]) => [name, String(value)]), ...schemeSettings.map(({ key, value }) => [key, value])];
    expect(shown.sort()).toEqual(sent.sort());
    expect(shown).toContainEqual(["isSharedScheme", "false"]);
  });

  // Slice 11 Task 12: the build gives each long list its own source id, because no environment has the lookup yet. The
  // question, the column, and each instance get the id that SchemeServe gives the created lookup.
  it("creates each lookup of an Acturis build, and points its question and its columns at the new id", async () => {
    const units = makeUnits(
      { question: "Trade", type: "Power List", answers: ["Baker", "Butcher"] },
      { part: ["Premises"], max: 5, question: "Use", type: "Power List", answers: ["Shop"] },
      { part: ["Premises", "Occupant"], max: 2, question: "Trade", type: "Power List", answers: ["Baker", "Butcher"] },
    );
    const base = baseSet();
    const riskGroups = base.riskGroups.map((group) => ({ ...group, defaultInsurer: 8107 }));
    const build = buildFromUnits({ units, base: { ...base, riskGroups }, choices: ON_LOOKUPS });
    const { manifest, records } = await acturisBundle(build);
    const core = fakeCore();
    const { result, map } = await run(core, setup({ leftOutUnits: [], publish: true }, records, manifest), emptyImportMap(manifest.bundleId, "dev"));
    expect(result.steps.map(({ state }) => state)).toEqual(["done", "done", "done", "done"]);

    const created = core.posts.filter(({ path }) => path === "/datalookups/").map(({ body }) => body.displayName);
    expect(created).toEqual(["Synth Product - Trade", "Synth Product - Use"]);
    const [trade, use] = build.lookups.map(({ sourceId }) => entryOf(map, mappingKey("lookup", sourceId))?.targetId);
    expect(core.lookups.get(trade ?? 0)?.displayName).toBe("Synth Product - Trade");
    const saved = core.posts.find(({ path }) => path.startsWith("/questionsets/"))?.body as { questionPages: { questions: (Row & { columns: Row[] })[] }[] };
    const [first, premises] = saved.questionPages.map((page) => page.questions[0]);
    expect(first.fileLookup).toBe(String(trade));
    expect(premises.columns.map((column) => column.fileLookup)).toEqual([String(use), String(trade), String(trade)]);
    for (const { sourceId } of build.lookups) {
      for (const { path, body } of core.posts) expect(JSON.stringify(body), path).not.toContain(String(sourceId));
    }
  });

  it("keeps the scheme of each built bundle of one workbook under its own key", async () => {
    const schemes: (number | undefined)[] = [];
    const core = fakeCore();
    for (const [bundleId, schemeName] of [["b-built-1", "Synth One"], ["b-built-2", "Synth Two"]]) {
      const { manifest, records } = await builtBundle(bundleId);
      const left = [planUnitKey({ kind: "lookup", sourceId: 8103 })];
      const { map } = await run(core, setup({ schemeName, leftOutUnits: left }, records, manifest), emptyImportMap(bundleId, "dev"));
      expect(map.entries.filter(({ idKind }) => idKind === "scheme").map(({ key }) => key)).toEqual([mappingKey("scheme", bundleId)]);
      schemes.push(entryOf(map, mappingKey("scheme", bundleId))?.targetId);
    }
    expect(new Set(schemes).size).toBe(2);
  });
});

// Slice 12 Task 9: a new-scheme import with ratings. The ratings step runs after Publish, maps each rating with the ids
// of the import map, and gives the rating files. It sends no request to /ratings. The ratings name the rate names of risk
// group Buildings only, because the run leaves out page p-1 with question Town.
describe("importRuns: the rating files of a new scheme (slice 12 Task 9)", () => {
  const ratingItem = (name: string, parameter: string, value: string, columnIndex: number) => ({ name, parameter, value, columnIndex });
  const ratingOf = (ratingId: number, insurerId: number, riskGroupId: number) => {
    const raw = {
      ratingId,
      isMainRiskGroup: riskGroupId === 0,
      schemeId: 501,
      insurerId,
      riskGroupId,
      recordType: "First Premium",
      effectiveFromDate: "2026-01-01T00:00:00",
      tables: [{ runIndex: 0, rows: [{ conditions: [ratingItem("Rate", "Basic_11", "1", 0)], actions: [ratingItem("SetRate", "Basic_11", "1.5", 1)] }] }],
    };
    const result = ratingRecord(raw, new Set([11]), "2026-12-18T10:00:00.000Z");
    if (!result.ok) throw new Error("expected a rating record");
    return result;
  };
  // Rating 6101: insurer 7 (matched), risk group 11. Rating 6104: insurer 9 (created), the main rating.
  const ratings = [ratingOf(6101, 7, 11), ratingOf(6104, 9, 0)];
  const manifest: Manifest = {
    ...MANIFEST_6,
    cut: { ...MANIFEST_6.cut, kinds: [...MANIFEST_6.cut.kinds, "ratings"] },
    units: [...MANIFEST_6.units, ...ratings.map(({ record }) => ({ ...record.unit, batch: "ratings-1.json" }))],
    batches: [...MANIFEST_6.batches, { file: "ratings-1.json", kinds: [], unitCount: 2, bytes: 1, sha256: "r".repeat(64), dependsOn: [] }],
    ratings: ratings.map(({ entry }) => entry),
  };
  const records = [...RECORDS_6, ...ratings.map(({ record }) => record)];
  // The reads of the run. While the ratings step runs, the saved set comes from the valid fixture, with the risk group
  // records of the fake Core, so that it passes the parser of Core's contract. The question-set step reads the set of
  // the fake Core. onProgress tells which step runs. Every other read goes to the fake Core.
  const readsOf = (core: ReturnType<typeof fakeCore>, plan: { steps: readonly { n: number; kind: string }[] }) => {
    const ratingsN = plan.steps.find(({ kind }) => kind === "ratings")?.n;
    const step = { n: 0 };
    const fake = fakeFetch(async (url, init) => {
      const found = /^\/questionsets\/scheme\/(\d+)\/saved$/.exec(new URL(url).pathname);
      if ((init.method ?? "GET") !== "GET" || !found || step.n !== ratingsN) return core.fake.fetch(url, init);
      const schemeId = Number(found[1]);
      const base = validSet();
      const groups = core.riskGroupRecords.filter((record) => record.schemeId === schemeId);
      return json(200, { ...base, schemeId, riskGroups: groups.map((record, at) => ({ ...base.riskGroups[0], id: record.riskGroupId, name: record.name, position: at })) });
    });
    return { reads: createApiClient(core.session, { fetch: fake.fetch }), onProgress: (progress: ImportProgress) => (step.n = progress.n) };
  };

  it("builds a file for each rating with the ids of the new scheme after Publish, and sends no request to /ratings", async () => {
    const core = fakeCore();
    const files: RatingFiles[] = [];
    const built = setup({}, records, manifest);
    expect(built.plan.ready).toBe(true);
    const { stateOf, map } = await run(core, built, undefined, { ...readsOf(core, built.plan), onRatingFiles: (next) => files.push(next) });
    expect(stateOf("publish")?.state).toBe("done");
    const step = stateOf("ratings:ratings-1.json");
    expect(step?.state).toBe("done");
    expect(step?.message).toContain(RATING_FILES_TEXT.done(2, "dev"));
    const schemeId = entryOf(map, mappingKey("scheme", 501))?.targetId;
    const groupId = entryOf(map, mappingKey("risk-group", 11))?.targetId;
    const insurerId = entryOf(map, mappingKey("insurer", 9))?.targetId;
    expect(files).toHaveLength(1);
    expect(files[0].name).toBe(RATING_FILES_TEXT.zipName("dev", Number(schemeId)));
    const zip = unzipSync(files[0].bytes);
    expect(Object.keys(zip)).toEqual([
      `rating-scheme${String(schemeId)}-insurer${7 + OFFSET}-riskgroup${String(groupId)}-first-premium-2026-01-01.csv`,
      `rating-scheme${String(schemeId)}-insurer${String(insurerId)}-riskgroup0-first-premium-2026-01-01.csv`,
      RATING_FILES_TEXT.listName,
    ]);
    expect(new TextDecoder().decode(zip[Object.keys(zip)[0]])).toContain(`"Rate:Basic_${String(groupId)}"`);
    const list = new TextDecoder().decode(zip[RATING_FILES_TEXT.listName]);
    expect(list).toContain('"Synth Insurer"');
    expect(list).toContain('"Calder Re"');
    expect(list).toContain('"Buildings"');
    expect(core.fake.calls.map(({ url }) => new URL(url).pathname).filter((path) => path.startsWith("/ratings"))).toEqual([]);
  });

  it("puts the step message in the result markdown", async () => {
    const core = fakeCore();
    const built = setup({}, records, manifest);
    const { result, map } = await run(core, built, undefined, readsOf(core, built.plan));
    expect(importResultMarkdown(built.plan, { result, loadAgain: false }, map)).toContain("Assist built 2 rating files");
  });

  // Review R1: a run that leaves a rules step failed runs again. The ratings batch is not done in the map, so the second
  // run gives the zip again.
  it("gives the zip again on a run after a failed rules step", async () => {
    let refuse = true;
    const core = fakeCore((method, path) => {
      if (method !== "POST" || path !== "/rules/" || !refuse) return undefined;
      refuse = false;
      return json(400, { title: "Synthetic refusal" });
    });
    const files: RatingFiles[] = [];
    const firstSetup = setup({}, records, manifest);
    const first = await run(core, firstSetup, undefined, { ...readsOf(core, firstSetup.plan), onRatingFiles: (next) => files.push(next) });
    expect(first.result.steps.some(({ state }) => state === "failed")).toBe(true);
    expect(first.stateOf("ratings:ratings-1.json")?.state).toBe("done");
    expect(isBatchDone(first.map, { file: "ratings-1.json", sha256: "r".repeat(64) })).toBe(false);
    const again = setup({}, records, manifest);
    const plan = buildImportPlan({ manifest, records, review: again.review, environment: "dev", targetInsurers: TARGET.insurers, settingsReadable: true, edits: { ...NO_EDITS, leftOutUnits: LEFT_OUT }, map: first.map });
    expect(plan.steps.find(({ kind }) => kind === "ratings")?.included).toBe(true);
    const second = await run(core, { ...again, plan, proposal: importProposal(plan, { manifest, accountId: 4471, sources: [], notRead: [] }) }, first.map, { ...readsOf(core, plan), onRatingFiles: (next) => files.push(next) });
    expect(second.stateOf("ratings:ratings-1.json")?.state).toBe("done");
    expect(files).toHaveLength(2);
    expect(files[1].files).toBe(2);
  });
});
