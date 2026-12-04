import type { FetchLike } from "../../client/auth";
import { specSections, startOnly, type SpecSection } from "../../domain/build/spec-sections";
import type { UnreadPage } from "../../domain/ingest/pdf-layout";
import { characterCount, convertKind, CONVERT_MAX_BYTES, SUBMISSION_MAX_CHARACTERS } from "../../domain/ingest/submission";
import { convertFile, type ConvertRefusal } from "../ingest/convert-file";
import { loadPdfJs } from "../ingest/pdf-js";
import type { PdfJsLib } from "../ingest/pdf-text";

// The read of a specification in the browser (slice 11 Task 19). The browser turns the file into text, and code splits
// the text into sections (spec-sections.ts). Each section is a source unit.
// - A .txt or .md file is read as is. It makes no request.
// - A DOCX goes to the slice 5 convert route (convertFile). The request carries the bytes only, never the file name.
// - A PDF goes to the slice 5 pdf.js reader (convertFile). It never leaves the browser. unread lists the pages that
//   code could not read. Their text is not in the sections.
// startOnly is true when a long text gives only the section Start. The UI shows SPEC_READ_TEXT.startOnly then.
// The text and the sections go to React state only. Nothing is logged or stored.

export const SPEC_READ_TEXT = {
  startOnly: "Assist found no heading in this specification, so it is one section. Number the headings, such as \"1. Cover\", or mark them as headings.",
} as const;

export type SpecKind = "text" | "pdf" | "docx";

export type SpecReadRefusal = ConvertRefusal | "empty";

export type SpecReadResult =
  | { ok: true; kind: SpecKind; text: string; sections: SpecSection[]; startOnly: boolean; unread: UnreadPage[] }
  | { ok: false; reason: SpecReadRefusal; unread?: UnreadPage[] };

// The kind of a specification file, by its extension, or null.
export function specKind(name: string): SpecKind | null {
  const lower = name.toLowerCase();
  if (lower.endsWith(".txt") || lower.endsWith(".md")) return "text";
  return convertKind(name);
}

async function textOf(send: FetchLike, file: File, kind: SpecKind, loadPdf: () => Promise<PdfJsLib>): Promise<{ ok: true; text: string; unread: UnreadPage[] } | { ok: false; reason: SpecReadRefusal; unread?: UnreadPage[] }> {
  if (kind !== "text") {
    const converted = await convertFile(send, file, kind, loadPdf);
    return converted.ok ? { ok: true, text: converted.text, unread: converted.unread ?? [] } : converted;
  }
  if (file.size > CONVERT_MAX_BYTES) return { ok: false, reason: "too-large" };
  const text = await file.text();
  if (characterCount(text) > SUBMISSION_MAX_CHARACTERS) return { ok: false, reason: "too-long" };
  return { ok: true, text, unread: [] };
}

// The text and the sections of a specification file. loadPdf loads pdf.js. The tests give the legacy build.
export async function readSpecification(send: FetchLike, file: File, loadPdf: () => Promise<PdfJsLib> = loadPdfJs): Promise<SpecReadResult> {
  const kind = specKind(file.name);
  if (kind === null) return { ok: false, reason: "kind" };
  const read = await textOf(send, file, kind, loadPdf);
  if (!read.ok) return read;
  if (read.text.trim() === "") return { ok: false, reason: "empty" };
  const sections = specSections(read.text);
  return { ok: true, kind, text: read.text, sections, startOnly: startOnly(read.text, sections), unread: read.unread };
}
