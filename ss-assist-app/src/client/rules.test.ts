import { describe, expect, it } from "vitest";
import { fakeFetch, json, type FetchHandler } from "../../test/fake-fetch";
import { createApiClient, type ApiClient } from "./api";
import { getInsurer, getRule, getRules, insurerName } from "./rules";
import { openSession, StaleSessionError, type Session } from "./session";
import { bindToken } from "./token-access";

const DEV = "https://api.dev.schemeserve.com";

function devSession(): Session {
  const state = openSession({ mode: "cookie", environment: "dev", accountId: 7, userId: 42 });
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

// The client, and a guard that fails the test if any method other than get is used.
function client(handler: FetchHandler) {
  const fake = fakeFetch(handler);
  const real = createApiClient(devSession(), { fetch: fake.fetch });
  const refuse = () => {
    throw new Error("only GET is allowed");
  };
  const api: ApiClient = { get: real.get, post: refuse, put: refuse, patch: refuse, delete: refuse };
  return { api, fake };
}

describe("getRules", () => {
  it("sends one GET to the collection route with the scheme and no other filter", async () => {
    const { api, fake } = client(() => json(200, [{ ruleId: 1 }]));
    const result = await getRules(api, 55);
    expect(result).toEqual({ ok: true, status: 200, data: [{ ruleId: 1 }] });
    expect(fake.calls.map((call) => call.url)).toEqual([`${DEV}/rules/?Schemes=55`]);
    expect(fake.calls[0].init.method).toBe("GET");
  });

  it("gives the raw JSON, so that parseRules checks it", async () => {
    const { api } = client(() => json(200, { not: "a list" }));
    expect(await getRules(api, 55)).toEqual({ ok: true, status: 200, data: { not: "a list" } });
  });

  it("gives a 403 as an http failure and does not try again", async () => {
    const { api, fake } = client(() => new Response("", { status: 403 }));
    expect(await getRules(api, 55)).toEqual({ ok: false, kind: "http", status: 403 });
    expect(fake.calls).toHaveLength(1);
  });

  it("refuses an id that is not a scheme id and sends nothing", async () => {
    const { api, fake } = client(() => json(200, []));
    for (const id of [0, -1, 1.5, Number.NaN, 3_000_000_000]) {
      expect(await getRules(api, id)).toEqual({ ok: false, kind: "bad-path" });
    }
    expect(fake.calls).toHaveLength(0);
  });
});

describe("getInsurer", () => {
  it("sends one GET to /insurers/{id} and gives the record", async () => {
    const { api, fake } = client(() => json(200, { insurerId: 41, name: "Synthetic Mutual", prefix: "SM" }));
    const result = await getInsurer(api, 41);
    expect(result).toEqual({ ok: true, status: 200, data: { insurerId: 41, name: "Synthetic Mutual", prefix: "SM" } });
    expect(fake.calls.map((call) => call.url)).toEqual([`${DEV}/insurers/41`]);
    expect(fake.calls[0].init.method).toBe("GET");
  });

  it("gives bad-json when the answer is not an object", async () => {
    const { api } = client(() => json(200, ["Synthetic Mutual"]));
    expect(await getInsurer(api, 41)).toEqual({ ok: false, kind: "bad-json", status: 200 });
  });

  it("refuses an id that is not an insurer id and sends nothing", async () => {
    const { api, fake } = client(() => json(200, {}));
    expect(await getInsurer(api, 0)).toEqual({ ok: false, kind: "bad-path" });
    expect(fake.calls).toHaveLength(0);
  });
});

describe("insurerName", () => {
  it("gives the name of the record, or null when it has no text name", () => {
    expect(insurerName({ name: "Synthetic Mutual" })).toBe("Synthetic Mutual");
    expect(insurerName({ name: "  " })).toBeNull();
    expect(insurerName({ name: null })).toBeNull();
    expect(insurerName({})).toBeNull();
  });
});

describe("getRule", () => {
  // GET /rules/{id} gives the rule with RuleCondition and RuleAction, which carry deletedById and deletedDate
  // (SchemeServe.BaseApi/Controllers/CrudController.cs:48-49, RulesApi/DAL/RulesData.cs:126-139).
  it("sends one GET to the rule route and gives the raw JSON", async () => {
    const body = { ruleId: 12, conditions: [{ conditionId: 1, deletedById: 9 }] };
    const { api, fake } = client(() => json(200, body));
    const result = await getRule(api, 12);
    expect(result).toEqual({ ok: true, status: 200, data: body });
    expect(fake.calls.map((call) => call.url)).toEqual([`${DEV}/rules/12`]);
  });

  it("sends no request for an id that is not a whole number from 1", async () => {
    const { api, fake } = client(() => json(200, {}));
    expect(await getRule(api, 0)).toEqual({ ok: false, kind: "bad-path" });
    expect(fake.calls).toEqual([]);
  });

  it("gives the failure of a 404", async () => {
    const { api } = client(() => json(404, {}));
    const result = await getRule(api, 12);
    expect(result).toMatchObject({ ok: false, status: 404 });
  });
});
