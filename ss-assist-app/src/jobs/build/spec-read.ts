import type { FetchLike } from "../../client/auth";
import { MAX_PLAN_SECTIONS } from "../../domain/build/spec-index";
import { specSections, startOnly, type SpecSection } from "../../domain/build/spec-sections";
import type { VisionPage } from "../../domain/ingest/page-vision";
import type { UnreadPage } from "../../domain/ingest/pdf-layout";
import { characterCount, convertKind, CONVERT_MAX_BYTES, SUBMISSION_MAX_CHARACTERS } from "../../domain/ingest/submission";
import { convertFile, type ConvertRefusal } from "../submission/convert-file";
import { loadPdfJs } from "../submission/pdf-js";
import type { PdfJsLib } from "../submission/pdf-text";
import { plural } from "../text";

// The read of a specification in the browser (slice 11 Task 19). The browser turns the file into text, and code splits
// the text into sections (spec-sections.ts). Each section is a source unit.
// - A .txt or .md file is read as is. It makes no request.
// - A DOCX goes to the slice 5 convert route (convertFile). The request carries the bytes only, never the file name.
// - A PDF goes to the slice 5 pdf.js reader (convertFile). It never leaves the browser. unread lists the pages that
//   code could not read. Their text is not in the sections. The model can read them from a picture (spec-pages.ts), and pictures then has
//   their places in the text.
// startOnly is true when a long text gives only the section Start. The first step of the plan then makes the sections (slice 11 Task
// 35, useSpecBuild.ts). The UI shows one text of SPEC_READ_TEXT: startOnly before that step, and byModel or byCode after it.
// The text and the sections go to React state only. Nothing is logged or stored.

export const SPEC_READ_TEXT = {
  startOnly:
    "Assist found no heading in this specification, so it is one section now. When you make the page plan, the model first finds the places where a new subject starts, and Assist cuts the text there. To choose the sections yourself, number the headings, such as \"1. Cover\", or mark them as headings. Then load the file again.",
  // notPlaced counts the places that Assist did not use. failed counts the parts of the text with no usable reply, and why has the reasons.
  byModel: (notPlaced: number, failed = 0, why = "") =>
    `Assist found no heading in this specification. The model found the places where a new subject starts, and it wrote the titles. Assist cut the text there, and also inside a very long subject. No text is lost.${notPlaced === 0 ? "" : ` Assist did not use ${plural(notPlaced, "place", "places")} of the model, because the words are not at one clear place in the text, or the place is inside a table.`}${failed === 0 ? "" : ` The model did not find the subjects in ${plural(failed, "part", "parts")} of the text. ${why} Assist cut ${failed === 1 ? "that part" : "those parts"} at paragraphs. To ask the model for ${failed === 1 ? "that part" : "those parts"} again, make the plan again.`} Read the sections before you confirm the plan. To ask the model for other sections, load the file again.`,
  byCode: (why: string) =>
    `Assist found no heading in this specification, and the model gave no sections that Assist can use. ${why} So Assist cut the text at paragraphs. No text is lost, but a section can have more than one subject, or a part of one. Each title has the first words of its section. To ask the model for the sections again, make the plan again.`,
  // Why the places of the model gave no section.
  noPlace: "No place of the model is one clear place in the text.",
  tooMany: `The model gave more than ${MAX_PLAN_SECTIONS} sections.`,
} as const;

export type SpecKind = "text" | "pdf" | "docx";

export type SpecReadRefusal = ConvertRefusal | "empty";

export type SpecReadResult =
  | { ok: true; kind: SpecKind; text: string; sections: SpecSection[]; startOnly: boolean; unread: UnreadPage[]; pictures?: VisionPage[] }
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
  return specReadOf(kind, read.text, read.unread);
}

export function specReadOf(kind: SpecKind, text: string, unread: UnreadPage[], pictures: VisionPage[] = []): Extract<SpecReadResult, { ok: true }> {
  const sections = specSections(text);
  return { ok: true, kind, text, sections, startOnly: startOnly(text, sections), unread, ...(pictures.length === 0 ? {} : { pictures }) };
}
