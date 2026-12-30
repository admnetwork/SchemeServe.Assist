import { describe, expect, it } from "vitest";
import { fakeFetch, json, type FetchHandler } from "../../test/fake-fetch";
import { createApiClient } from "./api";
import { createDataLookupFromFile, FROMFILE_TRIES, FROMFILE_WAIT_MS, LOOKUP_POST_MAX_BYTES, lookupBodyBytes, NOT_FINISHED_MESSAGE } from "./data-lookups";
import { openSession, StaleSessionError, type Session } from "./session";
import { bindToken } from "./token-access";

// Slice 10 Task 10: the create of a lookup from an uploaded file. Core reads the upload by its two ids
// (DataLookupsApi/Controllers/DataLookupsController.cs:34-55, Models/DataLookup.cs:106-112). It checks the status of the
// upload 10 times with no wait, and answers 400 "File hasn't finished uploading yet" before any create
// (BLL/DataLookupService.cs:41-73). Synthetic data only.

type Environment = "dev" | "labs" | "beta" | "live";

function makeSession(environment: Environment): Session {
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

function client(handler: FetchHandler, environment: Environment = "dev") {
  const fake = fakeFetch(handler);
  return { api: createApiClient(makeSession(environment), { fetch: fake.fetch }), fake };
}

const IDS = { correlationId: "5d1c9a2e-7b3f-4e8a-9c0d-1f2e3a4b5c6d", messageId: "8e2f4a6c-1d3b-4f5e-a7c9-0b1d2e3f4a5b" };

// Core's ProblemDetails for a BadRequestException (BaseApi/Middleware/BadRequestExceptionWriter.cs:58-73).
const notFinished = () => json(400, { title: "File hasn't finished uploading yet. Try again shortly", status: 400 });
const created = () => json(200, { dataLookupId: 80123, displayName: "Synth Rates", columns: [], rows: [] });

function recorder() {
  const waits: number[] = [];
  return { waits, wait: async (ms: number) => void waits.push(ms) };
}

describe("LOOKUP_POST_MAX_BYTES", () => {
  it("is 25 MB, under the server default of about 30 MB", () => {
    expect(LOOKUP_POST_MAX_BYTES).toBe(25 * 1024 * 1024);
  });

  it("measures a body as the UTF-8 bytes of its JSON text", () => {
    const body = { displayName: "Synth é", organiseDirectory: null, columns: [], rows: [] };
    const bytes = lookupBodyBytes(body);
    expect(new TextDecoder().decode(bytes)).toBe(JSON.stringify(body));
    expect(bytes.byteLength).toBe(JSON.stringify(body).length + 1);
  });
});

describe("createDataLookupFromFile", () => {
  it("sends the two upload ids to POST /datalookups/fromfile and gives the new id", async () => {
    const { api, fake } = client(() => created());
    const result = await createDataLookupFromFile(api, IDS, { wait: recorder().wait });
    expect(result).toMatchObject({ ok: true, data: { id: 80123 } });
    expect(fake.calls).toHaveLength(1);
    const call = fake.calls[0];
    expect(new URL(call.url).pathname).toBe("/datalookups/fromfile");
    expect(call.init.method).toBe("POST");
    expect(JSON.parse(String(call.init.body))).toEqual({ fileUploadCorrelationId: IDS.correlationId, fileUploadMessageId: IDS.messageId });
  });

  it("sends it again after the not-finished 400, with a wait before each new send", async () => {
    let sends = 0;
    const { api } = client(() => (++sends < 3 ? notFinished() : created()));
    const { waits, wait } = recorder();
    const result = await createDataLookupFromFile(api, IDS, { wait });
    expect(result).toMatchObject({ ok: true, data: { id: 80123 } });
    expect(sends).toBe(3);
    expect(waits).toEqual([FROMFILE_WAIT_MS, FROMFILE_WAIT_MS]);
    expect(FROMFILE_WAIT_MS).toBeGreaterThan(0);
  });

  it("stops after five sends that all get the not-finished 400", async () => {
    const { api, fake } = client(() => notFinished());
    const { waits, wait } = recorder();
    const result = await createDataLookupFromFile(api, IDS, { wait });
    expect(FROMFILE_TRIES).toBe(5);
    expect(result).toEqual({ ok: false, kind: "not-finished", tries: 5 });
    expect(fake.calls).toHaveLength(5);
    expect(waits).toHaveLength(4);
    expect(NOT_FINISHED_MESSAGE).toBe("File hasn't finished uploading yet");
  });

  it.each([
    ["another 400", () => json(400, { title: "DisplayName cannot be null.", status: 400 })],
    ["a 404", () => json(404, { title: "No file upload found with corresponding CorrelationId/MessageId", status: 404 })],
    ["a 500", () => json(500, {})],
    ["a 503", () => json(503, {})],
  ])("never sends again after %s", async (_name, reply) => {
    const { api, fake } = client(reply);
    const { waits, wait } = recorder();
    const result = await createDataLookupFromFile(api, IDS, { wait });
    expect(result.ok).toBe(false);
    expect(fake.calls).toHaveLength(1);
    expect(waits).toEqual([]);
  });

  it("gives Core's message of another 400 as an issue", async () => {
    const { api } = client(() => json(400, { title: "DisplayName cannot be null.", status: 400 }));
    const result = await createDataLookupFromFile(api, IDS, { wait: recorder().wait });
    expect(result).toEqual({ ok: false, kind: "invalid", status: 400, issues: [{ message: "DisplayName cannot be null." }] });
  });

  it("sends nothing for ids that are not Guids", async () => {
    const { api, fake } = client(() => created());
    const result = await createDataLookupFromFile(api, { correlationId: "", messageId: IDS.messageId }, { wait: recorder().wait });
    expect(result).toEqual({ ok: false, kind: "bad-path" });
    expect(fake.calls).toHaveLength(0);
  });

  it("sends nothing on live with the own login", async () => {
    const { api, fake } = client(() => created(), "live");
    const result = await createDataLookupFromFile(api, IDS, { wait: recorder().wait });
    expect(result.ok).toBe(false);
    expect(fake.calls).toHaveLength(0);
  });
});
