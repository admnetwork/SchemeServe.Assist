import { describe, expect, it } from "vitest";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { OFFSET, TARGET } from "../../../test/import-plan";
import { TARGET_SCHEME, TARGET_SCHEME_ID } from "../../../test/target-scheme";
import { createApiClient } from "../../client/api";
import { openCookieSession } from "../../client/cookie-session";
import { ENDORSEMENT_UPDATE_TEXT } from "../../domain/bundle/endorsement-update";
import { buildImportPlan, importProposal, NO_EDITS, planUnitKey, type ImportEdits } from "../../domain/bundle/import-plan";
import { emptyImportMap, entryOf, type ImportMap } from "../../domain/bundle/import-map";
import { buildMappings, mappingKey, reviewMappings } from "../../domain/bundle/mapping";
import type { TargetScheme } from "../../domain/bundle/target-scheme";
import type { BundleRecord, Manifest } from "../../domain/bundle/types";
import { runSteps } from "../../jobs/useConfirm";
import { importRuns } from "./import-steps";

// Slice 10 Task 9: the endorsements of a bundle into an existing scheme. A held endorsement with the identifier and
// insurer of a target endorsement uses that endorsement. The person can update its title, body, and type. A fake Core on
// dev holds the target scheme 1501 with insurer 1007 and endorsement 9021 (END1). Every target id differs from its
// source id, so that a leaked source id fails a test. Every value is synthetic.

type Row = Record<string, unknown>;

const endorsement = (id: number, identifier: string, title: string): BundleRecord => ({
  unit: { kind: "endorsement", sourceId: id },
  sourceIds: [
    { path: "endorsementLibId", idKind: "endorsement", sourceId: id },
    { path: "schemeId", idKind: "scheme", sourceId: 501 },
    { path: "insurerId", idKind: "insurer", sourceId: 7 },
  ],
  body: { schemeId: 501, insurerId: 7, identifier, title, body: "New synth body", type: "Conditions" },
});
const END_21 = endorsement(21, "END1", "New synth title");
const END_22 = endorsement(22, "END2", "Other synth title");
const RECORDS = [END_21, END_22];
const UNIT_21 = planUnitKey({ kind: "endorsement", sourceId: 21 });
const TARGET_END = 9021;

const MANIFEST: Manifest = {
  format: { name: "schemeserve-assist-bundle", version: 1 },
  bundleId: "b-end-9",
  source: { environment: "labs", schemeId: 501, schemeName: "Synth Home", questionSetVersion: "saved", readAt: "2026-12-04T10:00:00Z" },
  scheme: {
    primaryCategory: { sourceId: 4, name: "Synth Category" },
    insurers: [{ sourceId: 7, name: "Synth Insurer", prefix: "SYN", policyRefPrefix: "SYNP", fullname: "Synth Insurer Limited", regulator: null, tradeDeclaration: null }],
  },
  cut: { kinds: ["endorsements"], riskGroups: [], insurers: [] },
  units: [
    { kind: "endorsement", sourceId: 21, batch: "endorsements-1.json" },
    { kind: "endorsement", sourceId: 22, batch: "endorsements-1.json" },
  ],
  batches: [{ file: "endorsements-1.json", kinds: [], unitCount: 2, bytes: 1, sha256: "e".repeat(64), dependsOn: [] }],
  references: [
    { kind: "insurer", sourceId: 7, name: "Synth Insurer", held: true },
    { kind: "endorsement", sourceId: 21, name: "END1", held: true },
    { kind: "endorsement", sourceId: 22, name: "END2", held: true },
  ],
  unmoved: [],
};

const TARGET_ROW: Row = { endorsementLibId: TARGET_END, schemeId: TARGET_SCHEME_ID, insurerId: 7 + OFFSET, identifier: "END1", title: "Old synth title", body: "Old synth body", type: "Conditions" };

const SCHEME: TargetScheme = {
  ...TARGET_SCHEME,
  endorsements: [{ id: TARGET_END, identifier: "END1", insurerId: 7 + OFFSET, title: "Old synth title", body: "Old synth body", type: "Conditions" }],
};

type PatchAnswer = (body: unknown, row: Row) => Response | "apply";

