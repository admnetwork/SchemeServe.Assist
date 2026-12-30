import { describe, expect, it } from "vitest";
import replyRaw from "../../test/fixtures/case/setstatus-reply.json?raw";
import initialiseRaw from "../../test/fixtures/quote/initialise.json?raw";
import invalidRaw from "../../test/fixtures/quote/validate-invalid.json?raw";
import quoteInvalidRaw from "../../test/fixtures/quote/quote-invalid.json?raw";
import quoteReplyRaw from "../../test/fixtures/quote/quote-reply.json?raw";
import { fakeFetch, header, json, type FetchHandler } from "../../test/fake-fetch";
import { TARGET_STATUSES } from "../domain/case/statuses";
import { NOT_SENT_KINDS } from "../domain/case/status-read-back";
import { createApiClient, NOT_SENT_FAILURES } from "./api";
import { createAdjustment, createQuote, createRenewal, initialise, proceed, setOnCover, setStatus, validateAll } from "./quote";
import { openSession, StaleSessionError, type Session } from "./session";
import { bindToken } from "./token-access";

const DEV = "https://api.dev.schemeserve.com";

function makeSession(environment: "dev" | "live", readOnly = false): Session {
  // On live, only the own login is read-only (session.ts, openSession).
  const state = openSession({ mode: environment === "live" ? "own" : "cookie", environment, accountId: 7, userId: 42 });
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

  it("sends nothing on live with the own login", async () => {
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

// Slice 13 Task 17.
describe.each([
  ["setOnCover", setOnCover, "setoncover", "null"],
  ["proceed", proceed, "proceed", undefined],
] as const)("%s", (_name, send, route, body) => {
  it("sends one POST, and never the autoRenew setting", async () => {
    const { api, fake } = client(() => json(200, reply()));
    expect(await send(api, 900003)).toMatchObject({ ok: true, status: 200 });
    expect(fake.calls.map(({ url, init }) => [url, init.method, init.body])).toEqual([[`${DEV}/quote/900003:${route}`, "POST", body]]);
  });

  it.each([400, 403, 500])("gives the message of a %i, and sends nothing more", async (status) => {
    const { api, fake } = client(() => json(status, status === 400 ? { title: "Synthetic refusal" } : { Message: "Synthetic refusal" }));
    expect(await send(api, 900003)).toEqual({ ok: false, kind: "http", status, message: "Synthetic refusal" });
    expect(fake.calls).toHaveLength(1);
  });

  it("sends nothing for a bad id or a read-only session", async () => {
    const { api, fake } = client(() => json(200, reply()));
    expect(await send(api, 0)).toEqual({ ok: false, kind: "bad-path" });
    const live = client(() => json(200, reply()), "live");
    expect(await send(live.api, 900003)).toEqual({ ok: false, kind: "read-only" });
    expect([...fake.calls, ...live.fake.calls]).toEqual([]);
  });
});

// The domain cannot import the client, so status-read-back.ts holds the "not sent" kinds as text.
// This test keeps that list equal to NOT_SENT_FAILURES of api.ts, plus "bad-status" of setStatus.
describe("NOT_SENT_KINDS", () => {
  it("holds each kind of NOT_SENT_FAILURES, and bad-status", () => {
    expect([...NOT_SENT_KINDS].sort()).toEqual([...NOT_SENT_FAILURES, "bad-status"].sort());
  });
});

const REQUEST_ID = "0b7c2f4e-1a2d-4c3b-9e8f-5a6b7c8d9e01";

function initialiseReply(): Record<string, unknown> {
  return JSON.parse(initialiseRaw) as Record<string, unknown>;
}

// GET /quote/schemes/{id}:initialise (QA/Controllers/ValidationController.cs:30-54).
describe("initialise", () => {
  it.each<["FirstPremium" | "Adjustment" | "Renewal"]>([["FirstPremium"], ["Adjustment"], ["Renewal"]])(
    "sends one GET with the quote type %s and the stage Quote",
    async (quoteType) => {
      const { api, fake } = client(() => json(200, initialiseReply()));
      await initialise(api, 900001, quoteType);
      expect(fake.calls).toHaveLength(1);
      expect(fake.calls[0]!.url).toBe(`${DEV}/quote/schemes/900001:initialise?quoteStage=Quote&quoteType=${quoteType}`);
      expect(fake.calls[0]!.init.method).toBe("GET");
    },
  );

  it("gives the parsed defaults on 200", async () => {
    const { api } = client(() => json(200, initialiseReply()));
    const result = await initialise(api, 900001, "FirstPremium");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.requestId).toBe(REQUEST_ID);
    expect(result.data.questionSetId).toBe(900002);
    expect(result.data.answers).toHaveLength(14);
  });

  it("runs on live", async () => {
    const { api, fake } = client(() => json(200, initialiseReply()), "live");
    expect((await initialise(api, 900001, "FirstPremium")).ok).toBe(true);
    expect(fake.calls).toHaveLength(1);
  });

  it("gives bad-json for a reply that does not parse", async () => {
    const { api } = client(() => json(200, { ...initialiseReply(), requestId: "x" }));
    expect(await initialise(api, 900001, "FirstPremium")).toEqual({ ok: false, kind: "bad-json", status: 200 });
  });

  it("gives bad-json for a reply of another scheme", async () => {
    const { api } = client(() => json(200, { ...initialiseReply(), schemeId: 900009 }));
    expect(await initialise(api, 900001, "FirstPremium")).toEqual({ ok: false, kind: "bad-json", status: 200 });
  });

  it("gives an http failure for 404", async () => {
    const { api } = client(() => json(404, {}));
    expect(await initialise(api, 900001, "FirstPremium")).toEqual({ ok: false, kind: "http", status: 404 });
  });

  it.each<[string, unknown, unknown]>([
    ["a scheme id of zero", 0, "FirstPremium"],
    ["a scheme id that is text", "900001", "FirstPremium"],
    ["an unknown quote type", 900001, "First Premium"],
    ["the quote type All", 900001, "All"],
  ])("refuses %s and sends nothing", async (_name, schemeId, quoteType) => {
    const { api, fake } = client(() => json(200, initialiseReply()));
    expect(await initialise(api, schemeId as number, quoteType as "FirstPremium")).toEqual({ ok: false, kind: "bad-path" });
    expect(fake.calls).toHaveLength(0);
  });
});

// POST /quote/{requestId}:validate-all (QA/Controllers/ValidationController.cs:117-127). The body is a QuoteRequest
// (QA/Models/Validation/QuoteRequest.cs:19-27).
describe("validateAll", () => {
  const check = { requestId: REQUEST_ID, schemeId: 900001, questionSetId: 900002, quoteType: "FirstPremium" } as const;
  const answers = [{ questionName: "AnyClaims", value: "No" }];

  it("sends one POST with the ids, the quote type, the stage, and the answers", async () => {
    const { api, fake } = client(() => json(200, JSON.parse(invalidRaw)));
    await validateAll(api, check, answers);
    expect(fake.calls).toHaveLength(1);
    const [call] = fake.calls;
    expect(call!.url).toBe(`${DEV}/quote/${REQUEST_ID}:validate-all`);
    expect(call!.init.method).toBe("POST");
    expect(header(call!.init, "authorization")).toBe("Bearer t-1");
    expect(JSON.parse(String(call!.init.body))).toEqual({
      schemeId: 900001,
      questionSetId: 900002,
      quoteType: "FirstPremium",
      quoteStage: "Quote",
      answers,
    });
  });

  it("gives the read check on 200", async () => {
    const { api } = client(() => json(200, JSON.parse(invalidRaw)));
    const result = await validateAll(api, check, answers);
    expect(result.ok && result.data.status).toBe("Invalid");
    expect(result.ok && result.data.status === "Invalid" && result.data.questions).toHaveLength(19);
  });

  it("sends the check on live", async () => {
    const { api, fake } = client(() => json(200, JSON.parse(invalidRaw)), "live");
    expect((await validateAll(api, check, answers)).ok).toBe(true);
    expect(fake.calls).toHaveLength(1);
  });

  it("sends the check on a read-only dev session", async () => {
    const { api, fake } = client(() => json(200, JSON.parse(invalidRaw)), "dev", true);
    expect((await validateAll(api, check, answers)).ok).toBe(true);
    expect(fake.calls).toHaveLength(1);
  });

  it("gives bad-json for a reply that does not parse", async () => {
    const { api } = client(() => json(200, { status: "Quoted" }));
    expect(await validateAll(api, check, answers)).toEqual({ ok: false, kind: "bad-json", status: 200 });
  });

  it("gives an http failure for 404, the reply to a request id that does not exist", async () => {
    const { api, fake } = client(() => json(404, {}));
    expect(await validateAll(api, check, answers)).toEqual({ ok: false, kind: "http", status: 404 });
    expect(fake.calls).toHaveLength(1);
  });

  it.each<[string, Record<string, unknown>]>([
    ["a request id that is not a GUID", { requestId: "../schemes/1" }],
    ["a scheme id of zero", { schemeId: 0 }],
    ["a question set id that is text", { questionSetId: "900002" }],
    ["an unknown quote type", { quoteType: "First Premium" }],
  ])("refuses %s and sends nothing", async (_name, change) => {
    const { api, fake } = client(() => json(200, JSON.parse(invalidRaw)));
    expect(await validateAll(api, { ...check, ...change } as typeof check, answers)).toEqual({ ok: false, kind: "bad-path" });
    expect(fake.calls).toHaveLength(0);
  });
});

// POST /quote/ (QA/Controllers/QuoteController.cs:33-38). The body is a NewQuoteRequestWithAnswers
// (QA/Models/CaseRecordCreation/NewQuoteRequest.cs:8-20). The reply is a CaseResponse (CaseResponse.cs:9-15).
describe("createQuote", () => {
  const answers = [
    { questionName: "AnyClaims", value: "No" },
    { questionName: "TP_Alarm_Row#0", value: "No" },
  ];
  const quote = { schemeId: 900001, answers };

  function quoteReply(): unknown {
    return JSON.parse(quoteReplyRaw);
  }

  it("sends one POST to /quote/ with the scheme id and the answers only", async () => {
    const { api, fake } = client(() => json(200, quoteReply()));
    await createQuote(api, quote);
    expect(fake.calls).toHaveLength(1);
    const [call] = fake.calls;
    expect(call!.url).toBe(`${DEV}/quote/`);
    expect(call!.init.method).toBe("POST");
    expect(header(call!.init, "authorization")).toBe("Bearer t-1");
    const body: unknown = JSON.parse(String(call!.init.body));
    expect(body).toEqual({ schemeId: 900001, answers });
    expect(Object.keys(body as object)).toEqual(["schemeId", "answers"]);
  });

  it("adds clientId and agentId only when each is picked", async () => {
    const { api, fake } = client(() => json(200, quoteReply()));
    await createQuote(api, { ...quote, clientId: 700001 });
    await createQuote(api, { ...quote, agentId: 600001 });
    await createQuote(api, { ...quote, clientId: 700001, agentId: 600001 });
    const bodies = fake.calls.map((call) => JSON.parse(String(call.init.body)) as Record<string, unknown>);
    expect(bodies[0]).toEqual({ schemeId: 900001, answers, clientId: 700001 });
    expect(bodies[1]).toEqual({ schemeId: 900001, answers, agentId: 600001 });
    expect(bodies[2]).toEqual({ schemeId: 900001, answers, clientId: 700001, agentId: 600001 });
  });

  it("adds the cover dates in NewQuoteRequest's own fields only when each is given", async () => {
    const { api, fake } = client(() => json(200, quoteReply()));
    await createQuote(api, { ...quote, inceptionDate: "2030-02-01" });
    await createQuote(api, { ...quote, inceptionDate: "2030-02-01", expiryDate: "2031-01-31" });
    const bodies = fake.calls.map((call) => JSON.parse(String(call.init.body)) as Record<string, unknown>);
    expect(bodies[0]).toEqual({ schemeId: 900001, answers, inceptionDate: "2030-02-01" });
    expect(bodies[1]).toEqual({ schemeId: 900001, answers, inceptionDate: "2030-02-01", expiryDate: "2031-01-31" });
  });

  it("refuses a cover date that is not yyyy-MM-dd and sends nothing", async () => {
    const { api, fake } = client(() => json(200, quoteReply()));
    expect(await createQuote(api, { ...quote, inceptionDate: "1 Feb 2030" })).toEqual({ ok: false, kind: "bad-path" });
    expect(await createQuote(api, { ...quote, expiryDate: "2031-02-30" })).toEqual({ ok: false, kind: "bad-path" });
    expect(fake.calls).toHaveLength(0);
  });

  it("gives the record on 200", async () => {
    const { api } = client(() => json(200, quoteReply()));
    const result = await createQuote(api, quote);
    expect(result.ok && result.data.caseRecord).toMatchObject({ caseRecordId: 920001, recordStatus: "Quotation" });
    expect(result.ok && result.data.validationErrors).toEqual([]);
  });

  it("gives the validation errors of a 200 with no record", async () => {
    const { api } = client(() => json(200, JSON.parse(quoteInvalidRaw)));
    const result = await createQuote(api, quote);
    expect(result.ok && result.data.caseRecord).toBeNull();
    expect(result.ok && result.data.validationErrors).toHaveLength(3);
  });

  it("gives bad-json for a 200 reply that does not parse", async () => {
    const { api } = client(() => json(200, { caseRecord: { caseRecordId: "x" } }));
    expect(await createQuote(api, quote)).toEqual({ ok: false, kind: "bad-json", status: 200 });
  });

  it("gives an http failure with Core's message and does not send again", async () => {
    const { api, fake } = client(() => json(400, { title: "Synthetic refusal", status: 400 }));
    expect(await createQuote(api, quote)).toEqual({ ok: false, kind: "http", status: 400, message: "Synthetic refusal" });
    expect(fake.calls).toHaveLength(1);
  });

  it("gives an http failure with no message for a 500 with no readable body", async () => {
    const { api, fake } = client(() => new Response("<html>Synthetic</html>", { status: 500 }));
    expect(await createQuote(api, quote)).toEqual({ ok: false, kind: "http", status: 500 });
    expect(fake.calls).toHaveLength(1);
  });

  it.each<[string, Record<string, unknown>]>([
    ["a scheme id of zero", { schemeId: 0 }],
    ["a scheme id that is text", { schemeId: "900001" }],
    ["a client id of zero", { clientId: 0 }],
    ["a client id above MAX_ID", { clientId: 2_147_483_648 }],
    ["an agent id that is a fraction", { agentId: 1.5 }],
  ])("refuses %s and sends nothing", async (_name, change) => {
    const { api, fake } = client(() => json(200, quoteReply()));
    expect(await createQuote(api, { ...quote, ...change } as typeof quote)).toEqual({ ok: false, kind: "bad-path" });
    expect(fake.calls).toHaveLength(0);
  });

  it("sends nothing on live with the own login", async () => {
    const { api, fake } = client(() => json(200, quoteReply()), "live");
    expect(await createQuote(api, quote)).toEqual({ ok: false, kind: "read-only" });
    expect(fake.calls).toHaveLength(0);
  });

  it("sends nothing on a read-only session", async () => {
    const { api, fake } = client(() => json(200, quoteReply()), "dev", true);
    expect(await createQuote(api, quote)).toEqual({ ok: false, kind: "read-only" });
    expect(fake.calls).toHaveLength(0);
  });
});

// Slice 5 Task 16: the adjustment. POST /quote/adjustment (QA/Controllers/QuoteController.cs:61-68). The body is an
// AdjustmentRequestWithAnswers (QA/Models/CaseRecordCreation/AdjustmentRequest.cs:8-18): CaseId, InceptionDate (the
// effective date), ExpiryDate, and the answers that change.
describe("createAdjustment", () => {
  const answers = [
    { questionName: "FlatCount", value: "14" },
    { questionName: "MP_BuildingSI_Row#0", value: "2650000" },
  ];
  const adjustment = { caseId: 910001, answers };

  function adjustmentReply(): unknown {
    const reply = JSON.parse(quoteReplyRaw) as { caseRecord: Record<string, unknown> };
    return { caseRecord: { ...reply.caseRecord, recordType: "Adjustment" } };
  }

  it("sends one POST to /quote/adjustment with the case id and the answers only", async () => {
    const { api, fake } = client(() => json(200, adjustmentReply()));
    await createAdjustment(api, adjustment);
    expect(fake.calls).toHaveLength(1);
    const [call] = fake.calls;
    expect(call!.url).toBe(`${DEV}/quote/adjustment`);
    expect(call!.init.method).toBe("POST");
    expect(header(call!.init, "authorization")).toBe("Bearer t-1");
    const body: unknown = JSON.parse(String(call!.init.body));
    expect(body).toEqual({ caseId: 910001, answers });
    expect(Object.keys(body as object)).toEqual(["caseId", "answers"]);
  });

  it("adds the effective date as inceptionDate only when it is given", async () => {
    const { api, fake } = client(() => json(200, adjustmentReply()));
    await createAdjustment(api, { ...adjustment, inceptionDate: "2026-12-01" });
    const body = JSON.parse(String(fake.calls[0]!.init.body)) as Record<string, unknown>;
    expect(body).toEqual({ caseId: 910001, answers, inceptionDate: "2026-12-01" });
  });

  // Quote request plan Task 25: Core sets the ExpiryDate of an adjustment on the new record (CRCS:422, :2301-2304).
  it("adds expiryDate only when it is given, and refuses one that is not a real date", async () => {
    const { api, fake } = client(() => json(200, adjustmentReply()));
    await createAdjustment(api, { ...adjustment, expiryDate: "2027-09-30" });
    expect(JSON.parse(String(fake.calls[0]!.init.body))).toEqual({ caseId: 910001, answers, expiryDate: "2027-09-30" });
    expect(await createAdjustment(api, { ...adjustment, expiryDate: "2027-02-30" })).toEqual({ ok: false, kind: "bad-path" });
    expect(fake.calls).toHaveLength(1);
  });

  it("refuses an effective date that is not a real yyyy-MM-dd date and sends nothing", async () => {
    const { api, fake } = client(() => json(200, adjustmentReply()));
    expect(await createAdjustment(api, { ...adjustment, inceptionDate: "1 Dec 2026" })).toEqual({ ok: false, kind: "bad-path" });
    expect(await createAdjustment(api, { ...adjustment, inceptionDate: "2026-02-30" })).toEqual({ ok: false, kind: "bad-path" });
    expect(fake.calls).toHaveLength(0);
  });

  it.each<[string, Record<string, unknown>]>([
    ["a case id of zero", { caseId: 0 }],
    ["a case id that is text", { caseId: "910001" }],
    ["a case id above MAX_ID", { caseId: 2_147_483_648 }],
  ])("refuses %s and sends nothing", async (_name, change) => {
    const { api, fake } = client(() => json(200, adjustmentReply()));
    expect(await createAdjustment(api, { ...adjustment, ...change } as typeof adjustment)).toEqual({ ok: false, kind: "bad-path" });
    expect(fake.calls).toHaveLength(0);
  });

  it("gives the record on 200", async () => {
    const { api } = client(() => json(200, adjustmentReply()));
    const result = await createAdjustment(api, adjustment);
    expect(result.ok && result.data.caseRecord).toMatchObject({ caseRecordId: 920001, recordType: "Adjustment" });
  });

  it("gives an http failure with Core's message and does not send again", async () => {
    const { api, fake } = client(() => json(400, { title: "Case must be on cover.", status: 400 }));
    expect(await createAdjustment(api, adjustment)).toEqual({ ok: false, kind: "http", status: 400, message: "Case must be on cover." });
    expect(fake.calls).toHaveLength(1);
  });

  it("sends nothing on live with the own login", async () => {
    const { api, fake } = client(() => json(200, adjustmentReply()), "live");
    expect(await createAdjustment(api, adjustment)).toEqual({ ok: false, kind: "read-only" });
    expect(fake.calls).toHaveLength(0);
  });

  it("sends nothing on a read-only session", async () => {
    const { api, fake } = client(() => json(200, adjustmentReply()), "dev", true);
    expect(await createAdjustment(api, adjustment)).toEqual({ ok: false, kind: "read-only" });
    expect(fake.calls).toHaveLength(0);
  });
});

// Slice 5 Task 17: the renewal. POST /quote/renewal (QA/Controllers/QuoteController.cs:91-98). The body is a
// RenewalRequestWithAnswers (QA/Models/CaseRecordCreation/RenewalRequest.cs:6-14): CaseId and the answers. It has no
// date field. Core starts the renewal on the renewal date of the case (QA/BLL/CaseRecordCreationService.cs:421).
describe("createRenewal", () => {
  const answers = [
    { questionName: "FlatCount", value: "14" },
    { questionName: "MP_BuildingSI_Row#0", value: "2650000" },
  ];
  const renewal = { caseId: 910001, answers };

  function renewalReply(): unknown {
    const reply = JSON.parse(quoteReplyRaw) as { caseRecord: Record<string, unknown> };
    return { caseRecord: { ...reply.caseRecord, recordType: "Renewal" } };
  }

  it("sends one POST to /quote/renewal with the case id and the answers only", async () => {
    const { api, fake } = client(() => json(200, renewalReply()));
    await createRenewal(api, renewal);
    expect(fake.calls).toHaveLength(1);
    const [call] = fake.calls;
    expect(call!.url).toBe(`${DEV}/quote/renewal`);
    expect(call!.init.method).toBe("POST");
    expect(header(call!.init, "authorization")).toBe("Bearer t-1");
    const body: unknown = JSON.parse(String(call!.init.body));
    expect(body).toEqual({ caseId: 910001, answers });
    expect(Object.keys(body as object)).toEqual(["caseId", "answers"]);
  });

  it("sends an empty answer list for a renewal with no change", async () => {
    const { api, fake } = client(() => json(200, renewalReply()));
    await createRenewal(api, { caseId: 910001, answers: [] });
    expect(JSON.parse(String(fake.calls[0]!.init.body))).toEqual({ caseId: 910001, answers: [] });
  });

  it.each<[string, Record<string, unknown>]>([
    ["a case id of zero", { caseId: 0 }],
    ["a case id that is text", { caseId: "910001" }],
    ["a case id above MAX_ID", { caseId: 2_147_483_648 }],
  ])("refuses %s and sends nothing", async (_name, change) => {
    const { api, fake } = client(() => json(200, renewalReply()));
    expect(await createRenewal(api, { ...renewal, ...change } as typeof renewal)).toEqual({ ok: false, kind: "bad-path" });
    expect(fake.calls).toHaveLength(0);
  });

  it("gives the record on 200", async () => {
    const { api } = client(() => json(200, renewalReply()));
    const result = await createRenewal(api, renewal);
    expect(result.ok && result.data.caseRecord).toMatchObject({ recordType: "Renewal" });
  });

  it("gives an http failure with Core's message and does not send again", async () => {
    const { api, fake } = client(() => json(400, { title: "Cases on this scheme are not renewable.", status: 400 }));
    expect(await createRenewal(api, renewal)).toEqual({ ok: false, kind: "http", status: 400, message: "Cases on this scheme are not renewable." });
    expect(fake.calls).toHaveLength(1);
  });

  it("sends nothing on live with the own login", async () => {
    const { api, fake } = client(() => json(200, renewalReply()), "live");
    expect(await createRenewal(api, renewal)).toEqual({ ok: false, kind: "read-only" });
    expect(fake.calls).toHaveLength(0);
  });

  it("sends nothing on a read-only session", async () => {
    const { api, fake } = client(() => json(200, renewalReply()), "dev", true);
    expect(await createRenewal(api, renewal)).toEqual({ ok: false, kind: "read-only" });
    expect(fake.calls).toHaveLength(0);
  });
});
