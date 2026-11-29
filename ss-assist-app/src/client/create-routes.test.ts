import { describe, expect, it } from "vitest";
import { fakeFetch, header, json, type FetchHandler } from "../../test/fake-fetch";
import { createApiClient, type ApiClient } from "./api";
import { createDataLookup } from "./data-lookups";
import { createInsurer } from "./insurers";
import { createEndorsement } from "./library";
import { createRule } from "./rules";
import { createScheme } from "./schemes";
import { openSession, StaleSessionError, type Session } from "./session";
import { bindToken } from "./token-access";

// Slice 7 Task 9: the five create routes of an import. Every value here is synthetic.

const BASES = {
  dev: "https://api.dev.schemeserve.com",
  labs: "https://api.labs.schemeserve.com",
  beta: "https://api.beta.schemeserve.com",
} as const;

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

type Case = {
  name: string;
  path: string;
  idKey: string;
  body: Record<string, unknown>;
  create: (api: ApiClient, body: never) => Promise<unknown>;
};

const CASES: Case[] = [
  {
    name: "createScheme",
    path: "/schemes/",
    idKey: "schemeId",
    body: { name: "Synthetic Scheme", primaryCategoryId: 3, insurers: [1001, 1002] },
    create: createScheme,
  },
  {
    name: "createInsurer",
    path: "/insurers/",
    idKey: "insurerId",
    body: { name: "Synthetic Insurer", prefix: "SI", policyRefPrefix: "SIP", fullname: "Synthetic Insurer Ltd", regulator: null, tradeDeclaration: null },
    create: createInsurer,
  },
  {
    name: "createDataLookup",
    path: "/datalookups/",
    idKey: "dataLookupId",
    body: {
      displayName: "Synthetic Lookup",
      organiseDirectory: null,
      columns: [{ position: 0, name: "Code", dataType: "NVarChar" }],
      rows: [{ rowNumber: 1, items: ["A1"] }],
    },
    create: createDataLookup,
  },
  {
    name: "createEndorsement",
    path: "/endorsements/",
    idKey: "endorsementLibId",
    body: { schemeId: 5001, insurerId: 0, title: "Synthetic title", body: "Synthetic body", type: "Conditions", identifier: "SYN001" },
    create: createEndorsement,
  },
  {
    name: "createRule",
    path: "/rules/",
    idKey: "ruleId",
    body: {
      schemeId: 5001,
      insurerId: 1001,
      enabled: true,
      priority: 1,
      conditions: [{ conditionTypeId: 9, operator: "Equals", testValue: "x", parameters: [] }],
      actions: [{ actionTypeId: 11, parameters: [] }],
    },
    create: createRule,
  },
];

function call(item: Case, api: ApiClient, body: Record<string, unknown> = item.body): Promise<unknown> {
  return item.create(api, body as never);
}

describe.each(CASES)("$name", (item) => {
  it.each(["dev", "labs", "beta"] as const)("sends POST with the JSON body to the create route on %s", async (env) => {
    const record = { ...item.body, [item.idKey]: 7001 };
    const { api, fake } = client(() => json(200, record), env);
    const result = await call(item, api);
    expect(result).toEqual({ ok: true, status: 200, data: { id: 7001, record } });
    expect(fake.calls).toHaveLength(1);
    const [sent] = fake.calls;
    expect(sent.url).toBe(`${BASES[env]}${item.path}`);
    expect(sent.init.method).toBe("POST");
    expect(header(sent.init, "content-type")).toBe("application/json");
    expect(JSON.parse(String(sent.init.body))).toEqual(item.body);
  });

  it("sends no call on live", async () => {
    const { api, fake } = client(() => json(200, {}), "live");
    expect(await call(item, api)).toEqual({ ok: false, kind: "read-only" });
    expect(fake.calls).toHaveLength(0);
  });

  it("gives the field names and messages of a 400 with field errors", async () => {
    // The body of [ApiController] model validation: ValidationProblemDetails, by framework default.
    const problem = {
      type: "https://tools.ietf.org/html/rfc9110#section-15.5.1",
      title: "One or more validation errors occurred.",
      status: 400,
      errors: { Name: ["The Name field is required."], Prefix: ["The field Prefix must be a string with a maximum length of 50."] },
    };
    const { api } = client(() => json(400, problem));
    expect(await call(item, api)).toEqual({
      ok: false,
      kind: "invalid",
      status: 400,
      issues: [
        { name: "Name", message: "The Name field is required." },
        { name: "Prefix", message: "The field Prefix must be a string with a maximum length of 50." },
      ],
    });
  });

  it("gives the plain-text title of a BadRequestException as one issue", async () => {
    const { api } = client(() => json(400, { type: "https://http.cat/400", title: "DisplayName cannot be null.", status: 400 }));
    expect(await call(item, api)).toEqual({ ok: false, kind: "invalid", status: 400, issues: [{ message: "DisplayName cannot be null." }] });
  });

  it("gives an error status other than 400 without the body", async () => {
    const { api } = client(() => json(500, { title: "Core text" }));
    expect(await call(item, api)).toEqual({ ok: false, kind: "http", status: 500 });
  });

  it.each<[string, unknown]>([
    ["no id", {}],
    ["an id of 0", { id: 0 }],
    ["an id as text", { id: "7001" }],
    ["a list", [{ id: 7001 }]],
  ])("gives bad-json for a 200 with %s", async (_name, shape) => {
    const reply = Array.isArray(shape) ? shape : "id" in (shape as object) ? { [item.idKey]: (shape as { id: unknown }).id } : shape;
    const { api } = client(() => json(200, reply));
    expect(await call(item, api)).toEqual({ ok: false, kind: "bad-json", status: 200 });
  });
});

describe("the ids in a create body", () => {
  it.each<[string, Case, Record<string, unknown>]>([
    ["a scheme with primary category 0", CASES[0], { primaryCategoryId: 0 }],
    ["a scheme with a primary category above the largest id", CASES[0], { primaryCategoryId: 2_147_483_648 }],
    ["a scheme with insurer 0", CASES[0], { insurers: [1001, 0] }],
    ["a scheme with an insurer of 1.5", CASES[0], { insurers: [1.5] }],
    ["an endorsement with scheme 0", CASES[3], { schemeId: 0 }],
    ["an endorsement with insurer -1", CASES[3], { insurerId: -1 }],
    ["a rule with scheme 0", CASES[4], { schemeId: 0 }],
    ["a rule with insurer 1.5", CASES[4], { insurerId: 1.5 }],
  ])("sends no call for %s", async (_name, item, change) => {
    const { api, fake } = client(() => json(200, {}));
    expect(await call(item, api, { ...item.body, ...change })).toEqual({ ok: false, kind: "bad-path" });
    expect(fake.calls).toHaveLength(0);
  });

  it.each([CASES[3], CASES[4]])("sends $name with insurer 0, which means any insurer", async (item) => {
    const { api, fake } = client(() => json(200, { [item.idKey]: 7001 }));
    const result = await call(item, api, { ...item.body, insurerId: 0 });
    expect(result).toMatchObject({ ok: true, data: { id: 7001 } });
    expect(JSON.parse(String(fake.calls[0].init.body)).insurerId).toBe(0);
  });
});
