import type { VisionPage } from "./page-vision";
import type { UnreadPage } from "./pdf-layout";
import type { OriginalFile } from "./submission";

// A bundle of files in one transcript (slice 5 Task 18f, Nic, 2026-11-30). A broker submission often arrives as several
// files: the broker's email, the proposal form, and other attachments. The transcript holds each file that code read,
// in order, under a header line "File <n>: <name>" that code writes. A blank line separates two files. Line numbers stay
// global to the transcript. fileSections finds the files again from the text alone, so that the quote finder (facts.ts)
// can refuse a match that crosses a header, and the review can name the file of a line.

// The kind of a file of a bundle, by its extension.
export type FileKind = "text" | "markdown" | "pdf" | "docx" | "email" | "other";

// Why code did not read a file of a bundle. The source row gives a fixed text for each.
// - kind: Assist does not read this kind of file, or no converter was given.
// - too-large: the file is larger than the conversion limit.
// - email: the email could not be read as MIME or as an Outlook file.
// - too-deep: an email attached deeper than one level.
// - no-text: the file has no text.
// - too-long: the converted text has more characters than the limit of one submission.
// - conversion: the conversion of a PDF or a DOCX failed.
export type NotReadReason = "kind" | "too-large" | "email" | "too-deep" | "no-text" | "too-long" | "conversion";

export const NOT_READ_TEXT: Record<NotReadReason, string> = {
  kind: "Assist cannot read this kind of file.",
  "too-large": "The file is larger than 10 MiB.",
  email: "Assist could not read the email.",
  "too-deep": "The email is attached inside an attached email, deeper than Assist reads.",
  "no-text": "The file has no text.",
  "too-long": "The converted text has more than 200,000 characters.",
  conversion: "The file conversion failed.",
};

// One file of a bundle before code numbers it. parent is the index of the email part that held it as an attachment.
// text is null for a file that code did not read.
// original is the file of a PDF with pages not read (Task 18g). The vision model reads an image of each such page, as
// for a PDF dropped alone. It stays in memory with the submission only, and never goes into a Source.
export type BundlePart = {
  name: string;
  kind: FileKind;
  text: string | null;
  parent?: number;
  notRead?: NotReadReason;
  attachments?: number;
  unreadPages?: UnreadPage[];
  formFieldValues?: number;
  original?: OriginalFile;
};

// One file of a bundle as the sources show it. number is the n of its header, for a file that code read. parent is the
// number of the email that held it. characters is the count of its text in the transcript.
// visionPages lists the pages of the file that the vision model read (Task 18g), at their place in the whole transcript.
// unreadPages then lists only the pages still not read.
export type BundleFile = {
  name: string;
  kind: FileKind;
  characters: number;
  number?: number;
  parent?: number;
  notRead?: NotReadReason;
  attachments?: number;
  unreadPages?: UnreadPage[];
  formFieldValues?: number;
  original?: OriginalFile;
  visionPages?: VisionPage[];
};

export function fileKind(name: string): FileKind {
  const lower = name.toLowerCase();
  if (lower.endsWith(".txt")) return "text";
  if (lower.endsWith(".md")) return "markdown";
  if (lower.endsWith(".pdf")) return "pdf";
  if (lower.endsWith(".docx")) return "docx";
  if (lower.endsWith(".eml") || lower.endsWith(".msg")) return "email";
  return "other";
}

