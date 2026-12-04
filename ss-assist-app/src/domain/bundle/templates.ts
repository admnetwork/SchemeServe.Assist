import type { BundleRecord, SourceId, SourceIdSlot } from "./types";

// The records of document templates in a bundle. Plan: docs/specs/doing/slice-7-scheme-export-import-plan.md, Task 13.
// Source: ../SchemeServe.Core at e4dafc793. DTA is SchemeServe.DocumentTemplatesApi.
//
// The read of one template has two steps (src/client/library.ts, readTemplate):
// 1. GET /documenttemplates/{id} with the session (DTA/Controllers/DocumentTemplateController.cs:75-96). The answer is a
//    DocumentTemplate (DTA/Models/DocumentTemplate.cs:138-176). Its fileUrl is a signed link to the file in Azure
//    storage. Core sets it only when the file exists (DTA/DAL/DocumentTemplateData.cs:81-85).
// 2. GET of that signed link, with no token and no cookie. The answer is the bytes of the file.
//
// The body is the create body, DocumentTemplateInput (DTA/Models/DocumentTemplate.cs:62-111), plus `file`: the file
// extension, the byte count, and the bytes as base64. Import sends the create fields to POST /documenttemplates, and the
// file through POST upload of FileUploadsApi and :uploaddocument (Task 14). It never sends `file` in the create body.
// The fields that Core sets stay out: documentTemplateId, masterAccountId, accountId, fileLocationAccountId, history,
// fileExtension, fileUrl, and the audit fields. importTemplateId stays out too: it is an id, Core code does not read it,
// and its kind is not known (DTA/Models/DocumentTemplate.cs:64).
// The signed link never goes in a record, a manifest, or a text.
//
// The source ids, each with a slot:
// - documentTemplateId: the id of the unit. Core sets it on create, so the body no longer holds it.
// - schemeId, when above 0.
// - insurerId, when above 0. 0 means any insurer and stays 0.

// The first batch of templates. A later batch is templates-2.json, and so on.
export const TEMPLATES_BATCH = "templates-1.json";

// The fields of the create body, DocumentTemplateInput (DTA/Models/DocumentTemplate.cs:62-111).
export const TEMPLATE_FIELDS = [
  "schemeId",
  "insurerId",
  "name",
  "standardHeader",
  "standardFooter",
  "useWatermark",
  "landscape",
  "pageNumbers",
  "topMargin",
  "bottomMargin",
  "leftMargin",
  "rightMargin",
  "pageNumberMargin",
  "orderBy",
  "enabled",
  "attachToEmail",
  "statusModifier",
  "limitedToType",
  "limitedToStatus",
  "statusCondition",
  "type",
  "generationType",
  "generationStatus",
] as const;

// One template as the export reads it: the record of GET /documenttemplates/{id}, and the bytes of its file.
export type TemplateRead = {
  documentTemplateId: number;
  record: Record<string, unknown>;
  file: { fileExtension: string; bytes: Uint8Array };
};

// Why Assist has no file for a template of the scheme.
// - "not-found": GET /documenttemplates/{id} gave 404.
// - "forbidden": it gave 403. Core checks the access of the user to the template (DocumentTemplateController.cs:89-94).
// - "unreadable": the record is not in the form that Assist expects.
// - "no-file": the record has no file link. Core gives none when the file is not in storage (DocumentTemplateData.cs:81-85).
// - "bad-link": the file link is not an https link to Azure storage, so Assist did not send it.
// - "file-unreadable": storage refused the file, or the browser could not fetch it.
export type UnreadTemplate = "not-found" | "forbidden" | "unreadable" | "no-file" | "bad-link" | "file-unreadable";

// Why a template of the scheme is not in the bundle. Fixed text, never record text.
export const TEMPLATE_UNMOVED_TEXT = {
  notFound: "SchemeServe did not find this template (404). It may have been deleted after Assist read the list.",
  forbidden: "SchemeServe refused the read of this template (403).",
  unreadable: "SchemeServe sent the template in a form that Assist does not expect.",
  noFile: "SchemeServe gave no file link for this template. The file may not be in storage.",
  badLink: "The file link of this template is not an https link to Azure storage, so Assist did not read it.",
  fileUnreadable: "Assist could not read the file of this template from storage. Read the scheme again for a new link.",
  excluded: "The person left this template out of the bundle. Import must find it on the target, or the items that name it lose it.",
  outsideCut: "The template is under an insurer outside the cut, and no item of the bundle names it.",
} as const;

export const UNREAD_TEMPLATE_TEXT: Readonly<Record<UnreadTemplate, string>> = {
  "not-found": TEMPLATE_UNMOVED_TEXT.notFound,
  forbidden: TEMPLATE_UNMOVED_TEXT.forbidden,
  unreadable: TEMPLATE_UNMOVED_TEXT.unreadable,
  "no-file": TEMPLATE_UNMOVED_TEXT.noFile,
  "bad-link": TEMPLATE_UNMOVED_TEXT.badLink,
  "file-unreadable": TEMPLATE_UNMOVED_TEXT.fileUnreadable,
};

