import { describe, expect, it } from "vitest";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { OFFSET, TARGET } from "../../../test/import-plan";
import { TARGET_SCHEME, TARGET_SCHEME_ID } from "../../../test/target-scheme";
import { createApiClient } from "../../client/api";
import { openCookieSession } from "../../client/cookie-session";
import { addDoneBatch, addEntry, emptyImportMap, entryOf, type ImportMap } from "../../domain/bundle/import-map";
import { buildImportPlan, importProposal, NO_EDITS } from "../../domain/bundle/import-plan";
import { buildMappings, mappingKey, reviewMappings, type MappingChoice } from "../../domain/bundle/mapping";
import { REFERENCE_REASON } from "../../domain/bundle/scheme";
import type { TargetScheme } from "../../domain/bundle/target-scheme";
import { withTemplatePicks, type TemplatePickMode } from "../../domain/bundle/template-pick";
import type { BundleRecord, Manifest } from "../../domain/bundle/types";
import { runSteps } from "../../jobs/useConfirm";
import { importRuns, STEP_TEXT } from "./import-steps";

// Slice 10 Task 11: the rules step remaps a template id that the bundle does not hold to the template that the person
// picked. In existing mode it is a template of the target scheme. For a new scheme it is a held template of the bundle,
// which an earlier batch created. A fake Core on dev gives each new record an id far from every source id. Every value
// is synthetic.

type Row = Record<string, unknown>;

const TOKEN = "DOCUMENTTEMPLATE_ID_777";
const KEY_777 = mappingKey("template", 777);
const KEY_31 = mappingKey("template", 31);
const KEY_32 = mappingKey("template", 32);
const SOURCE_IDS = ["7", "31", "48", "501", "777"];
const NEW_SCHEME_ID = 70001;
const TEMPLATE_31_ID = 70031;
const TEMPLATE_32_ID = 70032;

// Rules 48 and 49 under insurer 7 name template 777 in the text of an action parameter.
const ruleRecord = (id: number): BundleRecord => ({
  unit: { kind: "rule", sourceId: id },
  sourceIds: [
    { path: "ruleId", idKind: "rule", sourceId: id },
    { path: "insurerId", idKind: "insurer", sourceId: 7 },
    { path: "actions.0.parameters.0.value", idKind: "template", sourceId: 777, match: TOKEN, at: 5 },
  ],
  body: { insurerId: 7, priority: 5, conditions: [], actions: [{ actionTypeId: 30, parameters: [{ name: "Template", value: `Send ${TOKEN} now` }] }] },
});
const RULE_48 = ruleRecord(48);
const RULE_49 = ruleRecord(49);

const MANIFEST_T: Manifest = {
  format: { name: "schemeserve-assist-bundle", version: 1 },
  bundleId: "b-pick-1",
  source: { environment: "labs", schemeId: 501, schemeName: "Synth Home", questionSetVersion: "saved", readAt: "2026-12-04T10:00:00Z" },
  scheme: {
    primaryCategory: { sourceId: 4, name: "Synth Category" },
    insurers: [{ sourceId: 7, name: "Synth Insurer", prefix: "SYN", policyRefPrefix: "SYNP", fullname: "Synth Insurer Limited", regulator: null, tradeDeclaration: null }],
  },
  cut: { kinds: ["rules", "templates"], riskGroups: [], insurers: [] },
  units: [
    { kind: "template", sourceId: 31, batch: "templates-1.json" },
    { kind: "template", sourceId: 32, batch: "templates-1.json" },
    { kind: "rule", sourceId: 48, batch: "rules-1.json" },
    { kind: "rule", sourceId: 49, batch: "rules-2.json" },
  ],
  batches: [
    { file: "templates-1.json", kinds: [], unitCount: 1, bytes: 1, sha256: "a".repeat(64), dependsOn: [] },
    { file: "rules-1.json", kinds: [], unitCount: 1, bytes: 1, sha256: "b".repeat(64), dependsOn: [] },
    { file: "rules-2.json", kinds: [], unitCount: 1, bytes: 1, sha256: "c".repeat(64), dependsOn: [] },
  ],
  references: [
    { kind: "insurer", sourceId: 7, name: "Synth Insurer", held: true },
    { kind: "template", sourceId: 31, name: "Schedule", held: true },
    { kind: "template", sourceId: 32, name: "Wording", held: true },
    { kind: "template", sourceId: 777, name: "", held: false, reason: REFERENCE_REASON.noTemplateId, code: "template:no-template-id" },
  ],
  unmoved: [],
};

