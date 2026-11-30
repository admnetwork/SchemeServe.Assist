import { describe, expect, it } from "vitest";
import { bundleText, cleanFileName, fileHeader, fileKind, fileSections, tooLongText, type BundlePart } from "./file-bundle";
import { bundleSources, submissionSources, type Submission } from "./submission";

// Slice 5 Task 18f: one transcript of a bundle of files, with a header line "File <n>: <name>" for each file that code
// read. Synthetic names and text only.

const parts: BundlePart[] = [
  { name: "broker-email.eml", kind: "email", text: "From: broker@example.test\n\nInception date: 1 January 2027", attachments: 2 },
  { name: "proposal.pdf", kind: "pdf", parent: 0, text: "Page 1\nName of firm   Example Architects", formFieldValues: 3 },
  { name: "logo.png", kind: "other", parent: 0, text: null, notRead: "kind" },
  { name: "notes.txt", kind: "text", text: "Largest contract: 500,000\n" },
];

describe("fileKind", () => {
  it("knows each kind by its extension", () => {
    expect(["a.TXT", "a.md", "a.pdf", "a.docx", "a.eml", "a.MSG", "a.png", "a"].map(fileKind)).toEqual(["text", "markdown", "pdf", "docx", "email", "email", "other", "other"]);
  });
});

describe("cleanFileName", () => {
  it("removes line breaks and control characters, and gives a name to an empty one", () => {
    expect(cleanFileName(" a\r\nb\u0000c‮d.pdf ")).toBe("a b c d.pdf");
    expect(cleanFileName("  \n ")).toBe("file");
  });
});

describe("bundleText", () => {
  it("writes each file that code read under its header, in order, and numbers only those", () => {
    const { text, files } = bundleText(parts)!;
    expect(text).toBe(
      [
        fileHeader(1, "broker-email.eml"),
        "From: broker@example.test",
        "",
        "Inception date: 1 January 2027",
        "",
        fileHeader(2, "proposal.pdf"),
        "Page 1",
        "Name of firm   Example Architects",
        "",
        fileHeader(3, "notes.txt"),
        "Largest contract: 500,000",
      ].join("\n"),
    );
    expect(fileHeader(2, "proposal.pdf")).toBe("File 2: proposal.pdf");
    expect(files.map((file) => [file.name, file.number, file.parent, file.notRead])).toEqual([
      ["broker-email.eml", 1, undefined, undefined],
      ["proposal.pdf", 2, 1, undefined],
      ["logo.png", undefined, 1, "kind"],
      ["notes.txt", 3, undefined, undefined],
    ]);
    expect(files.map((file) => file.characters)).toEqual([57, 40, 0, 25]);
  });

  it("gives null when the text of a file holds a line that reads as the next header", () => {
    const tricky: BundlePart[] = [
      { name: "a.txt", kind: "text", text: "One\n\nFile 2: fake" },
      { name: "b.txt", kind: "text", text: "Two" },
    ];
    expect(bundleText(tricky)).toBeNull();
  });
});

describe("fileSections", () => {
  it("gives the body of each file with its offsets, its first line, and its name", () => {
    const { text } = bundleText(parts)!;
    const sections = fileSections(text)!;
    expect(sections.map((section) => [section.number, section.name, section.firstLine])).toEqual([
      [1, "broker-email.eml", 2],
      [2, "proposal.pdf", 7],
      [3, "notes.txt", 11],
    ]);
    expect(text.slice(sections[1]!.start, sections[1]!.end)).toBe("Page 1\nName of firm   Example Architects");
    expect(text.slice(sections[2]!.start, sections[2]!.end)).toBe("Largest contract: 500,000");
  });

  it("gives null for a text that is not a bundle", () => {
    expect(fileSections("Page 1\nSome text")).toBeNull();
    expect(fileSections("")).toBeNull();
  });
});

describe("tooLongText", () => {
  it("says that the bundle is too long and lists each file with its count", () => {
    const { files } = bundleText(parts)!;
    expect(tooLongText(files)).toBe(
      "The files have more than 200,000 characters of text in all, so Assist did not read them. Drop fewer files, or paste the text. The files: broker-email.eml (57 characters), proposal.pdf (40 characters), logo.png (not read), notes.txt (25 characters).",
    );
  });
});

describe("bundleSources", () => {
  const { text, files } = bundleText(parts)!;
  const submission: Submission = { name: "Bundle of 4 files", kind: "bundle", text, characters: 141, files };

  it("gives a bundle row with the totals, then one row for each file with its own note", () => {
    const sources = bundleSources(submission, "dev", "2026-11-30T10:00:00.000Z");
    expect(sources.map((source) => [source.id, source.name, source.path, source.size, source.note])).toEqual([
      ["submission", "Bundle of 4 files", "(local files)", { files: 4, characters: 141 }, "3 files read, 1 not read."],
      ["submission-file-1", "broker-email.eml", "(local file, email)", { characters: 57 }, "File 1. Email with 2 attachments."],
      ["submission-file-2", "proposal.pdf", "(local file, converted from PDF)", { characters: 40 }, "File 2. Attachment of file 1. Converted from PDF. 3 form field values read."],
      ["submission-file-3", "logo.png", "(local file)", {}, "Attachment of file 1. Not read: Assist cannot read this kind of file."],
      ["submission-file-4", "notes.txt", "(local file)", { characters: 25 }, "File 3."],
    ]);
  });

  it("gives one row for a submission that is not a bundle", () => {
    const single: Submission = { name: "a.txt", kind: "text", text: "x", characters: 1 };
    expect(submissionSources(single, "dev", "2026-11-30T10:00:00.000Z")).toHaveLength(1);
    expect(submissionSources(submission, "dev", "2026-11-30T10:00:00.000Z")).toHaveLength(5);
  });

  it("names the pages not read of a PDF in its row", () => {
    const pdf: BundlePart[] = [{ name: "scan.pdf", kind: "pdf", text: "Page 1\n(Not read. The page has no text layer.)", unreadPages: [{ page: 1, reason: "no-text", detail: "The page has no text layer." }] }];
    const built = bundleText(pdf)!;
    const rows = bundleSources({ name: "Bundle of 1 file", kind: "bundle", text: built.text, characters: 1, files: built.files }, "dev", "2026-11-30T10:00:00.000Z");
    expect(rows[1]!.note).toBe("File 1. Converted from PDF. Page not read: 1.");
  });
});
