import type { EnvironmentName } from "../environments";
import type { Source } from "../proposal";
import type { VisionPage } from "./page-vision";
import type { UnreadPage } from "./pdf-layout";
import { NOT_READ_TEXT, type BundleFile } from "./file-bundle";
import type { QuoteRequest } from "../quote/quote-request";

// A broker submission as Assist reads it in the browser. Phase 1 of slice 5 takes a .txt or .md file, or pasted text.
// Phase 6 (Task 18) also takes a .pdf or .docx file. The browser reads a PDF with pdf.js (Task 18b). The Worker
// converts a DOCX. The text stays in React state only. It never goes into a Source, a log line, or
// browser storage. A Source of a submission holds its name and its count of characters only.

// A bundle (Task 18f) is the transcript of several files, or of an email and its attachments, under file headers.
// A quote request (Task 21 of the quote request plan) is the JSON body of a quote call. Code reads it with no model call.
export type SubmissionKind = "text" | "markdown" | "pasted" | "bundle" | "quote-request" | ConvertKind;

// A kind of file that Assist converts to text: a PDF in the browser, a DOCX in the Worker with env.AI.toMarkdown().
export type ConvertKind = "pdf" | "docx";

// The media type of each kind that the Worker converts. Source, read on 2026-11-27:
// https://developers.cloudflare.com/workers-ai/features/markdown-conversion/supported-formats/
export const CONVERT_MIME: Record<ConvertKind, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

// The body limit of one file to convert: 10 MiB. The platform limits are higher. A Worker request body can have
// 100 MB on the Free and Pro plans, and an isolate has 128 MB of memory, which must hold the body and the text.
// Source, read on 2026-11-27: https://developers.cloudflare.com/workers/platform/limits/ ("Request body size" and
// "Memory"). 10 MiB keeps the body well under the memory limit. A text submission at the character limit needs at
// most 800,000 bytes, so 10 MiB leaves room for the layout and the images of a PDF or a DOCX.
export const CONVERT_MAX_BYTES = 10 * 1024 * 1024;

const CONVERT_LABEL: Record<ConvertKind, string> = { pdf: "PDF", docx: "DOCX" };

// The original bytes of a dropped file, with its name and type. A File is one.
export type OriginalFile = Blob & { readonly name: string };

// original is the dropped file of a converted kind (PDF or DOCX), or the first text of an edited submission. The attach uploads
// its bytes (Nic, 2026-11-27).
// It stays in React memory with the submission, and goes when the submission goes. It never goes into a Source, a log
// line, browser storage, or a Worker call other than the conversion.
// unreadPages lists the pages of a PDF that Assist could not read, with a reason each (Task 18b). The text has no
// facts from them. The source row and the review notes name them.
// visionPages lists the pages that the vision model read from an image (Task 18c), with their place in the text. The
// review marks each fact whose quote is on such a page. unreadPages then lists only the pages still not read.
// formFieldValues is the count of the form field values of a PDF that Assist read from the pages read (Task 18d).
// files lists each file of a bundle (Task 18f), read or not, in the order of the bundle. A bundle has no original: its
// files stay in memory only while the drop reads them.
export type Submission = {
  name: string;
  kind: SubmissionKind;
  text: string;
  characters: number;
  original?: OriginalFile;
  unreadPages?: UnreadPage[];
  visionPages?: VisionPage[];
  formFieldValues?: number;
  files?: BundleFile[];
  request?: QuoteRequest;
  // True when the person changed the text in the file viewer. first is then the submission before the first edit.
  isEdited?: true;
  first?: Submission;
};

export type SubmissionRefusal = "kind" | "empty" | "too-long";

export type SubmissionResult = { ok: true; submission: Submission } | { ok: false; reason: SubmissionRefusal };

// The character limit of one submission. The synthetic property owners submission of the spec has about 50,000
// characters. Task 9 sets the limit of the submission field of the act route, under the model's window. This limit
// must stay at or under that one.
export const SUBMISSION_MAX_CHARACTERS = 200_000;

// UTF-8 uses at most 4 bytes for one character.
const MAX_BYTES_PER_CHARACTER = 4;

const PASTED_NAME = "Pasted text";
export const PASTED_REQUEST_NAME = "Pasted quote request";

// The kind of a file by its extension, or null for a kind that Assist does not read as text.
export function submissionKind(name: string): "text" | "markdown" | "quote-request" | null {
  const lower = name.toLowerCase();
  if (lower.endsWith(".txt")) return "text";
  if (lower.endsWith(".md")) return "markdown";
  if (lower.endsWith(".json")) return "quote-request";
  return null;
}

