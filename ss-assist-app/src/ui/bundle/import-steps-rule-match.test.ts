import { describe, expect, it } from "vitest";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { COLUMNS, OFFSET, TARGET } from "../../../test/import-plan";
import { TARGET_SCHEME, TARGET_SCHEME_ID } from "../../../test/target-scheme";
import { createApiClient } from "../../client/api";
import { openCookieSession } from "../../client/cookie-session";
import { buildImportPlan, importProposal, NO_EDITS, planUnitKey, type ImportEdits } from "../../domain/bundle/import-plan";
import { addDoneBatch, addEntry, emptyImportMap, entryOf, type ImportMap } from "../../domain/bundle/import-map";
import { buildMappings, mappingKey, reviewMappings } from "../../domain/bundle/mapping";
import { existingTargetEntry, type TargetScheme } from "../../domain/bundle/target-scheme";
import type { BundleRecord, Manifest } from "../../domain/bundle/types";
import { runSteps } from "../../jobs/useConfirm";
import { importRuns, STEP_TEXT } from "./import-steps";

// Slice 10 Task 7: the rules step of an import into an existing scheme, with the rule match and the priority. A fake
// Core on dev holds the target scheme 1501 with insurer 1007 and a rule equal to rule 48 after the mapping. Every target
// id differs from its source id, so that a leaked source id fails a test. Every value is synthetic.

type Row = Record<string, unknown>;

// Rules 48 and 49 have the same content: insurer 7, priority 5, question Town, and lookup 3 (matched, target 1003).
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
const RULES = [RULE_48, RULE_49];

// Rule 48 as the target scheme has it already, after the mapping.
const EQUAL_ON_TARGET: Row = {
  ruleId: 90048,
  schemeId: TARGET_SCHEME_ID,
  insurerId: 7 + OFFSET,
  enabled: false,
  priority: 5,
  conditions: [{ conditionTypeId: 4, parameters: [{ name: "QuestionName", value: "Town" }, { name: "TestValue", value: String(3 + OFFSET) }] }],
  actions: [],
};
const SCHEME: TargetScheme = { ...TARGET_SCHEME, rules: [{ id: 90048, rule: EQUAL_ON_TARGET }] };

const MANIFEST_RULES: Manifest = {
  format: { name: "schemeserve-assist-bundle", version: 1 },
  bundleId: "b-rules-7",
  source: { environment: "labs", schemeId: 501, schemeName: "Synth Home", questionSetVersion: "saved", readAt: "2026-12-04T10:00:00Z" },
  scheme: {
    primaryCategory: { sourceId: 4, name: "Synth Category" },
    insurers: [{ sourceId: 7, name: "Synth Insurer", prefix: "SYN", policyRefPrefix: "SYNP", fullname: "Synth Insurer Limited", regulator: null, tradeDeclaration: null }],
  },
  cut: { kinds: ["rules"], riskGroups: [], insurers: [] },
  units: [
    { kind: "rule", sourceId: 48, batch: "rules-1.json" },
    { kind: "rule", sourceId: 49, batch: "rules-1.json" },
  ],
  batches: [{ file: "rules-1.json", kinds: [], unitCount: 2, bytes: 1, sha256: "a".repeat(64), dependsOn: [] }],
  references: [
    { kind: "insurer", sourceId: 7, name: "Synth Insurer", held: true },
    { kind: "lookup", sourceId: 3, name: "Synth Postcodes", held: false, lookup: { columns: COLUMNS, rowCount: 1 } },
    { kind: "condition-type", sourceId: 4, name: "Get Answer", held: false },
  ],
  unmoved: [],
};

const SOURCE_IDS = [7, 3, 48, 49, 501];
const key = (id: number) => planUnitKey({ kind: "rule", sourceId: id });

