import { describe, expect, it } from "vitest";
import { fakeFetch, header, json, type FetchHandler } from "../../test/fake-fetch";
import { createApiClient } from "./api";
import { patchRuleTestValues, type RuleTestValuePatchOp } from "./rules";
import { openSession, StaleSessionError, type Session } from "./session";
import { bindToken } from "./token-access";

// Slice 15 Task 6: PATCH /rules/{id} with a replace of the test value of a condition only. Every value is synthetic.

type Env = "dev" | "labs" | "beta" | "live";

function makeSession(environment: Env): Session {
  // On live, only the own login is read-only (session.ts, openSession).
  const state = openSession({ mode: environment === "live" ? "own" : "cookie", environment, accountId: 7, userId: 42 });
  const identity = state.identity;
  const session: Session = {
    identity,
    current: () => identity,
    assertCurrent: (seen) => {
      if (seen !== identity) throw new StaleSessionError();
    },
    signOut: () => {},
  };
  bindToken(session, () => "t-1");
  return session;
}

function client(handler: FetchHandler, environment: Env = "dev") {
  const fake = fakeFetch(handler);
  const api = createApiClient(makeSession(environment), { fetch: fake.fetch });
  return { api, fake };
}

// Each replace follows a test of the value before on the same path, so Core writes nothing when the condition at the
// index is not the condition that Assist read.
const OPS: RuleTestValuePatchOp[] = [
  { op: "test", path: "/conditions/0/testValue", value: "Shop" },
  { op: "replace", path: "/conditions/0/testValue", value: "Trading" },
  { op: "test", path: "/conditions/12/testValue", value: "[Shop_Value]" },
  { op: "replace", path: "/conditions/12/testValue", value: "[Trading_Value]" },
];

describe("patchRuleTestValues", () => {
  it.each(["dev", "labs", "beta"] as const)("sends PATCH with the JSON Patch body on %s", async (env) => {
    const { api, fake } = client(() => json(200, { ruleId: 31001 }), env);
    const result = await patchRuleTestValues(api, 31001, OPS);
    expect(result.ok).toBe(true);
    expect(fake.calls).toHaveLength(1);
    const { url, init } = fake.calls[0];
    expect(init.method).toBe("PATCH");
    expect(new URL(url).pathname).toBe("/rules/31001");
    expect(header(init, "content-type")).toBe("application/json");
    expect(JSON.parse(String(init.body))).toEqual(OPS);
  });

  it("sends no call on live with the own login", async () => {
    const { api, fake } = client(() => json(200, {}), "live");
    const result = await patchRuleTestValues(api, 31001, OPS);
    expect(result).toMatchObject({ ok: false, kind: "read-only" });
    expect(fake.calls).toEqual([]);
  });

  const test = (path: string, value = "Shop"): RuleTestValuePatchOp => ({ op: "test", path, value });
  const replace = (path: string, value = "X"): RuleTestValuePatchOp => ({ op: "replace", path, value });
  it.each<[string, RuleTestValuePatchOp[]]>([
    ["a parameter value", [test("/conditions/0/parameters/0/value"), replace("/conditions/0/parameters/0/value")]],
    ["the enabled flag", [test("/enabled"), replace("/enabled", "false")]],
    ["an add", [test("/conditions/0/testValue"), { op: "add" as "replace", path: "/conditions/0/testValue", value: "X" }]],
    ["an index with a leading zero", [test("/conditions/01/testValue"), replace("/conditions/01/testValue")]],
    ["a value that is not text", [test("/conditions/0/testValue"), replace("/conditions/0/testValue", 5 as unknown as string)]],
    ["a replace with no test", [replace("/conditions/0/testValue")]],
    ["a test on another path", [test("/conditions/1/testValue"), replace("/conditions/0/testValue")]],
    ["a test with no replace", [test("/conditions/0/testValue")]],
    ["a test after its replace", [replace("/conditions/0/testValue"), test("/conditions/0/testValue")]],
    ["no operation", []],
  ])("sends nothing for %s", async (_name, ops) => {
    const { api, fake } = client(() => json(200, {}));
    const result = await patchRuleTestValues(api, 31001, ops);
    expect(result).toEqual({ ok: false, kind: "bad-path" });
    expect(fake.calls).toEqual([]);
  });

  it("sends nothing for an id that is not an id", async () => {
    const { api, fake } = client(() => json(200, {}));
    expect(await patchRuleTestValues(api, 0, OPS)).toEqual({ ok: false, kind: "bad-path" });
    expect(fake.calls).toEqual([]);
  });
});
