import { NOT_SENT_FAILURES, type ApiClient, type ApiFailureKind } from "../../client/api";
import { ATTACH_WAIT_MS, attachToCaseRecord, PASTED_FILE_NAME, uploadFile, uploadFileName, type AttachResult, type UploadFile, type UploadIds } from "../../client/documents";
import { PASTED_REQUEST_NAME, type OriginalFile, type Submission } from "../../domain/ingest/submission";
import type { StepOutcome } from "../useConfirm";

// Step 2 of a new business proposal: attach the submission to the new case record (plan Task 15, artboards S06 and
// S08). The step runner calls it after the person's Confirm, and only when step 1 is "done" or "held": a held quote has
// a record too (Nic, 2026-11-27).
// 1. Send POST /fileuploads/upload once (uploadFile). It is never sent again.
// 2. Send POST /documents/ with the two upload ids and the record id from step 1 (attachToCaseRecord). Only Core's
//    not-ready 503 gets a new send, up to ATTACH_TRIES sends. documents.ts gives the rule and its source.
// 3. Compare the document in the reply with what the step sent: the record, the file name, and the visibility. The
//    result says which differ. The rows do not join the read-back table, which holds the quote answers only.
// The reply's signed fileUrl never reaches this file: documents.ts drops it. Nothing here writes to browser storage or a
// log.

export const ATTACH_STEP_TEXT = {
  attached: (fileName: string, caseRecordId: number, documentId: number) => `File ${fileName} is on record ${caseRecordId}, document ${documentId}.`,
  visible: "Visible to agents and clients.",
  hidden: "Not visible to agents and clients.",
  matches: "Read-back: the document holds the record, the file name, and the visibility that Assist sent.",
  differs: (fields: readonly string[]) => `Read-back: the document differs from what Assist sent in ${fields.join(", ")}.`,
  noRecord: "Assist has no record id from step 1, so it sent nothing.",
  uploadNotSent: "Assist did not send the upload. No file is on the case.",
  uploadFailed: "Assist could not upload the file, so it did not attach it. No file is on the case.",
  notSent: "Assist did not send the attach. No file is on the case.",
  refused: (status: number) => `SchemeServe refused the attach with status ${status}. No file is on the case.`,
  notReady: (tries: number) =>
    `The platform did not have the uploaded file ready after ${tries} tries. Check the documents of the case before you attach the file again.`,
  unclear: "The platform may have attached the file. Check the documents of the case before you attach it again.",
  uploadIds: (ids: UploadIds) => `Upload correlation id ${ids.correlationId}, message id ${ids.messageId}.`,
  said: (message: string) => `SchemeServe said: ${message}`,
} as const;

// The file that the upload sends, under the submission's own name. With the original bytes of a dropped file, such as a
// PDF or a DOCX, it sends those bytes under the dropped name. Without them it sends the text as Assist read it, in
// UTF-8: a dropped .txt or .md keeps its name, and pasted text has the fixed name. For an edited submission, the first text
// is the original.
// The file name of the transcript of a bundle (Task 18f). A bundle has no original file, so the attach uploads its
// transcript, with the file headers, in UTF-8.
export const BUNDLE_FILE_NAME = "submission-bundle.txt";

// The file name of a pasted quote request.
export const PASTED_REQUEST_FILE_NAME = "pasted-quote-request.json";

export function submissionFile(submission: Submission, original?: OriginalFile): UploadFile {
  // An edited paste has its first text as the original. It keeps the fixed name.
  if (original !== undefined) return { name: submission.kind === "pasted" ? PASTED_FILE_NAME : uploadFileName(original.name), content: original };
  if (submission.kind === "bundle") return { name: BUNDLE_FILE_NAME, content: new Blob([submission.text], { type: "text/plain" }) };
  // A quote request keeps its .json name. A pasted one gets a fixed name.
  if (submission.kind === "quote-request") {
    const name = submission.name === PASTED_REQUEST_NAME ? PASTED_REQUEST_FILE_NAME : uploadFileName(submission.name);
    return { name, content: new Blob([submission.text], { type: "application/json" }) };
  }
  const name = submission.kind === "pasted" ? PASTED_FILE_NAME : uploadFileName(submission.name);
  return { name, content: new Blob([submission.text], { type: "text/plain" }) };
}

export type AttachStepInput = {
  api: ApiClient;
  file: UploadFile;
  // The record id from the result of step 1. Undefined when step 1 gave none.
  caseRecordId: () => number | undefined;
  visibleToAgentsAndClients: boolean;
};

function failed(lines: string[]): StepOutcome {
  return { state: "failed", message: lines.join("\n") };
}

function unknown(lines: string[]): StepOutcome {
  return { state: "outcome unknown", message: lines.join("\n") };
}

