import { describe, expect, it } from "vitest";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { COLUMNS, OFFSET, TARGET } from "../../../test/import-plan";
import { TARGET_SCHEME, TARGET_SCHEME_ID } from "../../../test/target-scheme";
import { createApiClient } from "../../client/api";
import { openCookieSession } from "../../client/cookie-session";
import { buildImportPlan, importProposal, NO_EDITS } from "../../domain/bundle/import-plan";
import { addEntry, emptyImportMap, entryOf, importMapFile, parseImportMap, type ImportMap } from "../../domain/bundle/import-map";
import { buildMappings, mappingKey, reviewMappings, type MappingChoice } from "../../domain/bundle/mapping";
import { existingTargetEntry, TARGET_TEXT } from "../../domain/bundle/target-scheme";
import type { BundleRecord, Manifest } from "../../domain/bundle/types";
import { runSteps } from "../../jobs/useConfirm";
import { importRuns } from "./import-steps";

// Slice 10 Task 4: a rules-only bundle into an existing scheme of the target. The rules step of slice 7 adds the rules
// to the target scheme. A fake Core on dev holds the target scheme 1501 with insurer 1007 and one rule of its own. Every
// target id differs from its source id by OFFSET, so that a leaked source id fails a test. Every value is synthetic.

type Row = Record<string, unknown>;

// Rule 48 under insurer 7 tests question Town and lookup 3 (a matched lookup, target 1003).
const ruleRecord = (id: number): BundleRecord => ({
  unit: { kind: "rule", sourceId: id },
  sourceIds: [
    { path: "ruleId", idKind: "rule", sourceId: id },
    { path: "insurerId", idKind: "insurer", sourceId: 7 },
    { path: "conditions.0.conditionTypeId", idKind: "condition-type", sourceId: 4, name: "Get Answer" },
    { path: "conditions.0.parameters.1.value", idKind: "lookup", sourceId: 3, match: "3", at: 0 },
  ],
  body: {
    insurerId: 7,
    priority: 5,
    conditions: [{ conditionTypeId: 4, parameters: [{ name: "QuestionName", value: "Town" }, { name: "TestValue", value: "3" }] }],
    actions: [],
  },
});
const RULE_48 = ruleRecord(48);
const RULE_49 = ruleRecord(49);

const MANIFEST_RULES: Manifest = {
  format: { name: "schemeserve-assist-bundle", version: 1 },
  bundleId: "b-rules-1",
  source: { environment: "labs", schemeId: 501, schemeName: "Synth Home", questionSetVersion: "saved", readAt: "2026-12-03T10:00:00Z" },
  scheme: {
    primaryCategory: { sourceId: 4, name: "Synth Category" },
    insurers: [{ sourceId: 7, name: "Synth Insurer", prefix: "SYN", policyRefPrefix: "SYNP", fullname: "Synth Insurer Limited", regulator: null, tradeDeclaration: null }],
  },
  cut: { kinds: ["rules"], riskGroups: [], insurers: [] },
  units: [
    { kind: "rule", sourceId: 48, batch: "rules-1.json" },
    { kind: "rule", sourceId: 49, batch: "rules-2.json" },
  ],
  batches: [
    { file: "rules-1.json", kinds: [], unitCount: 1, bytes: 1, sha256: "a".repeat(64), dependsOn: [] },
    { file: "rules-2.json", kinds: [], unitCount: 1, bytes: 1, sha256: "b".repeat(64), dependsOn: [] },
  ],
  references: [
    { kind: "insurer", sourceId: 7, name: "Synth Insurer", held: true },
    { kind: "lookup", sourceId: 3, name: "Synth Postcodes", held: false, lookup: { columns: COLUMNS, rowCount: 1 } },
    { kind: "condition-type", sourceId: 4, name: "Get Answer", held: false },
  ],
  unmoved: [],
};

const SOURCE_IDS = [7, 3, 48, 49, 501];

