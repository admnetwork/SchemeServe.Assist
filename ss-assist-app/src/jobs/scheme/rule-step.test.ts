import { describe, expect, it } from "vitest";
import { fakeAccessToken, fakeFetch, json, tokenResponse } from "../../../test/fake-fetch";
import { createApiClient } from "../../client/api";
import { signIn } from "../../client/auth";
import { openCookieSession } from "../../client/cookie-session";
import type { Session } from "../../client/session";
import { buildWritePlan, type WriteStep } from "../../domain/change/write-steps";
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

function cookieSession(hostname: string): Session {
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname });
  if (!opened.ok) throw new Error("no session");
  return opened.session;
}

// The session that cannot write: the own login on live (session.ts, openSession).
async function ownLiveSession(): Promise<Session> {
  const signedIn = await signIn({ environment: "live", username: "test", password: "synthetic", accountId: 7 }, { fetch: fakeFetch(() => tokenResponse()).fetch });
  if (!signedIn.ok) throw new Error("no session");
  return signedIn.session;
}

// A fake Core. patchStatus answers each PATCH of a rule id with that status. ignore keeps the record as it is after a
// PATCH. Each other PATCH applies the replace operations to the record.
// reorder gives the conditions in the other order after a PATCH, as a read with no ORDER BY can. moved swaps the order
// of the conditions between the first GET and the PATCH.
function core(rules: Rules, options: { patchStatus?: Record<number, number>; ignore?: number[]; reorder?: boolean; moved?: number } = {}, session: Session = cookieSession("acme.dev.schemeserve.com")) {
  const fake = fakeFetch(async (url, init) => {
    const match = /^\/rules\/(\d+)$/.exec(new URL(url).pathname);
    const record = match ? rules.get(Number(match[1])) : undefined;
    if (!match || !record) return json(404, {});
    const method = init.method ?? "GET";
    if (method === "GET") {
      const read = structuredClone(record);
      if (options.moved === record.ruleId) record.conditions = [...record.conditions].reverse();
      return json(200, read);
    }
    if (method !== "PATCH") return json(405, {});
    const status = options.patchStatus?.[record.ruleId];
    if (status !== undefined) return json(status, { message: "Synthetic refusal" });
    // Core applies the operations in order to a copy, and a failed test gives 400 with no write.
    const ops = JSON.parse(String(init.body)) as { op: string; path: string; value: string }[];
    const copy = structuredClone(record);
    for (const op of ops) {
      const index = Number(/^\/conditions\/(\d+)\/testValue$/.exec(op.path)?.[1]);
      if (op.op === "test" && copy.conditions[index].testValue !== op.value) return json(400, { Message: "The current value is not equal to the test value." });
      if (op.op === "replace") copy.conditions[index].testValue = op.value;
    }
    if (!options.ignore?.includes(record.ruleId)) record.conditions = copy.conditions;
    if (options.reorder) record.conditions = [...record.conditions].reverse();
    return json(200, structuredClone(record));
  });
  return { api: createApiClient(session, { fetch: fake.fetch }), fake };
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
    const outcome = await ruleStep({ api, environment: "dev", step });
    expect(outcome).toMatchObject({ state: "done", check: "matches" });
    expect(outcome.message).toBe([RULE_STEP_TEXT.done, RULE_STEP_TEXT.written(12), RULE_STEP_TEXT.written(15)].join("\n"));
    expect(calls(fake)).toEqual(["GET /rules/12", "PATCH /rules/12", "GET /rules/12", "GET /rules/15", "PATCH /rules/15", "GET /rules/15"]);
    expect(JSON.parse(String(fake.calls[1].init.body))).toEqual([
      { op: "test", path: "/conditions/1/testValue", value: "Shop" },
      { op: "replace", path: "/conditions/1/testValue", value: "Trading" },
      { op: "test", path: "/conditions/2/testValue", value: "[Shop_Value]" },
      { op: "replace", path: "/conditions/2/testValue", value: "[Trading_Value]" },
    ]);
    expect(rules.get(12)?.conditions.map((condition) => condition.testValue)).toEqual(["Old", "Trading", "[Trading_Value]"]);
    expect(rules.get(15)?.conditions[0].testValue).toBe("Trading");
  });

  it("skips a rule that has the new names already, so the step can run a second time", async () => {
    const rules: Rules = new Map([[12, rawRule(12, [{ conditionId: 120, testValue: "Trading" }])]]);
    const { api, fake } = core(rules);
    const outcome = await ruleStep({ api, environment: "dev", step: rulesStep([{ ruleId: 12, conditionId: 120, before: "Shop", after: "Trading" }]) });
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
    const outcome = await ruleStep({ api, environment: "dev", step });
    expect(outcome.state).toBe("failed");
    expect(outcome.message).toContain(RULE_STEP_TEXT.stopped);
    expect(outcome.message).toContain(RULE_STEP_TEXT.written(12));
    expect(outcome.message).toContain(RULE_STEP_TEXT.refused(13));
    expect(outcome.message).toContain(RULE_STEP_TEXT.notWritten(14));
    expect(calls(fake)).not.toContain("GET /rules/14");
    expect(rules.get(14)?.conditions[0].testValue).toBe("Shop");
  });

  it("writes nothing when the conditions move between the read and the patch, because the test fails", async () => {
    const rules: Rules = new Map([[12, rawRule(12, [{ conditionId: 120, testValue: "Shop" }, { conditionId: 121, testValue: "Yes" }])]]);
    const { api } = core(rules, { moved: 12 });
    const outcome = await ruleStep({ api, environment: "dev", step: rulesStep([{ ruleId: 12, conditionId: 120, before: "Shop", after: "Trading" }]) });
    expect(outcome.state).toBe("failed");
    expect(outcome.message).toContain(RULE_STEP_TEXT.refused(12));
    expect(rules.get(12)?.conditions.map((condition) => condition.testValue)).toEqual(["Yes", "Shop"]);
  });

  it("accepts a read-back that gives the conditions in another order", async () => {
    const rules: Rules = new Map([[12, rawRule(12, [{ conditionId: 120, testValue: "Shop" }, { conditionId: 121, testValue: "Yes" }])]]);
    const { api } = core(rules, { reorder: true });
    const outcome = await ruleStep({ api, environment: "dev", step: rulesStep([{ ruleId: 12, conditionId: 120, before: "Shop", after: "Trading" }]) });
    expect(outcome).toMatchObject({ state: "done", check: "matches" });
  });

  it("does not write a rule whose test value changed after the proposal", async () => {
    const rules: Rules = new Map([[12, rawRule(12, [{ conditionId: 120, testValue: "Other" }])]]);
    const { api, fake } = core(rules);
    const outcome = await ruleStep({ api, environment: "dev", step: rulesStep([{ ruleId: 12, conditionId: 120, before: "Shop", after: "Trading" }]) });
    expect(outcome.state).toBe("not run");
    expect(outcome.message).toContain(RULE_STEP_TEXT.changed(12));
    expect(calls(fake)).toEqual(["GET /rules/12"]);
  });

  it("fails when the rule does not read back with the new names", async () => {
    const rules: Rules = new Map([[12, rawRule(12, [{ conditionId: 120, testValue: "Shop" }])]]);
    const { api } = core(rules, { ignore: [12] });
    const outcome = await ruleStep({ api, environment: "dev", step: rulesStep([{ ruleId: 12, conditionId: 120, before: "Shop", after: "Trading" }]) });
    expect(outcome).toMatchObject({
      state: "failed",
      check: "differs",
      readBack: [{ field: "Rule 12 / condition 120 / test value", intended: "Trading", readBack: "Shop", matches: false }],
    });
    expect(outcome.message).toContain(RULE_STEP_TEXT.differs(12));
  });

  it("sends no patch on live with the own login", async () => {
    const rules: Rules = new Map([[12, rawRule(12, [{ conditionId: 120, testValue: "Shop" }])]]);
    const { api, fake } = core(rules, {}, await ownLiveSession());
    const outcome = await ruleStep({ api, environment: "live", step: rulesStep([{ ruleId: 12, conditionId: 120, before: "Shop", after: "Trading" }]) });
    expect(outcome.state).toBe("not run");
    expect(calls(fake).filter((call) => call.startsWith("PATCH"))).toEqual([]);
    expect(rules.get(12)?.conditions[0].testValue).toBe("Shop");
  });

  // Slice 13 Task 2: the error of UpdateParameters in Core (RulesData.cs). This check also stops a stored plan that the person continues.
  describe("a rule whose actions have parameters", () => {
    const LOADED = [{ actionId: 5, actionTypeId: 2, actionTypeName: "Refer", parameters: [{ parameterValueId: 8, name: "Reason", value: "Check" }] }];
    const PLAIN = [{ ...LOADED[0], parameters: [] }];
    const step = () => rulesStep([{ ruleId: 12, conditionId: 120, before: "Shop", after: "Trading" }]);
    const holding = (actions: unknown): Rules => new Map([[12, { ...rawRule(12, [{ conditionId: 120, testValue: "Shop" }]), actions } as ReturnType<typeof rawRule>]]);

    // undefined is a read with no actions field.
    it.each([
      ["with parameters", LOADED],
      ["with no actions in the read", undefined],
      ["with an empty list of actions", []],
    ])("sends no patch on live for a rule %s", async (_name, actions) => {
      const rules = holding(actions);
      const { api, fake } = core(rules, {}, cookieSession("acme.schemeserve.com"));
      const outcome = await ruleStep({ api, environment: "live", step: step() });
      expect(outcome.state).toBe("not run");
      expect(outcome.message).toContain(RULE_STEP_TEXT.unsafeOnLive(12));
      expect(outcome.records).toEqual([{ id: 12, write: "not written" }]);
      expect(calls(fake)).toEqual(["GET /rules/12"]);
    });

    // The set save and Publish are complete when this step runs, so the person must correct the rule.
    it("says that the rule still has the old system id, and that the person must correct it", async () => {
      const { api } = core(holding(LOADED), {}, cookieSession("acme.schemeserve.com"));
      const outcome = await ruleStep({ api, environment: "live", step: step() });
      expect(outcome.message).toContain("Rule 12 still has the old system id. You must correct Rule 12 in SchemeServe.");
    });

    it("patches a rule on live when no action has a parameter", async () => {
      const { api, fake } = core(holding(PLAIN), {}, cookieSession("acme.schemeserve.com"));
      expect(await ruleStep({ api, environment: "live", step: step() })).toMatchObject({ state: "done" });
      expect(calls(fake)).toEqual(["GET /rules/12", "PATCH /rules/12", "GET /rules/12"]);
    });

    it("still patches the rule on dev", async () => {
      const { api, fake } = core(holding(LOADED));
      expect(await ruleStep({ api, environment: "dev", step: step() })).toMatchObject({ state: "done" });
      expect(calls(fake)).toContain("PATCH /rules/12");
    });
  });
});
