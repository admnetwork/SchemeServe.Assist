import { describe, expect, it } from "vitest";
import { fakeAccessToken, fakeFetch, json } from "../../test/fake-fetch";
import { createApiClient } from "../client/api";
import { openCookieSession } from "../client/cookie-session";
import { buildWritePlan, type WriteStep } from "../domain/change/write-steps";
import { RULE_STEP_TEXT, ruleStep } from "./rule-step";

// The rules step of a system id change, slice 15 Task 6. A fake Core on dev holds the rules. The step reads each rule,
// patches the changed test values, and reads the rule back. Every value is synthetic.

type RawCondition = { conditionId: number; testValue: string | null; deletedById?: number };

function rawRule(ruleId: number, conditions: RawCondition[]) {
  return {
    ruleId,
    schemeId: 55,
    insurerId: 0,
    enabled: true,
    priority: 1,
    caseRecordType: null,
    caseRecordStatus: null,
    masterAccountId: 7,
    conditions: conditions.map((condition) => ({
      conditionTypeId: 1,
      conditionTypeName: "Get Answer",
      operator: "Equal_To",
      parameters: [{ parameterValueId: condition.conditionId * 10, name: "QuestionName", value: "Bravo" }],
      ...condition,
    })),
    actions: [],
  };
}

type Rules = Map<number, ReturnType<typeof rawRule>>;

// A fake Core. patchStatus answers each PATCH of a rule id with that status. ignore keeps the record as it is after a
// PATCH. Each other PATCH applies the replace operations to the record.
function core(rules: Rules, options: { patchStatus?: Record<number, number>; ignore?: number[] } = {}, hostname = "acme.dev.schemeserve.com") {
  const fake = fakeFetch(async (url, init) => {
    const match = /^\/rules\/(\d+)$/.exec(new URL(url).pathname);
    const record = match ? rules.get(Number(match[1])) : undefined;
    if (!match || !record) return json(404, {});
    const method = init.method ?? "GET";
    if (method === "GET") return json(200, structuredClone(record));
    if (method !== "PATCH") return json(405, {});
    const status = options.patchStatus?.[record.ruleId];
    if (status !== undefined) return json(status, { message: "Synthetic refusal" });
    if (!options.ignore?.includes(record.ruleId)) {
      for (const op of JSON.parse(String(init.body)) as { path: string; value: string }[]) {
        const index = Number(/^\/conditions\/(\d+)\/testValue$/.exec(op.path)?.[1]);
        record.conditions[index].testValue = op.value;
      }
    }
    return json(200, structuredClone(record));
  });
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname });
  if (!opened.ok) throw new Error("no session");
  return { api: createApiClient(opened.session, { fetch: fake.fetch }), fake };
}

function rulesStep(edits: { ruleId: number; conditionId: number; before: string; after: string }[]): WriteStep {
  const step = buildWritePlan({ schemeId: 55, renames: [{ from: "Shop", to: "Trading" }], ruleEdits: edits }).steps.find((item) => item.operation === "rules.update");
  if (!step) throw new Error("No rules step.");
  return step;
}

function calls(fake: ReturnType<typeof core>["fake"]) {
  return fake.calls.map(({ url, init }) => `${init.method ?? "GET"} ${new URL(url).pathname}`);
}

