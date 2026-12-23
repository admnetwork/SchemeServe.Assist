// POST /apps/assist/api/convert. Slice 5 Task 18, phase 6: a PDF or a DOCX to text.
// The body is the bytes of the file, and the Content-Type names its kind. The browser sends no file name. The route
// calls env.AI.toMarkdown() under a fixed file name, submission.pdf or submission.docx, and returns { text }.
// It stores nothing. It logs no field, no byte of the file, no text, and no platform message.
// Spec: docs/specs/doing/slice-5-ingestion-and-quotes.md, user story 17 and "worker".
//
// The API of toMarkdown. Sources, read on 2026-11-27:
// - https://developers.cloudflare.com/workers-ai/features/markdown-conversion/usage/binding/
//   env.AI.toMarkdown(files, options?). A file is { name, blob }. A result is { id, name, format, tokens, data } or,
//   when the conversion fails, { format: "error", error } with no data.
// - https://developers.cloudflare.com/workers-ai/features/markdown-conversion/supported-formats/
//   .pdf is application/pdf. .docx is application/vnd.openxmlformats-officedocument.wordprocessingml.document.
// - https://developers.cloudflare.com/workers-ai/features/markdown-conversion/conversion-options/
//   pdf.metadata false leaves out the PDF metadata.
// - The Ai.toMarkdown overloads and the ConversionResponse type in @cloudflare/workers-types 5.20261110.1 agree.
//   The type names the media type field mimeType. The binding page names it mimetype. The route reads neither.
//
// The real shapes. Captured on 2026-11-27 from env.AI.toMarkdown() through wrangler dev --remote, for four synthetic
// files made in code. The docs do not give these shapes. Content is left out here.
// - Each reply was one object with id, name (the fixed name), mimeType, format "markdown", tokens, and data.
// - Text PDF, pdf.metadata false: "# submission.pdf\n## Contents\n### Page 1\n<text>\n\n".
// - Text PDF, default options: the same, with "## Metadata\n" and six "- Key=value" lines and three blank lines
//   after the file-name heading.
// - PDF of one image with no text layer: the same headings, and only blank lines after "### Page 1". No OCR text.
// - Text DOCX: "# submission.docx\n\n<text>". pdf.metadata has no effect.
// - DOCX of one image: "# submission.docx\n\n![]()".
// - A file that is not a PDF or not a DOCX: format "error" and error text. It did not throw.
// So hasText leaves out the file-name heading, "## Contents", "### Page N", the Metadata section, image marks, and
// HTML comments. A result with no letter or digit in what is left is a file that cannot convert. A thrown error is a
// failed conversion.
//
// Statuses: 200 { text }. 405 for a method other than POST. 403 for an Origin that is not allowed (originAllowed, as
// in act.ts). 415 for another type. 413 over CONVERT_MAX_BYTES. 400 when the body read fails. 422 when the file cannot
// convert, or when the text is over SUBMISSION_MAX_CHARACTERS. The route never cuts the text. 502 when the binding
// throws. 503 when the binding has no toMarkdown.

import { convertMarks, IMAGE_MARK } from "../../domain/ingest/convert-marks";
import { characterCount, CONVERT_MAX_BYTES, CONVERT_MIME, SUBMISSION_MAX_CHARACTERS, type ConvertKind } from "../../domain/ingest/submission";
import type { ConversionOutcome } from "../../domain/usage/event";
import { originAllowed, type AccessAllowed, type AccessEnv } from "../access";
import type { AiBinding } from "../model";
import type { RouteObserver } from "../usage/collector";

export type ConvertEnv = AccessEnv & { AI?: AiBinding };

export type ConvertResult = { status: number; body: unknown };

export const CONVERT_TEXT = {
  unsupported: "Assist converts a PDF or a DOCX file only.",
  tooLarge: `The file is larger than ${CONVERT_MAX_BYTES / (1024 * 1024)} MiB.`,
  unreadable: "Assist could not read the request body.",
  forbiddenOrigin: "The request must come from the Assist page.",
  notConvertible: "Assist could not get text from the file. A file of scanned pages has no text.",
  tooLong: `The converted text has more than ${SUBMISSION_MAX_CHARACTERS.toLocaleString("en-GB")} characters.`,
  failed: "The file conversion failed.",
  unavailable: "File conversion is not available.",
} as const;

// The fixed name of each kind. The original file name never reaches the Worker.
const FIXED_NAME: Record<ConvertKind, string> = { pdf: "submission.pdf", docx: "submission.docx" };

