import { unreadBlock } from "../../domain/ingest/pdf-layout";
import { bundleText, fileKind, tooLongText, type BundlePart, type NotReadReason } from "../../domain/ingest/file-bundle";
import { emailTranscript, readEml, type Email } from "../../domain/ingest/mime";
import { readMsg } from "../../domain/ingest/msg";
import { characterCount, CONVERT_MAX_BYTES, SUBMISSION_MAX_CHARACTERS, tooLargeToRead, type ConvertKind, type Submission } from "../../domain/ingest/submission";
import type { ConvertRefusal, ConvertResult } from "./convert-file";

// The bundle drop (slice 5 Task 18f, Nic, 2026-11-30). The person drops several files in one action, or an email.
// 1. The files go in this order: each email, then its attachments in their order, then the other dropped files. An
//    attached email is read the same way, with its own attachments after it. An email attached deeper than that is not
//    read.
// 2. A file with the same bytes as an earlier file is read once and listed once.
// 3. A .txt or .md file is read as UTF-8. A PDF or a DOCX goes to convert, as a single drop does. A .eml or .msg file is
//    read in the browser (mime.ts, msg.ts). Any other kind, and a file that cannot be read, is listed as not read, and
//    the others still read.
// 4. The transcript holds each file read under its header (file-bundle.ts). A transcript over the character limit of
//    one submission is refused with the list of the files. Code never cuts it.
// The files, their bytes, and their text stay in memory for the drop only. Nothing here logs or stores them. A bundle
// has no original file: the attach uploads its transcript. Task 18g: a PDF with pages not read keeps its file in memory
// with the submission, so that the vision model reads an image of each such page, as for a PDF dropped alone.

// The total size limit of the dropped files. Each PDF or DOCX also keeps the 10 MiB limit of one conversion. Three times
// that limit holds a proposal form, a claims statement, and an email with both attached, and keeps the bytes and the
// text of each file well within the memory of a browser tab.
export const BUNDLE_MAX_BYTES = 3 * CONVERT_MAX_BYTES;

export const BUNDLE_TEXT = {
  tooLarge: `The files are larger than ${BUNDLE_MAX_BYTES / (1024 * 1024)} MiB in all. Drop fewer files.`,
  nothingRead: "Assist could not read any of the files.",
  mixed: "The text of a file holds a line that looks like the header of the next file, so Assist cannot keep the files apart. Drop that file alone.",
} as const;

export type BundleConvert = (file: File, kind: ConvertKind) => Promise<ConvertResult>;

export type BundleRead = { ok: true; submission: Submission } | { ok: false; text: string };

// The deepest level of an email that code reads: 0 is a dropped email, 1 an email attached to it.
const MAX_EMAIL_DEPTH = 1;

// True when the drop gives a bundle: several files, or one email.
export function wantsBundle(files: readonly File[]): boolean {
  return files.length > 1 || (files.length === 1 && fileKind(files[0]!.name) === "email");
}

// Blob.arrayBuffer() where the browser has it, else FileReader.
async function bytesOf(file: Blob): Promise<Uint8Array> {
  if (typeof file.arrayBuffer === "function") return new Uint8Array(await file.arrayBuffer());
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error ?? new Error("read failed"));
    reader.readAsArrayBuffer(file);
  });
}

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) if (left[index] !== right[index]) return false;
  return true;
}

function refusalReason(reason: ConvertRefusal): NotReadReason {
  if (reason === "not-convertible") return "no-text";
  if (reason === "too-large" || reason === "too-long" || reason === "kind") return reason;
  return "conversion";
}