const SCHEME: TargetScheme = { ...TARGET_SCHEME, templates: [{ id: 777 + OFFSET, name: "Synth wording", insurerId: 7 + OFFSET }] };

function fakeCore() {
  const schemes = new Map<number, Row>([
    [TARGET_SCHEME_ID, { schemeId: TARGET_SCHEME_ID, name: "Synth Home Dev", insurers: [7 + OFFSET] }],
    [NEW_SCHEME_ID, { schemeId: NEW_SCHEME_ID, name: "Synth Home", insurers: [7 + OFFSET] }],
  ]);
  const rules = new Map<number, Row>();
  const posts: { path: string; body: Row }[] = [];
  let next = 80001;
  const fake = fakeFetch(async (url, init) => {
    const { pathname, searchParams } = new URL(url);
    const method = init.method ?? "GET";
    let match: RegExpExecArray | null;
    if (method === "POST" && pathname === "/rules/") {
      const body = JSON.parse(String(init.body)) as Row;
      posts.push({ path: pathname, body });
      const id = next++;
      rules.set(id, { ...body, ruleId: id });
      return json(200, rules.get(id));
    }
    if (method !== "GET") return json(404, {});
    if ((match = /^\/schemes\/(\d+)$/.exec(pathname))) return schemes.has(Number(match[1])) ? json(200, schemes.get(Number(match[1]))) : json(404, {});
    if ((match = /^\/rules\/(\d+)$/.exec(pathname))) return rules.has(Number(match[1])) ? json(200, rules.get(Number(match[1]))) : json(404, {});
    if (pathname === "/rules/") return json(200, [...rules.values()].filter((item) => item.schemeId === Number(searchParams.get("Schemes"))));
    return json(404, {});
  });
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
  if (!opened.ok) throw new Error("no session");
  return { api: createApiClient(opened.session, { fetch: fake.fetch }), posts };
}

function setup(mode: TemplatePickMode, choices: [string, MappingChoice][], map: ImportMap | undefined, targetScheme?: TargetScheme, records: BundleRecord[] = [RULE_48]) {
  const review = withTemplatePicks(reviewMappings(buildMappings(MANIFEST_T, records, TARGET), new Map(choices), TARGET), mode);
  const plan = buildImportPlan({
    manifest: MANIFEST_T,
    records,
    review,
    environment: "dev",
    targetInsurers: TARGET.insurers,
    settingsReadable: false,
    edits: { ...NO_EDITS, onlyLoaded: true },
    ...(map ? { map } : {}),
    ...(targetScheme ? { targetScheme } : { schemeInsurers: [7 + OFFSET] }),
  });
  const proposal = importProposal(plan, { manifest: MANIFEST_T, accountId: 4471, sources: [], notRead: [] });
  return { plan, proposal, review, records };
}

