import { REQUEST_ID } from "../domain/quote/quote-answers";
import { RawFile, type ApiClient, type ApiResult } from "./api";
import { coreMessage } from "./core-message";
import { MAX_PAGE_SIZE, readListPage, type ListPage } from "./paged-list";
import type { RefusedWithMessage } from "./quote";
import { isId } from "./schemes";

// The attach calls of slice 5 Task 15. Both are writes, in WRITE_ROUTES in allowlist.ts, so canWrite refuses them on
// live, on a read-only session, and on an unknown base. The browser sends them with the user's own token.
//
// 1. uploadFile: POST /fileuploads/upload with the raw file and its name in the file-name header
//    (FileUploadsApi/Controllers/FileUploadsController.cs:37-66). Core stores the file and a status row, and answers 202
//    with a TraceIdentifier: correlationId, correlationUri, messageId, messageUri (BaseApi/Models/TraceIdentifier.cs:6-24).
//    Core checks no extension and no size (FileUploadsApi/BLL/FileUploadsService.cs:66-70, :198-210).
// 2. attachToCaseRecord: POST /documents/ with a DocumentInput (DocumentsApi/Models/Document.cs:30-37). With
//    DocumentTemplateId 0, Core takes the uploaded file by its two ids (DocumentsApi/BLL/DocumentsService.cs:53-80).
//    VisibleToAgentsAndClients becomes VisibleToSubAccount of the document (DocumentsService.cs:47). Core answers 200
//    with the document read again (DocumentsService.cs:101), which holds a signed fileUrl
//    (DocumentsApi/DAL/DocumentsData.cs:69-74). Assist drops fileUrl in the parse below. It never logs, stores, or shows it.
//
// The retry rule. Core answers 503 "The document is not yet available" when the status row of the upload is not Complete
// (DocumentsService.cs:202-211, DocumentsData.cs:136-147). That check runs before Core writes the document row
// (DocumentsService.cs:67-71 before :82). So a 503 with that message means that no document exists, and a new send
// cannot make a second document. Only that 503 gets a new send, after a fixed wait, up to ATTACH_TRIES sends. Any other
// failure is never sent again: a 500 can come after the document row exists (DocumentsService.cs:93-98), and a 503
// from a proxy has no message from Core. At the limit the caller shows "outcome unknown".

// The name of a pasted submission, which has no file name of its own. The extension gives Core a file kind.
export const PASTED_FILE_NAME = "pasted-submission.txt";

// The sends of one attach at most, the first one included.
export const ATTACH_TRIES = 5;
// The fixed wait before each new send after the not-ready 503.
export const ATTACH_WAIT_MS = 2000;

// Core's file name limit (FileUploadsApi/BLL/FileNameHelper.cs:12, :28-31).
const MAX_FILE_NAME = 255;

