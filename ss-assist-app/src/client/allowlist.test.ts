import { describe, expect, it } from "vitest";
import { canCheck, canSend, canWrite, CHECK_ROUTES, READ_POST_ROUTES, WRITE_ROUTES } from "./allowlist";
import { ENVIRONMENTS, type EnvironmentName } from "./environments";
import { openSession, type SessionMode } from "./session";

const dev = { environment: "dev", base: "https://api.dev.schemeserve.com", readOnly: false } as const;
// A session of the own login on live. It is read-only (session.ts, openSession).
const live = { environment: "live", base: "https://api.schemeserve.com", readOnly: true } as const;

describe("canWrite", () => {
  it("allows a known base that is not read-only", () => {
    expect(canWrite(dev)).toBe(true);
  });

  it("allows live when the session is not read-only", () => {
    expect(canWrite({ ...live, readOnly: false })).toBe(true);
  });

  it.each([
    ["the own login on live", live],
    ["a read-only session", { ...dev, readOnly: true }],
    ["an unknown base", { ...dev, base: "https://api.dev.schemeserve.com.evil.test" }],
    ["a base with a trailing slash", { ...dev, base: "https://api.dev.schemeserve.com/" }],
    ["a live base under another name", { ...dev, base: "https://api.schemeserve.com" }],
  ])("refuses %s", (_name, session) => {
    expect(canWrite(session)).toBe(false);
  });

  const NAMES = Object.keys(ENVIRONMENTS) as EnvironmentName[];
  const MISMATCHES = NAMES.flatMap((environment) => NAMES.filter((other) => other !== environment).map((other) => [other, environment] as const));

  it.each(MISMATCHES)("refuses the base of %s under the name of %s", (other, environment) => {
    expect(canWrite({ environment, base: ENVIRONMENTS[other].base, readOnly: false })).toBe(false);
  });
});

// Slice 13 Task 1: the sessions that openSession makes, in each mode on each environment. Only the own login on live
// cannot write.
describe("canSend in each mode on each environment", () => {
  const LOCK_ID = "QUJD";
  const WRITES: readonly (readonly ["POST" | "PUT" | "PATCH", string])[] = [
    ["POST", "/questionsets/scheme/12/"],
    ["POST", "/questionsets/scheme/12:publish"],
    ["POST", "/interfaceaccess/access"],
    ["POST", `/interfaceaccess/access/${LOCK_ID}:release`],
    ["POST", "/quote/900003:setstatus"],
    ["POST", "/quote/900003:setoncover"],
    ["POST", "/quote/900003:proceed"],
    ["POST", "/quote/"],
    ["POST", "/quote/adjustment"],
    ["POST", "/quote/renewal"],
    ["POST", "/fileuploads/upload"],
    ["POST", "/documents/"],
    ["POST", "/schemes/"],
    ["POST", "/insurers/"],
    ["POST", "/datalookups/"],
    ["POST", "/datalookups/fromfile"],
    ["PUT", "/datalookups/12"],
    ["POST", "/endorsements/"],
    ["POST", "/rules/"],
    ["POST", "/documenttemplates/"],
    ["POST", "/documenttemplates/12:uploaddocument"],
    ["PATCH", "/endorsements/12"],
    ["PATCH", "/rules/12"],
    ["PATCH", "/emails/templates/12"],
    ["POST", "/ratings/"],
  ];
  const CASES: readonly (readonly [SessionMode, EnvironmentName, boolean])[] = [
    ["cookie", "dev", true],
    ["cookie", "labs", true],
    ["cookie", "beta", true],
    ["cookie", "live", true],
    ["own", "dev", true],
    ["own", "labs", true],
    ["own", "beta", true],
    ["own", "live", false],
  ];

  it("has one sample for each write route", () => {
    expect(WRITES).toHaveLength(WRITE_ROUTES.length);
    for (const route of WRITE_ROUTES) {
      expect(WRITES.filter(([method, path]) => method === route.method && route.pattern.test(path)), String(route.pattern)).toHaveLength(1);
    }
  });

  it.each(CASES)("a %s session on %s can write: %s", (mode, environment, writes) => {
    const { identity } = openSession({ mode, environment, accountId: 7, userId: 42 });
    expect(canWrite(identity)).toBe(writes);
    for (const [method, path] of WRITES) expect(canSend(identity, method, path), `${method} ${path}`).toBe(writes);
  });

  it.each(CASES)("a %s session on %s can run a check and the log search", (mode, environment) => {
    const { identity } = openSession({ mode, environment, accountId: 7, userId: 42 });
    expect(canCheck(identity)).toBe(true);
    expect(canSend(identity, "POST", "/quote/0b7c2f4e-1a2d-4c3b-9e8f-5a6b7c8d9e01:validate-all")).toBe(true);
    expect(canSend(identity, "POST", "/logs/search/adm")).toBe(true);
  });

  it("a cookie session on live still cannot send a route that is not in the list", () => {
    const { identity } = openSession({ mode: "cookie", environment: "live", accountId: 7, userId: 42 });
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) expect(canSend(identity, method, "/schemes/9")).toBe(false);
  });
});

describe("canSend", () => {
  it("allows a GET on live", () => {
    expect(canSend(live, "GET", "/users/self")).toBe(true);
  });

  it.each(["POST", "PUT", "PATCH", "DELETE"])("refuses %s on live", (method) => {
    expect(canSend(live, method, "/schemes/")).toBe(false);
  });

  it.each(["/auth/token", "/auth/refresh"])("allows POST %s on live", (path) => {
    expect(canSend(live, "POST", path)).toBe(true);
  });

  it.each<[string, string]>([
    ["PUT", "/auth/token"],
    ["DELETE", "/auth/refresh"],
    ["POST", "/auth/login"],
    ["POST", "/auth/token/"],
    ["POST", "/auth/token?x=1"],
    ["POST", "/AUTH/TOKEN"],
  ])("refuses %s %s on live", (method, path) => {
    expect(canSend(live, method, path)).toBe(false);
  });

  it("refuses a GET to an unknown base", () => {
    expect(canSend({ ...dev, base: "https://example.test" }, "GET", "/users/self")).toBe(false);
  });

  it.each(["/auth/token", "/auth/refresh"])("allows POST %s on dev", (path) => {
    expect(canSend(dev, "POST", path)).toBe(true);
  });
});