async function run(core: ReturnType<typeof fakeCore>, built: ReturnType<typeof setup>, map: ImportMap) {
  let saved = map;
  const runs = importRuns({
    readOnly: false,
    writes: core.api,
    reads: core.api,
    plan: built.plan,
    manifest: MANIFEST_T,
    records: built.records,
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

// The map of a new scheme that an earlier run created, with held templates 31 and 32 created and insurer 7 matched.
function newSchemeMap(): ImportMap {
  let map = emptyImportMap(MANIFEST_T.bundleId, "dev");
  map = addEntry(map, { key: mappingKey("scheme", 501), idKind: "scheme", sourceId: 501, name: "Synth Home", targetId: NEW_SCHEME_ID, how: "created" });
  map = addEntry(map, { key: KEY_31, idKind: "template", sourceId: 31, name: "Schedule", targetId: TEMPLATE_31_ID, how: "created" });
  map = addEntry(map, { key: KEY_32, idKind: "template", sourceId: 32, name: "Wording", targetId: TEMPLATE_32_ID, how: "created" });
  map = addEntry(map, { key: mappingKey("insurer", 7), idKind: "insurer", sourceId: 7, name: "Synth Insurer", targetId: 7 + OFFSET, how: "matched" });
  return addDoneBatch(map, { file: "templates-1.json", sha256: "a".repeat(64) });
}

// Each number in a body, as text, and each number inside a token.
function numbersOf(value: unknown, into: string[] = []): string[] {
  if (typeof value === "number") into.push(String(value));
  else if (typeof value === "string") for (const found of value.matchAll(/\d+/g)) into.push(found[0]);
  else if (Array.isArray(value)) for (const item of value) numbersOf(item, into);
  else if (typeof value === "object" && value !== null) for (const item of Object.values(value)) numbersOf(item, into);
  return into;
}

describe("importRuns: a picked template in place of one that the bundle does not hold", () => {
  it("in existing mode, writes the id of the picked template of the target scheme, and records it in the map", async () => {
    const core = fakeCore();
    const target = { id: 777 + OFFSET, name: "Synth wording" };
    const built = setup({ kind: "existing", templates: SCHEME.templates }, [[KEY_777, { kind: "use", target }]], undefined, SCHEME);
    expect(built.plan.ready).toBe(true);
    const { result, map } = await run(core, built, emptyImportMap(MANIFEST_T.bundleId, "dev"));
    expect(result.steps.map(({ state }) => state)).toEqual(["done"]);
    const body = core.posts[0].body;
    expect(body).toMatchObject({ schemeId: TARGET_SCHEME_ID, insurerId: 7 + OFFSET });
    expect((body.actions as Row[])[0].parameters).toEqual([{ name: "Template", value: `Send DOCUMENTTEMPLATE_ID_${777 + OFFSET} now` }]);
    // Action type 30 is a same-id kind.
    const numbers = numbersOf(body).filter((text) => text !== "30");
    for (const id of SOURCE_IDS) expect(numbers).not.toContain(id);
    expect(entryOf(map, KEY_777)).toMatchObject({ how: "matched", targetId: 777 + OFFSET });
  });

  it("for a new scheme, writes the target id of the picked held template that an earlier batch created", async () => {
    const core = fakeCore();
    const map = newSchemeMap();
    const built = setup({ kind: "new" }, [[KEY_777, { kind: "held", key: KEY_31 }]], map);
    expect(built.plan.ready).toBe(true);
    const { result, map: after } = await run(core, built, map);
    expect(result.steps.map(({ state }) => state)).toEqual(["done"]);
    const body = core.posts[0].body;
    expect(body).toMatchObject({ schemeId: NEW_SCHEME_ID });
    expect((body.actions as Row[])[0].parameters).toEqual([{ name: "Template", value: `Send DOCUMENTTEMPLATE_ID_${TEMPLATE_31_ID} now` }]);
    const numbers = numbersOf(body).filter((text) => text !== "30");
    for (const id of SOURCE_IDS) expect(numbers).not.toContain(id);
    // The map records the pick, so that a later batch uses the same target.
    expect(entryOf(after, KEY_777)).toMatchObject({ how: "matched", targetId: TEMPLATE_31_ID });
  });

  it("keeps one target for the id across batches: a later batch uses it with no pick, and another pick stops the run", async () => {
    const core = fakeCore();
    const first = await run(core, setup({ kind: "new" }, [[KEY_777, { kind: "held", key: KEY_31 }]], newSchemeMap()), newSchemeMap());
    expect(entryOf(first.map, KEY_777)?.targetId).toBe(TEMPLATE_31_ID);
    // Batch 2 with a pick of the other held template: Assist does not start and writes nothing.
    const other = setup({ kind: "new" }, [[KEY_777, { kind: "held", key: KEY_32 }]], first.map, undefined, [RULE_49]);
    const refused = importRuns({
      readOnly: false,
      writes: core.api,
      reads: core.api,
      plan: other.plan,
      manifest: MANIFEST_T,
      records: other.records,
      review: other.review,
      target: { insurers: TARGET.insurers, lookups: TARGET.lookups },
      map: first.map,
      onMap: () => true,
      settingsReadable: false,
    });
    expect(refused).toEqual({ ok: false, reason: STEP_TEXT.matchedChanged("template 777") });
    expect(core.posts).toHaveLength(1);
    // Batch 2 with no pick uses the target of the map.
    const second = setup({ kind: "new" }, [], first.map, undefined, [RULE_49]);
    expect(second.plan.ready).toBe(true);
    const done = await run(core, second, first.map);
    expect(done.result.steps.map(({ state }) => state)).toEqual(["done"]);
    expect((core.posts[1].body.actions as Row[])[0].parameters).toEqual([{ name: "Template", value: `Send DOCUMENTTEMPLATE_ID_${TEMPLATE_31_ID} now` }]);
  });

  it("drops the entry of the picked id when its held template is created again, also with no pick in the review", () => {
    const core = fakeCore();
    const map = addEntry(newSchemeMap(), { key: KEY_777, idKind: "template", sourceId: 777, name: "", targetId: TEMPLATE_31_ID, how: "matched" });
    const plain = setup({ kind: "new" }, [], map, undefined, [RULE_49]);
    const built = importRuns({
      readOnly: false,
      writes: core.api,
      reads: core.api,
      plan: plain.plan,
      manifest: MANIFEST_T,
      records: plain.records,
      review: plain.review,
      target: { insurers: TARGET.insurers, lookups: TARGET.lookups },
      map,
      onMap: () => true,
      settingsReadable: false,
      only: new Set([KEY_31]),
    });
    if (!built.ok) throw new Error(built.reason);
    expect(entryOf(built.map(), KEY_31)).toBeUndefined();
    expect(entryOf(built.map(), KEY_777)).toBeUndefined();
    expect(entryOf(built.map(), KEY_32)?.targetId).toBe(TEMPLATE_32_ID);
  });

  it("refuses to create the held template again while a created rule uses it through the pick", () => {
    const core = fakeCore();
    let map = addEntry(newSchemeMap(), { key: KEY_777, idKind: "template", sourceId: 777, name: "", targetId: TEMPLATE_31_ID, how: "matched" });
    map = addEntry(map, { key: mappingKey("rule", 48), idKind: "rule", sourceId: 48, name: "", targetId: 80001, how: "created" });
    const plain = setup({ kind: "new" }, [], map, undefined, [RULE_48]);
    const built = importRuns({
      readOnly: false,
      writes: core.api,
      reads: core.api,
      plan: plain.plan,
      manifest: MANIFEST_T,
      records: plain.records,
      review: plain.review,
      target: { insurers: TARGET.insurers, lookups: TARGET.lookups },
      map,
      onMap: () => true,
      settingsReadable: false,
      only: new Set([KEY_31]),
    });
    expect(built.ok).toBe(false);
  });

  it("blocks the rule with no pick, and writes nothing", () => {
    const built = setup({ kind: "existing", templates: SCHEME.templates }, [], undefined, SCHEME);
    expect(built.plan.ready).toBe(false);
    expect(built.plan.blocked.flatMap(({ open }) => open.map(({ key }) => key))).toContain(KEY_777);
  });
});
