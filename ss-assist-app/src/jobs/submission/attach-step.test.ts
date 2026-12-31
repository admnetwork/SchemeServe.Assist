import { describe, expect, it } from "vitest";
import { fakeFetch, json, tokenResponse, type FetchHandler } from "../../../test/fake-fetch";
import { createApiClient } from "../../client/api";
import { signIn } from "../../client/auth";
import { PASTED_FILE_NAME } from "../../client/documents";
import { editedSubmission, pastedSubmission, readSubmission, type Submission } from "../../domain/ingest/submission";
import { ATTACH_STEP_TEXT, attachStep, BUNDLE_FILE_NAME, submissionFile } from "./attach-step";

// Slice 5 Task 15, review R1 and R2. Synthetic data only.

const DEV = "https://api.dev.schemeserve.com";
const RECORD_ID = 920001;
const IDS = { correlationId: "5d1c9a2e-7b3f-4e8a-9c0d-1f2e3a4b5c6d", messageId: "8e2f4a6c-1d3b-4f5e-a7c9-0b1d2e3f4a5b" };

// A session from the tool's own login on dev. The upload answers 202 with the ids. The attach answers as the test says.
async function client(attach: FetchHandler) {
  const fake = fakeFetch((url, init) => {
    if (url.endsWith("/auth/token") || url.endsWith("/auth/refresh")) return tokenResponse();
    return url === `${DEV}/fileuploads/upload` ? json(202, IDS) : attach(url, init);
  });
  const result = await signIn({ environment: "dev", username: "synthetic", password: "pw", accountId: 7 }, { fetch: fake.fetch });
  if (!result.ok) throw new Error(`sign-in failed: ${result.kind}`);
  return { api: createApiClient(result.session, { fetch: fake.fetch }), fake };
}

const TEXT_SUBMISSION: Submission = { name: "synthetic-submission.md", kind: "markdown", text: "Synthetic text", characters: 14 };

async function run(attach: FetchHandler) {
  const { api, fake } = await client(attach);
  const file = submissionFile(TEXT_SUBMISSION);
  const outcome = await attachStep({ api, file, caseRecordId: () => RECORD_ID, visibleToAgentsAndClients: true });
  return { outcome, fake };
}

describe("attachStep, a 4xx from POST /documents/", () => {
  it("gives failed for the 400 that comes only before the document row: Document does not exist", async () => {
    // DocumentsApi/DAL/DocumentsData.cs:145, from the status read of the upload, before DocumentsService.cs:82.
    const { outcome } = await run(() => json(400, { title: "Document does not exist", status: 400 }));
    expect(outcome.state).toBe("failed");
  });

  it("gives outcome unknown with the upload ids for the 400 of the case record read, which can come after the row", async () => {
    // DocumentsData.cs:171-181. Core reads the case record at DocumentsService.cs:35, and again after the save at :101
    // (DocumentsData.cs:63). Both give the same message.
    const { outcome } = await run(() => json(400, { title: `The Case Record with ID ${RECORD_ID} does not exist.`, status: 400 }));
    expect(outcome.state).toBe("outcome unknown");
    expect(outcome.message).toContain(ATTACH_STEP_TEXT.uploadIds(IDS));
  });

  it("gives outcome unknown for a 400 with no message", async () => {
    const { outcome } = await run(() => new Response("", { status: 400 }));
    expect(outcome.state).toBe("outcome unknown");
    expect(outcome.message).toContain(ATTACH_STEP_TEXT.uploadIds(IDS));
  });

  it("gives failed for a 403, which comes before the service runs", async () => {
    // BaseApi/Controllers/CrudController.cs:158-161, before _service.Create at :182.
    const { outcome } = await run(() => json(403, "Auth to create Document forbidden"));
    expect(outcome.state).toBe("failed");
  });

  it("gives failed for a 404, which comes only from the read of the uploaded file before the row", async () => {
    // DocumentsApi/DAL/DocumentsData.cs:149-153, called at DocumentsService.cs:73, before :82.
    const { outcome } = await run(() => json(404, { Message: "The blob file could not be found." }));
    expect(outcome.state).toBe("failed");
  });

  it("gives outcome unknown for another 4xx", async () => {
    const { outcome } = await run(() => json(409, {}));
    expect(outcome.state).toBe("outcome unknown");
  });
});

describe("submissionFile", () => {
  it("names pasted text with the fixed name, and sends its text", async () => {
    const file = submissionFile({ name: "Pasted text", kind: "pasted", text: "Synthetic pasted", characters: 16 });
    expect(file.name).toBe(PASTED_FILE_NAME);
    expect(await file.content.text()).toBe("Synthetic pasted");
  });

  it("sends the transcript of a bundle under the fixed bundle name (Task 18f)", async () => {
    const file = submissionFile({ name: "Bundle of 2 files", kind: "bundle", text: "File 1: a.txt\nSynthetic", characters: 22, files: [] });
    expect(file.name).toBe(BUNDLE_FILE_NAME);
    expect(BUNDLE_FILE_NAME).toBe("submission-bundle.txt");
    expect(await file.content.text()).toBe("File 1: a.txt\nSynthetic");
  });

  it("keeps the dropped name, and sends the text when no original bytes are given", async () => {
    const file = submissionFile(TEXT_SUBMISSION);
    expect(file.name).toBe("synthetic-submission.md");
    expect(await file.content.text()).toBe("Synthetic text");
  });

  it("sends the original bytes, with their type, when the drop gives them", async () => {
    const bytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x00, 0xff]);
    const original = Object.assign(new Blob([bytes], { type: "application/pdf" }), { name: "synthetic submission.pdf" });
    const file = submissionFile({ ...TEXT_SUBMISSION, name: "synthetic submission.pdf" }, original);
    expect(file.name).toBe("synthetic submission.pdf");
    expect(file.content.type).toBe("application/pdf");
    expect(new Uint8Array(await file.content.arrayBuffer())).toEqual(bytes);
  });

  // Slice 19 Task 26: the case gets what the broker sent, and not the edits of the person.
  it.each([
    [readSubmission("broker.md", "First words"), "broker.md"],
    [pastedSubmission("First words"), PASTED_FILE_NAME],
  ])("sends the first text of an edited submission (%#)", async (first, name) => {
    const edited = first.ok && editedSubmission(first.submission, "Changed words");
    if (!edited || !edited.ok) throw new Error("not read");
    const file = submissionFile(edited.submission, edited.submission.original);
    expect([file.name, await file.content.text()]).toEqual([name, "First words"]);
  });

  it("uploads the original bytes", async () => {
    const bytes = new Uint8Array([1, 2, 3, 250]);
    const original = Object.assign(new Blob([bytes], { type: "application/octet-stream" }), { name: "synthetic.docx" });
    const { api, fake } = await client(() => json(200, {}));
    await attachStep({ api, file: submissionFile(TEXT_SUBMISSION, original), caseRecordId: () => RECORD_ID, visibleToAgentsAndClients: true });
    const upload = fake.calls.find((call) => call.url === `${DEV}/fileuploads/upload`)!;
    expect(new Headers(upload.init.headers).get("file-name")).toBe("synthetic.docx");
    expect(new Uint8Array(await (upload.init.body as Blob).arrayBuffer())).toEqual(bytes);
  });
});