describe("canSend with the write routes", () => {
  it.each(["/questionsets/scheme/1/", "/questionsets/scheme/1:publish", "/questionsets/scheme/2147483647/"])(
    "allows POST %s on dev",
    (path) => {
      expect(canSend(dev, "POST", path)).toBe(true);
    },
  );

  it.each(["/questionsets/scheme/12/", "/questionsets/scheme/12:publish"])("refuses POST %s on live", (path) => {
    expect(canSend(live, "POST", path)).toBe(false);
  });

  it.each(["/questionsets/scheme/12/", "/questionsets/scheme/12:publish"])("refuses POST %s on a read-only session", (path) => {
    expect(canSend({ ...dev, readOnly: true }, "POST", path)).toBe(false);
  });

  it.each(["/questionsets/scheme/12/", "/questionsets/scheme/12:publish"])("refuses POST %s on an unknown base", (path) => {
    expect(canSend({ ...dev, base: "https://example.test" }, "POST", path)).toBe(false);
  });

  it.each(["PUT", "PATCH", "DELETE", "post", "HEAD"])("refuses %s to a write route", (method) => {
    expect(canSend(dev, method, "/questionsets/scheme/12/")).toBe(false);
    expect(canSend(dev, method, "/questionsets/scheme/12:publish")).toBe(false);
  });

  it.each([
    "/schemes/12",
    "/users/self",
    "/questionsets/scheme/12",
    "/questionsets/scheme/12/saved",
    "/questionsets/scheme/12/published",
    "/questionsets/scheme/12/:publish",
    "/questionsets/scheme/12:publish/",
    "/questionsets/scheme/12:Publish",
    "/questionsets/scheme/12:unpublish",
    "/questionsets/scheme/12:publish?questionSetId=3",
    "/questionsets/scheme/12/?x=1",
    "/QuestionSets/scheme/12/",
    "/questionsets/scheme//",
    "/questionsets/scheme/:publish",
    "/questionsets/scheme/1.5/",
    "/questionsets/scheme/-1/",
    "/questionsets/scheme/1e3/",
    "/questionsets/scheme/01x/",
    "/questionsets/scheme/01/",
    "/questionsets/scheme/0/",
    "/questionsets/scheme/ 12/",
    "/questionsets/scheme/12 /",
    "/questionsets/scheme/2147483648/",
    "/questionsets/scheme/99999999999/",
    "/questionsets/scheme/12/13/",
    "/questionsets/scheme/12/extra:publish",
    "/api/questionsets/scheme/12/",
    "questionsets/scheme/12/",
  ])("refuses POST %s on dev", (path) => {
    expect(canSend(dev, "POST", path)).toBe(false);
  });

  it.each(["PUT", "PATCH", "DELETE"])("refuses %s to any other path on dev", (method) => {
    expect(canSend(dev, method, "/schemes/1")).toBe(false);
  });
});

// Task 15, part A: the reads for the main risk group insurer. Both are GET only.
// GET /insurers/: InsurersApi/Controllers/InsurersController.cs:36. GET /riskgroups/scheme/{id}:
// RiskGroupsApi/Controllers/RiskGroupsController.cs:43. Administrators has read on both
// (BaseApi/PermissionsJson/Administrators.json:888, :1227). The risk group writes are ServiceAuthorise
// (RiskGroupsController.cs:157-177), so Assist sends no write to either API.
describe("canSend with the insurer reads", () => {
  const reads = ["/insurers/?schemes=55&Skip=0&Size=100&SortBy=InsurerId&SortDirection=ASC", "/riskgroups/scheme/55"];

  it.each(reads)("allows GET %s on dev and on live", (path) => {
    expect(canSend(dev, "GET", path)).toBe(true);
    expect(canSend(live, "GET", path)).toBe(true);
  });

  it.each<[string, string]>([
    ["PUT", "/insurers/12"],
    ["PATCH", "/insurers/12"],
    ["DELETE", "/insurers/12"],
    ["POST", "/insurers/12:uploadlogo"],
    ["POST", "/riskgroups"],
    ["POST", "/riskgroups/"],
    ["PATCH", "/riskgroups/301"],
    ["DELETE", "/riskgroups/301"],
    ["POST", "/riskgroups/scheme/55"],
  ])("refuses %s %s on dev", (method, path) => {
    expect(canSend(dev, method, path)).toBe(false);
  });
});

// The obsolete route GET questionsets/scheme/{id}/{fileName} can save a set: for the default file, a missing file
// makes Core save a new one (QSA/Controllers/QuestionSetsController.cs:139-155, QSA/DAL/QuestionSetsData.cs:345-356).
describe("canSend with the question set file route", () => {
  it.each(["/questionsets/scheme/12/saved", "/questionsets/scheme/12/Published", "/questionsets/scheme/12/saved?x=1", "/questionsets/scheme/12/published", "/questionsets/scheme/12", "/questionsets/305"])(
    "allows GET %s",
    (path) => {
      expect(canSend(dev, "GET", path)).toBe(true);
      expect(canSend(live, "GET", path)).toBe(true);
    },
  );

  it.each([
    "/questionsets/scheme/12/qbuilding.xml",
    "/questionsets/scheme/12/qbuilding_2026-11-03 10-00_a.tester.xml",
    "/QuestionSets/Scheme/12/qbuilding.xml",
    "/questionsets/scheme/12/saved.xml",
    "/questionsets/scheme/12/qbuilding.xml?x=1",
    "/questionsets/scheme/12/a/b",
  ])("refuses GET %s on dev and on live", (path) => {
    expect(canSend(dev, "GET", path)).toBe(false);
    expect(canSend(live, "GET", path)).toBe(false);
  });
});

// Task 21: the edit lock of the question set editor. Take: POST /interfaceaccess/access
// (InterfaceAccessApi/Controllers/InterfaceAccessController.cs:12, :23-41). Release: POST
// /interfaceaccess/access/{accessId}:release (:63-76). The access id is Base64 (InterfaceAccessService.cs:157-158).
// The lock configuration is under /interfaceaccess/config (InterfaceAccessConfigurationController.cs:20).
describe("WRITE_ROUTES", () => {
  // A route with a capture group must check that capture as an id, so a new capture cannot skip the MAX_ID check.
  it("marks each route with a capture group as a route with an id, and no other route", () => {
    for (const route of WRITE_ROUTES) {
      const groups = (new RegExp(`${route.pattern.source}|`).exec("") ?? []).length - 1;
      expect(route.id).toBe(groups > 0);
    }
  });
});