export function isUnreadTemplate(read: TemplateRead | UnreadTemplate | undefined): read is UnreadTemplate {
  return typeof read === "string";
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

// The bytes in base64. String.fromCharCode takes the bytes in chunks, because one call with every byte of a large file
// passes too many arguments.
const CHUNK = 0x8000;
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let start = 0; start < bytes.length; start += CHUNK) binary += String.fromCharCode(...bytes.subarray(start, start + CHUNK));
  return btoa(binary);
}

export function base64ToBytes(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

// The base64 text of each file, made once for each read. A change of the cut builds the bundle again from the same reads.
const base64Of = new WeakMap<Uint8Array, string>();
function cachedBase64(bytes: Uint8Array): string {
  let text = base64Of.get(bytes);
  if (text === undefined) {
    text = bytesToBase64(bytes);
    base64Of.set(bytes, text);
  }
  return text;
}

// The record of one template: the create fields and the file, with its source ids in slots.
export function templateRecord({ documentTemplateId, record, file }: TemplateRead): BundleRecord {
  const body: Record<string, unknown> = {};
  for (const field of TEMPLATE_FIELDS) if (Object.hasOwn(record, field)) body[field] = record[field];
  body.file = { fileExtension: file.fileExtension, size: file.bytes.byteLength, base64: cachedBase64(file.bytes) };
  const slots: SourceIdSlot[] = [{ path: "documentTemplateId", idKind: "template", sourceId: documentTemplateId }];
  if (isPositiveInteger(body.schemeId)) slots.push({ path: "schemeId", idKind: "scheme", sourceId: body.schemeId });
  if (isPositiveInteger(body.insurerId)) slots.push({ path: "insurerId", idKind: "insurer", sourceId: body.insurerId });
  return { unit: { kind: "template", sourceId: documentTemplateId }, sourceIds: slots, body };
}

// Slice 10 Task 12: the insurer of each template that is not an insurer of the scheme, once each, in id order. Insurer 0
// means any insurer, so it is not one. The export reads the record of each, so that import can create the insurer.
export function templateInsurerIds<T extends { insurerId: number }>(templates: readonly T[], schemeInsurers: readonly SourceId[]): number[] {
  const onScheme = new Set<SourceId>(schemeInsurers);
  const ids = new Set(templates.map(({ insurerId }) => insurerId).filter((id) => isPositiveInteger(id) && !onScheme.has(id)));
  return [...ids].sort((a, b) => a - b);
}

// The file extension of each template type. Core sets the extension of a template from its type on create
// (DTA/BLL/DocumentTemplateTranslationService.cs:93-100), and the attach of a file refuses a file whose extension is not
// that extension, by an exact compare, so in lower case (DTA/BLL/DocumentTemplateService.cs:207-213). FileType has these
// four values only (DTA/Models/DocumentTemplate.cs:44-50).
export const TEMPLATE_TYPE_EXTENSION: Readonly<Record<string, string>> = { PDF: "pdf", DOC: "doc", DOCX: "docx", QSD: "qsd" };

// The file of a template record for Task 14, or why Assist does not upload it. Fixed text and names of the
// bundle only. Assist checks it before any write of the template, so a refused file leaves nothing on the target.
export type TemplateFile = { ok: true; extension: string; bytes: Uint8Array } | { ok: false; reason: string };

export function templateFileOf(body: Record<string, unknown>, label: string): TemplateFile {
  const type = body.type;
  const file = body.file;
  const expected = typeof type === "string" && Object.hasOwn(TEMPLATE_TYPE_EXTENSION, type) ? TEMPLATE_TYPE_EXTENSION[type] : undefined;
  if (expected === undefined) {
    const what = typeof type === "string" ? `the template type ${type} has no file extension in SchemeServe` : "the template has no type, so Assist cannot check the file extension";
    return { ok: false, reason: `Assist cannot upload the file of ${label}: ${what}. SchemeServe takes the types PDF, DOC, DOCX, and QSD.` };
  }
  if (typeof file !== "object" || file === null || Array.isArray(file)) return { ok: false, reason: `Assist cannot upload the file of ${label}: the bundle holds no file for it.` };
  const { fileExtension, size, base64 } = file as Record<string, unknown>;
  if (fileExtension !== expected) {
    return { ok: false, reason: `Assist cannot upload the file of ${label}: the template type ${type as string} needs the file extension ${expected}, and the file has the extension ${typeof fileExtension === "string" ? fileExtension : "none"}.` };
  }
  let bytes: Uint8Array;
  try {
    bytes = typeof base64 === "string" ? base64ToBytes(base64) : new Uint8Array();
  } catch {
    return { ok: false, reason: `Assist cannot upload the file of ${label}: its bytes in the bundle are not base64.` };
  }
  if (typeof base64 !== "string" || bytes.byteLength === 0 || bytes.byteLength !== size) {
    return { ok: false, reason: `Assist cannot upload the file of ${label}: its bytes in the bundle do not match its size.` };
  }
  return { ok: true, extension: expected, bytes };
}
