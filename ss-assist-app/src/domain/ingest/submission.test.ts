import { describe, expect, it } from "vitest";
import {
  canTakeEdits,
  editedSubmission,
  CONVERT_MAX_BYTES,
  convertedSubmission,
  convertKind,
  pastedSubmission,
  readSubmission,
  SUBMISSION_MAX_CHARACTERS,
  submissionKind,
  submissionSource,
  tooLargeToRead,
  type Submission,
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

// Slice 5 Task 18: a PDF or a DOCX goes to the Worker for conversion. The converted text then reads as a submission.
describe("convertKind", () => {
  it("takes .pdf and .docx, with no regard to case", () => {
    expect(convertKind("broker.pdf")).toBe("pdf");
    expect(convertKind("BROKER.PDF")).toBe("pdf");
    expect(convertKind("broker.docx")).toBe("docx");
    expect(convertKind("broker.Docx")).toBe("docx");
  });

  it("refuses every other kind", () => {
    for (const name of ["broker.txt", "broker.doc", "broker.pdf.exe", "broker", "broker.xlsx"]) expect(convertKind(name)).toBeNull();
  });
});

describe("convertedSubmission", () => {
  it("keeps the original name in the browser, with the kind of the file", () => {
    expect(convertedSubmission("broker.pdf", "pdf", TEXT)).toEqual({
      ok: true,
      submission: { name: "broker.pdf", kind: "pdf", text: TEXT, characters: TEXT.length },
    });
  });

  it("refuses an empty text and a text over the limit, and never cuts it", () => {
    expect(convertedSubmission("broker.docx", "docx", " \n ")).toEqual({ ok: false, reason: "empty" });
    expect(convertedSubmission("broker.docx", "docx", "a".repeat(SUBMISSION_MAX_CHARACTERS + 1))).toEqual({ ok: false, reason: "too-long" });
  });

  it("has a body limit of 10 MiB", () => {
    expect(CONVERT_MAX_BYTES).toBe(10 * 1024 * 1024);
  });
});

describe("submissionSource of a converted file", () => {
  it("says that the file was converted", () => {
    const pdf = convertedSubmission("broker.pdf", "pdf", TEXT);
    const docx = convertedSubmission("broker.docx", "docx", TEXT);
    if (!pdf.ok || !docx.ok) throw new Error("The text must read.");
    expect(submissionSource(pdf.submission, "dev", "2026-11-27T10:00:00.000Z").path).toBe("(local file, converted from PDF)");
    expect(submissionSource(docx.submission, "dev", "2026-11-27T10:00:00.000Z").path).toBe("(local file, converted from DOCX)");
    expect(submissionSource(pdf.submission, "dev", "2026-11-27T10:00:00.000Z").note).toBe("Converted from PDF");
    expect(submissionSource(docx.submission, "dev", "2026-11-27T10:00:00.000Z").note).toBe("Converted from DOCX");
  });

  it("names the pages that Assist could not read, by number only", () => {
    const pdf = convertedSubmission("broker.pdf", "pdf", TEXT);
    if (!pdf.ok) throw new Error("The text must read.");
    const submission = {
      ...pdf.submission,
      unreadPages: [
        { page: 4, reason: "no-text" as const, detail: "The page has no text layer." },
        { page: 5, reason: "unknown-glyph" as const, detail: "x" },
      ],
    };
    expect(submissionSource(submission, "dev", "2026-11-27T10:00:00.000Z").note).toBe("Converted from PDF. Pages not read: 4, 5.");
    expect(submissionSource({ ...submission, unreadPages: [submission.unreadPages[0]!] }, "dev", "2026-11-27T10:00:00.000Z").note).toBe("Converted from PDF. Page not read: 4.");
  });

  // Task 18d: the note says how many form field values Assist read.
  it("says how many form field values Assist read", () => {
    const pdf = convertedSubmission("broker.pdf", "pdf", TEXT);
    if (!pdf.ok) throw new Error("The text must read.");
    const at = "2026-11-27T10:00:00.000Z";
    expect(submissionSource({ ...pdf.submission, formFieldValues: 97 }, "dev", at).note).toBe("Converted from PDF. 97 form field values read.");
    expect(submissionSource({ ...pdf.submission, formFieldValues: 1 }, "dev", at).note).toBe("Converted from PDF. 1 form field value read.");
    expect(submissionSource({ ...pdf.submission, formFieldValues: 0 }, "dev", at).note).toBe("Converted from PDF");
    const unreadPages = [{ page: 2, reason: "form-field" as const, detail: "x" }];
    expect(submissionSource({ ...pdf.submission, formFieldValues: 4, unreadPages }, "dev", at).note).toBe("Converted from PDF. 4 form field values read. Page not read: 2.");
  });
});

// Slice 5 Task 21: the JSON body of a quote call. Synthetic bodies only.
describe("a quote request", () => {
  const REQUEST = JSON.stringify({ SchemeId: 55, Answers: [{ questionName: "RolloverYN", value: "No" }, { questionName: "BrokerName", value: null }] });
  const at = "2026-12-01T10:00:00.000Z";

  it("takes a .json file as a quote request, with no regard to case", () => {
    expect(submissionKind("request.json")).toBe("quote-request");
    expect(submissionKind("REQUEST.JSON")).toBe("quote-request");
    const result = readSubmission("request.json", REQUEST);
    expect(result.ok && result.submission.kind).toBe("quote-request");
  });

  it("takes pasted text that starts with { and holds an Answers list as a quote request", () => {
    const result = pastedSubmission(`  \n${REQUEST}\n`);
    expect(result.ok && result.submission).toMatchObject({ name: "Pasted quote request", kind: "quote-request" });
    const lower = pastedSubmission(JSON.stringify({ schemeid: 55, answers: [] }));
    expect(lower.ok && lower.submission.kind).toBe("quote-request");
  });

  it("keeps other pasted text as a broker submission", () => {
    for (const text of [TEXT, "{ not JSON", JSON.stringify({ SchemeId: 55 }), JSON.stringify({ Answers: {} }), `Note: ${REQUEST}`, "[]"]) {
      const result = pastedSubmission(text);
      expect(result.ok && result.submission).toMatchObject({ name: "Pasted text", kind: "pasted" });
    }
  });

  it("shows the file name, or Pasted quote request, and the size in Context", () => {
    const dropped = readSubmission("request.json", REQUEST);
    if (!dropped.ok) throw new Error("not read");
    const source = submissionSource(dropped.submission, "dev", at);
    expect(source).toMatchObject({ name: "request.json", path: "(local file, quote request)", size: { characters: REQUEST.length } });
    const pasted = pastedSubmission(REQUEST);
    if (!pasted.ok) throw new Error("not read");
    expect(submissionSource(pasted.submission, "dev", at)).toMatchObject({ name: "Pasted quote request", path: "(pasted quote request)" });
  });
});

// Slice 19 Task 26.
describe("the edited text of a submission", () => {
  const original = Object.assign(new Blob(["bytes"]), { name: "synth.docx" });
  const docx = { name: "synth.docx", kind: "docx" as const, text: TEXT, characters: TEXT.length, original };

  it("keeps the name, the kind, and the original file, and counts the new text", () => {
    expect(editedSubmission(docx, "New text")).toEqual({ ok: true, submission: { ...docx, text: "New text", characters: 8, first: docx, isEdited: true } });
  });

  it.each(["broker.md", "broker.txt"])("keeps the first text of %s as its original, also after more edits", async (name) => {
    const first = readSubmission(name, "Words of the broker £");
    const once = first.ok && editedSubmission(first.submission, "One edit");
    const twice = once && once.ok && editedSubmission(once.submission, "Two edits");
    if (!twice || !twice.ok) throw new Error("not read");
    expect([twice.submission.text, twice.submission.original?.name, await twice.submission.original?.text()]).toEqual(["Two edits", name, "Words of the broker £"]);
  });

  it("is the first submission again when an edit brings the first text back", () => {
    for (const first of [docx, { name: "broker.txt", kind: "txt" as const, text: TEXT, characters: TEXT.length }]) {
      const once = editedSubmission(first as Submission, "One edit");
      const twice = once.ok && editedSubmission(once.submission, "Two edits");
      expect(twice && twice.ok && twice.submission.isEdited).toBe(true);
      expect(twice && twice.ok && editedSubmission(twice.submission, TEXT)).toEqual({ ok: true, submission: first });
    }
  });

  it.each([
    [" \n", "empty"],
    ["a".repeat(SUBMISSION_MAX_CHARACTERS + 1), "too-long"],
    ['{"answers": [], "schemeId": 1}', "kind"],
  ])("refuses a text as a new submission does (%#)", (text, reason) => {
    expect(editedSubmission(docx, text)).toEqual({ ok: false, reason });
  });

  it.each([
    ["a DOCX", {}, true],
    ["a PDF with an unread page", { kind: "pdf" as const, unreadPages: [{ page: 2 }] }, false],
    ["a bundle", { kind: "bundle" as const }, false],
    ["a quote request", { kind: "quote-request" as const }, false],
  ])("can take the place of %s only when no mark holds a place in the text", (_, change, can) => {
    expect(canTakeEdits({ ...docx, ...change } as Submission)).toBe(can);
  });
});