describe("canSend with the edit lock routes", () => {
  const ACCESS_ID = "cXVlc3Rpb24tc2V0LWVkaXRvcl81NV80Mg==";

  it.each(["/interfaceaccess/access", `/interfaceaccess/access/${ACCESS_ID}:release`, "/interfaceaccess/access/ab+c:release", "/interfaceaccess/access/abc=:release"])(
    "allows POST %s on dev",
    (path) => {
      expect(canSend(dev, "POST", path)).toBe(true);
    },
  );

  it.each(["/interfaceaccess/access", `/interfaceaccess/access/${ACCESS_ID}:release`])("refuses POST %s on live with the own login, read-only, and an unknown base", (path) => {
    expect(canSend(live, "POST", path)).toBe(false);
    expect(canSend({ ...dev, readOnly: true }, "POST", path)).toBe(false);
    expect(canSend({ ...dev, base: "https://example.test" }, "POST", path)).toBe(false);
  });

  it.each(["PUT", "PATCH", "DELETE", "post"])("refuses %s to an edit lock route", (method) => {
    expect(canSend(dev, method, "/interfaceaccess/access")).toBe(false);
    expect(canSend(dev, method, `/interfaceaccess/access/${ACCESS_ID}:release`)).toBe(false);
  });

  it.each([
    // Assist does not use refresh. See createEditLock in src/jobs/scheme/save-step.ts.
    `/interfaceaccess/access/${ACCESS_ID}:refresh`,
    "/interfaceaccess/access/",
    "/interfaceaccess/access?x=1",
    "/interfaceaccess/access/:release",
    `/interfaceaccess/access/${ACCESS_ID}:release/`,
    `/interfaceaccess/access/${ACCESS_ID}:Release`,
    `/interfaceaccess/access/${ACCESS_ID}:release?x=1`,
    `/interfaceaccess/access/${ACCESS_ID}`,
    "/interfaceaccess/access/a/b:release",
    "/interfaceaccess/access/a=b:release",
    "/interfaceaccess/access/abc===:release",
    "/interfaceaccess/access/a b:release",
    "/InterfaceAccess/access",
    "/interfaceaccess/Access",
    "/interfaceaccess",
    "/interfaceaccess/",
    "/interfaceaccess/config",
    "/interfaceaccess/config/",
    "/interfaceaccess/config/1",
    "/interfaceaccess/config/deleted/1/undelete",
    "/api/interfaceaccess/access",
    "interfaceaccess/access",
  ])("refuses POST %s on dev", (path) => {
    expect(canSend(dev, "POST", path)).toBe(false);
  });

  it.each<[string, string]>([
    ["PATCH", "/interfaceaccess/config/1"],
    ["DELETE", "/interfaceaccess/config/1"],
    ["DELETE", "/interfaceaccess/config/deleted/1/undelete"],
  ])("refuses %s %s on dev", (method, path) => {
    expect(canSend(dev, method, path)).toBe(false);
  });
});

// Slice 13 Task 17: On Cover and Pending below Administrators (QA/Controllers/QuoteController.cs:176, :156).
describe.each(["setoncover", "proceed"])("canSend with the route :%s", (route) => {
  it("allows one POST with an id, on a session that can write", () => {
    expect(canSend(dev, "POST", `/quote/900003:${route}`)).toBe(true);
    expect(canSend(live, "POST", `/quote/900003:${route}`)).toBe(false);
    expect(canSend({ ...dev, readOnly: true }, "POST", `/quote/900003:${route}`)).toBe(false);
    expect(canSend({ ...dev, base: "https://example.test" }, "POST", `/quote/900003:${route}`)).toBe(false);
    for (const method of ["PUT", "PATCH", "DELETE", "post"]) expect(canSend(dev, method, `/quote/900003:${route}`)).toBe(false);
  });

  it.each(["/quote/0:R", "/quote/012:R", "/quote/:R", "/quote/2147483648:R", "/quote/900003:R?x=1", "/quote/900003:R/", "/quote/900003/:R", "/Quote/900003:R", "/quote/900003/900004:R"])("refuses %s", (path) => {
    expect(canSend(dev, "POST", path.replace("R", route))).toBe(false);
  });
});

// Slice 4 Task 9: the status change of a case record. POST /quote/{caseRecordId}:setstatus
// (QA/Controllers/QuoteController.cs:198-205, prefix from SchemeServe.Libs/SchemeServe.Core.Common/RoutePrefixes.cs:62).
describe("canSend with the status route", () => {
  const labs = { environment: "labs", base: "https://api.labs.schemeserve.com", readOnly: false } as const;
  const beta = { environment: "beta", base: "https://api.beta.schemeserve.com", readOnly: false } as const;

  it.each([
    ["dev", dev],
    ["labs", labs],
    ["beta", beta],
  ])("allows POST /quote/{id}:setstatus on %s", (_name, session) => {
    expect(canSend(session, "POST", "/quote/900003:setstatus")).toBe(true);
    expect(canSend(session, "POST", "/quote/1:setstatus")).toBe(true);
    expect(canSend(session, "POST", "/quote/2147483647:setstatus")).toBe(true);
  });

  it("refuses the route on live with the own login, on a read-only session, and on an unknown base", () => {
    expect(canSend(live, "POST", "/quote/900003:setstatus")).toBe(false);
    expect(canSend({ ...dev, readOnly: true }, "POST", "/quote/900003:setstatus")).toBe(false);
    expect(canSend({ ...beta, readOnly: true }, "POST", "/quote/900003:setstatus")).toBe(false);
    expect(canSend({ ...dev, base: "https://example.test" }, "POST", "/quote/900003:setstatus")).toBe(false);
  });

  it.each(["PUT", "PATCH", "DELETE", "post"])("refuses %s to the route on dev", (method) => {
    expect(canSend(dev, method, "/quote/900003:setstatus")).toBe(false);
  });

  it.each([
    "/quote/012:setstatus",
    "/quote/0:setstatus",
    "/quote/900003:setstatus?status=Quotation",
    "/quote/900003:setstatus?x=1",
    "/quote/2147483648:setstatus",
    "/quote/99999999999:setstatus",
    "/quote/:setstatus",
    "/quote/-1:setstatus",
    "/quote/1.5:setstatus",
    "/quote/1e3:setstatus",
    "/quote/900003:setstatus/",
    "/quote/900003:SetStatus",
    "/quote/900003/:setstatus",
    "/Quote/900003:setstatus",
    "/quote/900003:setautorenew",
    "/quote/900003:saveforlater",
    "/quote/900003",
    "/quote/900003/900004:setstatus",
    "/api/quote/900003:setstatus",
    "quote/900003:setstatus",
  ])("refuses POST %s on dev", (path) => {
    expect(canSend(dev, "POST", path)).toBe(false);
  });
});

