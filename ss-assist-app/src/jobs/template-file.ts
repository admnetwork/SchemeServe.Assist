import type { ApiClient } from "../client/api";
import type { FetchLike } from "../client/auth";
import { readTemplate } from "../client/library";
import { StaleSessionError } from "../client/session";
import { isUnreadTemplate, UNREAD_TEMPLATE_TEXT, type TemplateRead } from "../domain/bundle/templates";
import type { EnvironmentName } from "../domain/environments";
import { fileDocument, type FileDocument } from "../domain/office/file-document";
import { failureReason } from "./text";

// The read of a document template for its View (slice 19 Task 27). It reads the record of the template, and then its file from the
// signed link of that record (src/client/library.ts, readTemplate). The link stays in that function: no result, text, or log has it.

// send reads the file from its signed link, which is not on the API base.
export type TemplateReader = Readonly<{ api: ApiClient; send: FetchLike; environment: EnvironmentName; onSessionEnded: () => void }>;

export const TEMPLATE_VIEW_TEXT = {
  reading: "Assist reads the file.",
  failed: "Assist could not read this template.",
  stale: "Assist could not read this template. The session ended or changed.",
} as const;

// Core knows these types only (DocumentTemplatesApi/Models/DocumentTemplate.cs:44-50). A QSD file is HTML with tokens. Its type is
// plain text, so that no program opens the download as a page.
const TYPES: Readonly<Record<string, string>> = {
  qsd: "text/plain",
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  html: "text/html",
  htm: "text/html",
};

export const templateLabel = (id: number, name: string | null | undefined): string => name || `template ${id}`;

export function templateDocument(id: number, name: string | null | undefined, { fileExtension, bytes }: TemplateRead["file"]): FileDocument {
  const end = fileExtension.replace(/^\./, "").toLowerCase();
  const label = templateLabel(id, name);
  return fileDocument({
    name: label.toLowerCase().endsWith(`.${end}`) ? label : `${label}.${end}`,
    type: TYPES[end] ?? "",
    content: bytes,
    place: "document-template",
  });
}

// The file, the reason that there is none, or undefined when the page no longer needs it.
export async function readTemplateDocument(reader: TemplateReader, id: number, name: string | null | undefined, signal: AbortSignal): Promise<FileDocument | string | undefined> {
  let result: Awaited<ReturnType<typeof readTemplate>>;
  try {
    result = await readTemplate(reader.api, reader.send, id, reader.environment, () => !signal.aborted, signal);
  } catch (error) {
    // The text of another error can hold data, so it does not show.
    return error instanceof StaleSessionError ? TEMPLATE_VIEW_TEXT.stale : TEMPLATE_VIEW_TEXT.failed;
  }
  if (result.ok) return isUnreadTemplate(result.data) ? UNREAD_TEMPLATE_TEXT[result.data] : templateDocument(id, name, result.data.file);
  if (result.kind === "stopped") return undefined;
  if (result.kind === "session-ended" || result.kind === "signed-out") {
    reader.onSessionEnded();
    return undefined;
  }
  return failureReason(TEMPLATE_VIEW_TEXT.failed, result.kind, result.status);
}