// No PDF metadata: each line of the text then comes from the content of the file.
const CONVERSION_OPTIONS = { conversionOptions: { pdf: { metadata: false } } };

function refuse(status: number, error: string, message: string): ConvertResult {
  return { status, body: { error, message } };
}

// The kind from the Content-Type, with no regard to case or parameters, or null.
function kindOf(contentType: string | null): ConvertKind | null {
  const type = contentType?.split(";")[0]?.trim().toLowerCase();
  for (const kind of ["pdf", "docx"] as const) if (type === CONVERT_MIME[kind]) return kind;
  return null;
}

// The body bytes, or null when the body is over the limit. The read stops at the first byte over the limit.
async function readCapped(request: Request): Promise<Uint8Array<ArrayBuffer> | null> {
  const length = request.headers.get("content-length");
  if (length !== null && Number(length) > CONVERT_MAX_BYTES) return null;
  if (request.body === null) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > CONVERT_MAX_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return bytes;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

// True when the text has a letter or a digit outside the structural headings, the Metadata section, image marks, and
// HTML comments (convert-marks.ts). A file of scanned images gives no such text.
function hasText(text: string): boolean {
  const lines = text.replace(/<!--[\s\S]*?-->/g, "").split("\n");
  const marks = convertMarks(lines);
  const rest = lines.filter((_, index) => !marks[index]).map((line) => line.replace(IMAGE_MARK, ""));
  return /[\p{L}\p{N}]/u.test(rest.join("\n"));
}

export async function convert(request: Request, env: ConvertEnv, access: AccessAllowed | "local", observer?: RouteObserver): Promise<ConvertResult> {
  if (request.method !== "POST") return { status: 405, body: { error: "method_not_allowed" } };
  if (!originAllowed(request, new URL(request.url), env, access === "local")) {
    return refuse(403, "forbidden_origin", CONVERT_TEXT.forbiddenOrigin);
  }
  const kind = kindOf(request.headers.get("content-type"));
  if (kind === null) return refuse(415, "unsupported_type", CONVERT_TEXT.unsupported);
  const toMarkdown = env.AI?.toMarkdown?.bind(env.AI);
  if (toMarkdown === undefined) return refuse(503, "convert_unavailable", CONVERT_TEXT.unavailable);

  let bytes: Uint8Array<ArrayBuffer> | null;
  try {
    bytes = await readCapped(request);
  } catch {
    return refuse(400, "unreadable_body", CONVERT_TEXT.unreadable);
  }
  if (bytes === null) return refuse(413, "too_large", CONVERT_TEXT.tooLarge);
  if (bytes.byteLength === 0) return refuse(422, "not_convertible", CONVERT_TEXT.notConvertible);

  // Slice 14: the sizes of the request and one report of the call. The usage event has no file kind for a PDF.
  observer?.measure({ requestBytes: bytes.byteLength, fileBytes: bytes.byteLength, ...(kind === "docx" ? { fileKind: kind } : {}) });
  const started = Date.now();
  let durationMs = 0;
  const report = (outcome: ConversionOutcome, textChars?: number, tokens?: unknown): void =>
    observer?.conversion({ outcome, durationMs, textChars, ...(isCount(tokens) ? { tokens } : {}) });

  let reply: unknown;
  try {
    reply = await toMarkdown({ name: FIXED_NAME[kind], blob: new Blob([bytes], { type: CONVERT_MIME[kind] }) }, CONVERSION_OPTIONS);
    durationMs = Math.max(0, Date.now() - started);
  } catch {
    durationMs = Math.max(0, Date.now() - started);
    report("failed");
    // The platform message is not sent on and not logged.
    return refuse(502, "conversion_failed", CONVERT_TEXT.failed);
  }

  if (!isObject(reply) || reply.format === "error" || typeof reply.data !== "string") {
    report("not-convertible");
    return refuse(422, "not_convertible", CONVERT_TEXT.notConvertible);
  }
  const textChars = characterCount(reply.data);
  // A file of scanned images converts to marks with no text. The reply still has its sizes.
  if (!hasText(reply.data)) {
    report("not-convertible", textChars, reply.tokens);
    return refuse(422, "not_convertible", CONVERT_TEXT.notConvertible);
  }
  const tooLong = textChars > SUBMISSION_MAX_CHARACTERS;
  report(tooLong ? "too-long" : "ok", textChars, reply.tokens);
  if (tooLong) return refuse(422, "too_long", CONVERT_TEXT.tooLong);
  return { status: 200, body: { text: reply.data } };
}