// Slice 5 Task 1: the validation check. POST /quote/{requestId}:validate-all (QA/Controllers/ValidationController.cs:117-127,
// prefix from SchemeServe.Libs/SchemeServe.Core.Common/RoutePrefixes.cs:62). It is a check, not a business write, so it
// is allowed on a read-only session on live.
describe("canSend with the check route", () => {
  const labs = { environment: "labs", base: "https://api.labs.schemeserve.com", readOnly: false } as const;
  const beta = { environment: "beta", base: "https://api.beta.schemeserve.com", readOnly: false } as const;
  const REQUEST_ID = "0b7c2f4e-1a2d-4c3b-9e8f-5a6b7c8d9e01";
  const CHECK = `/quote/${REQUEST_ID}:validate-all`;

  it("holds one route only", () => {
    expect(CHECK_ROUTES).toHaveLength(1);
  });

  it.each([
    ["dev", dev],
    ["labs", labs],
    ["beta", beta],
    ["live", live],
  ])("allows POST /quote/{requestId}:validate-all on %s", (_name, session) => {
    expect(canCheck(session)).toBe(true);
    expect(canSend(session, "POST", CHECK)).toBe(true);
    expect(canSend(session, "POST", "/quote/0B7C2F4E-1A2D-4C3B-9E8F-5A6B7C8D9E01:validate-all")).toBe(true);
  });

  // Nic's decision, 2026-11-27: canCheck ignores readOnly, because a check is not a business write.
  it("allows the check on a read-only session", () => {
    expect(canCheck({ ...dev, readOnly: true })).toBe(true);
    expect(canSend({ ...dev, readOnly: true }, "POST", CHECK)).toBe(true);
  });

  it.each([
    ["an unknown base", { ...dev, base: "https://example.test" }],
    ["a live base under another name", { ...dev, base: "https://api.schemeserve.com" }],
    ["an environment that is not known", { ...dev, environment: "prod" as "dev" }],
  ])("refuses the check on %s", (_name, session) => {
    expect(canCheck(session)).toBe(false);
    expect(canSend(session, "POST", CHECK)).toBe(false);
  });

  it.each(["PUT", "PATCH", "DELETE", "post"])("refuses %s to the check route on live", (method) => {
    expect(canSend(live, method, CHECK)).toBe(false);
  });

  it.each([
    `/quote/${REQUEST_ID}:validate-submitted`,
    `/quote/${REQUEST_ID}:validate-all/`,
    `/quote/${REQUEST_ID}:validate-all?x=1`,
    `/quote/${REQUEST_ID}:Validate-All`,
    `/quote/${REQUEST_ID}`,
    `/quote/${REQUEST_ID}/:validate-all`,
    "/quote/:validate-all",
    "/quote/900003:validate-all",
    "/quote/0b7c2f4e1a2d4c3b9e8f5a6b7c8d9e01:validate-all",
    "/quote/{0b7c2f4e-1a2d-4c3b-9e8f-5a6b7c8d9e01}:validate-all",
    "/quote/0b7c2f4e-1a2d-4c3b-9e8f-5a6b7c8d9e0:validate-all",
    "/quote/0b7c2f4e-1a2d-4c3b-9e8f-5a6b7c8d9e011:validate-all",
    "/quote/zb7c2f4e-1a2d-4c3b-9e8f-5a6b7c8d9e01:validate-all",
    `/Quote/${REQUEST_ID}:validate-all`,
    `/api/quote/${REQUEST_ID}:validate-all`,
    `quote/${REQUEST_ID}:validate-all`,
    "/quote/schemes/1:initialise",
  ])("refuses POST %s on dev and on live", (path) => {
    expect(canSend(dev, "POST", path)).toBe(false);
    expect(canSend(live, "POST", path)).toBe(false);
  });

  it.each([
    "/quote/",
    "/quote/adjustment",
    "/quote/renewal",
    "/quote/900003:setstatus",
    "/questionsets/scheme/12/",
    "/questionsets/scheme/12:publish",
    "/interfaceaccess/access",
    "/fileuploads/upload",
    "/documents",
  ])("still refuses POST %s on live", (path) => {
    expect(canSend(live, "POST", path)).toBe(false);
  });

  it("allows the GET of :initialise on live", () => {
    expect(canSend(live, "GET", "/quote/schemes/71616:initialise?quoteStage=Quote&quoteType=FirstPremium")).toBe(true);
  });
});

// Slice 5 Task 12: the new business quote. POST /quote/ (QA/Controllers/QuoteController.cs:33-38, prefix from
// SchemeServe.Libs/SchemeServe.Core.Common/RoutePrefixes.cs:62). It is a business write, so it needs canWrite.
describe("canSend with the new quote route", () => {
  const labs = { environment: "labs", base: "https://api.labs.schemeserve.com", readOnly: false } as const;
  const beta = { environment: "beta", base: "https://api.beta.schemeserve.com", readOnly: false } as const;

  it.each([
    ["dev", dev],
    ["labs", labs],
    ["beta", beta],
  ])("allows POST /quote/ on %s", (_name, session) => {
    expect(canSend(session, "POST", "/quote/")).toBe(true);
  });

  it("refuses POST /quote/ on live with the own login and on a read-only session", () => {
    expect(canSend(live, "POST", "/quote/")).toBe(false);
    expect(canSend({ ...dev, readOnly: true }, "POST", "/quote/")).toBe(false);
    expect(canSend({ ...beta, readOnly: true }, "POST", "/quote/")).toBe(false);
    expect(canSend({ ...dev, base: "https://example.test" }, "POST", "/quote/")).toBe(false);
  });

  it.each(["PUT", "PATCH", "DELETE", "post"])("refuses %s to the route on dev", (method) => {
    expect(canSend(dev, method, "/quote/")).toBe(false);
  });

  it.each([
    "/quote",
    "/quote//",
    "/quote/?schemeId=1",
    "/Quote/",
    "/quote/0b7c2f4e-1a2d-4c3b-9e8f-5a6b7c8d9e01",
    "/quote/0b7c2f4e-1a2d-4c3b-9e8f-5a6b7c8d9e01/adjustment",
    "/quote/cancel",
    "/api/quote/",
    "quote/",
  ])("refuses POST %s on dev", (path) => {
    expect(canSend(dev, "POST", path)).toBe(false);
  });
});

// Slice 5 Task 15: the attach. POST /fileuploads/upload (FileUploadsApi/Controllers/FileUploadsController.cs:41-66, prefix
// from SchemeServe.Libs/SchemeServe.Core.Common/RoutePrefixes.cs:44) and POST /documents/ (DocumentsApi/Controllers/
// DocumentsController.cs:90-97, prefix from RoutePrefixes.cs:38). Both are business writes, so both need canWrite.
describe("canSend with the attach routes", () => {
  const labs = { environment: "labs", base: "https://api.labs.schemeserve.com", readOnly: false } as const;
  const beta = { environment: "beta", base: "https://api.beta.schemeserve.com", readOnly: false } as const;
  const ROUTES = ["/fileuploads/upload", "/documents/"];

  it.each([
    ["dev", dev],
    ["labs", labs],
    ["beta", beta],
  ])("allows both routes on %s", (_name, session) => {
    for (const path of ROUTES) expect(canSend(session, "POST", path)).toBe(true);
  });

  it.each(ROUTES)("refuses POST %s on live with the own login, on a read-only session, and on an unknown base", (path) => {
    expect(canSend(live, "POST", path)).toBe(false);
    expect(canSend({ ...dev, readOnly: true }, "POST", path)).toBe(false);
    expect(canSend({ ...labs, readOnly: true }, "POST", path)).toBe(false);
    expect(canSend({ ...dev, base: "https://example.test" }, "POST", path)).toBe(false);
  });

  it.each(["PUT", "PATCH", "DELETE", "post"])("refuses %s to both routes on dev", (method) => {
    for (const path of ROUTES) expect(canSend(dev, method, path)).toBe(false);
  });

  it.each([
    // Core answers 307 to the root of a service (BaseApi/Middleware/CourtesyRedirect.cs:29-32), so the slash is needed.
    "/documents",
    "/documents//",
    "/documents/?x=1",
    "/Documents/",
    "/documents/830001",
    "/documents/830001/file",
    "/fileuploads/upload/",
    "/fileuploads/uploadurl",
    "/fileuploads/upload?x=1",
    "/fileuploads/",
    "/FileUploads/upload",
    "/api/documents/",
    "documents/",
  ])("refuses POST %s on dev", (path) => {
    expect(canSend(dev, "POST", path)).toBe(false);
  });
});

