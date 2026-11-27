import { describe, expect, it } from "vitest";
import {
  pastedSubmission,
  readSubmission,
  SUBMISSION_MAX_CHARACTERS,
  submissionKind,
  submissionSource,
  tooLargeToRead,
} from "./submission";

// Slice 5 Task 3. Phase 1 takes a .txt or .md file, or pasted text. Synthetic text only.

const TEXT = "Synthetic proposal for property owners insurance.\nBuildings sum insured: 100,000.";

describe("submissionKind", () => {
  it("takes .txt and .md, with no regard to case", () => {
    expect(submissionKind("broker.txt")).toBe("text");
    expect(submissionKind("BROKER.TXT")).toBe("text");
    expect(submissionKind("broker.md")).toBe("markdown");
    expect(submissionKind("broker.Md")).toBe("markdown");
  });

  it("refuses every other kind, PDF and DOCX included", () => {
    expect(submissionKind("broker.pdf")).toBeNull();
    expect(submissionKind("broker.docx")).toBeNull();
    expect(submissionKind("broker")).toBeNull();
    expect(submissionKind("broker.txt.exe")).toBeNull();
  });
});

describe("readSubmission", () => {
  it("gives the name, the kind, the text, and the count of characters", () => {
    expect(readSubmission("broker.md", TEXT)).toEqual({
      ok: true,
      submission: { name: "broker.md", kind: "markdown", text: TEXT, characters: TEXT.length },
    });
  });

  it("refuses a file kind other than .txt or .md", () => {
    expect(readSubmission("broker.pdf", TEXT)).toEqual({ ok: false, reason: "kind" });
  });

  it("refuses a text with no characters other than white space", () => {
    expect(readSubmission("broker.txt", " \n\t ")).toEqual({ ok: false, reason: "empty" });
  });

  it("refuses a text over the character limit, and takes a text at the limit", () => {
    expect(readSubmission("broker.txt", "a".repeat(SUBMISSION_MAX_CHARACTERS + 1))).toEqual({ ok: false, reason: "too-long" });
    expect(readSubmission("broker.txt", "a".repeat(SUBMISSION_MAX_CHARACTERS)).ok).toBe(true);
  });

  it("counts a character outside the basic plane once", () => {
    const result = readSubmission("broker.txt", "£€😀");
    expect(result.ok && result.submission.characters).toBe(3);
  });
});

describe("pastedSubmission", () => {
  it("names pasted text 'Pasted text'", () => {
    expect(pastedSubmission(TEXT)).toEqual({
      ok: true,
      submission: { name: "Pasted text", kind: "pasted", text: TEXT, characters: TEXT.length },
    });
  });

  it("refuses empty pasted text and text over the limit", () => {
    expect(pastedSubmission("   ")).toEqual({ ok: false, reason: "empty" });
    expect(pastedSubmission("a".repeat(SUBMISSION_MAX_CHARACTERS + 1))).toEqual({ ok: false, reason: "too-long" });
  });
});

describe("tooLargeToRead", () => {
  // UTF-8 uses at most 4 bytes for one character. A larger file cannot be at the limit, so Assist does not read it.
  it("refuses a file of more bytes than the limit can hold", () => {
    expect(tooLargeToRead(SUBMISSION_MAX_CHARACTERS * 4)).toBe(false);
    expect(tooLargeToRead(SUBMISSION_MAX_CHARACTERS * 4 + 1)).toBe(true);
  });
});

describe("submissionSource", () => {
  it("holds the name and the count of characters, and never the text", () => {
    const read = readSubmission("broker.txt", TEXT);
    if (!read.ok) throw new Error("The text must read.");
    const source = submissionSource(read.submission, "dev", "2026-11-27T10:00:00.000Z");
    expect(source).toEqual({
      id: "submission",
      name: "broker.txt",
      environment: "dev",
      path: "(local file)",
      readAt: "2026-11-27T10:00:00.000Z",
      size: { characters: TEXT.length },
    });
    expect(JSON.stringify(source)).not.toContain("Synthetic proposal");
  });

  it("gives pasted text its own path", () => {
    const read = pastedSubmission(TEXT);
    if (!read.ok) throw new Error("The text must read.");
    expect(submissionSource(read.submission, "live", "2026-11-27T10:00:00.000Z").path).toBe("(pasted text)");
  });
});