function fakeCore(answer: PatchAnswer = () => "apply") {
  const endorsements = new Map<number, Row>([[TARGET_END, { ...TARGET_ROW }]]);
  const writes: { method: string; path: string; body: unknown; contentType: string | null }[] = [];
  let next = 70001;
  const fake = fakeFetch(async (url, init) => {
    const { pathname, searchParams } = new URL(url);
    const method = init.method ?? "GET";
    let match: RegExpExecArray | null;
    if (method !== "GET") {
      const body = JSON.parse(String(init.body)) as unknown;
      writes.push({ method, path: pathname, body, contentType: new Headers(init.headers).get("content-type") });
    }
    if (method === "POST" && pathname === "/endorsements/") {
      const id = next++;
      endorsements.set(id, { ...(writes[writes.length - 1].body as Row), endorsementLibId: id });
      return json(200, endorsements.get(id));
    }
    if (method === "PATCH" && (match = /^\/endorsements\/(\d+)$/.exec(pathname))) {
      const row = endorsements.get(Number(match[1]));
      if (!row) return json(404, {});
      const body = writes[writes.length - 1].body;
      const result = answer(body, row);
      if (result !== "apply") return result;
      for (const op of body as { path: string; value: unknown }[]) row[op.path.slice(1)] = op.value;
      return json(200, row);
    }
    if (method !== "GET") return json(404, {});
    if ((match = /^\/endorsements\/(\d+)$/.exec(pathname))) return endorsements.has(Number(match[1])) ? json(200, endorsements.get(Number(match[1]))) : json(404, {});
    if (pathname === "/endorsements/") {
      const items = [...endorsements.values()].filter((item) => item.schemeId === Number(searchParams.get("Schemes")));
      return json(200, { skip: 0, size: 100, totalItemCount: items.length, items });
    }
    return json(404, {});
  });
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
  if (!opened.ok) throw new Error("no session");
  return { api: createApiClient(opened.session, { fetch: fake.fetch }), writes, endorsements };
}

function setup(edits: Partial<ImportEdits> = {}) {
  const review = reviewMappings(buildMappings(MANIFEST, RECORDS, TARGET), new Map(), TARGET);
  const plan = buildImportPlan({
    manifest: MANIFEST,
    records: RECORDS,
    review,
    environment: "dev",
    targetInsurers: TARGET.insurers,
    settingsReadable: false,
    edits: { ...NO_EDITS, ...edits },
    targetScheme: SCHEME,
  });
  const proposal = importProposal(plan, { manifest: MANIFEST, accountId: 4471, sources: [], notRead: [] });
  return { plan, proposal, review };
}

async function run(core: ReturnType<typeof fakeCore>, built: ReturnType<typeof setup>, map: ImportMap = emptyImportMap(MANIFEST.bundleId, "dev")) {
  let saved = map;
  const runs = importRuns({
    readOnly: false,
    writes: core.api,
    reads: core.api,
    plan: built.plan,
    manifest: MANIFEST,
    records: RECORDS,
    review: built.review,
    target: { insurers: TARGET.insurers, lookups: TARGET.lookups },
    map,
    onMap: (next) => {
      saved = next;
      return true;
    },
    settingsReadable: false,
  });
  if (!runs.ok) throw new Error(runs.reason);
  const { result } = await runSteps(built.proposal.change.steps, runs.runs, (step) => step.included);
  return { result, map: saved };
}

// Each number in a write body, as text, so that a source id in any field shows.
function numbersOf(value: unknown, into: string[] = []): string[] {
  if (typeof value === "number") into.push(String(value));
  else if (typeof value === "string" && /^\d+$/.test(value)) into.push(value);
  else if (Array.isArray(value)) for (const item of value) numbersOf(item, into);
  else if (typeof value === "object" && value !== null) for (const item of Object.values(value)) numbersOf(item, into);
  return into;
}