// Slice 5 Task 16: the adjustment. POST /quote/adjustment (QA/Controllers/QuoteController.cs:61-68, prefix from
// SchemeServe.Libs/SchemeServe.Core.Common/RoutePrefixes.cs:62). It makes a new case record, so it needs canWrite.
describe("canSend with the adjustment route", () => {
  const labs = { environment: "labs", base: "https://api.labs.schemeserve.com", readOnly: false } as const;
  const beta = { environment: "beta", base: "https://api.beta.schemeserve.com", readOnly: false } as const;
  const ROUTE = "/quote/adjustment";

  it.each([
    ["dev", dev],
    ["labs", labs],
    ["beta", beta],
  ])("allows POST /quote/adjustment on %s", (_name, session) => {
    expect(canSend(session, "POST", ROUTE)).toBe(true);
  });

  it("refuses it on live with the own login, on a read-only session, and on an unknown base", () => {
    expect(canSend(live, "POST", ROUTE)).toBe(false);
    expect(canSend({ ...dev, readOnly: true }, "POST", ROUTE)).toBe(false);
    expect(canSend({ ...labs, readOnly: true }, "POST", ROUTE)).toBe(false);
    expect(canSend({ ...dev, base: "https://example.test" }, "POST", ROUTE)).toBe(false);
  });

  it.each(["PUT", "PATCH", "DELETE", "post"])("refuses %s to the route on dev", (method) => {
    expect(canSend(dev, method, ROUTE)).toBe(false);
  });

  it.each([
    "/quote/adjustment/",
    "/quote/adjustment?caseId=1",
    "/quote/Adjustment",
    "/quote/adjustments",
    "/quote/mta",
    "/quote/0b7c2f4e-1a2d-4c3b-9e8f-5a6b7c8d9e01/adjustment",
    "/api/quote/adjustment",
    "quote/adjustment",
  ])("refuses POST %s on dev", (path) => {
    expect(canSend(dev, "POST", path)).toBe(false);
  });
});

// Slice 5 Task 17: the renewal. POST /quote/renewal (QA/Controllers/QuoteController.cs:91-98, prefix from
// SchemeServe.Libs/SchemeServe.Core.Common/RoutePrefixes.cs:62). It makes a new case record, so it needs canWrite.
describe("canSend with the renewal route", () => {
  const labs = { environment: "labs", base: "https://api.labs.schemeserve.com", readOnly: false } as const;
  const beta = { environment: "beta", base: "https://api.beta.schemeserve.com", readOnly: false } as const;
  const ROUTE = "/quote/renewal";

  it.each([
    ["dev", dev],
    ["labs", labs],
    ["beta", beta],
  ])("allows POST /quote/renewal on %s", (_name, session) => {
    expect(canSend(session, "POST", ROUTE)).toBe(true);
  });

  it("refuses it on live with the own login, on a read-only session, and on an unknown base", () => {
    expect(canSend(live, "POST", ROUTE)).toBe(false);
    expect(canSend({ ...dev, readOnly: true }, "POST", ROUTE)).toBe(false);
    expect(canSend({ ...beta, readOnly: true }, "POST", ROUTE)).toBe(false);
    expect(canSend({ ...dev, base: "https://example.test" }, "POST", ROUTE)).toBe(false);
  });

  it.each(["PUT", "PATCH", "DELETE", "post"])("refuses %s to the route on dev", (method) => {
    expect(canSend(dev, method, ROUTE)).toBe(false);
  });

  it.each([
    "/quote/renewal/",
    "/quote/renewal?caseId=1",
    "/quote/Renewal",
    "/quote/renewals",
    "/quote/0b7c2f4e-1a2d-4c3b-9e8f-5a6b7c8d9e01/renewal",
    "/api/quote/renewal",
    "quote/renewal",
  ])("refuses POST %s on dev", (path) => {
    expect(canSend(dev, "POST", path)).toBe(false);
  });
});

// Slice 7 Task 9: the create routes of an import. Each is the root route of its service, so the client adds the slash
// (BaseApi/Middleware/CourtesyRedirect.cs:29-32). Each one is CrudController.Post (BaseApi/Controllers/CrudController.cs:150-183).
// A create is a business write, so it needs canWrite.
describe("canSend with the create routes", () => {
  const labs = { environment: "labs", base: "https://api.labs.schemeserve.com", readOnly: false } as const;
  const beta = { environment: "beta", base: "https://api.beta.schemeserve.com", readOnly: false } as const;
  const ROUTES = ["/schemes/", "/insurers/", "/datalookups/", "/endorsements/", "/rules/"];

  describe.each(ROUTES)("POST %s", (route) => {
    it.each([
      ["dev", dev],
      ["labs", labs],
      ["beta", beta],
    ])("is allowed on %s", (_name, session) => {
      expect(canSend(session, "POST", route)).toBe(true);
    });

    it("is refused on live with the own login, on a read-only session, and on an unknown base", () => {
      expect(canSend(live, "POST", route)).toBe(false);
      expect(canSend({ ...dev, readOnly: true }, "POST", route)).toBe(false);
      expect(canSend({ ...beta, readOnly: true }, "POST", route)).toBe(false);
      expect(canSend({ ...dev, base: "https://example.test" }, "POST", route)).toBe(false);
      expect(canSend({ ...dev, base: "https://api.schemeserve.com" }, "POST", route)).toBe(false);
    });

    it.each(["PUT", "PATCH", "DELETE", "post"])("refuses %s to the route on dev", (method) => {
      expect(canSend(dev, method, route)).toBe(false);
    });

    const name = route.slice(1, -1);
    it.each([
      `/${name}`,
      `/${name}//`,
      `/${name}/12`,
      `/${name}/12/`,
      `/${name}/?x=1`,
      ...(name === "datalookups" ? [] : [`/${name}/fromfile`]),
      `/${name.toUpperCase()}/`,
      `/${name}s/`,
      `/api/${name}/`,
      `${name}/`,
    ])("refuses POST %s on dev", (path) => {
      expect(canSend(dev, "POST", path)).toBe(false);
    });
  });

  it("refuses the logo route on dev", () => {
    expect(canSend(dev, "POST", "/insurers/12:uploadlogo")).toBe(false);
  });
});

