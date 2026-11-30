import { describe, expect, it, vi } from "vitest";
import { ascii, attachmentStorage, binaryProperty, buildCfb, unicodeProperty } from "../../../test/cfb-fixture";
import { fileSections } from "../../domain/ingest/file-bundle";
import type { ConvertKind } from "../../domain/ingest/submission";
import { quoteFinder } from "../../domain/ingest/facts";
import type { ConvertResult } from "./convert-file";
import { BUNDLE_MAX_BYTES, BUNDLE_TEXT, readBundle, wantsBundle } from "./read-bundle";

// Slice 5 Task 18f: a drop of several files, or of an email, gives one bundle. Synthetic files only.

function base64(data: Uint8Array): string {
  let binary = "";
  for (const byte of data) binary += String.fromCharCode(byte);
  return btoa(binary);
}

const PDF = ascii("%PDF-1.4 synthetic proposal");

function eml(attachment: Uint8Array = PDF): File {
  const text = [
    "From: Synthetic Broker <broker@example.test>",
    "To: uw@example.test",
    "Date: Mon, 30 Nov 2026 09:15:00 +0000",
    "Subject: Synthetic architects",
    'Content-Type: multipart/mixed; boundary="b"',
    "",
    "--b",
    "Content-Type: text/plain",
    "",
    "Inception date: 1 January 2027",
    "Limit of indemnity: 2,000,000",
    "--b",
    'Content-Type: application/pdf; name="proposal.pdf"',
    "Content-Disposition: attachment; filename=proposal.pdf",
    "Content-Transfer-Encoding: base64",
    "",
    base64(attachment),
    "--b",
    "Content-Type: image/png",
    "Content-Disposition: inline; filename=logo.png",
    "Content-Transfer-Encoding: base64",
    "",
    base64(ascii("PNG")),
    "--b--",
    "",
  ].join("\r\n");
  return new File([text], "16846058-email.eml");
}

function converter(texts: Record<string, ConvertResult> = {}) {
  return vi.fn(async (file: File, _kind: ConvertKind): Promise<ConvertResult> => texts[file.name] ?? { ok: true, text: `Page 1\nText of ${file.name}` });
}

describe("wantsBundle", () => {
  it("is true for several files, or for one email", () => {
    expect(wantsBundle([new File(["a"], "a.txt")])).toBe(false);
    expect(wantsBundle([new File(["a"], "a.pdf")])).toBe(false);
    expect(wantsBundle([new File(["a"], "a.eml")])).toBe(true);
    expect(wantsBundle([new File(["a"], "a.MSG")])).toBe(true);
    expect(wantsBundle([new File(["a"], "a.txt"), new File(["b"], "b.txt")])).toBe(true);
  });
});

