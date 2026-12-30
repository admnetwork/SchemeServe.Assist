import type { FetchLike } from "../../client/auth";
import type { UnreadPage } from "../../domain/ingest/pdf-layout";
import { CONVERT_MAX_BYTES, CONVERT_MIME, type ConvertKind } from "../../domain/ingest/submission";
import { loadPdfJs } from "./pdf-js";
import { readPdf, type PdfJsLib } from "./pdf-text";

// The conversion of a PDF or a DOCX file to text.
// - A PDF (slice 5 Task 18b, Nic 2026-11-27): pdf.js reads it in the browser (pdf-text.ts). It never goes to the Worker.
//   unread lists the pages that code could not read, with a reason each. The vision fallback (Task 18c) takes them.
// - A DOCX (slice 5 Task 18): a same-origin call to the Worker, which calls env.AI.toMarkdown(). The body is a new Blob
//   of the file bytes, never the File, so the request has no file name. The request carries no token.
// The text comes back into React state only.

export const CONVERT_ROUTE = "/apps/assist/api/convert";

export type ConvertRefusal = "kind" | "too-large" | "not-convertible" | "too-long" | "failed" | "session-ended" | "forbidden" | "reader-unavailable";

// unread on a refusal: the pages of a PDF with no page read, for the vision fallback (Task 18c). formFieldValues: the
// count of the form field values of a PDF that Assist read (Task 18d). pages: the count of all pages of a PDF.
export type ConvertResult = { ok: true; text: string; pages?: number; unread?: UnreadPage[]; formFieldValues?: number } | { ok: false; reason: ConvertRefusal; unread?: UnreadPage[] };

function refusalOf(status: number, error: unknown): ConvertRefusal {
  // 401: the ss_access session ended. 403: the person or the request origin is not allowed.
  if (status === 401) return "session-ended";
  if (status === 403) return "forbidden";
  if (status === 415) return "kind";
  if (status === 413) return "too-large";
  if (status === 422) return error === "too_long" ? "too-long" : "not-convertible";
  return "failed";
}

// loadPdf loads pdf.js. The tests give the legacy build, which runs in Node.
export async function convertFile(send: FetchLike, file: File, kind: ConvertKind, loadPdf: () => Promise<PdfJsLib> = loadPdfJs): Promise<ConvertResult> {
  if (file.size > CONVERT_MAX_BYTES) return { ok: false, reason: "too-large" };
  if (kind === "pdf") return readPdf(file, loadPdf);
  let response: Response;
  try {
    const body = new Blob([await file.arrayBuffer()], { type: CONVERT_MIME[kind] });
    response = await send(CONVERT_ROUTE, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      headers: { "content-type": CONVERT_MIME[kind], accept: "application/json" },
      body,
    });
  } catch {
    return { ok: false, reason: "failed" };
  }
  let parsed: unknown;
  try {
    parsed = await response.json();
  } catch {
    parsed = undefined;
  }
  const record = typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : {};
  if (response.status !== 200) return { ok: false, reason: refusalOf(response.status, record.error) };
  if (typeof record.text !== "string") return { ok: false, reason: "failed" };
  if (record.text.trim() === "") return { ok: false, reason: "not-convertible" };
  return { ok: true, text: record.text };
}
