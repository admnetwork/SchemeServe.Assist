import type { FetchLike } from "../../client/auth";
import { CONVERT_MAX_BYTES, CONVERT_MIME, type ConvertKind } from "../../domain/ingest/submission";

// The browser half of PDF and DOCX conversion (slice 5 Task 18). A same-origin call to the Worker, which calls
// env.AI.toMarkdown(). The body is a new Blob of the file bytes, never the File, so the request has no file name.
// The request carries no token. The text comes back into React state only.

export const CONVERT_ROUTE = "/apps/assist/api/convert";

export type ConvertRefusal = "kind" | "too-large" | "not-convertible" | "too-long" | "failed" | "session-ended" | "forbidden";

export type ConvertResult = { ok: true; text: string } | { ok: false; reason: ConvertRefusal };

function refusalOf(status: number, error: unknown): ConvertRefusal {
  // 401: the ss_access session ended. 403: the person or the request origin is not allowed.
  if (status === 401) return "session-ended";
  if (status === 403) return "forbidden";
  if (status === 415) return "kind";
  if (status === 413) return "too-large";
  if (status === 422) return error === "too_long" ? "too-long" : "not-convertible";
  return "failed";
}

export async function convertFile(send: FetchLike, file: File, kind: ConvertKind): Promise<ConvertResult> {
  if (file.size > CONVERT_MAX_BYTES) return { ok: false, reason: "too-large" };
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
