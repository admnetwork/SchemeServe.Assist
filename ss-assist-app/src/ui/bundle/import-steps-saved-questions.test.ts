import { describe, expect, it } from "vitest";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { OFFSET, TARGET } from "../../../test/import-plan";
import { TARGET_SCHEME, TARGET_SCHEME_ID } from "../../../test/target-scheme";
import { createApiClient } from "../../client/api";
import { openCookieSession } from "../../client/cookie-session";
import { buildImportPlan, importProposal, NO_EDITS, type ImportEdits } from "../../domain/bundle/import-plan";
import { emptyImportMap, type ImportMap } from "../../domain/bundle/import-map";
import { buildMappings, reviewMappings } from "../../domain/bundle/mapping";
import type { BundleRecord, Manifest } from "../../domain/bundle/types";
import { runSteps } from "../../jobs/useConfirm";
import { importRuns } from "./import-steps";

// Slice 10 Task 16: a run saves the question-name choices in the import map, and a later batch into the same target
// scheme starts with them. The fake Core is that of import-steps-questions.test.ts: target scheme 1501 with insurer
// 1007 on dev. Every value is synthetic.

type Row = Record<string, unknown>;

const RULE_51: BundleRecord = {
  unit: { kind: "rule", sourceId: 51 },
  sourceIds: [
    { path: "ruleId", idKind: "rule", sourceId: 51 },
    { path: "insurerId", idKind: "insurer", sourceId: 7 },
    { path: "conditions.0.conditionTypeId", idKind: "condition-type", sourceId: 4, name: "Get Answer" },
  ],
  body: {
    insurerId: 7,
    priority: 5,
    conditions: [{ conditionTypeId: 4, parameters: [{ name: "QuestionName", value: "Roof" }, { name: "Expression", value: "[Roof] > 2" }] }],
    actions: [{ actionTypeId: 4, parameters: [{ name: "QuestionName2", value: "Roof" }, { name: "Message", value: "Roof" }] }],
  },
};

const MANIFEST_51: Manifest = {
  format: { name: "schemeserve-assist-bundle", version: 1 },
  bundleId: "b-questions-1",
  source: { environment: "labs", schemeId: 501, schemeName: "Synth Home", questionSetVersion: "saved", readAt: "2026-12-04T10:00:00Z" },
  scheme: {
    primaryCategory: { sourceId: 4, name: "Synth Category" },
    insurers: [{ sourceId: 7, name: "Synth Insurer", prefix: "SYN", policyRefPrefix: "SYNP", fullname: "Synth Insurer Limited", regulator: null, tradeDeclaration: null }],
  },
  cut: { kinds: ["rules"], riskGroups: [], insurers: [] },
  units: [{ kind: "rule", sourceId: 51, batch: "rules-1.json" }],
  batches: [{ file: "rules-1.json", kinds: [], unitCount: 1, bytes: 1, sha256: "a".repeat(64), dependsOn: [] }],
  references: [
    { kind: "insurer", sourceId: 7, name: "Synth Insurer", held: true },
    { kind: "condition-type", sourceId: 4, name: "Get Answer", held: false },
    { kind: "action-type", sourceId: 4, name: "Synth Action", held: false },
  ],
  unmoved: [],
};

const SCHEME = { ...TARGET_SCHEME, published: ["Town", "Zone", "roof"], saved: ["Town", "Zone", "roof"] };

function fakeCore() {
  const rules = new Map<number, Row>();
  const posts: Row[] = [];
  let next = 70001;
  const fake = fakeFetch(async (url, init) => {
    const { pathname, searchParams } = new URL(url);
    const method = init.method ?? "GET";
    let match: RegExpExecArray | null;
    if (method === "POST" && pathname === "/rules/") {
      const body = JSON.parse(String(init.body)) as Row;
      posts.push(body);
      const id = next++;
      rules.set(id, { ...body, ruleId: id });
      return json(200, rules.get(id));
    }
    if (method !== "GET") return json(404, {});
    if ((match = /^\/schemes\/(\d+)$/.exec(pathname))) return Number(match[1]) === TARGET_SCHEME_ID ? json(200, { schemeId: TARGET_SCHEME_ID, name: "Synth Home Dev", insurers: [7 + OFFSET] }) : json(404, {});
    if ((match = /^\/rules\/(\d+)$/.exec(pathname))) return rules.has(Number(match[1])) ? json(200, rules.get(Number(match[1]))) : json(404, {});
    if (pathname === "/rules/") return json(200, [...rules.values()].filter((item) => item.schemeId === Number(searchParams.get("Schemes"))));
    return json(404, {});
  });
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
  if (!opened.ok) throw new Error("no session");
  return { api: createApiClient(opened.session, { fetch: fake.fetch }), posts };
}