function fakeCore({ priorityOnCreate, more = [] }: { priorityOnCreate?: number; more?: Row[] } = {}) {
  const rules = new Map<number, Row>([[90048, EQUAL_ON_TARGET], ...more.map((rule): [number, Row] => [rule.ruleId as number, rule])]);
  const posts: { path: string; body: Row }[] = [];
  let next = 70001;
  const fake = fakeFetch(async (url, init) => {
    const { pathname, searchParams } = new URL(url);
    const method = init.method ?? "GET";
    let match: RegExpExecArray | null;
    if (method === "POST" && pathname === "/rules/") {
      const body = JSON.parse(String(init.body)) as Row;
      posts.push({ path: pathname, body });
      const id = next++;
      rules.set(id, { ...body, ruleId: id, ...(priorityOnCreate !== undefined ? { priority: priorityOnCreate } : {}) });
      return json(200, rules.get(id));
    }
    if (method !== "GET") return json(404, {});
    if ((match = /^\/rules\/(\d+)$/.exec(pathname))) return rules.has(Number(match[1])) ? json(200, rules.get(Number(match[1]))) : json(404, {});
    if (pathname === "/rules/") return json(200, [...rules.values()].filter((item) => item.schemeId === Number(searchParams.get("Schemes"))));
    return json(404, {});
  });
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
  if (!opened.ok) throw new Error("no session");
  return { api: createApiClient(opened.session, { fetch: fake.fetch }), posts };
}

// `newScheme`: a later batch of slice 7, into the scheme that an earlier run created. The plan has no rule match.
function setup(edits: Partial<ImportEdits> = {}, map?: ImportMap, newScheme = false, manifest: Manifest = MANIFEST_RULES, records: BundleRecord[] = RULES, scheme: TargetScheme = SCHEME) {
  const review = reviewMappings(buildMappings(manifest, records, TARGET), new Map(), TARGET);
  const plan = buildImportPlan({
    manifest,
    records,
    review,
    environment: "dev",
    targetInsurers: TARGET.insurers,
    settingsReadable: false,
    edits: { ...NO_EDITS, ...edits },
    ...(newScheme ? { schemeInsurers: [7 + OFFSET] } : { targetScheme: scheme, ruleReads: new Map(scheme.rules.map(({ id, rule }) => [id, rule])) }),
    ...(map ? { map } : {}),
  });
  const proposal = importProposal(plan, { manifest, accountId: 4471, sources: [], notRead: [] });
  return { plan, proposal, review, manifest, records };
}