// Slice 10 Task 10: POST /datalookups/fromfile creates a lookup from an uploaded file
// (DataLookupsApi/Controllers/DataLookupsController.cs:34-55). It makes a record on the target, so it is a business
// write and needs canWrite.
describe("canSend with the lookup file route", () => {
  const labs = { environment: "labs", base: "https://api.labs.schemeserve.com", readOnly: false } as const;
  const beta = { environment: "beta", base: "https://api.beta.schemeserve.com", readOnly: false } as const;
  const ROUTE = "/datalookups/fromfile";

  it.each([
    ["dev", dev],
    ["labs", labs],
    ["beta", beta],
  ])("is allowed on %s", (_name, session) => {
    expect(canSend(session, "POST", ROUTE)).toBe(true);
  });

  it("is refused on live with the own login, on a read-only session, and on an unknown base", () => {
    expect(canSend(live, "POST", ROUTE)).toBe(false);
    expect(canSend({ ...dev, readOnly: true }, "POST", ROUTE)).toBe(false);
    expect(canSend({ ...beta, readOnly: true }, "POST", ROUTE)).toBe(false);
    expect(canSend({ ...dev, base: "https://example.test" }, "POST", ROUTE)).toBe(false);
    expect(canSend({ ...dev, base: "https://api.schemeserve.com" }, "POST", ROUTE)).toBe(false);
  });

  it.each(["PUT", "PATCH", "DELETE", "post"])("refuses %s to the route on dev", (method) => {
    expect(canSend(dev, method, ROUTE)).toBe(false);
  });

  it.each(["/datalookups/fromfile/", "/datalookups/FromFile", "/datalookups/fromfile?x=1", "/datalookups/12/fromfile", "/datalookups/fromfiles", "/api/datalookups/fromfile", "datalookups/fromfile"])(
    "refuses POST %s on dev",
    (path) => {
      expect(canSend(dev, "POST", path)).toBe(false);
    },
  );
});

// Slice 13 Task 27: PUT /datalookups/{id} replaces each row and column of a lookup
// (DataLookupsApi/Controllers/DataLookupsController.cs:283-315). Only the notes use it.
describe("canSend with the lookup replace route", () => {
  it.each(["/datalookups/1", "/datalookups/71", "/datalookups/2147483647"])("allows PUT %s on a session that can write", (path) => {
    expect(canSend(dev, "PUT", path)).toBe(true);
    expect(canSend({ ...live, readOnly: false }, "PUT", path)).toBe(true);
  });

  it("is refused on live with the own login, on a read-only session, and on an unknown base", () => {
    expect(canSend(live, "PUT", "/datalookups/71")).toBe(false);
    expect(canSend({ ...dev, readOnly: true }, "PUT", "/datalookups/71")).toBe(false);
    expect(canSend({ ...dev, base: "https://example.test" }, "PUT", "/datalookups/71")).toBe(false);
    expect(canSend({ ...dev, base: "https://api.schemeserve.com" }, "PUT", "/datalookups/71")).toBe(false);
  });

  it.each(["POST", "PATCH", "DELETE", "put"])("refuses %s to the route on dev", (method) => {
    expect(canSend(dev, method, "/datalookups/71")).toBe(false);
  });

  it.each([
    "/datalookups",
    "/datalookups/",
    "/datalookups/0",
    "/datalookups/071",
    "/datalookups/-1",
    "/datalookups/1.5",
    "/datalookups/1e3",
    "/datalookups/2147483648",
    "/datalookups/99999999999",
    "/datalookups/71/",
    "/datalookups/71?x=1",
    "/datalookups/71/file",
    "/datalookups/71:undelete",
    "/datalookups/fromfile",
    "/DataLookups/71",
    "/api/datalookups/71",
    "datalookups/71",
    "/datalookups/71\n",
  ])("refuses PUT %j on dev", (path) => {
    expect(canSend(dev, "PUT", path)).toBe(false);
  });
});

// Slice 7 Task 14: the template routes of an import. The create is DocumentTemplateController.Post on the root route
// (DocumentTemplatesApi/Controllers/DocumentTemplateController.cs:13, :24-40, prefix from RoutePrefixes.cs:39). The
// attach is POST {id}:uploaddocument (:125-160). The upload is POST /fileuploads/upload, which the attach routes test
// above covers. Each one is a business write, so it needs canWrite.
describe("canSend with the template routes", () => {
  const labs = { environment: "labs", base: "https://api.labs.schemeserve.com", readOnly: false } as const;
  const beta = { environment: "beta", base: "https://api.beta.schemeserve.com", readOnly: false } as const;
  const ROUTES = ["/documenttemplates/", "/documenttemplates/31001:uploaddocument", "/documenttemplates/2147483647:uploaddocument", "/fileuploads/upload"];

  it.each([
    ["dev", dev],
    ["labs", labs],
    ["beta", beta],
  ])("allows each route on %s", (_name, session) => {
    for (const path of ROUTES) expect(canSend(session, "POST", path), path).toBe(true);
  });

  it.each(ROUTES)("refuses POST %s on live with the own login, on a read-only session, and on an unknown base", (path) => {
    expect(canSend(live, "POST", path)).toBe(false);
    expect(canSend({ ...dev, readOnly: true }, "POST", path)).toBe(false);
    expect(canSend({ ...dev, base: "https://example.test" }, "POST", path)).toBe(false);
    expect(canSend({ ...dev, base: "https://api.schemeserve.com" }, "POST", path)).toBe(false);
  });

  it.each(["PUT", "PATCH", "DELETE", "post"])("refuses %s to each route on dev", (method) => {
    for (const path of ROUTES) expect(canSend(dev, method, path)).toBe(false);
  });

  it.each([
    "/documenttemplates",
    "/documenttemplates//",
    "/documenttemplates/?x=1",
    "/DocumentTemplates/",
    "/documenttemplates/31001",
    "/documenttemplates/31001/",
    "/documenttemplates/0:uploaddocument",
    "/documenttemplates/031001:uploaddocument",
    "/documenttemplates/2147483648:uploaddocument",
    "/documenttemplates/31001:uploaddocument/",
    "/documenttemplates/31001:uploaddocument?x=1",
    "/documenttemplates/31001:UploadDocument",
    "/documenttemplates/:uploadimage",
    "/documenttemplates/31001:uploadimage",
    "/documenttemplates/deleted/31001/undelete",
    "/documenttemplates/x:uploaddocument",
    "/api/documenttemplates/",
    "documenttemplates/",
  ])("refuses POST %s on dev", (path) => {
    expect(canSend(dev, "POST", path)).toBe(false);
  });
});