// The characters that Core replaces (FileNameHelper.cs:14-15, :23). Assist also replaces each character outside
// printable ASCII, because a header carries ASCII only.
const REPLACED = /[^\x20-\x7e]|[\\/:*?"<>|]/g;

// The name that the upload sends: the name as the person dropped it, with the same changes as Core's Sanitize
// (FileNameHelper.cs:17-38). A name with nothing left gives the fixed name.
export function uploadFileName(name: string): string {
  const replaced = name.trim().replace(REPLACED, "_").slice(0, MAX_FILE_NAME);
  const trimmed = replaced.replace(/^[ .]+|[ .]+$/g, "");
  return trimmed === "" ? PASTED_FILE_NAME : trimmed;
}

// timeoutMs replaces the time limit of a write for this upload (RawFile in api.ts).
export type UploadFile = { name: string; content: Blob; timeoutMs?: number };

// The two ids of an upload. The attach names the file by them.
export type UploadIds = { correlationId: string; messageId: string };

function isGuid(value: unknown): value is string {
  return typeof value === "string" && REQUEST_ID.test(value);
}

// Sends the file once. It never sends it again after a failure. A 2xx reply without two Guids is bad-json.
export async function uploadFile(api: ApiClient, file: UploadFile): Promise<ApiResult<UploadIds>> {
  const result = await api.post("/fileuploads/upload", new RawFile(file.name, file.content, file.timeoutMs));
  if (!result.ok) return result;
  const data = result.data;
  if (typeof data !== "object" || data === null || Array.isArray(data)) return { ok: false, kind: "bad-json", status: result.status };
  const { correlationId, messageId } = data as Record<string, unknown>;
  if (!isGuid(correlationId) || !isGuid(messageId)) return { ok: false, kind: "bad-json", status: result.status };
  return { ok: true, status: result.status, data: { correlationId, messageId } };
}

export type AttachInput = { upload: UploadIds; caseRecordId: number; visibleToAgentsAndClients: boolean };

// The fields of the document that Assist keeps. fileUrl is not one of them.
export type AttachedDocument = {
  documentId: number;
  caseRecordId: number;
  fileName: string;
  fileExtension: string;
  fileSizeInBytes: number | null;
  visibleToSubAccount: boolean;
};

// The not-ready 503 lasted for every send.
export type NotReady = { ok: false; kind: "not-ready"; tries: number };

export type AttachResult = ApiResult<AttachedDocument> | RefusedWithMessage | NotReady;

export type AttachOptions = {
  waitMs?: number;
  tries?: number;
  // The wait itself. Tests give one that records the time.
  wait?: (ms: number) => Promise<void>;
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function documentOf(data: unknown): AttachedDocument | null {
  if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
  const record = data as Record<string, unknown>;
  const { documentId, caseRecordId, fileName, fileExtension, fileSizeInBytes, visibleToSubAccount } = record;
  if (!isId(documentId) || !isId(caseRecordId) || typeof fileName !== "string" || typeof visibleToSubAccount !== "boolean") return null;
  return {
    documentId,
    caseRecordId,
    fileName,
    fileExtension: typeof fileExtension === "string" ? fileExtension : "",
    fileSizeInBytes: typeof fileSizeInBytes === "number" && Number.isFinite(fileSizeInBytes) ? fileSizeInBytes : null,
    visibleToSubAccount,
  };
}

// The 503 of Core's not-ready check, by its message. A 503 without it may come from elsewhere, after the write.
function isNotReady(status: number, body: string | undefined): boolean {
  return status === 503 && /not yet available/i.test(coreMessage(body) ?? "");
}

// Puts the uploaded file on a case record, with DocumentTemplateId 0. See the retry rule above.
export async function attachToCaseRecord(api: ApiClient, input: AttachInput, options: AttachOptions = {}): Promise<AttachResult> {
  const { waitMs = ATTACH_WAIT_MS, tries = ATTACH_TRIES, wait = sleep } = options;
  const { upload, caseRecordId, visibleToAgentsAndClients } = input;
  if (!isId(caseRecordId) || !isGuid(upload.correlationId) || !isGuid(upload.messageId)) return { ok: false, kind: "bad-path" };
  const body = {
    correlationId: upload.correlationId,
    messageId: upload.messageId,
    caseRecordId,
    documentTemplateId: 0,
    visibleToAgentsAndClients: visibleToAgentsAndClients === true,
  };
  for (let send = 1; ; send += 1) {
    const result = await api.post("/documents/", body, { errorText: true });
    if (result.ok) {
      const document = documentOf(result.data);
      return document === null ? { ok: false, kind: "bad-json", status: result.status } : { ok: true, status: result.status, data: document };
    }
    if (result.kind !== "http" || !("body" in result)) return result;
    if (!isNotReady(result.status, result.body)) {
      const message = coreMessage(result.body);
      return message === null ? { ok: false, kind: "http", status: result.status } : { ok: false, kind: "http", status: result.status, message };
    }
    if (send >= tries) return { ok: false, kind: "not-ready", tries: send };
    await wait(waitMs);
  }
}

// Slice 7 Task 21: the documents on a case, for the card "Documents on the case". GET /documents/?Cases={id} with paging
// (DocumentsApi/Controllers/DocumentsController.cs:31-34, search fields in DocumentsApi/Models/DocumentsSearch.cs:18-22).
// Core filters Cases on the case id (DocumentsApi/DAL/DocumentDb.cs:104-108) and sends a PagedList with totalItemCount
// (Core.Data/DataStructures/PagedList.cs:15-20). The sort by DocumentId, ascending, keeps the pages in a fixed order.
// A list item has no file name and no file link (DocumentsApi/Models/DocumentListItem.cs:13-30). Assist keeps only the
// fields that the card shows. It reads no document by id and no file. allowlist.ts refuses every other GET under
// /documents.

// The fields of a list item that the card shows. A null field was missing or did not have the expected type.
// documentTemplateId 0 means that no template made the document, such as an upload.
export type CaseDocument = {
  documentId: number;
  type: string | null;
  generatedAtStatus: string | null;
  createdDate: string | null;
  documentTemplateId: number | null;
};

// The path that the card gives its source. viewerOf finds the viewer from it.
export function caseDocumentsPath(caseId: number): string {
  return `/documents/?Cases=${caseId}`;
}

function textOf(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

// An item with no id, or an item of another case, gives undefined, so the page is bad-json.
function caseDocumentOf(caseId: number): (value: unknown) => CaseDocument | undefined {
  return (value) => {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
    const record = value as Record<string, unknown>;
    if (!isId(record.documentId) || record.caseId !== caseId) return undefined;
    const template = record.documentTemplateId;
    return {
      documentId: record.documentId,
      type: textOf(record.type),
      generatedAtStatus: textOf(record.generatedAtStatus),
      createdDate: textOf(record.createdDate),
      documentTemplateId: typeof template === "number" && Number.isInteger(template) && template >= 0 ? template : null,
    };
  };
}

// One page of the documents on a case: size items at most, from skip. Size is 1 to 100 (PageOptions.cs:25, :37).
export function readCaseDocumentPage(api: ApiClient, caseId: number, skip: number, size: number): Promise<ApiResult<ListPage<CaseDocument>>> {
  if (!isId(caseId) || !Number.isInteger(skip) || skip < 0 || !Number.isInteger(size) || size < 1 || size > MAX_PAGE_SIZE) {
    return Promise.resolve({ ok: false, kind: "bad-path" });
  }
  return readListPage(api, `/documents?Cases=${caseId}&Skip=${skip}&Size=${size}&SortBy=DocumentId&SortDirection=ASC`, caseDocumentOf(caseId));
}
