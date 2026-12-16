import { describe, expect, it } from "vitest";
import { fakeFetch, header, json, type FetchHandler } from "../../test/fake-fetch";
import { createApiClient } from "./api";
import { patchRuleTestValues, type RuleTestValuePatchOp } from "./rules";
import { openSession, StaleSessionError, type Session } from "./session";
import { bindToken } from "./token-access";

// Slice 15 Task 6: PATCH /rules/{id} with a replace of the test value of a condition only. Every value is synthetic.

type Env = "dev" | "labs" | "beta" | "live";

function makeSession(environment: Env): Session {
  const state = openSession({ mode: "cookie", environment, accountId: 7, userId: 42 });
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

const OPS: RuleTestValuePatchOp[] = [
  { op: "replace", path: "/conditions/0/testValue", value: "Trading" },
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

  it("sends no call on live", async () => {
    const { api, fake } = client(() => json(200, {}), "live");
    const result = await patchRuleTestValues(api, 31001, OPS);
    expect(result).toMatchObject({ ok: false, kind: "read-only" });
    expect(fake.calls).toEqual([]);
  });

  it.each<[string, RuleTestValuePatchOp[]]>([
    ["a parameter value", [{ op: "replace", path: "/conditions/0/parameters/0/value" as string, value: "X" }]],
    ["the enabled flag", [{ op: "replace", path: "/enabled", value: "false" }]],
    ["an add", [{ op: "add" as "replace", path: "/conditions/0/testValue", value: "X" }]],
    ["an index with a leading zero", [{ op: "replace", path: "/conditions/01/testValue", value: "X" }]],
    ["a value that is not text", [{ op: "replace", path: "/conditions/0/testValue", value: 5 as unknown as string }]],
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