function setup(edits: Partial<ImportEdits>, map?: ImportMap) {
  const records = [RULE_51];
  const review = reviewMappings(buildMappings(MANIFEST_51, records, TARGET), new Map(), TARGET);
  const plan = buildImportPlan({
    manifest: MANIFEST_51,
    records,
    review,
    environment: "dev",
    targetInsurers: TARGET.insurers,
    settingsReadable: false,
    edits: { ...NO_EDITS, onlyLoaded: true, ...edits },
    targetScheme: SCHEME,
    ...(map ? { map } : {}),
  });
  const proposal = importProposal(plan, { manifest: MANIFEST_51, accountId: 4471, sources: [], notRead: [] });
  return { plan, proposal, review, records };
}

async function run(edits: Partial<ImportEdits>, map: ImportMap) {
  const core = fakeCore();
  const built = setup(edits, map);
  expect(built.plan.ready).toBe(true);
  const maps: ImportMap[] = [];
  const runs = importRuns({
    readOnly: false,
    writes: core.api,
    reads: core.api,
    plan: built.plan,
    manifest: MANIFEST_51,
    records: built.records,
    review: built.review,
    target: { insurers: TARGET.insurers, lookups: TARGET.lookups },
    map,
    onMap: (next) => {
      maps.push(next);
      return true;
    },
    settingsReadable: false,
  });
  if (!runs.ok) throw new Error(runs.reason);
  const { result } = await runSteps(built.proposal.change.steps, runs.runs, (step) => step.included);
  return { core, maps, states: result.steps.map(({ state }) => state) };
}

// The map that a later batch of other rules sees: the existing target and the saved choices of the earlier run. The
// rule and the done batch of the earlier run leave it, so that the same fixture rule is new again.
function laterMap(earlier: ImportMap): ImportMap {
  const { batches: _done, ...rest } = earlier;
  return { ...rest, entries: earlier.entries.filter(({ idKind }) => idKind === "scheme") };
}

describe("importRuns: the import map saves the question-name choices", () => {
  it("records each mapped name with its target name for the target scheme", async () => {
    const first = await run({ questionNames: { Roof: "roof" } }, emptyImportMap(MANIFEST_51.bundleId, "dev"));
    expect(first.states).toEqual(["done"]);
    expect(first.maps.at(-1)?.questionNames).toEqual([{ schemeId: TARGET_SCHEME_ID, name: "Roof", target: "roof" }]);
  });

  it("starts a later batch with the saved choice, and writes the saved target name", async () => {
    const first = await run({ questionNames: { Roof: "roof" } }, emptyImportMap(MANIFEST_51.bundleId, "dev"));
    const saved = first.maps.at(-1);
    if (!saved) throw new Error("no map");
    const later = await run({}, laterMap(saved));
    expect(later.states).toEqual(["done"]);
    expect((later.core.posts[0].conditions as Row[])[0].parameters).toEqual([{ name: "QuestionName", value: "roof" }, { name: "Expression", value: "[Roof] > 2" }]);
  });

  it("replaces a saved choice that the person changed, after the next run", async () => {
    const first = await run({ questionNames: { Roof: "roof" } }, emptyImportMap(MANIFEST_51.bundleId, "dev"));
    const saved = first.maps.at(-1);
    if (!saved) throw new Error("no map");
    const later = await run({ questionNames: { Roof: "Zone" } }, laterMap(saved));
    expect(later.states).toEqual(["done"]);
    expect(later.maps.at(-1)?.questionNames).toEqual([{ schemeId: TARGET_SCHEME_ID, name: "Roof", target: "Zone" }]);
  });

  it("removes a saved choice that the person set to Not mapped, also when no kept rule tests the name", async () => {
    const first = await run({ questionNames: { Roof: "roof" } }, emptyImportMap(MANIFEST_51.bundleId, "dev"));
    const saved = first.maps.at(-1);
    if (!saved) throw new Error("no map");
    const withWall: ImportMap = { ...laterMap(saved), questionNames: [...(saved.questionNames ?? []), { schemeId: TARGET_SCHEME_ID, name: "Wall", target: "Zone" }] };
    const later = await run({ questionNames: { Wall: "" } }, withWall);
    expect(later.states).toEqual(["done"]);
    expect(later.maps.at(-1)?.questionNames).toEqual([{ schemeId: TARGET_SCHEME_ID, name: "Roof", target: "roof" }]);
  });
});