describe("importRuns: a matched endorsement into an existing scheme", () => {
  it("uses the matched endorsement as it is by default: no write to it, and the map names the target id from the read", async () => {
    const core = fakeCore();
    const built = setup();
    expect(built.plan.ready).toBe(true);
    expect(built.plan.steps.map(({ kind }) => kind)).toEqual(["endorsements"]);
    const { result, map } = await run(core, built);
    expect(result.steps.map(({ state }) => state)).toEqual(["done"]);
    expect(core.writes.map(({ method, path }) => `${method} ${path}`)).toEqual(["POST /endorsements/"]);
    expect(core.writes[0].body).toMatchObject({ identifier: "END2", schemeId: TARGET_SCHEME_ID, insurerId: 7 + OFFSET });
    expect(entryOf(map, mappingKey("endorsement", 21))).toMatchObject({ how: "matched", targetId: TARGET_END, name: "END1" });
    expect(core.endorsements.get(TARGET_END)).toEqual(TARGET_ROW);
  });

  it("updates title, body, and type only, as application/json, and reads back the three fields", async () => {
    const core = fakeCore();
    const built = setup({ endorsementUpdates: [UNIT_21] });
    expect(built.plan.steps.map(({ kind }) => kind)).toEqual(["endorsements", "endorsement-updates"]);
    const { result, map } = await run(core, built);
    expect(result.steps.map(({ state }) => state)).toEqual(["done", "done"]);
    const patch = core.writes.find(({ method }) => method === "PATCH");
    expect(patch?.path).toBe(`/endorsements/${TARGET_END}`);
    expect(patch?.contentType).toBe("application/json");
    expect(patch?.body).toEqual([
      { op: "replace", path: "/title", value: "New synth title" },
      { op: "replace", path: "/body", value: "New synth body" },
    ]);
    const text = JSON.stringify(patch?.body).toLowerCase();
    for (const field of ["identifier", "insurerid", "schemeid"]) expect(text).not.toContain(field);
    for (const id of [7, 21, 501]) expect(numbersOf(patch?.body)).not.toContain(String(id));
    expect(core.endorsements.get(TARGET_END)).toMatchObject({ title: "New synth title", body: "New synth body", identifier: "END1", insurerId: 7 + OFFSET });
    const rows = result.readBack ?? [];
    for (const field of ["title", "body", "type"]) expect(rows.find((row) => row.field === `Endorsement END1: ${field}`)).toMatchObject({ matches: true });
    expect(entryOf(map, mappingKey("endorsement", 21))?.targetId).toBe(TARGET_END);
  });

  it("fails the step when the read-back differs in one of the three fields", async () => {
    // Core answers 200 and keeps the old body.
    const core = fakeCore((body, row) => {
      for (const op of body as { path: string; value: unknown }[]) if (op.path !== "/body") row[op.path.slice(1)] = op.value;
      return json(200, row);
    });
    const { result } = await run(core, setup({ endorsementUpdates: [UNIT_21] }));
    expect(result.steps[1].state).toBe("failed");
    expect(result.steps[1].message).toContain(ENDORSEMENT_UPDATE_TEXT.differs(["END1"]));
    expect(result.readBack?.find((row) => row.field === "Endorsement END1: body")).toMatchObject({ matches: false, intended: "New synth body", readBack: "Old synth body" });
  });

  it.each([
    [415, { title: "Unsupported Media Type", status: 415 }],
    [400, { title: "One or more validation errors occurred.", errors: { "": ["A non-empty request body is required."] } }],
  ])("fails on a %d that names the media type or the body, names the content type, and sends nothing again", async (status, body) => {
    const core = fakeCore(() => json(status, body));
    const { result } = await run(core, setup({ endorsementUpdates: [UNIT_21] }));
    expect(result.steps[1].state).toBe("failed");
    expect(result.steps[1].message).toContain(ENDORSEMENT_UPDATE_TEXT.contentType);
    expect(result.steps[1].message).toContain(status === 415 ? "Unsupported Media Type" : "A non-empty request body is required.");
    expect(core.writes.filter(({ method }) => method === "PATCH")).toHaveLength(1);
  });

  it("does not give the content-type advice for a 400 about the Body field", async () => {
    const core = fakeCore(() => json(400, { title: "One or more validation errors occurred.", errors: { Body: ["The Body field is required."] } }));
    const { result } = await run(core, setup({ endorsementUpdates: [UNIT_21] }));
    expect(result.steps[1].state).toBe("failed");
    expect(result.steps[1].message).toContain("Body: The Body field is required.");
    expect(result.steps[1].message).not.toContain(ENDORSEMENT_UPDATE_TEXT.contentType);
    expect(core.writes.filter(({ method }) => method === "PATCH")).toHaveLength(1);
  });

  it.each([
    [400, { title: "The JSON patch document was malformed." }],
    [400, { title: "One or more validation errors occurred.", errors: { "": ["A non-empty request body is required."] } }],
  ])("gives the content-type advice for a %d about json-patch or the request body", async (status, body) => {
    const core = fakeCore(() => json(status, body));
    const { result } = await run(core, setup({ endorsementUpdates: [UNIT_21] }));
    expect(result.steps[1].message).toContain(ENDORSEMENT_UPDATE_TEXT.contentType);
  });

  it("gives outcome unknown on a failure after the send, and sends nothing again", async () => {
    const core = fakeCore(() => json(500, { message: "Synth failure" }));
    const { result } = await run(core, setup({ endorsementUpdates: [UNIT_21] }));
    expect(result.steps[1].state).toBe("outcome unknown");
    expect(core.writes.filter(({ method }) => method === "PATCH")).toHaveLength(1);
  });

  it("sends nothing when the endorsement changed on the target after the read", async () => {
    const core = fakeCore();
    core.endorsements.set(TARGET_END, { ...TARGET_ROW, title: "Changed by hand" });
    const { result } = await run(core, setup({ endorsementUpdates: [UNIT_21] }));
    expect(result.steps[1].state).toBe("failed");
    expect(result.steps[1].message).toContain(ENDORSEMENT_UPDATE_TEXT.changedOnTarget("END1", TARGET_END));
    expect(core.writes.filter(({ method }) => method === "PATCH")).toEqual([]);
  });
});