describe("ruleStep", () => {
  it("reads each rule, patches the changed test values by their place in the record, and reads each rule back", async () => {
    const rules: Rules = new Map([
      [12, rawRule(12, [{ conditionId: 119, testValue: "Old", deletedById: 3 }, { conditionId: 120, testValue: "Shop" }, { conditionId: 121, testValue: "[Shop_Value]" }])],
      [15, rawRule(15, [{ conditionId: 150, testValue: "Shop" }])],
    ]);
    const { api, fake } = core(rules);
    const step = rulesStep([
      { ruleId: 12, conditionId: 120, before: "Shop", after: "Trading" },
      { ruleId: 12, conditionId: 121, before: "[Shop_Value]", after: "[Trading_Value]" },
      { ruleId: 15, conditionId: 150, before: "Shop", after: "Trading" },
    ]);
    const outcome = await ruleStep({ api, step });
    expect(outcome).toMatchObject({ state: "done", check: "matches" });
    expect(outcome.message).toBe([RULE_STEP_TEXT.done, RULE_STEP_TEXT.written(12), RULE_STEP_TEXT.written(15)].join("\n"));
    expect(calls(fake)).toEqual(["GET /rules/12", "PATCH /rules/12", "GET /rules/12", "GET /rules/15", "PATCH /rules/15", "GET /rules/15"]);
    expect(JSON.parse(String(fake.calls[1].init.body))).toEqual([
      { op: "replace", path: "/conditions/1/testValue", value: "Trading" },
      { op: "replace", path: "/conditions/2/testValue", value: "[Trading_Value]" },
    ]);
    expect(rules.get(12)?.conditions.map((condition) => condition.testValue)).toEqual(["Old", "Trading", "[Trading_Value]"]);
    expect(rules.get(15)?.conditions[0].testValue).toBe("Trading");
  });

  it("skips a rule that has the new names already, so the step can run a second time", async () => {
    const rules: Rules = new Map([[12, rawRule(12, [{ conditionId: 120, testValue: "Trading" }])]]);
    const { api, fake } = core(rules);
    const outcome = await ruleStep({ api, step: rulesStep([{ ruleId: 12, conditionId: 120, before: "Shop", after: "Trading" }]) });
    expect(outcome).toMatchObject({ state: "done", check: "matches" });
    expect(outcome.message).toBe([RULE_STEP_TEXT.done, RULE_STEP_TEXT.skipped(12)].join("\n"));
    expect(calls(fake)).toEqual(["GET /rules/12"]);
  });

  it("stops at a refused patch, and says which rules Assist wrote and which it did not write", async () => {
    const rules: Rules = new Map([
      [12, rawRule(12, [{ conditionId: 120, testValue: "Shop" }])],
      [13, rawRule(13, [{ conditionId: 130, testValue: "Shop" }])],
      [14, rawRule(14, [{ conditionId: 140, testValue: "Shop" }])],
    ]);
    const { api, fake } = core(rules, { patchStatus: { 13: 400 } });
    const step = rulesStep([
      { ruleId: 12, conditionId: 120, before: "Shop", after: "Trading" },
      { ruleId: 13, conditionId: 130, before: "Shop", after: "Trading" },
      { ruleId: 14, conditionId: 140, before: "Shop", after: "Trading" },
    ]);
    const outcome = await ruleStep({ api, step });
    expect(outcome.state).toBe("failed");
    expect(outcome.message).toContain(RULE_STEP_TEXT.stopped);
    expect(outcome.message).toContain(RULE_STEP_TEXT.written(12));
    expect(outcome.message).toContain(RULE_STEP_TEXT.refused(13));
    expect(outcome.message).toContain(RULE_STEP_TEXT.notWritten(14));
    expect(calls(fake)).not.toContain("GET /rules/14");
    expect(rules.get(14)?.conditions[0].testValue).toBe("Shop");
  });

  it("does not write a rule whose test value changed after the proposal", async () => {
    const rules: Rules = new Map([[12, rawRule(12, [{ conditionId: 120, testValue: "Other" }])]]);
    const { api, fake } = core(rules);
    const outcome = await ruleStep({ api, step: rulesStep([{ ruleId: 12, conditionId: 120, before: "Shop", after: "Trading" }]) });
    expect(outcome.state).toBe("not run");
    expect(outcome.message).toContain(RULE_STEP_TEXT.changed(12));
    expect(calls(fake)).toEqual(["GET /rules/12"]);
  });

  it("fails when the rule does not read back with the new names", async () => {
    const rules: Rules = new Map([[12, rawRule(12, [{ conditionId: 120, testValue: "Shop" }])]]);
    const { api } = core(rules, { ignore: [12] });
    const outcome = await ruleStep({ api, step: rulesStep([{ ruleId: 12, conditionId: 120, before: "Shop", after: "Trading" }]) });
    expect(outcome).toMatchObject({
      state: "failed",
      check: "differs",
      readBack: [{ field: "Rule 12 / condition 120 / testValue", intended: "Trading", readBack: "Shop", matches: false }],
    });
    expect(outcome.message).toContain(RULE_STEP_TEXT.differs(12));
  });

  it("sends no patch on live", async () => {
    const rules: Rules = new Map([[12, rawRule(12, [{ conditionId: 120, testValue: "Shop" }])]]);
    const { api, fake } = core(rules, {}, "acme.schemeserve.com");
    const outcome = await ruleStep({ api, step: rulesStep([{ ruleId: 12, conditionId: 120, before: "Shop", after: "Trading" }]) });
    expect(outcome.state).toBe("not run");
    expect(calls(fake).filter((call) => call.startsWith("PATCH"))).toEqual([]);
    expect(rules.get(12)?.conditions[0].testValue).toBe("Shop");
  });
});