function fakeCore() {
  const schemes = new Map<number, Row>([[TARGET_SCHEME_ID, { schemeId: TARGET_SCHEME_ID, name: "Synth Home Dev", insurers: [7 + OFFSET] }]]);
  const rules = new Map<number, Row>([[90001, { ruleId: 90001, schemeId: TARGET_SCHEME_ID, insurerId: 7 + OFFSET, conditions: [], actions: [] }]]);
  const insurers = new Map<number, Row>([
    [7 + OFFSET, { insurerId: 7 + OFFSET, name: "Synth Insurer" }],
    [50 + OFFSET, { insurerId: 50 + OFFSET, name: "Other Re" }],
  ]);
  const endorsements = new Map<number, Row>();
  const posts: { path: string; body: Row }[] = [];
  const methods: string[] = [];
  let next = 70001;
  const page = (items: Row[]) => json(200, { skip: 0, size: 100, totalItemCount: items.length, items });
  const fake = fakeFetch(async (url, init) => {
    const { pathname, searchParams } = new URL(url);
    const method = init.method ?? "GET";
    methods.push(method);
    let match: RegExpExecArray | null;
    if (method === "POST") {
      const body = JSON.parse(String(init.body)) as Row;
      posts.push({ path: pathname, body });
      const id = next++;
      if (pathname === "/rules/") rules.set(id, { ...body, ruleId: id });
      else if (pathname === "/insurers/") insurers.set(id, { ...body, insurerId: id });
      else if (pathname === "/endorsements/") endorsements.set(id, { ...body, endorsementLibId: id });
      else return json(404, {});
      return json(200, (pathname === "/rules/" ? rules : pathname === "/insurers/" ? insurers : endorsements).get(id));
    }
    if (method !== "GET") return json(404, {});
    if ((match = /^\/insurers\/(\d+)$/.exec(pathname))) return insurers.has(Number(match[1])) ? json(200, insurers.get(Number(match[1]))) : json(404, {});
    if (pathname === "/insurers/") return page([...insurers.values()].map(({ insurerId, name }) => ({ insurerId, name })));
    if ((match = /^\/endorsements\/(\d+)$/.exec(pathname))) return endorsements.has(Number(match[1])) ? json(200, endorsements.get(Number(match[1]))) : json(404, {});
    if (pathname === "/endorsements/") return page([...endorsements.values()].filter((item) => item.schemeId === Number(searchParams.get("Schemes"))));
    if ((match = /^\/schemes\/(\d+)$/.exec(pathname))) return schemes.has(Number(match[1])) ? json(200, schemes.get(Number(match[1]))) : json(404, {});
    if ((match = /^\/rules\/(\d+)$/.exec(pathname))) return rules.has(Number(match[1])) ? json(200, rules.get(Number(match[1]))) : json(404, {});
    if (pathname === "/rules/") return json(200, [...rules.values()].filter((item) => item.schemeId === Number(searchParams.get("Schemes"))));
    return json(404, {});
  });
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
  if (!opened.ok) throw new Error("no session");
  return { api: createApiClient(opened.session, { fetch: fake.fetch }), posts, rules, schemes, methods };
}

function setup(records: BundleRecord[], map: ImportMap | undefined, manifest: Manifest = MANIFEST_RULES, choices: [string, MappingChoice][] = []) {
  const review = reviewMappings(buildMappings(manifest, records, TARGET), new Map(choices), TARGET);
  const plan = buildImportPlan({
    manifest,
    records,
    review,
    environment: "dev",
    targetInsurers: TARGET.insurers,
    settingsReadable: false,
    edits: { ...NO_EDITS, onlyLoaded: true },
    targetScheme: TARGET_SCHEME,
    ...(map ? { map } : {}),
  });
  const proposal = importProposal(plan, { manifest, accountId: 4471, sources: [], notRead: [] });
  return { plan, proposal, review, records, manifest };
}

