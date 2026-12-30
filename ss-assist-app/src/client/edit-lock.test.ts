import { describe, expect, it } from "vitest";
import { fakeFetch, header, json, tokenResponse, type FetchHandler } from "../../test/fake-fetch";
import { createApiClient } from "./api";
import { signIn } from "./auth";
import { openSession, StaleSessionError, type Session } from "./session";
import { bindToken } from "./token-access";
import { EDIT_LOCK_INTERFACE, releaseEditLock, takeEditLock } from "./edit-lock";

// The edit lock of the question set editor. Plan: docs/specs/done/slice-2-scheme-edit-plan.md, Task 21.
// Contract: docs/core-contract-questions.md, question 47. All values are synthetic.

const DEV = "https://api.dev.schemeserve.com";
const TAKE_URL = `${DEV}/interfaceaccess/access`;
// Base64 of "question-set-editor_55_42", as Core makes it (InterfaceAccessService.cs:157-158).
const ACCESS_ID = "cXVlc3Rpb24tc2V0LWVkaXRvcl81NV80Mg==";
const RELEASE_URL = `${DEV}/interfaceaccess/access/${ACCESS_ID}:release`;
const EXPIRY = "2026-11-26T10:05:00+00:00";
// The scheme and the user of the run. A release goes out only for the id that Core makes from them.
const RUN = { schemeId: 55, userId: 42 };

function lockBody() {
  return { accessId: ACCESS_ID, interfaceName: EDIT_LOCK_INTERFACE, objectId: 55, ownerId: 42, interfaceAccessExpiry: EXPIRY };
}

