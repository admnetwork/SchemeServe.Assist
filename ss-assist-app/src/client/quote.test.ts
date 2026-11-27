import { describe, expect, it } from "vitest";
import replyRaw from "../../test/fixtures/case/setstatus-reply.json?raw";
import { fakeFetch, header, json, type FetchHandler } from "../../test/fake-fetch";
import { TARGET_STATUSES } from "../domain/case/statuses";
import { NOT_SENT_KINDS } from "../domain/case/status-read-back";
import { createApiClient, NOT_SENT_FAILURES } from "./api";
import { setStatus } from "./quote";
import { openSession, StaleSessionError, type Session } from "./session";
import { bindToken } from "./token-access";

const DEV = "https://api.dev.schemeserve.com";

function makeSession(environment: "dev" | "live", readOnly = false): Session {
  const state = openSession({ mode: "cookie", environment, accountId: 7, userId: 42 });
  const identity = { ...state.identity, readOnly: readOnly || state.identity.readOnly };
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

function client(handler: FetchHandler, environment: "dev" | "live" = "dev", readOnly = false) {
  const fake = fakeFetch(handler);
  const api = createApiClient(makeSession(environment, readOnly), { fetch: fake.fetch });
  return { api, fake };
}

function reply(): Record<string, unknown> {
  return JSON.parse(replyRaw) as Record<string, unknown>;
}

describe("setStatus", () => {
  it("sends one POST to the status route with the user's token", async () => {
    const { api, fake } = client(() => json(200, reply()));
    await setStatus(api, 900003, "User Saved");
    expect(fake.calls).toHaveLength(1);
    const [call] = fake.calls;
    expect(call!.url).toBe(`${DEV}/quote/900003:setstatus`);
    expect(call!.init.method).toBe("POST");
    expect(header(call!.init, "authorization")).toBe("Bearer t-1");
    expect(header(call!.init, "content-type")).toBe("application/json");
  });

  it("sends a body that holds only status, with the label as text", async () => {
    const { api, fake } = client(() => json(200, reply()));
    await setStatus(api, 900003, "On Cover");
    const body: unknown = JSON.parse(String(fake.calls[0]!.init.body));
    expect(body).toEqual({ status: "On Cover" });
    expect(Object.keys(body as object)).toEqual(["status"]);
  });

  it.each(TARGET_STATUSES)("sends the target %s as it is", async (label) => {
    const { api, fake } = client(() => json(200, { ...reply(), recordStatus: label }));
    const result = await setStatus(api, 900003, label);
    expect(JSON.parse(String(fake.calls[0]!.init.body))).toEqual({ status: label });
    expect(result.ok).toBe(true);
  });

  it("gives the parsed reply on 200", async () => {
    const { api } = client(() => json(200, reply()));
    expect(await setStatus(api, 900003, "User Saved")).toEqual({
      ok: true,
      status: 200,
      data: expect.objectContaining({ caseRecordId: 900003, recordStatus: "User Saved", referred: true }),
    });
  });

  it("gives bad-json for a 200 reply that does not parse", async () => {
    const { api } = client(() => json(200, { ...reply(), recordStatus: null }));
    expect(await setStatus(api, 900003, "User Saved")).toEqual({ ok: false, kind: "bad-json", status: 200 });
  });

  it("gives an http failure for an error status and does not send again", async () => {
    const { api, fake } = client(() => json(500, {}));
    expect(await setStatus(api, 900003, "User Saved")).toEqual({ ok: false, kind: "http", status: 500 });
    expect(fake.calls).toHaveLength(1);
  });

  it("reads Core's message from a ProblemDetails body of a refusal", async () => {
    const { api, fake } = client(() => json(400, { title: "Synthetic refusal", status: 400, errors: { a: ["b"] } }));
    expect(await setStatus(api, 900003, "User Saved")).toEqual({ ok: false, kind: "http", status: 400, message: "Synthetic refusal" });
    expect(fake.calls).toHaveLength(1);
  });

  it("reads only the Message of an Error body, never its stacktrace", async () => {
    const { api } = client(() => json(500, { Message: "Synthetic failure", Stacktrace: ["at Synthetic.Secret()"], ExceptionType: "X" }));
    const result = await setStatus(api, 900003, "User Saved");
    expect(result).toEqual({ ok: false, kind: "http", status: 500, message: "Synthetic failure" });
    expect(JSON.stringify(result)).not.toContain("Secret");
  });

  it("gives no message for an error body that does not parse", async () => {
    const { api } = client(() => new Response("<html>Synthetic</html>", { status: 502 }));
    expect(await setStatus(api, 900003, "User Saved")).toEqual({ ok: false, kind: "http", status: 502 });
  });

  it.each<[string, unknown]>([
    ["zero", 0],
    ["a negative number", -1],
    ["a fraction", 1.5],
    ["a number above MAX_ID", 2_147_483_648],
    ["a string", "900003"],
    ["NaN", Number.NaN],
  ])("refuses %s as the id and sends nothing", async (_name, id) => {
    const { api, fake } = client(() => json(200, reply()));
    expect(await setStatus(api, id as number, "User Saved")).toEqual({ ok: false, kind: "bad-path" });
    expect(fake.calls).toHaveLength(0);
  });

  it.each(["Error", "Imminent", "user saved", "UserSaved", "On  Cover", "", "Referral", "On Save Questions", "__proto__", "constructor", "toString"])(
    "refuses %j as the label and sends nothing",
    async (label) => {
      const { api, fake } = client(() => json(200, reply()));
      expect(await setStatus(api, 900003, label)).toEqual({ ok: false, kind: "bad-status" });
      expect(fake.calls).toHaveLength(0);
    },
  );

  it("sends nothing on live", async () => {
    const { api, fake } = client(() => json(200, reply()), "live");
    expect(await setStatus(api, 900003, "User Saved")).toEqual({ ok: false, kind: "read-only" });
    expect(fake.calls).toHaveLength(0);
  });

  it("sends nothing on a read-only session", async () => {
    const { api, fake } = client(() => json(200, reply()), "dev", true);
    expect(await setStatus(api, 900003, "User Saved")).toEqual({ ok: false, kind: "read-only" });
    expect(fake.calls).toHaveLength(0);
  });
});

// The domain cannot import the client, so status-read-back.ts holds the "not sent" kinds as text.
// This test keeps that list equal to NOT_SENT_FAILURES of api.ts, plus "bad-status" of setStatus.
describe("NOT_SENT_KINDS", () => {
  it("holds each kind of NOT_SENT_FAILURES, and bad-status", () => {
    expect([...NOT_SENT_KINDS].sort()).toEqual([...NOT_SENT_FAILURES, "bad-status"].sort());
  });
});
