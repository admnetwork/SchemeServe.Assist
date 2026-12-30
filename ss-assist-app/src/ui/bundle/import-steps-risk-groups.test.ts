import { describe, expect, it } from "vitest";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { OFFSET, TARGET } from "../../../test/import-plan";
import { TARGET_SCHEME, TARGET_SCHEME_ID } from "../../../test/target-scheme";
import { createApiClient } from "../../client/api";
import { openCookieSession } from "../../client/cookie-session";
import { buildImportPlan, importProposal, NO_EDITS } from "../../domain/bundle/import-plan";
import { emptyImportMap, entryOf, type ImportMap } from "../../domain/bundle/import-map";
import { buildMappings, mappingKey, reviewMappings, type MappingChoice } from "../../domain/bundle/mapping";
import { mappedRiskGroups, riskGroupItems } from "../../domain/bundle/risk-group-map";
import type { TargetScheme } from "../../domain/bundle/target-scheme";
import type { BundleRecord, Manifest } from "../../domain/bundle/types";
import { runSteps } from "../../jobs/useConfirm";
import { importRuns } from "./import-steps";

// Slice 10 Task 6: a rule that names a risk group by id, into an existing scheme. The risk group maps by exact name, or
// by the person's pick, to a risk group of the target scheme. RiskGroup, Commission_<id>, and RISKGROUP_ID_<id> all get
// the mapped id. Every target id differs from its source id by OFFSET. Every value is synthetic.

type Row = Record<string, unknown>;

const GROUP = 9501;

// Rule 48 under insurer 7 names risk group 9501 three ways: a RISKGROUP_ID_ token in a test value, a Commission_ name in
// a formula, and the RiskGroup parameter of a commission action.
const RULE_48: BundleRecord = {
  unit: { kind: "rule", sourceId: 48 },
  sourceIds: [
    { path: "ruleId", idKind: "rule", sourceId: 48 },
    { path: "insurerId", idKind: "insurer", sourceId: 7 },
    { path: "conditions.0.conditionTypeId", idKind: "condition-type", sourceId: 4, name: "Get Answer" },
    { path: "conditions.0.testValue", idKind: "risk-group", sourceId: GROUP, match: `RISKGROUP_ID_${GROUP}`, at: 0 },
    { path: "conditions.0.parameters.1.value", idKind: "risk-group", sourceId: GROUP, match: `Commission_${GROUP}`, at: 0 },
    { path: "actions.0.actionTypeId", idKind: "action-type", sourceId: 9, name: "Set Risk Group Commission" },
    { path: "actions.0.parameters.0.value", idKind: "risk-group", sourceId: GROUP, match: String(GROUP), at: 0 },
  ],
  body: {
    insurerId: 7,
    priority: 5,
    conditions: [
      {
        conditionTypeId: 4,
        testValue: `RISKGROUP_ID_${GROUP}_MinCommission`,
        parameters: [{ name: "QuestionName", value: "Town" }, { name: "FormulaOne", value: `Commission_${GROUP} > 1` }],
      },
    ],
    actions: [{ actionTypeId: 9, parameters: [{ name: "RiskGroup", value: String(GROUP) }, { name: "Commission", value: "15" }] }],
  },
};

const MANIFEST: Manifest = {
  format: { name: "schemeserve-assist-bundle", version: 1 },
  bundleId: "b-risk-groups-1",
  source: { environment: "labs", schemeId: 501, schemeName: "Synth Home", questionSetVersion: "saved", readAt: "2026-12-04T10:00:00Z" },
  scheme: {
    primaryCategory: { sourceId: 4, name: "Synth Category" },
    insurers: [{ sourceId: 7, name: "Synth Insurer", prefix: "SYN", policyRefPrefix: "SYNP", fullname: "Synth Insurer Limited", regulator: null, tradeDeclaration: null }],
  },
  cut: { kinds: ["rules"], riskGroups: [], insurers: [] },
  units: [{ kind: "rule", sourceId: 48, batch: "rules-1.json" }],
  batches: [{ file: "rules-1.json", kinds: [], unitCount: 1, bytes: 1, sha256: "a".repeat(64), dependsOn: [] }],
  references: [
    { kind: "insurer", sourceId: 7, name: "Synth Insurer", held: true },
    { kind: "risk-group", sourceId: GROUP, name: "Buildings", held: false },
    { kind: "condition-type", sourceId: 4, name: "Get Answer", held: false },
    { kind: "action-type", sourceId: 9, name: "Set Risk Group Commission", held: false },
  ],
  unmoved: [],
};

function fakeCore() {
  const rules = new Map<number, Row>();
  const posts: Row[] = [];
  let next = 70001;
  const fake = fakeFetch(async (url, init) => {
    const { pathname, searchParams } = new URL(url);
    const method = init.method ?? "GET";
    if (method === "POST" && pathname === "/rules/") {
      const body = JSON.parse(String(init.body)) as Row;
      posts.push(body);
      const id = next++;
      rules.set(id, { ...body, ruleId: id });
      return json(200, rules.get(id));
    }
    if (method !== "GET") return json(404, {});
    let match: RegExpExecArray | null;
    if ((match = /^\/rules\/(\d+)$/.exec(pathname))) return rules.has(Number(match[1])) ? json(200, rules.get(Number(match[1]))) : json(404, {});
    if (pathname === "/rules/") return json(200, [...rules.values()].filter((item) => item.schemeId === Number(searchParams.get("Schemes"))));
    if (pathname === `/schemes/${TARGET_SCHEME_ID}`) return json(200, { schemeId: TARGET_SCHEME_ID, name: "Synth Home Dev", insurers: [7 + OFFSET] });
    return json(404, {});
  });
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
  if (!opened.ok) throw new Error("no session");
  return { api: createApiClient(opened.session, { fetch: fake.fetch }), posts };
}