// Slice 7 Task 21: the documents on the case. GET /documents/ lists the documents
// (DocumentsApi/Controllers/DocumentsController.cs:31-34, prefix from RoutePrefixes.cs:38), with the filters of
// DocumentsSearch (DocumentsApi/Models/DocumentsSearch.cs:18-22) and PageOptions (Core.Data/DataStructures/PageOptions.cs).
// Assist sends only the list of one case with paging. Every other GET under /documents is refused, the file first.
describe("canSend with the document list", () => {
  const LIST = "/documents/?Cases=620001&Skip=0&Size=50&SortBy=DocumentId&SortDirection=ASC";

  it.each([
    LIST,
    "/documents/?Cases=620001&Skip=50&Size=50&SortBy=DocumentId&SortDirection=ASC",
    "/documents/?Cases=1&Skip=950&Size=100&SortBy=DocumentId&SortDirection=ASC",
    "/documents/?Cases=2147483647&Skip=0&Size=1&SortBy=DocumentId&SortDirection=ASC",
  ])("allows GET %s on dev and on live", (path) => {
    expect(canSend(dev, "GET", path)).toBe(true);
    expect(canSend(live, "GET", path)).toBe(true);
  });

  it.each([
    "/documents",
    "/documents/",
    "/documents?Cases=620001&Skip=0&Size=50&SortBy=DocumentId&SortDirection=ASC",
    "/Documents/?Cases=620001&Skip=0&Size=50&SortBy=DocumentId&SortDirection=ASC",
    "/documents/830001",
    "/documents/830001/",
    "/documents/830001/file",
    "/Documents/830001/File",
    "/documents/deleted",
    "/documents/deleted?Cases=620001&Skip=0&Size=50&SortBy=DocumentId&SortDirection=ASC",
    "/documents/deleted/830001",
    "/documents/GetList?Cases=620001",
    "/documents/?Cases=620001",
    "/documents/?Skip=0&Size=50&SortBy=DocumentId&SortDirection=ASC",
    "/documents/?Cases=0&Skip=0&Size=50&SortBy=DocumentId&SortDirection=ASC",
    "/documents/?Cases=0620001&Skip=0&Size=50&SortBy=DocumentId&SortDirection=ASC",
    "/documents/?Cases=2147483648&Skip=0&Size=50&SortBy=DocumentId&SortDirection=ASC",
    "/documents/?Cases=620001&Cases=620002&Skip=0&Size=50&SortBy=DocumentId&SortDirection=ASC",
    "/documents/?Cases=620001&Clients=5&Skip=0&Size=50&SortBy=DocumentId&SortDirection=ASC",
    "/documents/?Cases=620001&Schemes=55&Skip=0&Size=50&SortBy=DocumentId&SortDirection=ASC",
    "/documents/?Cases=620001&Claims=1&Skip=0&Size=50&SortBy=DocumentId&SortDirection=ASC",
    "/documents/?Clients=5&Skip=0&Size=50&SortBy=DocumentId&SortDirection=ASC",
    "/documents/?Cases=620001&Skip=0&Size=101&SortBy=DocumentId&SortDirection=ASC",
    "/documents/?Cases=620001&Skip=0&Size=0&SortBy=DocumentId&SortDirection=ASC",
    "/documents/?Cases=620001&Skip=-1&Size=50&SortBy=DocumentId&SortDirection=ASC",
    "/documents/?Cases=620001&Skip=0&Size=50&SortBy=DocumentId&SortDirection=ASC&StartDate=2026-01-01",
    "/documents/?Cases=620001&Skip=0&Size=50&SortBy=Type&SortDirection=ASC",
    "/documents/?Cases=620001&Skip=0&Size=50&SortBy=DocumentId&SortDirection=ASC&x=1",
    "/documents/?cases=620001&Skip=0&Size=50&SortBy=DocumentId&SortDirection=ASC",
  ])("refuses GET %s on dev and on live", (path) => {
    expect(canSend(dev, "GET", path)).toBe(false);
    expect(canSend(live, "GET", path)).toBe(false);
  });

  it("still allows the other GETs that share the start of the path", () => {
    expect(canSend(dev, "GET", "/documenttemplates/?Schemes=12&Skip=0&Size=50&SortBy=DocumentTemplateId&SortDirection=ASC")).toBe(true);
    expect(canSend(dev, "GET", "/documenttemplates/31001")).toBe(true);
  });

  it.each(["POST", "PUT", "PATCH", "DELETE"])("refuses %s to the list route on dev", (method) => {
    expect(canSend(dev, method, LIST)).toBe(false);
  });
});

// Slice 10 Task 9: PATCH /endorsements/{id} updates a matched endorsement of an existing scheme. It is the base
// CrudController.Patch with UpdateAuthorise (BaseApi/Controllers/CrudController.cs:188) on EndorsementsController
// (EndorsementsApi/Controllers/EndorsementsController.cs:13-15). It is a business write, so it needs canWrite.
describe("canSend with the endorsement update", () => {
  const labs = { environment: "labs", base: "https://api.labs.schemeserve.com", readOnly: false } as const;
  const beta = { environment: "beta", base: "https://api.beta.schemeserve.com", readOnly: false } as const;
  const ROUTE = "/endorsements/21001";

  it.each([
    ["dev", dev],
    ["labs", labs],
    ["beta", beta],
  ])("allows PATCH on %s", (_name, session) => {
    expect(canSend(session, "PATCH", ROUTE)).toBe(true);
    expect(canSend(session, "PATCH", "/endorsements/2147483647")).toBe(true);
  });

  it("refuses PATCH on live with the own login, on a read-only session, and on an unknown base", () => {
    expect(canSend(live, "PATCH", ROUTE)).toBe(false);
    expect(canSend({ ...dev, readOnly: true }, "PATCH", ROUTE)).toBe(false);
    expect(canSend({ ...dev, base: "https://example.test" }, "PATCH", ROUTE)).toBe(false);
    expect(canSend({ ...dev, base: "https://api.schemeserve.com" }, "PATCH", ROUTE)).toBe(false);
  });

  it.each(["PUT", "DELETE", "patch", "POST"])("refuses %s to the route on dev", (method) => {
    expect(canSend(dev, method, ROUTE)).toBe(false);
  });

  it.each([
    "/endorsements/",
    "/endorsements",
    "/endorsements/0",
    "/endorsements/021001",
    "/endorsements/2147483648",
    "/endorsements/21001/",
    "/endorsements/21001?x=1",
    "/endorsements/deleted/21001",
    "/Endorsements/21001",
    "/endorsements/x",
  ])("refuses PATCH %s on dev", (path) => {
    expect(canSend(dev, "PATCH", path)).toBe(false);
  });

  it("still refuses PATCH to the other routes on dev", () => {
    expect(canSend(dev, "PATCH", "/schemes/12")).toBe(false);
    expect(canSend(dev, "PATCH", "/documenttemplates/12")).toBe(false);
  });
});