function makeSession(environment: "dev" | "live"): Session {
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

function client(handler: FetchHandler, environment: "dev" | "live" = "dev") {
  const fake = fakeFetch(handler);
  const api = createApiClient(makeSession(environment), { fetch: fake.fetch });
  return { api, fake };
}

// A session from the tool's own login, which can refresh its token.
async function ownApi(handler: FetchHandler) {
  const fake = fakeFetch((url, init) => {
    if (url.endsWith("/auth/token") || url.endsWith("/auth/refresh")) return tokenResponse();
    return handler(url, init);
  });
  const result = await signIn({ environment: "dev", username: "nic", password: "pw", accountId: 7 }, { fetch: fake.fetch });
  if (!result.ok) throw new Error(`sign-in failed: ${result.kind}`);
  return { fake, api: createApiClient(result.session, { fetch: fake.fetch }) };
}

describe("takeEditLock", () => {
  it("sends POST /interfaceaccess/access with the interface name and the scheme id, and gives the lock", async () => {
    const { api, fake } = client(() => json(200, lockBody()));
    const result = await takeEditLock(api, 55);
    expect(result).toEqual({ kind: "taken", lock: { accessId: ACCESS_ID, expiry: EXPIRY } });
    expect(fake.calls).toHaveLength(1);
    const [call] = fake.calls;
    expect(call.url).toBe(TAKE_URL);
    expect(call.init.method).toBe("POST");
    expect(header(call.init, "content-type")).toBe("application/json");
    expect(JSON.parse(String(call.init.body))).toEqual({ interfaceName: "question-set-editor", objectId: 55 });
  });

  it("gives the lock with no expiry when the expiry is not a string", async () => {
    const { api } = client(() => json(200, { ...lockBody(), interfaceAccessExpiry: null }));
    expect(await takeEditLock(api, 55)).toEqual({ kind: "taken", lock: { accessId: ACCESS_ID } });
  });

  it("gives none for 200 with no body, because no lock is set up for the interface", async () => {
    const { api } = client(() => new Response(null, { status: 200 }));
    expect(await takeEditLock(api, 55)).toEqual({ kind: "none" });
  });

  it("gives held for 423, when another user holds the lock", async () => {
    const { api } = client(() => json(423, { ...lockBody(), ownerId: 77 }));
    expect(await takeEditLock(api, 55)).toEqual({ kind: "held" });
  });

  it.each<[string, unknown]>([
    ["no access id", { ...lockBody(), accessId: undefined }],
    ["an empty access id", { ...lockBody(), accessId: "" }],
    ["an access id that is not a string", { ...lockBody(), accessId: 12 }],
    ["a list", [lockBody()]],
    ["null", null],
  ])("gives failed bad-reply for 200 with %s", async (_name, body) => {
    const { api } = client(() => json(200, body));
    expect(await takeEditLock(api, 55)).toEqual({ kind: "failed", failure: "bad-reply", status: 200 });
  });

  it("gives failed with the status for a 500", async () => {
    const { api } = client(() => json(500, {}));
    expect(await takeEditLock(api, 55)).toEqual({ kind: "failed", failure: "http", status: 500 });
  });

  it("gives failed timeout when the take takes too long", async () => {
    const { api } = client(() => {
      throw new DOMException("The operation timed out.", "TimeoutError");
    });
    expect(await takeEditLock(api, 55)).toEqual({ kind: "failed", failure: "timeout" });
  });

  it("sends the take once after a 401 and a refresh", async () => {
    const { api, fake } = await ownApi(() => json(401, {}));
    expect(await takeEditLock(api, 55)).toEqual({ kind: "failed", failure: "unauthorized-after-send", status: 401 });
    expect(fake.calls.filter((call) => call.url === TAKE_URL)).toHaveLength(1);
  });

  it("sends no call on live with the own login", async () => {
    const { api, fake } = client(() => json(200, lockBody()), "live");
    expect(await takeEditLock(api, 55)).toEqual({ kind: "failed", failure: "read-only" });
    expect(fake.calls).toEqual([]);
  });

  it.each([0, -1, 1.5, 2147483648])("sends no call for the scheme id %s", async (schemeId) => {
    const { api, fake } = client(() => json(200, lockBody()));
    expect(await takeEditLock(api, schemeId)).toEqual({ kind: "failed", failure: "bad-path" });
    expect(fake.calls).toEqual([]);
  });
});

describe("releaseEditLock", () => {
  it("sends POST /interfaceaccess/access/{accessId}:release with no body, and gives ok for 202", async () => {
    const { api, fake } = client(() => new Response(null, { status: 202 }));
    expect(await releaseEditLock(api, ACCESS_ID, RUN)).toEqual({ ok: true });
    expect(fake.calls).toHaveLength(1);
    const [call] = fake.calls;
    expect(call.url).toBe(RELEASE_URL);
    expect(call.init.method).toBe("POST");
    expect(call.init.body).toBeUndefined();
  });

  it.each<[string, string]>([
    ["another scheme", "question-set-editor_56_42"],
    ["another user", "question-set-editor_55_43"],
    ["another interface", "case-editor_55_42"],
    ["a longer id", "question-set-editor_55_42_1"],
    ["a leading zero", "question-set-editor_055_42"],
  ])("sends no call for the id of %s", async (_name, decoded) => {
    const { api, fake } = client(() => new Response(null, { status: 202 }));
    expect(await releaseEditLock(api, btoa(decoded), RUN)).toEqual({ ok: false, kind: "bad-id" });
    expect(fake.calls).toEqual([]);
  });

  it("gives the failure for a 404, when the id is bad or another user holds the lock", async () => {
    const { api } = client(() => json(404, {}));
    expect(await releaseEditLock(api, ACCESS_ID, RUN)).toEqual({ ok: false, kind: "http", status: 404 });
  });

  it("sends the release once after a 401 and a refresh", async () => {
    const { api, fake } = await ownApi(() => json(401, {}));
    expect(await releaseEditLock(api, ACCESS_ID, RUN)).toEqual({ ok: false, kind: "unauthorized-after-send", status: 401 });
    expect(fake.calls.filter((call) => call.url === RELEASE_URL)).toHaveLength(1);
  });

  it.each(["", "a/b", "a b", "a?b", "a#b", "a%2Fb", "a=b", "=", "abc==="])("sends no call for the access id %j", async (accessId) => {
    const { api, fake } = client(() => new Response(null, { status: 202 }));
    expect(await releaseEditLock(api, accessId, RUN)).toEqual({ ok: false, kind: "bad-id" });
    expect(fake.calls).toEqual([]);
  });
});
