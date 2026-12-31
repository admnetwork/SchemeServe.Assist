import { describe, expect, it } from "vitest";
import { bytesOf, fileDocument, firstPart, isLoaded, isMarkdownName, kindOf, markdownDocument, textDocument, TEXT_LIMIT } from "./file-document";

// The value that the file viewer takes (slice 19 Task 25). All texts are made up.

describe("a file document", () => {
  it.each([
    ["summary.md", "", "markdown"],
    ["NOTES.MARKDOWN", "", "markdown"],
    ["notes", "text/markdown;charset=utf-8", "markdown"],
    ["notes.txt", "text/plain", "other"],
    ["md", "", "other"],
    ["set.zip", "application/zip", "other"],
    ["rates.csv", "application/octet-stream", "csv"],
    ["rates", "text/csv;charset=utf-8", "csv"],
    ["map.json", "", "json"],
    ["map", "application/json", "json"],
    ["schedule.PDF", "", "pdf"],
    ["schedule", "application/pdf", "pdf"],
    ["wording.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "other"],
    ["page.html", "text/html", "html"],
    ["page.HTM", "", "html"],
    ["page", "text/html;charset=utf-8", "html"],
    ["schedule.QSD", "text/plain", "qsd"],
  ])("gives %s with the type %j the kind %s", (name, type, kind) => {
    expect(kindOf(name, type)).toBe(kind);
  });

  it("knows the name of a Markdown file", () => {
    expect(["a.md", "a.Markdown", "a.docx", "a.md.pdf"].map(isMarkdownName)).toEqual([true, true, false, false]);
  });

  it("gives the exact bytes of the text and of the file", () => {
    const text = "\ufeffA £1 line\r\n\n end  \n";
    expect(bytesOf(markdownDocument("a.md", text, "export-summary"))).toEqual(new TextEncoder().encode(text));
    const bytes = new Uint8Array([1, 2, 3]);
    const file = fileDocument({ name: "a.bin", type: "application/octet-stream", content: bytes, place: "submission" });
    expect(file.kind).toBe("other");
    expect(bytesOf(file)).toBe(bytes);
  });

  it.each([
    ["notes.txt", "notes.txt", "text/plain"],
    ["notes.md", "notes.md", "text/markdown"],
    ["schedule.v2.pdf", "schedule.v2.md", "text/markdown"],
    ["Pasted text", "Pasted text.md", "text/markdown"],
  ])("shows the text of %s as Markdown, with the name %s", (name, shown, type) => {
    expect(textDocument(name, "a", "submission")).toEqual({ name: shown, kind: "markdown", type, content: "a", place: "submission" });
  });

  it("does not show bytes as Markdown", () => {
    expect(fileDocument({ name: "a.md", type: "text/markdown", content: new Uint8Array([35]), place: "submission" }).kind).toBe("other");
  });

  it.each(["csv", "json"])("reads the bytes of a %s file as text, and gives the exact bytes back", (end) => {
    const bytes = new TextEncoder().encode("\ufeff[1]\r\n");
    const file = fileDocument({ name: `a.${end}`, type: "", content: bytes, place: "rating-files" });
    expect([file.kind, file.content]).toEqual([end, "\ufeff[1]\r\n"]);
    expect(bytesOf(file)).toEqual(bytes);
  });

  it("does not show bytes that are not UTF-8 as text", () => {
    const bytes = new Uint8Array([0x61, 0xa3]);
    expect(fileDocument({ name: "a.csv", type: "", content: bytes, place: "rating-files" })).toMatchObject({ kind: "other", content: bytes });
  });

  it("reads the bytes of a template as text. Bytes that are not UTF-8 stay bytes, and the kind stays", () => {
    const template = (content: Uint8Array) => fileDocument({ name: "a.qsd", type: "", content, place: "document-template" });
    expect(template(new TextEncoder().encode("<p>£1</p>"))).toMatchObject({ kind: "qsd", content: "<p>£1</p>" });
    const bytes = new Uint8Array([0x61, 0xa3]);
    expect(template(bytes)).toMatchObject({ kind: "qsd", content: bytes });
  });

  it("knows a file that the person loaded from a file that Assist made", () => {
    expect([isLoaded("submission"), isLoaded("export-summary")]).toEqual([true, false]);
  });
});

describe("the first part of a text", () => {
  it("is the whole text up to the limit", () => {
    const text = "a".repeat(TEXT_LIMIT);
    expect(firstPart(text)).toBe(text);
  });

  it("ends at the end of a line", () => {
    const line = `${"a".repeat(99)}\n`;
    const part = firstPart(line.repeat(TEXT_LIMIT / 100 + 5).slice(1));
    expect(part.length).toBeLessThanOrEqual(TEXT_LIMIT);
    expect(part.length).toBeGreaterThan(TEXT_LIMIT - 101);
    expect(part.endsWith("a\n")).toBe(true);
  });

  it("does not cut a character of a very long line in two", () => {
    const part = firstPart(`a${"😀".repeat(TEXT_LIMIT)}`);
    expect(part.length).toBe(TEXT_LIMIT - 1);
    expect(part.endsWith("😀")).toBe(true);
  });
});