// True when pasted text is a quote request: its trimmed form starts with "{" and parses as an object with an Answers
// list. The key matches with no regard to case. Other pasted text is a broker submission.
export function looksLikeQuoteRequest(text: string): boolean {
  if (!text.trim().startsWith("{")) return false;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return false;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return false;
  const record = parsed as Record<string, unknown>;
  return Object.keys(record).some((key) => key.toLowerCase() === "answers" && Array.isArray(record[key]));
}

// The kind of a file that the Worker converts, by its extension, or null.
export function convertKind(name: string): ConvertKind | null {
  const lower = name.toLowerCase();
  if (lower.endsWith(".pdf")) return "pdf";
  if (lower.endsWith(".docx")) return "docx";
  return null;
}

// True when a file has more bytes than a text at the limit can have. Assist then does not read the file.
export function tooLargeToRead(bytes: number): boolean {
  return bytes > SUBMISSION_MAX_CHARACTERS * MAX_BYTES_PER_CHARACTER;
}

// The count of characters as a person counts them: a character outside the basic plane counts once.
export function characterCount(text: string): number {
  let count = 0;
  for (const _ of text) count += 1;
  return count;
}

// The checks of each text that comes in, also of an edited one.
export function checkedText(text: string): { ok: true; characters: number } | { ok: false; reason: SubmissionRefusal } {
  if (text.trim() === "") return { ok: false, reason: "empty" };
  const characters = characterCount(text);
  return characters > SUBMISSION_MAX_CHARACTERS ? { ok: false, reason: "too-long" } : { ok: true, characters };
}

function checked(name: string, kind: SubmissionKind, text: string): SubmissionResult {
  const result = checkedText(text);
  return result.ok ? { ok: true, submission: { name, kind, text, characters: result.characters } } : result;
}

// The submission of a file and its text.
export function readSubmission(name: string, text: string): SubmissionResult {
  const kind = submissionKind(name);
  if (kind === null) return { ok: false, reason: "kind" };
  return checked(name, kind, text);
}

// The submission of the converted text of a PDF or a DOCX. The name is the original file name. It stays in the browser.
// A text over the limit is refused, never cut.
export function convertedSubmission(name: string, kind: ConvertKind, text: string): SubmissionResult {
  return checked(name, kind, text);
}

// The submission of pasted text. Pasted text that looks like a quote request is one.
export function pastedSubmission(text: string): SubmissionResult {
  if (looksLikeQuoteRequest(text)) return checked(PASTED_REQUEST_NAME, "quote-request", text);
  return checked(PASTED_NAME, "pasted", text);
}

// True when the edited text can take the place of the submission. The marks of the pages of a PDF, and of the files of a bundle,
// hold places in the text, so an edit makes them wrong. Code reads a quote request, and the viewer does not edit JSON.
export const canTakeEdits = ({ kind, unreadPages = [], visionPages = [], files = [] }: Submission): boolean =>
  kind !== "quote-request" && kind !== "bundle" && unreadPages.length === 0 && visionPages.length === 0 && files.length === 0;

// The submission with the edited text, after the checks of a new text. It keeps its name and its kind.
// The case must get what the broker sent, so the first text stays as the original when the submission has no original file.
// An edit that brings the first text back gives the first submission, which is not edited.
export function editedSubmission(submission: Submission, text: string): SubmissionResult {
  if (looksLikeQuoteRequest(text)) return { ok: false, reason: "kind" };
  const result = checked(submission.name, submission.kind, text);
  if (!result.ok) return result;
  const first = submission.first ?? submission;
  if (result.submission.text === first.text) return { ok: true, submission: first };
  const original = submission.original ?? Object.assign(new Blob([submission.text], { type: "text/plain" }), { name: submission.name });
  return { ok: true, submission: { ...submission, ...result.submission, original, first, isEdited: true } };
}

export const SUBMISSION_SOURCE_ID = "submission";

function sourcePath(kind: SubmissionKind, name = ""): string {
  if (kind === "pasted") return "(pasted text)";
  if (kind === "quote-request") return name === PASTED_REQUEST_NAME ? "(pasted quote request)" : "(local file, quote request)";
  if (kind === "bundle") return "(local files)";
  if (kind === "pdf" || kind === "docx") return `(local file, converted from ${CONVERT_LABEL[kind]})`;
  return "(local file)";
}

