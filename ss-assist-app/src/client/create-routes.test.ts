import { describe, expect, it } from "vitest";
import { fakeFetch, header, json, type FetchHandler } from "../../test/fake-fetch";
import { createApiClient, type ApiClient } from "./api";
import { createDataLookup } from "./data-lookups";
import { createInsurer } from "./insurers";
import { attachTemplateFile, createDocumentTemplate, createEndorsement, getTemplateRecord } from "./library";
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
  {
    // Slice 7 Task 14. DocumentTemplatesApi/Controllers/DocumentTemplateController.cs:24-40.
    name: "createDocumentTemplate",
    path: "/documenttemplates/",
    idKey: "documentTemplateId",
    body: { schemeId: 5001, insurerId: 1001, name: "Synthetic Schedule", type: "PDF", enabled: true, orderBy: 1 },
    create: createDocumentTemplate,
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

  it("sends no call on live with the own login", async () => {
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
    ["a template with scheme 0", CASES[5], { schemeId: 0 }],
    ["a template with insurer -1", CASES[5], { insurerId: -1 }],
  ])("sends no call for %s", async (_name, item, change) => {
    const { api, fake } = client(() => json(200, {}));
    expect(await call(item, api, { ...item.body, ...change })).toEqual({ ok: false, kind: "bad-path" });
    expect(fake.calls).toHaveLength(0);
  });

  it.each([CASES[3], CASES[4], CASES[5]])("sends $name with insurer 0, which means any insurer", async (item) => {
    const { api, fake } = client(() => json(200, { [item.idKey]: 7001 }));
    const result = await call(item, api, { ...item.body, insurerId: 0 });
    expect(result).toMatchObject({ ok: true, data: { id: 7001 } });
    expect(JSON.parse(String(fake.calls[0].init.body)).insurerId).toBe(0);
  });
});

// Slice 7 Task 14: the attach of an uploaded file to a template, and the read-back of a template with no file read.
// POST /documenttemplates/{id}:uploaddocument (DocumentTemplatesApi/Controllers/DocumentTemplateController.cs:125-160)
// takes DocumentTemplateUpload (Models/DocumentTemplate.cs:188-194) and answers 202.
describe("attachTemplateFile", () => {
  const upload = { correlationId: "0f8fad5b-d9cb-469f-a165-70867728950e", messageId: "7c9e6679-7425-40de-944b-e07fc1f90ae7" };

  it.each(["dev", "labs", "beta"] as const)("sends the two upload ids to the attach route on %s, and takes 202", async (env) => {
    const { api, fake } = client(() => json(202, { status: "Complete" }), env);
    expect(await attachTemplateFile(api, 31001, upload)).toEqual({ ok: true, status: 202, data: undefined });
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0].url).toBe(`${BASES[env]}/documenttemplates/31001:uploaddocument`);
    expect(fake.calls[0].init.method).toBe("POST");
    expect(JSON.parse(String(fake.calls[0].init.body))).toEqual({ fileUploadCorrelationId: upload.correlationId, fileUploadMessageId: upload.messageId });
  });

  it("sends no call on live with the own login", async () => {
    const { api, fake } = client(() => json(202, {}), "live");
    expect(await attachTemplateFile(api, 31001, upload)).toEqual({ ok: false, kind: "read-only" });
    expect(fake.calls).toHaveLength(0);
  });

  it.each<[string, number, typeof upload]>([
    ["template 0", 0, upload],
    ["a template id above the largest id", 2_147_483_648, upload],
    ["an upload id that is not a Guid", 31001, { ...upload, messageId: "x" }],
  ])("sends no call for %s", async (_name, id, ids) => {
    const { api, fake } = client(() => json(202, {}));
    expect(await attachTemplateFile(api, id, ids)).toEqual({ ok: false, kind: "bad-path" });
    expect(fake.calls).toHaveLength(0);
  });

  it("gives the plain-text title of a 400", async () => {
    const { api } = client(() => json(400, { title: "Invalid file upload for Document ID", status: 400 }));
    expect(await attachTemplateFile(api, 31001, upload)).toEqual({ ok: false, kind: "invalid", status: 400, issues: [{ message: "Invalid file upload for Document ID" }] });
  });
});

describe("getTemplateRecord", () => {
  it("gives the record without the signed link, and whether the file is stored", async () => {
    const record = { documentTemplateId: 31001, name: "Synthetic Schedule", fileExtension: "pdf", history: 1, fileUrl: "https://schemeservedevuk.blob.core.windows.net/archive/x.pdf?sig=s" };
    const { api, fake } = client(() => json(200, record));
    const result = await getTemplateRecord(api, 31001);
    expect(result).toEqual({ ok: true, status: 200, data: { record: { documentTemplateId: 31001, name: "Synthetic Schedule", fileExtension: "pdf", history: 1 }, fileStored: true } });
    expect(JSON.stringify(result)).not.toContain("sig=");
    expect(fake.calls.map(({ url }) => url)).toEqual([`${BASES.dev}/documenttemplates/31001`]);
  });

  it.each<[string, unknown]>([
    ["no link", undefined],
    ["an empty link", " "],
  ])("gives fileStored false for %s", async (_name, fileUrl) => {
    const { api } = client(() => json(200, { documentTemplateId: 31001, fileExtension: "pdf", ...(fileUrl === undefined ? {} : { fileUrl }) }));
    expect(await getTemplateRecord(api, 31001)).toMatchObject({ ok: true, data: { fileStored: false } });
  });

  it("gives bad-json for a record of another id, and 404 as it is", async () => {
    expect(await getTemplateRecord(client(() => json(200, { documentTemplateId: 9 })).api, 31001)).toEqual({ ok: false, kind: "bad-json", status: 200 });
    expect(await getTemplateRecord(client(() => json(404, {})).api, 31001)).toEqual({ ok: false, kind: "http", status: 404 });
  });
});