// The names of the fields of the document that differ from what the step sent.
function differences(result: Extract<AttachResult, { ok: true }>, sent: { caseRecordId: number; fileName: string; visible: boolean }): string[] {
  const document = result.data;
  const fields: string[] = [];
  if (document.caseRecordId !== sent.caseRecordId) fields.push("the record");
  if (document.fileName !== sent.fileName) fields.push("the file name");
  if (document.visibleToSubAccount !== sent.visible) fields.push("the visibility");
  return fields;
}

// The message of the one 400 that comes only before Core writes the document row: the status read of the upload
// (DocumentsApi/DAL/DocumentsData.cs:136-146, called through DocumentsService.cs:67-71 and :202-211).
const STATUS_READ_REFUSAL = "Document does not exist";

// True for a 4xx that Core sends only before it writes the document row at DocumentsApi/BLL/DocumentsService.cs:82.
// - 403: the create check in BaseApi/Controllers/CrudController.cs:158-161, before _service.Create at :182.
// - 404: the read of the uploaded file, DocumentsApi/DAL/DocumentsData.cs:149-153, called at DocumentsService.cs:73.
// - 400 with STATUS_READ_REFUSAL only. Every other 400 can come after the row: the read again at DocumentsService.cs:101
//   goes through DocumentsData.GetSingle and GetDocument (DocumentsData.cs:234-241, :61-63) to GetCaseRecord, which
//   turns any failure into the 400 "The Case Record with ID {id} does not exist" (DocumentsData.cs:171-181). The check
//   before the row at DocumentsService.cs:35 gives the same message, so the message cannot tell them apart.
// Each other 4xx, 401 included, can come after the row or from elsewhere, so it gives "outcome unknown".
function comesBeforeTheRow(status: number, message: string | undefined): boolean {
  if (status === 403 || status === 404) return true;
  return status === 400 && message === STATUS_READ_REFUSAL;
}

// It never throws. A throw after the upload is a reply with no clear answer, so the result is unknown.
export async function attachStep({ api, file, caseRecordId, visibleToAgentsAndClients }: AttachStepInput): Promise<StepOutcome> {
  const recordId = caseRecordId();
  if (recordId === undefined) return { state: "not run", message: ATTACH_STEP_TEXT.noRecord };
  let upload: Awaited<ReturnType<typeof uploadFile>>;
  try {
    upload = await uploadFile(api, file);
  } catch {
    return failed([ATTACH_STEP_TEXT.uploadFailed]);
  }
  // An upload that failed stores at most a file that no case names, so the case has no file.
  if (!upload.ok) return failed([NOT_SENT_FAILURES.has(upload.kind) ? ATTACH_STEP_TEXT.uploadNotSent : ATTACH_STEP_TEXT.uploadFailed]);
  const ids = upload.data;
  let result: AttachResult;
  try {
    result = await attachToCaseRecord(api, { upload: ids, caseRecordId: recordId, visibleToAgentsAndClients }, { waitMs: ATTACH_WAIT_MS });
  } catch {
    return unknown([ATTACH_STEP_TEXT.unclear, ATTACH_STEP_TEXT.uploadIds(ids)]);
  }
  if (result.ok) {
    const differs = differences(result, { caseRecordId: recordId, fileName: file.name, visible: visibleToAgentsAndClients });
    const lines = [
      ATTACH_STEP_TEXT.attached(result.data.fileName, result.data.caseRecordId, result.data.documentId),
      result.data.visibleToSubAccount ? ATTACH_STEP_TEXT.visible : ATTACH_STEP_TEXT.hidden,
      differs.length === 0 ? ATTACH_STEP_TEXT.matches : ATTACH_STEP_TEXT.differs(differs),
    ];
    return { state: "done", message: lines.join("\n"), check: differs.length === 0 ? "matches" : "differs" };
  }
  if (result.kind === "not-ready") return unknown([ATTACH_STEP_TEXT.notReady(result.tries), ATTACH_STEP_TEXT.uploadIds(ids)]);
  if (NOT_SENT_FAILURES.has(result.kind as ApiFailureKind)) return failed([ATTACH_STEP_TEXT.notSent]);
  const message = result.kind === "http" && "message" in result ? result.message : undefined;
  if (result.kind === "http" && result.status !== undefined && comesBeforeTheRow(result.status, message)) {
    const lines = [ATTACH_STEP_TEXT.refused(result.status)];
    if (message !== undefined) lines.push(ATTACH_STEP_TEXT.said(message));
    return failed(lines);
  }
  const lines = [ATTACH_STEP_TEXT.unclear, ATTACH_STEP_TEXT.uploadIds(ids)];
  if (message !== undefined) lines.push(ATTACH_STEP_TEXT.said(message));
  return unknown(lines);
}
