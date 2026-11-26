import { describe, expect, it } from "vitest";
import { fakeFetch, json, type FetchHandler } from "../../test/fake-fetch";
import { createApiClient, type ApiClient } from "./api";
import { listSchemeRiskGroups } from "./risk-groups";
import { openSession, StaleSessionError, type Session } from "./session";
import { bindToken } from "./token-access";

const DEV = "https://api.dev.schemeserve.com";
const SCHEME_ID = 55;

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

// A synthetic record in the camelCase shape of SchemeServe.RiskGroupsApi/Models/RiskGroup.cs:11-34 and :58-89.
// Assist keeps riskGroupId, schemeId, name, and defaultInsurer.
function record(riskGroupId: number, name: string, defaultInsurer: number) {
  return {
    schemeId: SCHEME_ID,
    name,
    reportName: name,
    reportName_Active: true,
    reportName_AsTotal: false,
    defaultInsurer,
    isAddOn: false,
    colour: "#000000",
    aggregate: false,
    displayOnAggregationPage: false,
    position: 0,
    enableCommissionFlex: false,
    minCommission: 0,
    maxCommission: 0,
    defaultCommission: 0,
    riskGroupId,
    accountId: 7,
    masterAccountId: 7,
    createdByIP: "0.0.0.0",
    createdById: 1,
    createdDate: "2026-01-01T00:00:00",
  };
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

describe("listSchemeRiskGroups", () => {
  it("reads the scheme's records with one GET, and keeps the id, scheme, name, and insurer of each", async () => {
    const { api, fake } = client(() => json(200, [record(301, "Main", 12), record(302, "Synthetic add-on", 0)]));
    expect(await listSchemeRiskGroups(api, SCHEME_ID)).toEqual({
      ok: true,
      status: 200,
      data: [
        { riskGroupId: 301, schemeId: SCHEME_ID, name: "Main", defaultInsurer: 12 },
        { riskGroupId: 302, schemeId: SCHEME_ID, name: "Synthetic add-on", defaultInsurer: 0 },
      ],
    });
    expect(fake.calls).toHaveLength(1);
    // RiskGroupsController.cs:43, a list, not a PagedList (:46). No paging.
    expect(fake.calls[0].url).toBe(`${DEV}/riskgroups/scheme/${SCHEME_ID}`);
    expect(fake.calls[0].init.method).toBe("GET");
  });

  it("gives an empty list for a scheme with no records", async () => {
    const { api } = client(() => json(200, []));
    expect(await listSchemeRiskGroups(api, SCHEME_ID)).toEqual({ ok: true, status: 200, data: [] });
  });

  it.each([0, -1, 1.5, 2_147_483_648])("refuses the scheme id %s and sends no call", async (schemeId) => {
    const { api, fake } = client(() => json(200, []));
    expect(await listSchemeRiskGroups(api, schemeId)).toEqual({ ok: false, kind: "bad-path" });
    expect(fake.calls).toEqual([]);
  });

  it.each<[string, unknown]>([
    ["an object in place of a list", { items: [] }],
    ["a record with no id", [{ ...record(1, "Main", 0), riskGroupId: undefined }]],
    ["a record with an id of 0", [record(0, "Main", 0)]],
    ["a record with no name", [{ ...record(1, "Main", 0), name: null }]],
    ["a record with an insurer as text", [{ ...record(1, "Main", 0), defaultInsurer: "12" }]],
    ["a record with a negative insurer", [record(1, "Main", -1)]],
    ["a record with no insurer", [{ ...record(1, "Main", 0), defaultInsurer: undefined }]],
    ["a record with a scheme id as text", [{ ...record(1, "Main", 0), schemeId: "55" }]],
    ["a record that is not an object", [null]],
  ])("refuses %s as bad-json", async (_name, body) => {
    const { api } = client(() => json(200, body));
    expect(await listSchemeRiskGroups(api, SCHEME_ID)).toEqual({ ok: false, kind: "bad-json", status: 200 });
  });

  it("gives the failure that Core sends", async () => {
    const { api } = client(() => json(404, {}));
    expect(await listSchemeRiskGroups(api, SCHEME_ID)).toEqual({ ok: false, kind: "http", status: 404 });
  });
});