export async function readBundle(input: { files: readonly File[]; convert?: BundleConvert }): Promise<BundleRead> {
  const { files, convert } = input;
  if (files.reduce((sum, file) => sum + file.size, 0) > BUNDLE_MAX_BYTES) return { ok: false, text: BUNDLE_TEXT.tooLarge };
  const ordered = [...files.filter((file) => fileKind(file.name) === "email"), ...files.filter((file) => fileKind(file.name) !== "email")];
  const parts: BundlePart[] = [];
  const seen: Uint8Array[] = [];

  const notRead = (name: string, reason: NotReadReason, parent: number | undefined) => {
    parts.push({ name, kind: fileKind(name), text: null, notRead: reason, ...(parent === undefined ? {} : { parent }) });
  };

  const addEmail = async (name: string, email: Email, parent: number | undefined, depth: number) => {
    const index = parts.length;
    parts.push({ name, kind: "email", text: emailTranscript(email), attachments: email.attachments.length, ...(parent === undefined ? {} : { parent }) });
    for (const attachment of email.attachments) {
      if ("message" in attachment) {
        if (depth + 1 > MAX_EMAIL_DEPTH) notRead(attachment.name, "too-deep", index);
        else await addEmail(attachment.name, attachment.message, index, depth + 1);
      } else await addFile(attachment.name, attachment.bytes, null, index, depth + 1);
    }
  };

  // file is the dropped File, or null for an attachment, whose bytes then make a new File for convert.
  const addFile = async (name: string, bytes: Uint8Array, file: File | null, parent: number | undefined, depth: number) => {
    if (seen.some((earlier) => sameBytes(earlier, bytes))) return;
    seen.push(bytes);
    const kind = fileKind(name);
    if (kind === "email") {
      if (depth > MAX_EMAIL_DEPTH) return notRead(name, "too-deep", parent);
      const email = name.toLowerCase().endsWith(".msg") ? readMsg(bytes) : readEml(bytes);
      if (email === null) return notRead(name, "email", parent);
      return addEmail(name, email, parent, depth);
    }
    const base = { name, kind, ...(parent === undefined ? {} : { parent }) };
    if (kind === "text" || kind === "markdown") {
      if (tooLargeToRead(bytes.length)) return notRead(name, "too-long", parent);
      parts.push({ ...base, text: new TextDecoder("utf-8").decode(bytes) });
      return;
    }
    if (kind === "other" || convert === undefined) return notRead(name, "kind", parent);
    if (bytes.length > CONVERT_MAX_BYTES) return notRead(name, "too-large", parent);
    let result: ConvertResult;
    const source = file ?? new File([bytes as Uint8Array<ArrayBuffer>], name);
    try {
      result = await convert(source, kind);
    } catch {
      result = { ok: false, reason: "failed" };
    }
    // A PDF with no page read keeps the block of each page, as a single drop does, so the source row names the pages.
    if (!result.ok && result.reason === "not-convertible" && kind === "pdf" && (result.unread?.length ?? 0) > 0) {
      const unread = result.unread ?? [];
      result = { ok: true, text: unread.map(unreadBlock).join("\n\n"), unread };
    }
    if (!result.ok) return notRead(name, refusalReason(result.reason), parent);
    // A PDF with pages not read keeps its file, so that the vision model reads those pages (Task 18g).
    const original = kind === "pdf" && (result.unread?.length ?? 0) > 0 ? { original: source } : {};
    parts.push({ ...base, text: result.text, ...(result.unread === undefined ? {} : { unreadPages: result.unread }), ...(result.formFieldValues === undefined ? {} : { formFieldValues: result.formFieldValues }), ...original });
  };

  for (const file of ordered) {
    let bytes: Uint8Array;
    try {
      bytes = await bytesOf(file);
    } catch {
      notRead(file.name, fileKind(file.name) === "email" ? "email" : "conversion", undefined);
      continue;
    }
    await addFile(file.name, bytes, file, undefined, 0);
  }

  const built = bundleText(parts);
  if (built === null) return { ok: false, text: BUNDLE_TEXT.mixed };
  const { text, files: listed } = built;
  if (listed.every((file) => file.notRead !== undefined)) return { ok: false, text: BUNDLE_TEXT.nothingRead };
  const total = characterCount(text);
  if (total > SUBMISSION_MAX_CHARACTERS) return { ok: false, text: tooLongText(listed) };
  return {
    ok: true,
    submission: { name: `Bundle of ${listed.length} ${listed.length === 1 ? "file" : "files"}`, kind: "bundle", text, characters: total, files: listed },
  };
}
