import { describe, expect, it } from "vitest";
import { fakeFetch, header, json, type FetchHandler } from "../../test/fake-fetch";
import { canSend } from "./allowlist";
import { createApiClient } from "./api";
import { patchEmailTemplateTokens } from "./email-templates";
import { patchEndorsementTokens } from "./library";
import { openSession, StaleSessionError, type Session } from "./session";
import type { TextPatchOp } from "./text-patch";
import { bindToken } from "./token-access";

// Slice 15 Task 9: the token changes of the endorsements and the email templates of a system id change. Each patch is
// pairs of a test of the text before and a replace with the new text, on one text field. Every value is synthetic.

type Env = "dev" | "labs" | "beta" | "live";

const dev = { environment: "dev", base: "https://api.dev.schemeserve.com", readOnly: false } as const;
const labs = { environment: "labs", base: "https://api.labs.schemeserve.com", readOnly: false } as const;
const beta = { environment: "beta", base: "https://api.beta.schemeserve.com", readOnly: false } as const;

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

// Slice 15 Task 9: PATCH /emails/templates/{id} changes the tokens of an email template. It is EmailTemplatesController.Patch
// with UpdateAuthorise (EmailsApi/Controllers/EmailTemplatesController.cs:131-136). It is a business write, so it needs
// canWrite.
describe("canSend with the email template update", () => {
  const ROUTE = "/emails/templates/61001";

  it.each([
    ["dev", dev],
    ["labs", labs],
    ["beta", beta],
  ])("allows PATCH on %s", (_name, session) => {
    expect(canSend(session, "PATCH", ROUTE)).toBe(true);
    expect(canSend(session, "PATCH", "/emails/templates/2147483647")).toBe(true);
  });

  it("refuses PATCH on live with the own login, and allows it with the cookie session", () => {
    const own = openSession({ mode: "own", environment: "live", accountId: 7, userId: 42 }).identity;
    const cookie = openSession({ mode: "cookie", environment: "live", accountId: 7, userId: 42 }).identity;
    expect(canSend(own, "PATCH", ROUTE)).toBe(false);
    expect(canSend(cookie, "PATCH", ROUTE)).toBe(true);
  });

  it("refuses PATCH on a read-only session and on an unknown base", () => {
    expect(canSend({ ...dev, readOnly: true }, "PATCH", ROUTE)).toBe(false);
    expect(canSend({ ...dev, base: "https://example.test" }, "PATCH", ROUTE)).toBe(false);
    expect(canSend({ ...dev, base: "https://api.schemeserve.com" }, "PATCH", ROUTE)).toBe(false);
  });

  it.each(["PUT", "DELETE", "patch", "POST"])("refuses %s to the route on dev", (method) => {
    expect(canSend(dev, method, ROUTE)).toBe(false);
  });

  it.each([
    "/emails/templates/",
    "/emails/templates",
    "/emails/templates/0",
    "/emails/templates/061001",
    "/emails/templates/2147483648",
    "/emails/templates/61001/",
    "/emails/templates/61001?x=1",
    "/emails/templates/deleted/61001",
    "/emails/templates/61001/history",
    "/Emails/Templates/61001",
    "/emails/61001",
    "/emails/templates/x",
  ])("refuses PATCH %s on dev", (path) => {
    expect(canSend(dev, "PATCH", path)).toBe(false);
  });

  it("still refuses PATCH to the endorsement list and to the other email routes on dev", () => {
    expect(canSend(dev, "PATCH", "/endorsements/")).toBe(false);
    expect(canSend(dev, "PATCH", "/emails/")).toBe(false);
  });
});

const BODY: TextPatchOp[] = [
  { op: "test", path: "/body", value: "<p>[Shop]</p>" },
  { op: "replace", path: "/body", value: "<p>[Trading]</p>" },
];

describe.each([
  ["patchEndorsementTokens", patchEndorsementTokens, "/endorsements/21001", 21001, "/title"],
  ["patchEmailTemplateTokens", patchEmailTemplateTokens, "/emails/templates/61001", 61001, "/subject"],
] as const)("%s", (_name, patch, route, id, otherPath) => {
  it.each(["dev", "labs", "beta"] as const)("sends PATCH with the test and the replace as application/json on %s", async (env) => {
    const { api, fake } = client(() => json(200, {}), env);
    const ops: TextPatchOp[] = [...BODY, { op: "test", path: otherPath, value: "Old [Shop]" }, { op: "replace", path: otherPath, value: "Old [Trading]" }];
    const result = await patch(api, id, ops);
    expect(result.ok).toBe(true);
    expect(fake.calls).toHaveLength(1);
    const { url, init } = fake.calls[0];
    expect(init.method).toBe("PATCH");
    expect(new URL(url).pathname).toBe(route);
    expect(header(init, "content-type")).toBe("application/json");
    expect(JSON.parse(String(init.body))).toEqual(ops);
  });

  it("sends no call on live with the own login", async () => {
    const { api, fake } = client(() => json(200, {}), "live");
    expect(await patch(api, id, BODY)).toMatchObject({ ok: false, kind: "read-only" });
    expect(fake.calls).toEqual([]);
  });

  it.each<[string, TextPatchOp[]]>([
    ["no operation", []],
    ["a replace with no test", [{ op: "replace", path: "/body", value: "x" }]],
    ["a test with no replace", [{ op: "test", path: "/body", value: "x" }]],
    ["a replace before its test", [BODY[1], BODY[0]]],
    ["a test and a replace on two paths", [BODY[0], { op: "replace", path: otherPath, value: "x" }]],
    ["the same path twice", [...BODY, ...BODY]],
    ["another path", [{ op: "test", path: "/schemeId", value: "1" }, { op: "replace", path: "/schemeId", value: "2" }]],
    ["the body JSON", [{ op: "test", path: "/bodyJson", value: "1" }, { op: "replace", path: "/bodyJson", value: "2" }]],
    ["an add", [{ op: "test", path: "/body", value: "x" }, { op: "add" as "replace", path: "/body", value: "y" }]],
    ["a value that is not text", [{ op: "test", path: "/body", value: 1 as unknown as string }, { op: "replace", path: "/body", value: "y" }]],
    ["an extra key", [{ op: "test", path: "/body", value: "x", from: "/title" } as TextPatchOp, { op: "replace", path: "/body", value: "y" }]],
  ])("sends nothing for a patch with %s", async (_label, ops) => {
    const { api, fake } = client(() => json(200, {}));
    expect(await patch(api, id, ops)).toMatchObject({ ok: false, kind: "bad-path" });
    expect(fake.calls).toEqual([]);
  });

  it("sends nothing for an id that is not an id", async () => {
    const { api, fake } = client(() => json(200, {}));
    expect(await patch(api, 0, BODY)).toMatchObject({ ok: false, kind: "bad-path" });
    expect(fake.calls).toEqual([]);
  });

  it("gives the status and the error text of a refusal", async () => {
    const { api } = client(() => json(403, { message: "Forbidden" }));
    const result = await patch(api, id, BODY);
    expect(result).toMatchObject({ ok: false, kind: "http", status: 403 });
  });
});
