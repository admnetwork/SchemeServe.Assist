import { describe, expect, it } from "vitest";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { OFFSET, TARGET } from "../../../test/import-plan";
import { TARGET_SCHEME, TARGET_SCHEME_ID } from "../../../test/target-scheme";
import { createApiClient } from "../../client/api";
import { openCookieSession } from "../../client/cookie-session";
import { buildImportPlan, importProposal, NO_EDITS, type ImportEdits } from "../../domain/bundle/import-plan";
import { emptyImportMap } from "../../domain/bundle/import-map";
import { buildMappings, reviewMappings } from "../../domain/bundle/mapping";
import type { BundleRecord, Manifest } from "../../domain/bundle/types";
import { runSteps } from "../../jobs/useConfirm";
import { importRuns } from "./import-steps";

// Slice 10 Task 5: the rules step of an import into an existing scheme writes the mapped question name in the
// QuestionName parameters only. A fake Core on dev holds the target scheme 1501 with insurer 1007. Every value is
// synthetic.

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

function setup(edits: Partial<ImportEdits>) {
  const records = [RULE_51];
  const review = reviewMappings(buildMappings(MANIFEST_51, records, TARGET), new Map(), TARGET);
  const plan = buildImportPlan({ manifest: MANIFEST_51, records, review, environment: "dev", targetInsurers: TARGET.insurers, settingsReadable: false, edits: { ...NO_EDITS, onlyLoaded: true, ...edits }, targetScheme: SCHEME });
  const proposal = importProposal(plan, { manifest: MANIFEST_51, accountId: 4471, sources: [], notRead: [] });
  return { plan, proposal, review, records };
}

describe("importRuns: mapped question names into an existing scheme", () => {
  it("writes the mapped name in the QuestionName parameters, and no other text changes", async () => {
    const core = fakeCore();
    const built = setup({ questionNames: { Roof: "roof" } });
    expect(built.plan.ready).toBe(true);
    const runs = importRuns({
      readOnly: false,
      writes: core.api,
      reads: core.api,
      plan: built.plan,
      manifest: MANIFEST_51,
      records: built.records,
      review: built.review,
      target: { insurers: TARGET.insurers, lookups: TARGET.lookups },
      map: emptyImportMap(MANIFEST_51.bundleId, "dev"),
      onMap: () => true,
      settingsReadable: false,
    });
    if (!runs.ok) throw new Error(runs.reason);
    const { result } = await runSteps(built.proposal.change.steps, runs.runs, (step) => step.included);
    expect(result.steps.map(({ state }) => state)).toEqual(["done"]);
    expect(core.posts).toHaveLength(1);
    const body = core.posts[0];
    expect(body).toMatchObject({ schemeId: TARGET_SCHEME_ID, insurerId: 7 + OFFSET });
    expect((body.conditions as Row[])[0].parameters).toEqual([{ name: "QuestionName", value: "roof" }, { name: "Expression", value: "[Roof] > 2" }]);
    expect((body.actions as Row[])[0].parameters).toEqual([{ name: "QuestionName2", value: "roof" }, { name: "Message", value: "Roof" }]);
  });

  it("does not run while the name is not mapped", () => {
    expect(setup({}).plan.ready).toBe(false);
  });
});
