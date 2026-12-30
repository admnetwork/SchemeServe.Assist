import { afterEach, describe, expect, it, vi } from "vitest";
import attachRaw from "../../test/fixtures/documents/attach-reply.json?raw";
import uploadRaw from "../../test/fixtures/documents/upload-reply.json?raw";
import { fakeFetch, header, json, type FetchHandler } from "../../test/fake-fetch";
import { createApiClient } from "./api";
import {
  ATTACH_TRIES,
  ATTACH_WAIT_MS,
  attachToCaseRecord,
  caseDocumentsPath,
  PASTED_FILE_NAME,
  readCaseDocumentPage,
  uploadFile,
  uploadFileName,
} from "./documents";
import { openSession, StaleSessionError, type Session } from "./session";
import { bindToken } from "./token-access";

// Slice 5 Task 15: the upload and the attach. Synthetic data only. The fixtures copy the shape of the dev replies of
// requests 12 and 13, never their values.

const DEV = "https://api.dev.schemeserve.com";
const LIVE = "https://api.schemeserve.com";
const SIGNED_URL = "SYNTHETIC-SIGNED-URL-SECRET";

type Environment = "dev" | "labs" | "beta" | "live";

function makeSession(environment: Environment, readOnly = false): Session {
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

function client(handler: FetchHandler, environment: Environment = "dev", readOnly = false) {
  const fake = fakeFetch(handler);
  const api = createApiClient(makeSession(environment, readOnly), { fetch: fake.fetch });
  return { api, fake };
}

function uploadReply(): Record<string, unknown> {
  return JSON.parse(uploadRaw) as Record<string, unknown>;
}

function attachReply(): Record<string, unknown> {
  return JSON.parse(attachRaw) as Record<string, unknown>;
}

const IDS = { correlationId: "5d1c9a2e-7b3f-4e8a-9c0d-1f2e3a4b5c6d", messageId: "8e2f4a6c-1d3b-4f5e-a7c9-0b1d2e3f4a5b" };

// Core's body for the not-ready 503 (DocumentsApi/BLL/DocumentsService.cs:209-211, BaseApi/Middleware/ExceptionWriter.cs).
function notReady(): Response {
  return json(503, { Message: "The document is not yet available. Please try again later.", StatusCode: 503 });
}

const NO_WAIT = { waitMs: 0 };

afterEach(() => {
  vi.restoreAllMocks();
});

describe("uploadFile", () => {
  it("sends the raw file once with its file-name header, and reads the two ids", async () => {
    const { api, fake } = client(() => json(202, uploadReply()));
    const content = new Blob(["Synthetic submission text"], { type: "text/plain" });
    const result = await uploadFile(api, { name: "synthetic-submission.md", content });
    expect(result).toEqual({ ok: true, status: 202, data: IDS });
    expect(fake.calls).toHaveLength(1);
    const [call] = fake.calls;
    expect(call!.url).toBe(`${DEV}/fileuploads/upload`);
    expect(call!.init.method).toBe("POST");
    expect(header(call!.init, "authorization")).toBe("Bearer t-1");
    expect(header(call!.init, "file-name")).toBe("synthetic-submission.md");
    expect(header(call!.init, "content-type")).toBe("application/octet-stream");
    // The body is the raw file, not JSON.
    expect(call!.init.body).toBeInstanceOf(Blob);
    expect(await (call!.init.body as Blob).text()).toBe("Synthetic submission text");
  });

  it("keeps only the two ids of the reply", async () => {
    const { api } = client(() => json(202, uploadReply()));
    const result = await uploadFile(api, { name: "a.txt", content: new Blob(["x"]) });
    expect(result.ok && Object.keys(result.data)).toEqual(["correlationId", "messageId"]);
  });

  it.each([
    ["no messageId", { correlationId: IDS.correlationId }],
    ["an id that is not a Guid", { ...IDS, messageId: "not-a-guid" }],
    ["a list", []],
  ])("gives bad-json for a reply with %s", async (_name, body) => {
    const { api } = client(() => json(202, body));
    const result = await uploadFile(api, { name: "a.txt", content: new Blob(["x"]) });
    expect(result).toEqual({ ok: false, kind: "bad-json", status: 202 });
  });

  it("does not send it again after a failure", async () => {
    const { api, fake } = client(() => json(503, {}));
    const result = await uploadFile(api, { name: "a.txt", content: new Blob(["x"]) });
    expect(result.ok).toBe(false);
    expect(fake.calls).toHaveLength(1);
  });

  it.each([
    ["live with the own login", "live", false],
    ["a read-only session", "dev", true],
  ] as const)("sends nothing on %s", async (_name, environment, readOnly) => {
    const { api, fake } = client(() => json(202, uploadReply()), environment, readOnly);
    const result = await uploadFile(api, { name: "a.txt", content: new Blob(["x"]) });
    expect(result).toEqual({ ok: false, kind: "read-only" });
    expect(fake.calls).toHaveLength(0);
  });

  it("refuses a name that a header cannot carry, before any call", async () => {
    const { api, fake } = client(() => json(202, uploadReply()));
    const result = await uploadFile(api, { name: "café—menu.txt", content: new Blob(["x"]) });
    expect(result).toEqual({ ok: false, kind: "bad-path" });
    expect(fake.calls).toHaveLength(0);
  });
});

describe("uploadFileName", () => {
  it("keeps a plain name as the person dropped it", () => {
    expect(uploadFileName("Synthetic Holdings submission.md")).toBe("Synthetic Holdings submission.md");
  });

  it("replaces each character that a header or Core refuses with _", () => {
    expect(uploadFileName("café — menu.txt")).toBe("caf_ _ menu.txt");
    expect(uploadFileName('a/b\\c:d*e?f"g<h>i|j.txt')).toBe("a_b_c_d_e_f_g_h_i_j.txt");
    expect(uploadFileName("tab\there.txt")).toBe("tab_here.txt");
  });

  it("trims spaces and dots at the ends, as Core does, and gives the fixed name for nothing left", () => {
    expect(uploadFileName("  .notes.md. ")).toBe("notes.md");
    expect(uploadFileName(" ... ")).toBe(PASTED_FILE_NAME);
  });

  it("keeps at most 255 characters", () => {
    expect(uploadFileName(`${"a".repeat(300)}.txt`)).toHaveLength(255);
  });

  it("names pasted text with a fixed name that has an extension", () => {
    expect(PASTED_FILE_NAME).toMatch(/^[a-z-]+\.txt$/);
  });
});

describe("attachToCaseRecord", () => {
  it("sends one POST to /documents/ with template 0, the record id, the upload ids, and the visibility", async () => {
    const { api, fake } = client(() => json(200, attachReply()));
    await attachToCaseRecord(api, { upload: IDS, caseRecordId: 920001, visibleToAgentsAndClients: true }, NO_WAIT);
    expect(fake.calls).toHaveLength(1);
    const [call] = fake.calls;
    expect(call!.url).toBe(`${DEV}/documents/`);
    expect(call!.init.method).toBe("POST");
    expect(header(call!.init, "content-type")).toBe("application/json");
    expect(JSON.parse(String(call!.init.body))).toEqual({
      correlationId: IDS.correlationId,
      messageId: IDS.messageId,
      caseRecordId: 920001,
      documentTemplateId: 0,
      visibleToAgentsAndClients: true,
    });
  });

  it("sends visibleToAgentsAndClients false when the person unticked it", async () => {
    const { api, fake } = client(() => json(200, { ...attachReply(), visibleToSubAccount: false }));
    await attachToCaseRecord(api, { upload: IDS, caseRecordId: 920001, visibleToAgentsAndClients: false }, NO_WAIT);
    expect(JSON.parse(String(fake.calls[0]!.init.body)).visibleToAgentsAndClients).toBe(false);
  });

  it("gives the document without the signed fileUrl", async () => {
    const { api } = client(() => json(200, attachReply()));
    const result = await attachToCaseRecord(api, { upload: IDS, caseRecordId: 920001, visibleToAgentsAndClients: true }, NO_WAIT);
    expect(result).toEqual({
      ok: true,
      status: 200,
      data: {
        documentId: 830001,
        caseRecordId: 920001,
        fileName: "synthetic-submission.md",
        fileExtension: "md",
        fileSizeInBytes: 86,
        visibleToSubAccount: true,
      },
    });
    expect(JSON.stringify(result)).not.toContain(SIGNED_URL);
    expect(JSON.stringify(result)).not.toContain("fileUrl");
  });

  it("gives bad-json for a 200 with no document id, and keeps no text of the reply", async () => {
    const { api } = client(() => json(200, { fileUrl: `https://x.invalid/?sig=${SIGNED_URL}` }));
    const result = await attachToCaseRecord(api, { upload: IDS, caseRecordId: 920001, visibleToAgentsAndClients: true }, NO_WAIT);
    expect(result).toEqual({ ok: false, kind: "bad-json", status: 200 });
  });

  it("sends it again after Core's not-ready 503, then gives the document", async () => {
    let calls = 0;
    const { api, fake } = client(() => (++calls === 1 ? notReady() : json(200, attachReply())));
    const waits: number[] = [];
    const wait = async (ms: number) => {
      waits.push(ms);
    };
    const result = await attachToCaseRecord(api, { upload: IDS, caseRecordId: 920001, visibleToAgentsAndClients: true }, { waitMs: 1500, wait });
    expect(result.ok).toBe(true);
    expect(fake.calls).toHaveLength(2);
    // A fixed back-off before each new send.
    expect(waits).toEqual([1500]);
    expect(fake.calls[1]!.init.body).toBe(fake.calls[0]!.init.body);
  });

  it("stops at the limit of tries and says that the upload was not ready", async () => {
    const { api, fake } = client(() => notReady());
    const waits: number[] = [];
    const wait = async (ms: number) => {
      waits.push(ms);
    };
    const result = await attachToCaseRecord(api, { upload: IDS, caseRecordId: 920001, visibleToAgentsAndClients: true }, { waitMs: 1500, wait });
    expect(result).toEqual({ ok: false, kind: "not-ready", tries: ATTACH_TRIES });
    expect(fake.calls).toHaveLength(ATTACH_TRIES);
    expect(waits).toEqual(Array(ATTACH_TRIES - 1).fill(1500));
  });

  it.each([
    ["a 503 with no message from Core", () => json(503, {})],
    ["a 503 with another message", () => json(503, { Message: "Synthetic gateway message" })],
    ["a 500", () => json(500, { Message: "Synthetic server message" })],
    ["a 502", () => new Response("bad gateway", { status: 502 })],
  ])("does not send it again after %s", async (_name, reply) => {
    const { api, fake } = client(reply);
    const result = await attachToCaseRecord(api, { upload: IDS, caseRecordId: 920001, visibleToAgentsAndClients: true }, NO_WAIT);
    expect(result.ok).toBe(false);
    expect(fake.calls).toHaveLength(1);
  });

  it("does not send it again after a network failure", async () => {
    const { api, fake } = client(() => {
      throw new TypeError("network");
    });
    const result = await attachToCaseRecord(api, { upload: IDS, caseRecordId: 920001, visibleToAgentsAndClients: true }, NO_WAIT);
    expect(result).toEqual({ ok: false, kind: "network" });
    expect(fake.calls).toHaveLength(1);
  });

  it("gives Core's message for a 400, and no other text of the body", async () => {
    const { api } = client(() => json(400, { title: "The Case Record with ID 920001 does not exist.", errors: { x: ["secret"] } }));
    const result = await attachToCaseRecord(api, { upload: IDS, caseRecordId: 920001, visibleToAgentsAndClients: true }, NO_WAIT);
    expect(result).toEqual({ ok: false, kind: "http", status: 400, message: "The Case Record with ID 920001 does not exist." });
  });

  it.each([
    ["live with the own login", "live", false],
    ["a read-only session", "beta", true],
  ] as const)("sends nothing on %s", async (_name, environment, readOnly) => {
    const { api, fake } = client(() => json(200, attachReply()), environment, readOnly);
    const result = await attachToCaseRecord(api, { upload: IDS, caseRecordId: 920001, visibleToAgentsAndClients: true }, NO_WAIT);
    expect(result).toEqual({ ok: false, kind: "read-only" });
    expect(fake.calls).toHaveLength(0);
  });

  it.each([0, -1, 1.5, 2_147_483_648])("refuses record id %s before any call", async (id) => {
    const { api, fake } = client(() => json(200, attachReply()));
    const result = await attachToCaseRecord(api, { upload: IDS, caseRecordId: id, visibleToAgentsAndClients: true }, NO_WAIT);
    expect(result).toEqual({ ok: false, kind: "bad-path" });
    expect(fake.calls).toHaveLength(0);
  });

  it("writes no log line", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((name) => vi.spyOn(console, name).mockImplementation(() => {}));
    const { api } = client(() => json(200, attachReply()));
    await attachToCaseRecord(api, { upload: IDS, caseRecordId: 920001, visibleToAgentsAndClients: true }, NO_WAIT);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
});

describe("the live base", () => {
  it("is not a target of either route with the own login", async () => {
    const { api, fake } = client(() => json(200, {}), "live");
    await uploadFile(api, { name: "a.txt", content: new Blob(["x"]) });
    await attachToCaseRecord(api, { upload: IDS, caseRecordId: 920001, visibleToAgentsAndClients: true }, NO_WAIT);
    expect(fake.calls.some((call) => call.url.startsWith(LIVE))).toBe(false);
  });
});

describe("the retry values", () => {
  // A change of either value changes how long a person waits for "outcome unknown": up to 4 waits of 2 seconds.
  it("sends at most 5 times, with a fixed wait of 2000 ms", () => {
    expect(ATTACH_TRIES).toBe(5);
    expect(ATTACH_WAIT_MS).toBe(2000);
  });
});

// Slice 7 Task 21: one page of the documents on a case. GET /documents/?Cases={id} with paging
// (DocumentsApi/Controllers/DocumentsController.cs:31-34). A list item has no file name and no file link
// (DocumentsApi/Models/DocumentListItem.cs:13-30). Synthetic values only.
describe("readCaseDocumentPage", () => {
  const CASE_ID = 620001;

  function item(documentId: number, fields: Record<string, unknown> = {}) {
    return {
      documentId,
      caseId: CASE_ID,
      caseRecordId: 790001,
      schemeId: 55,
      claimId: 0,
      type: "Synthetic schedule",
      generatedAtStatus: "Quotation",
      createdDate: "2026-11-30T10:15:00",
      modifiedLastDate: "2026-11-30T10:15:00",
      documentTemplateId: 31,
      accountId: 7,
      masterAccountId: 7,
      clientId: 5,
      visibleToSubAccount: false,
      ...fields,
    };
  }

  function listPage(items: unknown[], totalItemCount = items.length) {
    return { skip: 0, size: 50, sortBy: "DocumentId", sortDirection: "ASC", totalItemCount, items };
  }

  it("names the list of the case as its source path", () => {
    expect(caseDocumentsPath(CASE_ID)).toBe("/documents/?Cases=620001");
  });

  it("reads one page of the list of the case with GET, sorted by id, and keeps the fields that the card shows", async () => {
    const { api, fake } = client(() => json(200, listPage([item(830001), item(830002, { documentTemplateId: 0, type: null, generatedAtStatus: null, createdDate: null })], 2)));
    const result = await readCaseDocumentPage(api, CASE_ID, 50, 50);
    expect(fake.calls.map((call) => [call.init.method, call.url])).toEqual([
      ["GET", `${DEV}/documents/?Cases=620001&Skip=50&Size=50&SortBy=DocumentId&SortDirection=ASC`],
    ]);
    expect(result).toEqual({
      ok: true,
      status: 200,
      data: {
        total: 2,
        items: [
          { documentId: 830001, type: "Synthetic schedule", generatedAtStatus: "Quotation", createdDate: "2026-11-30T10:15:00", documentTemplateId: 31 },
          { documentId: 830002, type: null, generatedAtStatus: null, createdDate: null, documentTemplateId: 0 },
        ],
      },
    });
  });

  it("reads the list on live, because it is a GET", async () => {
    const { api, fake } = client(() => json(200, listPage([item(830001)])), "live");
    const result = await readCaseDocumentPage(api, CASE_ID, 0, 50);
    expect(result.ok).toBe(true);
    expect(fake.calls.map((call) => call.url)).toEqual([`${LIVE}/documents/?Cases=620001&Skip=0&Size=50&SortBy=DocumentId&SortDirection=ASC`]);
  });

  it.each([
    ["an item with no id", { documentId: undefined }],
    ["an item of another case", { caseId: 620002 }],
  ])("gives bad-json for %s", async (_name, fields) => {
    const { api } = client(() => json(200, listPage([item(830001), item(830002, fields)])));
    expect(await readCaseDocumentPage(api, CASE_ID, 0, 50)).toEqual({ ok: false, kind: "bad-json", status: 200 });
  });

  it.each<[string, number, number, number]>([
    ["a case id of 0", 0, 0, 50],
    ["a case id that is not whole", 1.5, 0, 50],
    ["a negative skip", CASE_ID, -1, 50],
    ["a size of 0", CASE_ID, 0, 0],
    ["a size above 100", CASE_ID, 0, 101],
  ])("sends nothing for %s", async (_name, caseId, skip, size) => {
    const { api, fake } = client(() => json(200, listPage([])));
    expect(await readCaseDocumentPage(api, caseId, skip, size)).toEqual({ ok: false, kind: "bad-path" });
    expect(fake.calls).toHaveLength(0);
  });

  it("keeps no file link and sends no other request, even when the reply holds one", async () => {
    const { api, fake } = client(() => json(200, listPage([item(830001, { fileUrl: SIGNED_URL })])));
    const result = await readCaseDocumentPage(api, CASE_ID, 0, 50);
    expect(JSON.stringify(result)).not.toContain(SIGNED_URL);
    expect(fake.calls).toHaveLength(1);
  });
});