// A file name as the header and the sources show it: each control, format, and line-break character becomes a space,
// and runs of white space become one space. The name of an attachment is untrusted text, so it never holds a line
// break that could make a second header.
export function cleanFileName(name: string): string {
  const cleaned = name
    .replace(/[\p{C}\p{Zl}\p{Zp}]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
  return cleaned === "" ? "file" : cleaned;
}

export function fileHeader(number: number, name: string): string {
  return `File ${number}: ${name}`;
}

function characters(text: string): number {
  let count = 0;
  for (const _ of text) count += 1;
  return count;
}

// The transcript of the parts that code read, and the list of all files. Each text loses the white space at its end, so
// that one blank line separates two files. Null when fileSections does not find the same files again in the text, for
// example when the text of a file holds a line that reads as the next header. Code then does not read the bundle.
export function bundleText(parts: readonly BundlePart[]): { text: string; files: BundleFile[] } | null {
  const numbers: (number | undefined)[] = [];
  const blocks: string[] = [];
  const files: BundleFile[] = parts.map((part) => {
    const body = part.text === null ? "" : part.text.trimEnd();
    const read = part.text !== null && body.trim() !== "";
    const number = read ? blocks.length + 1 : undefined;
    numbers.push(number);
    const name = cleanFileName(part.name);
    if (read) blocks.push(`${fileHeader(number!, name)}\n${body}`);
    const parent = part.parent === undefined ? undefined : numbers[part.parent];
    return {
      name,
      kind: part.kind,
      characters: read ? characters(body) : 0,
      ...(number === undefined ? {} : { number }),
      ...(parent === undefined ? {} : { parent }),
      ...(read ? {} : { notRead: part.notRead ?? "no-text" }),
      ...(part.attachments === undefined ? {} : { attachments: part.attachments }),
      ...(part.unreadPages === undefined || part.unreadPages.length === 0 ? {} : { unreadPages: part.unreadPages }),
      ...((part.formFieldValues ?? 0) > 0 ? { formFieldValues: part.formFieldValues } : {}),
      ...(read && part.original !== undefined && (part.unreadPages?.length ?? 0) > 0 ? { original: part.original } : {}),
    };
  });
  const text = blocks.join("\n\n");
  const sections = fileSections(text) ?? [];
  const named = files.filter((file) => file.number !== undefined);
  if (sections.length !== named.length || sections.some((section, at) => section.name !== named[at]!.name)) return null;
  return { text, files };
}

// One file of the transcript: its number, its name, the offsets of its body in the text (after its header line), and
// the line of the start of its body, from 1.
export type FileSection = { number: number; name: string; start: number; end: number; firstLine: number };

// The files of a bundle transcript, or null for a text that does not start with the header of file 1. Each next header
// must be the next number, after a blank line.
export function fileSections(text: string): FileSection[] | null {
  if (!text.startsWith(fileHeader(1, ""))) return null;
  const sections: FileSection[] = [];
  let headerStart = 0;
  let line = 1;
  for (let number = 1; ; number += 1) {
    const lineEnd = text.indexOf("\n", headerStart);
    const headerEnd = lineEnd === -1 ? text.length : lineEnd;
    const name = text.slice(headerStart + fileHeader(number, "").length, headerEnd);
    const start = Math.min(headerEnd + 1, text.length);
    const next = text.indexOf(`\n\n${fileHeader(number + 1, "")}`, start);
    const end = next === -1 ? text.length : next;
    sections.push({ number, name, start, end, firstLine: line + 1 });
    if (next === -1) return sections;
    for (let at = headerStart; at < next + 2; at += 1) if (text[at] === "\n") line += 1;
    headerStart = next + 2;
  }
}

// The section that holds the offset, or null.
export function sectionAt(sections: readonly FileSection[], offset: number): FileSection | null {
  return sections.find((section) => offset >= section.start && offset <= section.end) ?? null;
}

// The refusal of a bundle over the character limit of one submission. It lists each file, so that the person sees
// which files are large. Code never cuts the text.
export function tooLongText(files: readonly BundleFile[]): string {
  const list = files.map((file) => (file.notRead === undefined ? `${file.name} (${file.characters.toLocaleString("en-GB")} characters)` : `${file.name} (not read)`));
  return `The files have more than 200,000 characters of text in all, so Assist did not read them. Drop fewer files, or paste the text. The files: ${list.join(", ")}.`;
}