// Slice 15 Task 6: PATCH /rules/{id} changes the test value of a rule condition for a system id change. It is the base
// CrudController.Patch with UpdateAuthorise (BaseApi/Controllers/CrudController.cs:188-212) on RulesController
// (RulesApi/Controllers/RulesController.cs:16-18). It is a business write, so it needs canWrite.
describe("canSend with the rule update", () => {
  const labs = { environment: "labs", base: "https://api.labs.schemeserve.com", readOnly: false } as const;
  const beta = { environment: "beta", base: "https://api.beta.schemeserve.com", readOnly: false } as const;
  const ROUTE = "/rules/31001";

  it.each([
    ["dev", dev],
    ["labs", labs],
    ["beta", beta],
  ])("allows PATCH on %s", (_name, session) => {
    expect(canSend(session, "PATCH", ROUTE)).toBe(true);
    expect(canSend(session, "PATCH", "/rules/2147483647")).toBe(true);
  });

  it("refuses PATCH on live with the own login, on a read-only session, and on an unknown base", () => {
    expect(canSend(live, "PATCH", ROUTE)).toBe(false);
    expect(canSend({ ...dev, readOnly: true }, "PATCH", ROUTE)).toBe(false);
    expect(canSend({ ...dev, base: "https://example.test" }, "PATCH", ROUTE)).toBe(false);
    expect(canSend({ ...dev, base: "https://api.schemeserve.com" }, "PATCH", ROUTE)).toBe(false);
  });

  it.each(["PUT", "DELETE", "patch"])("refuses %s to the route on dev", (method) => {
    expect(canSend(dev, method, ROUTE)).toBe(false);
  });

  it.each(["/rules/", "/rules", "/rules/0", "/rules/031001", "/rules/2147483648", "/rules/31001/", "/rules/31001?x=1", "/rules/deleted/31001", "/Rules/31001", "/rules/x"])(
    "refuses PATCH %s on dev",
    (path) => {
      expect(canSend(dev, "PATCH", path)).toBe(false);
    },
  );
});

// Slice 15 Task 8: POST /ratings/ makes a new rating with the new system ids, and Core then deletes the old rating
// (RatingsApi/BLL/RatingsService.cs:31-60). It is CrudController.Post (BaseApi/Controllers/CrudController.cs:150-183) on
// the root route of the ratings service, so the route has the slash. It is a business write, so it needs canWrite.
describe("canSend with the rating create", () => {
  const labs = { environment: "labs", base: "https://api.labs.schemeserve.com", readOnly: false } as const;
  const beta = { environment: "beta", base: "https://api.beta.schemeserve.com", readOnly: false } as const;
  const ROUTE = "/ratings/";

  it.each([
    ["dev", dev],
    ["labs", labs],
    ["beta", beta],
  ])("allows POST on %s", (_name, session) => {
    expect(canSend(session, "POST", ROUTE)).toBe(true);
  });

  it("refuses POST on live with the own login, on a read-only session, and on an unknown base", () => {
    expect(canSend(live, "POST", ROUTE)).toBe(false);
    expect(canSend({ ...dev, readOnly: true }, "POST", ROUTE)).toBe(false);
    expect(canSend({ ...dev, base: "https://example.test" }, "POST", ROUTE)).toBe(false);
    expect(canSend({ ...dev, base: "https://api.schemeserve.com" }, "POST", ROUTE)).toBe(false);
  });

  it.each(["PUT", "PATCH", "DELETE", "post"])("refuses %s to the route on dev", (method) => {
    expect(canSend(dev, method, ROUTE)).toBe(false);
  });

  it.each(["/ratings", "/ratings/convert", "/ratings/31001", "/ratings/drafts", "/ratings/drafts/", "/ratings/?x=1", "/Ratings/", "/ratings//"])("refuses POST %s on dev", (path) => {
    expect(canSend(dev, "POST", path)).toBe(false);
  });
});

// Slice 14 Task 14: the Arden search. POST /logs/search/adm (SchemeServe.LogsApi/Controllers/ArdenQueryController.cs:37-50,
// prefix from SchemeServe.Libs/SchemeServe.Core.Common/RoutePrefixes.cs:52). It reads and writes nothing, so it is
// allowed on live.
describe("canSend with the read-POST route", () => {
  const SEARCH = "/logs/search/adm";
  const labs = { environment: "labs", base: "https://api.labs.schemeserve.com", readOnly: false } as const;
  const beta = { environment: "beta", base: "https://api.beta.schemeserve.com", readOnly: false } as const;

  it("holds one route only", () => {
    expect(READ_POST_ROUTES).toHaveLength(1);
  });

  it.each([
    ["dev", dev],
    ["labs", labs],
    ["beta", beta],
    ["live", live],
    ["a read-only session", { ...dev, readOnly: true }],
  ])("allows POST /logs/search/adm on %s", (_name, session) => {
    expect(canSend(session, "POST", SEARCH)).toBe(true);
  });

  it.each([
    ["an unknown base", { ...dev, base: "https://example.test" }],
    ["a live base under another name", { ...dev, base: "https://api.schemeserve.com" }],
    ["an environment that is not known", { ...dev, environment: "prod" as "dev" }],
  ])("refuses the search on %s", (_name, session) => {
    expect(canSend(session, "POST", SEARCH)).toBe(false);
  });

  it.each(["PUT", "PATCH", "DELETE", "post"])("refuses %s to the search route", (method) => {
    expect(canSend(dev, method, SEARCH)).toBe(false);
    expect(canSend(live, method, SEARCH)).toBe(false);
  });

  it.each([
    "/logs/sink",
    "/logs/sink/",
    "/logs",
    "/logs/",
    "/logs/adm",
    "/logs/search",
    "/logs/search/",
    "/logs/search/adm/",
    "/logs/search/adm?x=1",
    "/logs/search/adm\n",
    "/logs/search/adm/1",
    "/Logs/search/adm",
    "/logs/search/ADM",
    "/api/logs/search/adm",
    "logs/search/adm",
  ])("refuses POST %j on dev and on live", (path) => {
    expect(canSend(dev, "POST", path)).toBe(false);
    expect(canSend(live, "POST", path)).toBe(false);
  });
});