// The note of a converted file: its kind, the count of the form field values read, the numbers of the pages that the
// vision model read and of those that code could not check, and the numbers of the pages not read.
function convertedNote(submission: { kind: ConvertKind; formFieldValues?: number; visionPages?: VisionPage[]; unreadPages?: UnreadPage[] }): string {
  const parts = [`Converted from ${CONVERT_LABEL[submission.kind]}.`];
  const fields = submission.formFieldValues ?? 0;
  if (fields > 0) parts.push(`${fields} form field ${fields === 1 ? "value" : "values"} read.`);
  const vision = submission.visionPages ?? [];
  if (vision.length > 0) {
    parts.push(`Read by the vision model from an image: ${vision.map((page) => page.page).join(", ")}.`);
    const unchecked = vision.filter((page) => !page.checked);
    if (unchecked.length > 0) parts.push(`Not checked against a text layer: ${unchecked.map((page) => page.page).join(", ")}.`);
  }
  const pages = submission.unreadPages ?? [];
  if (pages.length > 0) parts.push(`${pages.length === 1 ? "Page" : "Pages"} not read: ${pages.map((page) => page.page).join(", ")}.`);
  return parts.length === 1 ? parts[0]!.slice(0, -1) : parts.join(" ");
}

function isConverted(submission: Submission): submission is Submission & { kind: ConvertKind } {
  return submission.kind === "pdf" || submission.kind === "docx";
}

// The Source of a submission for part 1 Context: its name and its count of characters. Never its text.
export function submissionSource(submission: Submission, environment: EnvironmentName, readAt: string): Source {
  return {
    id: SUBMISSION_SOURCE_ID,
    name: submission.name,
    environment,
    path: sourcePath(submission.kind, submission.name),
    readAt,
    size: { characters: submission.characters },
    ...(isConverted(submission) ? { note: convertedNote(submission) } : {}),
  };
}

function plural(count: number, word: string): string {
  return `${count} ${count === 1 ? word : `${word}s`}`;
}

// The path of one file of a bundle, as the source row shows it in Debug.
function filePath(file: BundleFile): string {
  if (file.kind === "pdf" || file.kind === "docx") return `(local file, converted from ${CONVERT_LABEL[file.kind]})`;
  if (file.kind === "email") return "(local file, email)";
  return "(local file)";
}

// The note of one file of a bundle: its number in the transcript, the email that held it, and what code read or why it
// did not read it. Fixed text and numbers only, never text of the file.
function fileNote(file: BundleFile): string {
  const parts: string[] = [];
  if (file.number !== undefined) parts.push(`File ${file.number}.`);
  if (file.parent !== undefined) parts.push(`Attachment of file ${file.parent}.`);
  if (file.notRead !== undefined) {
    parts.push(`Not read: ${NOT_READ_TEXT[file.notRead]}`);
    return parts.join(" ");
  }
  if (file.kind === "email") parts.push(file.attachments === undefined || file.attachments === 0 ? "Email." : `Email with ${plural(file.attachments, "attachment")}.`);
  if (file.kind === "pdf" || file.kind === "docx") parts.push(convertedNote({ kind: file.kind, formFieldValues: file.formFieldValues, visionPages: file.visionPages, unreadPages: file.unreadPages }) + ".");
  return parts.join(" ").replace(/\.\.$/, ".");
}

// The Sources of a bundle (Task 18f): a bundle row with the totals, then one row for each file, read or not, with its
// own note. Names and counts only, never text.
export function bundleSources(submission: Submission, environment: EnvironmentName, readAt: string): Source[] {
  const files = submission.files ?? [];
  const notRead = files.filter((file) => file.notRead !== undefined).length;
  const read = files.length - notRead;
  const bundle: Source = {
    id: SUBMISSION_SOURCE_ID,
    name: submission.name,
    environment,
    path: sourcePath("bundle"),
    readAt,
    size: { files: files.length, characters: submission.characters },
    note: `${plural(read, "file")} read${notRead > 0 ? `, ${notRead} not read` : ""}.`,
  };
  return [
    bundle,
    ...files.map((file, index): Source => ({
      id: `${SUBMISSION_SOURCE_ID}-file-${index + 1}`,
      name: file.name,
      environment,
      path: filePath(file),
      readAt,
      size: file.notRead === undefined ? { characters: file.characters } : {},
      note: fileNote(file),
    })),
  ];
}

// The Sources of a submission: one row, or the rows of a bundle.
export function submissionSources(submission: Submission, environment: EnvironmentName, readAt: string): Source[] {
  return submission.kind === "bundle" ? bundleSources(submission, environment, readAt) : [submissionSource(submission, environment, readAt)];
}