describe("readBundle", () => {
  it("reads the email first, then its attachments, then the other files, each under its header", async () => {
    const convert = converter();
    const notes = new File(["Largest contract: 500,000\n"], "notes.txt");
    const result = await readBundle({ files: [notes, eml()], convert });
    if (!result.ok) throw new Error(result.text);
    const { submission } = result;
    expect(submission.kind).toBe("bundle");
    expect(submission.name).toBe("Bundle of 4 files");
    expect(submission.original).toBeUndefined();
    const sections = fileSections(submission.text)!;
    expect(sections.map((section) => section.name)).toEqual(["16846058-email.eml", "proposal.pdf", "notes.txt"]);
    expect(submission.text.startsWith("File 1: 16846058-email.eml\nFrom: Synthetic Broker <broker@example.test>\n")).toBe(true);
    expect(submission.text).toContain("Subject: Synthetic architects\nAttachments: proposal.pdf, logo.png\n\nInception date: 1 January 2027");
    expect(submission.text).toContain("\n\nFile 2: proposal.pdf\nPage 1\nText of proposal.pdf\n\nFile 3: notes.txt\nLargest contract: 500,000");
    expect(submission.files!.map((file) => [file.name, file.number, file.parent, file.notRead])).toEqual([
      ["16846058-email.eml", 1, undefined, undefined],
      ["proposal.pdf", 2, 1, undefined],
      ["logo.png", undefined, 1, "kind"],
      ["notes.txt", 3, undefined, undefined],
    ]);
    expect(convert).toHaveBeenCalledTimes(1);
    const sent = convert.mock.calls[0]!;
    expect(sent[0].name).toBe("proposal.pdf");
    expect(sent[1]).toBe("pdf");
    expect(new Uint8Array(await sent[0].arrayBuffer())).toEqual(PDF);
    // The global line of a quote, and the name of its file.
    expect(quoteFinder(submission.text)("Largest contract: 500,000")![0]).toMatchObject({ file: "notes.txt" });
  });

  it("reads a file of the same bytes once and lists it once", async () => {
    const convert = converter();
    const again = new File([PDF], "proposal-copy.pdf");
    const result = await readBundle({ files: [eml(), again, new File(["x"], "a.txt"), new File(["x"], "b.txt")], convert });
    if (!result.ok) throw new Error(result.text);
    expect(result.submission.files!.map((file) => file.name)).toEqual(["16846058-email.eml", "proposal.pdf", "logo.png", "a.txt"]);
    expect(convert).toHaveBeenCalledTimes(1);
  });

  it("lists a file of an unknown kind as not read, and still reads the others", async () => {
    const result = await readBundle({ files: [new File(["x"], "photo.jpg"), new File(["Some text"], "a.txt")], convert: converter() });
    if (!result.ok) throw new Error(result.text);
    expect(result.submission.files!.map((file) => [file.name, file.notRead])).toEqual([
      ["photo.jpg", "kind"],
      ["a.txt", undefined],
    ]);
    expect(result.submission.text).toBe("File 1: a.txt\nSome text");
  });

  it("refuses files over the total size limit before it reads any", async () => {
    const convert = converter();
    const big = new File([new Uint8Array(BUNDLE_MAX_BYTES - 10)], "big.pdf");
    const result = await readBundle({ files: [big, new File([new Uint8Array(11)], "b.txt")], convert });
    expect(result).toEqual({ ok: false, text: BUNDLE_TEXT.tooLarge });
    expect(BUNDLE_TEXT.tooLarge).toBe("The files are larger than 30 MiB in all. Drop fewer files.");
    expect(convert).not.toHaveBeenCalled();
  });

  it("refuses a bundle over the character limit and lists each file, never cut", async () => {
    const result = await readBundle({ files: [new File(["a".repeat(150_000)], "a.txt"), new File(["b".repeat(60_000)], "b.md")], convert: converter() });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.text).toContain("The files have more than 200,000 characters of text in all");
    expect(result.text).toContain("a.txt (150,000 characters), b.md (60,000 characters)");
  });

  it("reads an Outlook .msg with its attachments, and skips a damaged stream", async () => {
    const msg = buildCfb([
      unicodeProperty("007D", "From: broker@example.test\r\nSubject: Synthetic msg\r\n\r\n"),
      unicodeProperty("1000", "Limit of indemnity: 2,000,000"),
      attachmentStorage(0, [unicodeProperty("3707", "claims.pdf"), binaryProperty("3701", ascii("%PDF claims"))]),
      attachmentStorage(1, [unicodeProperty("3707", "broken.pdf"), binaryProperty("3701", ascii("%PDF broken"), true)]),
    ]);
    const convert = converter();
    const result = await readBundle({ files: [new File([msg], "email.msg")], convert });
    if (!result.ok) throw new Error(result.text);
    expect(fileSections(result.submission.text)!.map((section) => section.name)).toEqual(["email.msg", "claims.pdf"]);
    expect(result.submission.text).toContain("From: broker@example.test\nSubject: Synthetic msg\nAttachments: claims.pdf\n\nLimit of indemnity: 2,000,000");
    expect(convert).toHaveBeenCalledTimes(1);
  });

  it("lists an email that Assist cannot read as not read", async () => {
    const result = await readBundle({ files: [new File(["not a compound file"], "bad.msg"), new File(["Text"], "a.txt")], convert: converter() });
    if (!result.ok) throw new Error(result.text);
    expect(result.submission.files!.map((file) => [file.name, file.notRead])).toEqual([
      ["bad.msg", "email"],
      ["a.txt", undefined],
    ]);
  });

  it("lists a file whose conversion failed as not read, with its pages not read kept for a PDF", async () => {
    const unread = [{ page: 1, reason: "no-text" as const, detail: "The page has no text layer." }];
    const convert = converter({ "scan.pdf": { ok: false, reason: "not-convertible", unread }, "form.docx": { ok: false, reason: "failed" } });
    const result = await readBundle({ files: [new File(["%PDF"], "scan.pdf"), new File(["PK"], "form.docx"), new File(["Text"], "a.txt")], convert });
    if (!result.ok) throw new Error(result.text);
    const files = result.submission.files!;
    expect(files.map((file) => [file.name, file.notRead])).toEqual([
      ["scan.pdf", undefined],
      ["form.docx", "conversion"],
      ["a.txt", undefined],
    ]);
    expect(files[0]!.unreadPages).toEqual(unread);
    expect(result.submission.text).toContain("File 1: scan.pdf\nPage 1\n(Not read. The page has no text layer.)");
  });

  // Task 18g: the vision model reads the pages not read of a PDF in a bundle, so the PDF keeps its file in memory.
  it("keeps the file of a PDF with pages not read, dropped or attached, for the vision model, and no file of another PDF", async () => {
    const unread = [{ page: 2, reason: "no-text" as const, detail: "The page has no text layer." }];
    const convert = converter({
      "scan.pdf": { ok: true, text: "Page 1\nText\n\nPage 2\n(Not read. The page has no text layer.)", unread },
      "proposal.pdf": { ok: true, text: "Page 1\nText\n\nPage 2\n(Not read. The page has no text layer.)", unread },
    });
    const dropped = new File(["%PDF scan"], "scan.pdf");
    const result = await readBundle({ files: [dropped, new File(["%PDF other"], "other.pdf"), eml()], convert });
    if (!result.ok) throw new Error(result.text);
    const files = result.submission.files!;
    const byName = (name: string) => files.find((file) => file.name === name)!;
    expect(byName("proposal.pdf").original?.name).toBe("proposal.pdf");
    expect(byName("proposal.pdf").original?.size).toBe(PDF.length);
    expect(byName("scan.pdf").original).toBe(dropped);
    expect(byName("other.pdf").original).toBeUndefined();
    expect(byName("16846058-email.eml").original).toBeUndefined();
  });

  it("lists a PDF or a DOCX as not read when no converter is given", async () => {
    const result = await readBundle({ files: [new File(["%PDF"], "a.pdf"), new File(["Text"], "a.txt")] });
    if (!result.ok) throw new Error(result.text);
    expect(result.submission.files!.map((file) => file.notRead)).toEqual(["kind", undefined]);
  });

  it("refuses a bundle with no file read", async () => {
    expect(await readBundle({ files: [new File(["x"], "a.png"), new File(["  "], "b.txt")] })).toEqual({ ok: false, text: BUNDLE_TEXT.nothingRead });
  });
});