const BUILDINGS: TargetScheme = { ...TARGET_SCHEME, riskGroups: [{ id: GROUP + OFFSET, name: "Buildings" }, { id: 77 + OFFSET, name: "Contents" }] };
const CONTENTS: TargetScheme = { ...TARGET_SCHEME, riskGroups: [{ id: 77 + OFFSET, name: "Contents" }] };

function setup(scheme: TargetScheme, choices: [string, MappingChoice][] = [], map?: ImportMap) {
  const target = { ...TARGET, riskGroups: riskGroupItems(scheme), mappedRiskGroups: mappedRiskGroups(map, MANIFEST.bundleId, "dev") };
  const review = reviewMappings(buildMappings(MANIFEST, [RULE_48], target), new Map(choices), target);
  const plan = buildImportPlan({
    manifest: MANIFEST,
    records: [RULE_48],
    review,
    environment: "dev",
    targetInsurers: TARGET.insurers,
    settingsReadable: false,
    edits: NO_EDITS,
    targetScheme: scheme,
    ...(map ? { map } : {}),
  });
  const proposal = importProposal(plan, { manifest: MANIFEST, accountId: 4471, sources: [], notRead: [] });
  return { plan, proposal, review };
}

async function run(core: ReturnType<typeof fakeCore>, built: ReturnType<typeof setup>, start?: ImportMap) {
  let saved: ImportMap = start ?? emptyImportMap(MANIFEST.bundleId, "dev");
  const runs = importRuns({
    readOnly: false,
    writes: core.api,
    reads: core.api,
    plan: built.plan,
    manifest: MANIFEST,
    records: [RULE_48],
    review: built.review,
    target: { insurers: TARGET.insurers, lookups: TARGET.lookups },
    map: saved,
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

function groupValues(body: Row) {
  const condition = (body.conditions as Row[])[0];
  const action = (body.actions as Row[])[0];
  return {
    testValue: condition.testValue,
    formula: (condition.parameters as Row[])[1].value,
    riskGroup: (action.parameters as Row[])[0].value,
  };
}

describe("importRuns: risk groups into an existing scheme", () => {
  it("writes the target id of an exact name match in RiskGroup, Commission_<id>, and RISKGROUP_ID_<id>", async () => {
    const core = fakeCore();
    const built = setup(BUILDINGS);
    expect(built.plan.ready).toBe(true);
    const { result, map } = await run(core, built);
    expect(result.steps.map(({ state }) => state)).toEqual(["done"]);
    expect(core.posts).toHaveLength(1);
    const target = GROUP + OFFSET;
    expect(groupValues(core.posts[0])).toEqual({ testValue: `RISKGROUP_ID_${target}_MinCommission`, formula: `Commission_${target} > 1`, riskGroup: String(target) });
    expect(JSON.stringify(core.posts[0])).not.toContain(String(GROUP));
    // The import map records the risk group as matched, so that a later batch and the template files use the same id.
    expect(entryOf(map, mappingKey("risk-group", GROUP))).toMatchObject({ idKind: "risk-group", sourceId: GROUP, targetId: target, how: "matched" });
  });

  it("writes the target id of the risk group that the person picked", async () => {
    const core = fakeCore();
    const blocked = setup(CONTENTS);
    expect(blocked.plan.ready).toBe(false);
    const key = mappingKey("risk-group", GROUP);
    const built = setup(CONTENTS, [[key, { kind: "use", target: { id: 77 + OFFSET, name: "Contents" } }]]);
    expect(built.plan.ready).toBe(true);
    const { result, map } = await run(core, built);
    expect(result.steps.map(({ state }) => state)).toEqual(["done"]);
    expect(groupValues(core.posts[0])).toEqual({ testValue: `RISKGROUP_ID_${77 + OFFSET}_MinCommission`, formula: `Commission_${77 + OFFSET} > 1`, riskGroup: String(77 + OFFSET) });
    expect(entryOf(map, key)).toMatchObject({ targetId: 77 + OFFSET, how: "matched" });
  });

  // Review point 1: an earlier batch picked Contents for Buildings. The target scheme now has a risk group named
  // Buildings too. A later batch keeps the id of the import map and does not stop.
  it("keeps the risk group of the import map in a later batch, when a name match now gives another id", async () => {
    const key = mappingKey("risk-group", GROUP);
    const first = await run(fakeCore(), setup(CONTENTS, [[key, { kind: "use", target: { id: 77 + OFFSET, name: "Contents" } }]]));
    expect(entryOf(first.map, key)?.targetId).toBe(77 + OFFSET);
    // The later batch: the same map with the scheme and the risk group, and no rule or done batch, on a scheme with no
    // rule. It stands for a later batch file with another rule.
    const later: ImportMap = { ...first.map, entries: first.map.entries.filter((entry) => entry.idKind !== "rule"), batches: [] };
    const core = fakeCore();
    const built = setup(BUILDINGS, [], later);
    expect(built.plan.ready).toBe(true);
    const { result } = await run(core, built, later);
    expect(result.steps.map(({ state }) => state)).toEqual(["done"]);
    expect(groupValues(core.posts[0]).riskGroup).toBe(String(77 + OFFSET));
  });
});
