import { describe, expect, it, vi } from "vitest";
import { fakeFetch, header, json, type FetchHandler } from "../../test/fake-fetch";
import { validSet } from "../../test/question-set-builder";
import { createApiClient } from "./api";
import { openSession, StaleSessionError, type Session } from "./session";
import { bindToken } from "./token-access";
import { publishQuestionSet, saveQuestionSet } from "./question-sets";

const DEV = "https://api.dev.schemeserve.com";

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

// The body that Core's BadRequestExceptionWriter writes for a BadRequestException.
// The title holds the message, which ValidateQuestionSet makes with JsonSerializer.Serialize(errors).
function badRequest(errors: unknown, extra: Record<string, unknown> = {}) {
  return {
    type: "https://http.cat/400",
    title: typeof errors === "string" ? errors : JSON.stringify(errors),
    status: 400,
    correlationId: "c-1",
    instance: "/questionsets/scheme/12/",
    ...extra,
  };
}

const CANNOT_READ = { message: "Core refused the write. Its reply holds no list of errors that Assist can read." };

describe("saveQuestionSet", () => {
  it("sends POST with the whole set as the JSON body to the save route", async () => {
    const set = validSet();
    const { api, fake } = client(() => json(200, { ...set, questionSetId: 3 }));
    const result = await saveQuestionSet(api, 12, set);
    expect(result).toEqual({ ok: true, status: 200, data: { ...set, questionSetId: 3 } });
    expect(fake.calls).toHaveLength(1);
    const [call] = fake.calls;
    expect(call.url).toBe(`${DEV}/questionsets/scheme/12/`);
    expect(call.init.method).toBe("POST");
    expect(header(call.init, "content-type")).toBe("application/json");
    expect(JSON.parse(String(call.init.body))).toEqual(set);
  });

  it("gives one issue for each error in the object of form name to errors", async () => {
    const errors = {
      RiskGroups: ['RiskGroup named "Main" not found.'],
      Q_Age: ["Duplicate question name.", "Calculation not valid."],
    };
    const { api } = client(() => json(400, badRequest(errors)));
    expect(await saveQuestionSet(api, 12, validSet())).toEqual({
      ok: false,
      kind: "invalid",
      status: 400,
      issues: [
        { name: "RiskGroups", message: 'RiskGroup named "Main" not found.' },
        { name: "Q_Age", message: "Duplicate question name." },
        { name: "Q_Age", message: "Calculation not valid." },
      ],
    });
  });

  it("reads the errors when Core adds a stack trace for a super user", async () => {
    const { api } = client(() => json(400, badRequest({ Q_Age: ["Bad."] }, { Stacktrace: ["at A", "at B"] })));
    const result = await saveQuestionSet(api, 12, validSet());
    expect(result).toEqual({ ok: false, kind: "invalid", status: 400, issues: [{ name: "Q_Age", message: "Bad." }] });
  });

  it("reads the errors object of a model validation reply", async () => {
    const body = {
      type: "https://tools.ietf.org/html/rfc9110#section-15.5.1",
      title: "One or more validation errors occurred.",
      status: 400,
      errors: { RiskGroups: ["The field RiskGroups must have at least one entry."] },
    };
    const { api } = client(() => json(400, body));
    expect(await saveQuestionSet(api, 12, validSet())).toEqual({
      ok: false,
      kind: "invalid",
      status: 400,
      issues: [{ name: "RiskGroups", message: "The field RiskGroups must have at least one entry." }],
    });
  });

  it.each<[string, unknown]>([
    ["a list", ["Bad."]],
    ["a string", "Bad."],
    ["an object with a bad list", { Q_Age: "Bad." }],
    ["an empty object", {}],
  ])("reads the title when the errors object is %s", async (_name, errors) => {
    const { api } = client(() => json(400, badRequest({ Q_Age: ["Bad."] }, { errors })));
    const result = await saveQuestionSet(api, 12, validSet());
    expect(result).toEqual({ ok: false, kind: "invalid", status: 400, issues: [{ name: "Q_Age", message: "Bad." }] });
  });

  it("gives the plain-text title as one issue when the errors object is not readable", async () => {
    const { api } = client(() => json(400, badRequest("Bad request.", { errors: ["Bad."] })));
    expect(await saveQuestionSet(api, 12, validSet())).toEqual({ ok: false, kind: "invalid", status: 400, issues: [{ message: "Bad request." }] });
  });

  // Core throws this text as a BadRequestException (QSA/BLL/QuestionSetSerializerService.cs:956, :1101).
  it("gives a plain-text title as one issue", async () => {
    const { api } = client(() => json(400, badRequest("Duplicate Question Name Detected")));
    expect(await saveQuestionSet(api, 12, validSet())).toEqual({
      ok: false,
      kind: "invalid",
      status: 400,
      issues: [{ message: "Duplicate Question Name Detected" }],
    });
  });

  it("types a failure other than 400 with no body", async () => {
    const { api } = client(() => json(500, { Message: "Core text" }));
    const result = await saveQuestionSet(api, 12, validSet());
    if (result.ok || result.kind === "invalid") throw new Error("expected a failure other than 400");
    // @ts-expect-error A failure other than 400 has no body.
    expect(result.body).toBeUndefined();
  });

  it.each<[string, () => Response]>([
    ["a body that is not JSON", () => new Response("No QuestionSet sent.", { status: 400 })],
    ["an empty body", () => new Response(null, { status: 400 })],
    ["a JSON array", () => json(400, [1, 2])],
    ["a JSON string", () => json(400, "No QuestionSet sent.")],
    ["a title with no text", () => json(400, badRequest("  "))],
    ["a title that is a JSON array", () => json(400, badRequest('["a"]'))],
    ["an empty errors object", () => json(400, badRequest({}))],
    ["an error list that is not a list", () => json(400, badRequest({ Q_Age: "Bad." }))],
    ["an error that is not a string", () => json(400, badRequest({ Q_Age: [1] }))],
    ["a name with an empty list", () => json(400, badRequest({ Q_Age: [] }))],
    ["no title and no errors", () => json(400, { status: 400 })],
  ])("gives one plain issue for %s", async (_name, response) => {
    const { api } = client(response);
    expect(await saveQuestionSet(api, 12, validSet())).toEqual({ ok: false, kind: "invalid", status: 400, issues: [CANNOT_READ] });
  });

  it("gives one plain issue when the body of the 400 cannot be read", async () => {
    const response = json(400, badRequest({ Q_Age: ["Bad."] }));
    vi.spyOn(response, "text").mockRejectedValue(new Error("stream failed"));
    const { api } = client(() => response);
    expect(await saveQuestionSet(api, 12, validSet())).toEqual({ ok: false, kind: "invalid", status: 400, issues: [CANNOT_READ] });
  });

  it("gives an error status other than 400 without the body", async () => {
    const { api } = client(() => json(500, { Message: "Core text" }));
    expect(await saveQuestionSet(api, 12, validSet())).toEqual({ ok: false, kind: "http", status: 500 });
  });

  it("sends no call on live with the own login", async () => {
    const { api, fake } = client(() => json(200, {}), "live");
    expect(await saveQuestionSet(api, 12, validSet())).toEqual({ ok: false, kind: "read-only" });
    expect(fake.calls).toHaveLength(0);
  });

  it.each([0, -1, 1.5, Number.NaN, 2_147_483_648])("sends no call for the scheme id %s", async (id) => {
    const { api, fake } = client(() => json(200, {}));
    expect(await saveQuestionSet(api, id, validSet())).toEqual({ ok: false, kind: "bad-path" });
    expect(fake.calls).toHaveLength(0);
  });
});