async function run(core: ReturnType<typeof fakeCore>, built: ReturnType<typeof setup>, start?: ImportMap) {
  let saved: ImportMap = start ?? emptyImportMap(MANIFEST_RULES.bundleId, "dev");
  const runs = importRuns({
    readOnly: false,
    writes: core.api,
    reads: core.api,
    plan: built.plan,
    manifest: built.manifest,
    records: built.records,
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

function numbersOf(value: unknown, into: string[] = []): string[] {
  if (typeof value === "number") into.push(String(value));
  else if (typeof value === "string" && /^\d+$/.test(value)) into.push(value);
  else if (Array.isArray(value)) for (const item of value) numbersOf(item, into);
  else if (typeof value === "object" && value !== null) for (const item of Object.values(value)) numbersOf(item, into);
  return into;
}

describe("importRuns: the rule match of an import into an existing scheme", () => {
  // The known gap of Task 4: before Task 7, the rules step took the equal rule on the target as a lost create and
  // stopped with "outcome unknown".
  it("never posts a rule equal to a target rule, and adds the second rule of the same content", async () => {
    const core = fakeCore();
    const built = setup();
    expect(built.plan.ready).toBe(true);
    expect(built.plan.ruleMatch?.rows.map(({ key: unit, match, choice }) => [unit, match, choice])).toEqual([
      [key(48), "equal", "skip"],
      [key(49), "none", "add"],
    ]);
    const { result, map } = await run(core, built);
    expect(result.steps.map(({ state }) => state)).toEqual(["done"]);
    expect(core.posts).toHaveLength(1);
    // Rule 49 went. Rule 48 was skipped and is not in the map.
    expect(entryOf(map, mappingKey("rule", 49))?.how).toBe("created");
    expect(entryOf(map, mappingKey("rule", 48))).toBeUndefined();
    // The skipped rule is on the target, so the batch is done.
    expect((map.batches ?? []).map(({ file }) => file)).toEqual(["rules-1.json"]);
    const numbers = numbersOf(core.posts[0].body).filter((text) => text !== "4" && text !== "5");
    for (const id of SOURCE_IDS) expect(numbers).not.toContain(String(id));
  });

  it("adds an equal rule again when the person chooses Add, and does not take the target rule as a lost create", async () => {
    const core = fakeCore();
    const { result } = await run(core, setup({ ruleChoices: { [key(48)]: "add" } }));
    expect(result.steps.map(({ state }) => state)).toEqual(["done"]);
    expect(result.steps[0].message ?? "").not.toContain(STEP_TEXT.lostRule("rule 48", 90048));
    expect(core.posts).toHaveLength(2);
  });

  it("sends the priority that the person set, and the read-back compares it", async () => {
    const core = fakeCore();
    const { result } = await run(core, setup({ rulePriorities: { [key(49)]: 7 } }));
    expect(result.steps.map(({ state }) => state)).toEqual(["done"]);
    expect(core.posts[0].body.priority).toBe(7);
    const row = result.readBack.find(({ field }) => field === "Rule 49");
    expect(row).toMatchObject({ matches: true, intended: { priority: 7 }, readBack: { priority: 7 } });
  });

  it("fails the step when the read-back has another priority than the person set", async () => {
    const core = fakeCore({ priorityOnCreate: 5 });
    const { result } = await run(core, setup({ rulePriorities: { [key(49)]: 7 } }));
    expect(result.steps.map(({ state }) => state)).toEqual(["failed"]);
    expect(result.steps[0].message).toContain(STEP_TEXT.ruleDiffers(["Rule 49 (id 70001)"]));
  });

  // Review O3: the exemption of the lost-create check covers only the rules that Assist read before the proposal.
  it("still stops with outcome unknown on an equal rule that came on the scheme after the read", async () => {
    const core = fakeCore({ more: [{ ...EQUAL_ON_TARGET, ruleId: 90077 }] });
    const { result } = await run(core, setup());
    expect(result.steps.map(({ state }) => state)).toEqual(["outcome unknown"]);
    expect(result.steps[0].message).toContain(STEP_TEXT.lostRule("rule 49", 90077));
    expect(core.posts).toEqual([]);
  });
});

// Review R1: a later run reads back a rule of the import map with the priority that the plan gives it.
describe("importRuns: a rule of the import map with a priority that the person set", () => {
  const held = (over: Row = {}): Row => ({ ...EQUAL_ON_TARGET, ruleId: 70500, priority: 7, ...over });
  const startMap = () =>
    addEntry(addEntry(emptyImportMap(MANIFEST_RULES.bundleId, "dev"), existingTargetEntry(MANIFEST_RULES, { schemeId: TARGET_SCHEME_ID, name: "Synth Home Dev" })), {
      key: mappingKey("rule", 49),
      idKind: "rule",
      sourceId: 49,
      name: "Rule 49",
      targetId: 70500,
      how: "created",
    });

  it("compares the read-back with the priority of the edits, in the same session", async () => {
    const core = fakeCore({ more: [held()] });
    const map = startMap();
    const { result } = await run(core, setup({ rulePriorities: { [key(49)]: 7 } }, map), map);
    expect(result.steps.map(({ state }) => state)).toEqual(["done"]);
    expect(result.steps[0].message ?? "").not.toContain(STEP_TEXT.heldPriority("Rule 49", 70500, 7, 5));
    expect(core.posts).toEqual([]);
  });

  it("accepts another priority on a rule of the import map in a new session, with a note that names both values", async () => {
    const core = fakeCore({ more: [held()] });
    const map = startMap();
    const { result } = await run(core, setup({}, map), map);
    expect(result.steps.map(({ state }) => state)).toEqual(["done"]);
    expect(result.steps[0].message).toContain(STEP_TEXT.heldPriority("Rule 49", 70500, 7, 5));
    expect(core.posts).toEqual([]);
  });

  it("fails on any other difference of a rule of the import map", async () => {
    const core = fakeCore({ more: [held({ conditions: [{ conditionTypeId: 4, parameters: [{ name: "QuestionName", value: "Zone" }, { name: "TestValue", value: String(3 + OFFSET) }] }] })] });
    const map = startMap();
    const { result } = await run(core, setup({}, map), map);
    expect(result.steps.map(({ state }) => state)).toEqual(["failed"]);
    expect(result.steps[0].message).toContain(STEP_TEXT.ruleDiffers(["Rule 49 (id 70500)"]));
  });

  // Re-review: the priority-only pass applies only when the plan has a rule match and the person set no priority.
  it("fails when Core did not keep the priority that the person set in this session", async () => {
    const core = fakeCore({ more: [held()] });
    const map = startMap();
    const built = setup({ rulePriorities: { [key(49)]: 9 } }, map);
    expect(built.plan.ruleMatch?.setByYou).toEqual([key(49)]);
    const { result } = await run(core, built, map);
    expect(result.steps.map(({ state }) => state)).toEqual(["failed"]);
    expect(result.steps[0].message).toContain(STEP_TEXT.ruleDiffers(["Rule 49 (id 70500)"]));
    expect(result.steps[0].message ?? "").not.toContain("is in the import map with priority");
  });

  it("does not change the new-scheme path: another priority on a rule of the import map fails", async () => {
    const core = fakeCore({ more: [held()] });
    // A later batch of slice 7: an earlier run created the scheme and finished rules-0.json.
    const manifest: Manifest = {
      ...MANIFEST_RULES,
      units: [{ kind: "rule", sourceId: 47, batch: "rules-0.json" }, ...MANIFEST_RULES.units],
      batches: [{ file: "rules-0.json", kinds: [], unitCount: 1, bytes: 1, sha256: "c".repeat(64), dependsOn: [] }, ...MANIFEST_RULES.batches],
    };
    let map = addEntry(emptyImportMap(MANIFEST_RULES.bundleId, "dev"), { key: mappingKey("scheme", 501), idKind: "scheme", sourceId: 501, name: "Synth Home", targetId: TARGET_SCHEME_ID, how: "created" });
    map = addEntry(map, { key: mappingKey("rule", 49), idKind: "rule", sourceId: 49, name: "Rule 49", targetId: 70500, how: "created" });
    map = addDoneBatch(map, { file: "rules-0.json", sha256: "c".repeat(64) });
    // Rule 48 is left out: the fake target has a rule of its content, which a new-scheme run takes as a lost create.
    const built = setup({ leftOutUnits: [key(48)] }, map, true, manifest);
    expect(built.plan.ruleMatch).toBeUndefined();
    expect(built.plan.later?.existing).toBeUndefined();
    const { result } = await run(core, built, map);
    expect(result.steps.map(({ state }) => state)).toEqual(["failed"]);
    expect(result.steps[0].message).toContain(STEP_TEXT.ruleDiffers(["Rule 49 (id 70500)"]));
    expect(result.steps[0].message ?? "").not.toContain("is in the import map with priority");
  });
});

// Slice 10 Task 5 with Task 7: the match uses the body that the rules step sends, with each mapped question name.
describe("importRuns: the rule match after the question-name mapping", () => {
  // Rule 50 tests question Roof, which the published set of the target does not have. The person maps it to Zone.
  const RULE_50: BundleRecord = {
    ...ruleRecord(50),
    body: { ...(ruleRecord(50).body as Row), conditions: [{ conditionTypeId: 4, parameters: [{ name: "QuestionName", value: "Roof" }, { name: "TestValue", value: "3" }] }] },
  };
  const RENAMED_ON_TARGET: Row = {
    ...EQUAL_ON_TARGET,
    ruleId: 90050,
    conditions: [{ conditionTypeId: 4, parameters: [{ name: "QuestionName", value: "Zone" }, { name: "TestValue", value: String(3 + OFFSET) }] }],
  };
  const manifest: Manifest = { ...MANIFEST_RULES, units: [{ kind: "rule", sourceId: 50, batch: "rules-1.json" }], batches: [{ ...MANIFEST_RULES.batches[0], unitCount: 1 }] };
  const scheme: TargetScheme = { ...TARGET_SCHEME, rules: [{ id: 90050, rule: RENAMED_ON_TARGET }] };

  it("pairs a rule with its mapped name as equal to the target rule, and posts the renamed rule on Add", async () => {
    const skip = setup({ questionNames: { Roof: "Zone" } }, undefined, false, manifest, [RULE_50], scheme);
    expect(skip.plan.ruleMatch?.rows.map(({ key: unit, match, targetId }) => [unit, match, targetId])).toEqual([[key(50), "equal", 90050]]);
    const core = fakeCore({ more: [RENAMED_ON_TARGET] });
    const { result } = await run(core, setup({ questionNames: { Roof: "Zone" }, ruleChoices: { [key(50)]: "add" } }, undefined, false, manifest, [RULE_50], scheme));
    expect(result.steps.map(({ state }) => state)).toEqual(["done"]);
    expect(core.posts).toHaveLength(1);
    expect(((core.posts[0].body.conditions as Row[])[0].parameters as Row[])[0]).toEqual({ name: "QuestionName", value: "Zone" });
  });
});