async function run(core: ReturnType<typeof fakeCore>, setupResult: ReturnType<typeof setup>, map: ImportMap) {
  let saved = map;
  const built = importRuns({
    readOnly: false,
    writes: core.api,
    reads: core.api,
    plan: setupResult.plan,
    manifest: setupResult.manifest,
    records: setupResult.records,
    review: setupResult.review,
    target: { insurers: TARGET.insurers, lookups: TARGET.lookups },
    map,
    onMap: (next) => {
      saved = next;
      return true;
    },
    settingsReadable: false,
  });
  if (!built.ok) throw new Error(built.reason);
  const { result } = await runSteps(setupResult.proposal.change.steps, built.runs, (step) => step.included);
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

describe("importRuns: a rules-only bundle into an existing scheme", () => {
  it("creates the rules on the target scheme with target ids only, and needs no scheme step and no AdmSuperUser", async () => {
    const core = fakeCore();
    const first = setup([RULE_48], undefined);
    expect(first.plan.ready).toBe(true);
    expect(first.plan.steps.map(({ key }) => key)).toEqual(["rules:rules-1.json"]);
    const { result, map } = await run(core, first, emptyImportMap(MANIFEST_RULES.bundleId, "dev"));
    expect(result.steps.map(({ state }) => state)).toEqual(["done"]);
    expect(core.posts).toHaveLength(1);
    const body = core.posts[0].body;
    expect(body).toMatchObject({ schemeId: TARGET_SCHEME_ID, insurerId: 7 + OFFSET });
    expect((body.conditions as Row[])[0].parameters).toEqual([{ name: "QuestionName", value: "Town" }, { name: "TestValue", value: String(3 + OFFSET) }]);
    // Condition type 4 is a same-id kind. No other source id is in the body.
    const numbers = numbersOf(body).filter((text) => text !== "4");
    for (const id of SOURCE_IDS) expect(numbers).not.toContain(String(id));
    // The map records the source scheme as matched, with target existing, and the rule as created.
    expect(entryOf(map, mappingKey("scheme", 501))).toMatchObject({ how: "matched", target: "existing", targetId: TARGET_SCHEME_ID });
    expect(entryOf(map, mappingKey("rule", 48))?.how).toBe("created");
  });

  it("adds a later batch of the same bundle to the same target scheme, from the map of a new session", async () => {
    const core = fakeCore();
    const first = await run(core, setup([RULE_48], undefined), emptyImportMap(MANIFEST_RULES.bundleId, "dev"));
    const read = parseImportMap(new TextDecoder().decode(importMapFile(first.map).bytes));
    if (!read) throw new Error("the map did not parse");
    const second = setup([RULE_49], read);
    expect(second.plan.later).toMatchObject({ schemeId: TARGET_SCHEME_ID, existing: true });
    expect(second.plan.ready).toBe(true);
    const done = await run(core, second, read);
    expect(done.result.steps.map(({ state }) => state)).toEqual(["done"]);
    expect(core.posts.map(({ body }) => body.schemeId)).toEqual([TARGET_SCHEME_ID, TARGET_SCHEME_ID]);
    expect(entryOf(done.map, mappingKey("rule", 49))?.how).toBe("created");
  });

  // Review O-a: the plan blocks such a rule. The step refuses it again, in case a plan reaches the run without the block.
  it("refuses a rule whose insurer is not on the scheme, with no create, even when the plan did not block it", async () => {
    const core = fakeCore();
    const built = setup([RULE_48], undefined);
    expect(built.plan.later?.insurers).toEqual([7 + OFFSET]);
    // The plan changed by hand: the scheme has insurer 1050 only, so insurer 1007 of rule 48 is not on it.
    const plan = { ...built.plan, later: { ...built.plan.later!, insurers: [50 + OFFSET] } };
    const { result } = await run(core, { ...built, plan }, emptyImportMap(MANIFEST_RULES.bundleId, "dev"));
    expect(result.steps.map(({ state }) => state)).toEqual(["failed"]);
    expect(result.steps[0].message).toContain(TARGET_TEXT.ruleInsurerOff("rule 48", 7 + OFFSET, TARGET_SCHEME_ID));
    expect(core.posts.filter(({ path }) => path === "/rules/")).toEqual([]);
  });

  it("refuses to run when the map names another scheme for the bundle", () => {
    const core = fakeCore();
    const plan = setup([RULE_48], undefined);
    const other = addEntry(emptyImportMap(MANIFEST_RULES.bundleId, "dev"), { ...existingTargetEntry(MANIFEST_RULES, { schemeId: 77001, name: "x" }) });
    const built = importRuns({
      readOnly: false,
      writes: core.api,
      reads: core.api,
      plan: plan.plan,
      manifest: MANIFEST_RULES,
      records: plan.records,
      review: plan.review,
      target: { insurers: TARGET.insurers, lookups: TARGET.lookups },
      map: other,
      onMap: () => true,
      settingsReadable: false,
    });
    expect(built.ok).toBe(false);
    expect(core.posts).toEqual([]);
  });
});

// Slice 10 spec, "Order of the steps": insurers, create only for an endorsement or template that needs one. Core does
// not check that the insurer of an endorsement is on the scheme (EndorsementsApi/BLL/EndorsementLibsService.cs:21-24).
// Part A never adds the insurer to the scheme (R12).
describe("importRuns: an endorsement under a new insurer, into an existing scheme", () => {
  const ENDORSEMENT_22: BundleRecord = {
    unit: { kind: "endorsement", sourceId: 22 },
    sourceIds: [
      { path: "endorsementLibId", idKind: "endorsement", sourceId: 22 },
      { path: "schemeId", idKind: "scheme", sourceId: 501 },
      { path: "insurerId", idKind: "insurer", sourceId: 9 },
    ],
    body: { schemeId: 501, insurerId: 9, identifier: "END2", title: "Synth title", body: "Synth text", type: "Conditions" },
  };
  const MANIFEST_END: Manifest = {
    ...MANIFEST_RULES,
    bundleId: "b-end-1",
    scheme: {
      ...MANIFEST_RULES.scheme,
      insurers: [...MANIFEST_RULES.scheme.insurers, { sourceId: 9, name: "Calder Re", prefix: "CR", policyRefPrefix: "CRP", fullname: "Calder Re Limited", regulator: null, tradeDeclaration: null }],
    },
    units: [{ kind: "endorsement", sourceId: 22, batch: "endorsements-1.json" }],
    batches: [{ file: "endorsements-1.json", kinds: [], unitCount: 1, bytes: 1, sha256: "c".repeat(64), dependsOn: [] }],
    references: [...MANIFEST_RULES.references, { kind: "insurer", sourceId: 9, name: "Calder Re", held: true }, { kind: "endorsement", sourceId: 22, name: "END2", held: true }],
  };

  it("creates the insurer and the endorsement under it, and does not add the insurer to the scheme", async () => {
    const core = fakeCore();
    const key9 = mappingKey("insurer", 9);
    const built = setup([ENDORSEMENT_22], undefined, MANIFEST_END, [[key9, { kind: "create" }]]);
    expect(built.plan.ready).toBe(true);
    expect(built.plan.steps.map(({ kind }) => kind)).toEqual(["insurers", "endorsements"]);
    const { result, map } = await run(core, built, emptyImportMap(MANIFEST_END.bundleId, "dev"));
    expect(result.steps.map(({ state }) => state)).toEqual(["done", "done"]);
    const insurerId = entryOf(map, key9)?.targetId;
    expect(core.posts.map(({ path }) => path)).toEqual(["/insurers/", "/endorsements/"]);
    expect(core.posts[1].body).toMatchObject({ schemeId: TARGET_SCHEME_ID, insurerId, identifier: "END2" });
    for (const id of [9, 22, 501]) expect(numbersOf(core.posts[1].body)).not.toContain(String(id));
    expect(core.methods.every((method) => method === "GET" || method === "POST")).toBe(true);
    expect(core.schemes.get(TARGET_SCHEME_ID)?.insurers).toEqual([7 + OFFSET]);
  });

  it("creates the endorsement under a matched insurer that is not on the scheme", async () => {
    const core = fakeCore();
    const key9 = mappingKey("insurer", 9);
    const built = setup([ENDORSEMENT_22], undefined, MANIFEST_END, [[key9, { kind: "use", target: { id: 50 + OFFSET, name: "Other Re" } }]]);
    expect(built.plan.ready).toBe(true);
    const { result } = await run(core, built, emptyImportMap(MANIFEST_END.bundleId, "dev"));
    expect(result.steps.map(({ state }) => state)).toEqual(["done"]);
    expect(core.posts[0].body).toMatchObject({ schemeId: TARGET_SCHEME_ID, insurerId: 50 + OFFSET });
    for (const id of [9, 22, 501]) expect(numbersOf(core.posts[0].body)).not.toContain(String(id));
  });
});