describe("publishQuestionSet", () => {
  it("sends POST with no query and no body to the publish route", async () => {
    const set = validSet();
    const { api, fake } = client(() => json(200, set));
    const result = await publishQuestionSet(api, 12);
    expect(result).toEqual({ ok: true, status: 200, data: set });
    expect(fake.calls).toHaveLength(1);
    const [call] = fake.calls;
    expect(call.url).toBe(`${DEV}/questionsets/scheme/12:publish`);
    expect(call.init.method).toBe("POST");
    expect(call.init.body).toBeUndefined();
    expect(header(call.init, "content-type")).toBeUndefined();
  });

  it("gives a typed failure on an error status", async () => {
    const { api } = client(() => json(404, { Message: "Core text" }));
    expect(await publishQuestionSet(api, 12)).toEqual({ ok: false, kind: "http", status: 404 });
  });

  it("sends no call on live with the own login", async () => {
    const { api, fake } = client(() => json(200, {}), "live");
    expect(await publishQuestionSet(api, 12)).toEqual({ ok: false, kind: "read-only" });
    expect(fake.calls).toHaveLength(0);
  });

  it.each([0, -1, 1.5, Number.NaN, 2_147_483_648])("sends no call for the scheme id %s", async (id) => {
    const { api, fake } = client(() => json(200, {}));
    expect(await publishQuestionSet(api, id)).toEqual({ ok: false, kind: "bad-path" });
    expect(fake.calls).toHaveLength(0);
  });
});
