import { describe, expect, it } from "vitest";
import { fileTypeChange, withFileType } from "./template-type";
import { templateFileOf } from "./templates";

// Slice 10 Task 13: the type of a template whose file the template step would refuse. Synthetic data only.

const FILE = (fileExtension: string) => ({ fileExtension, size: 3, base64: "QUJD" });

describe("fileTypeChange", () => {
  it.each<[string, string, string]>([
    ["DOCX", "pdf", "PDF"],
    ["PDF", "docx", "DOCX"],
    ["QSD", "doc", "DOC"],
    ["DOC", "docx", "DOCX"],
  ])("offers the type of the file when the type is %s and the file is %s", (type, extension, to) => {
    expect(fileTypeChange({ type, file: FILE(extension) })).toEqual({ from: type, to });
  });

  it.each<[string, Record<string, unknown>]>([
    ["a file that matches the type", { type: "PDF", file: FILE("pdf") }],
    ["a QSD file", { type: "PDF", file: FILE("qsd") }],
    ["a file extension in capitals", { type: "DOCX", file: FILE("PDF") }],
    ["a file extension that SchemeServe does not know", { type: "PDF", file: FILE("xlsx") }],
    ["a type that SchemeServe does not know", { type: "XLSX", file: FILE("pdf") }],
    ["no type", { file: FILE("pdf") }],
    ["no file", { type: "DOCX" }],
  ])("offers no change for %s", (_name, body) => {
    expect(fileTypeChange(body)).toBeUndefined();
  });
});

describe("withFileType", () => {
  it("sets the type to that of the file, so that the template step takes the file", () => {
    const body = { name: "Synth", type: "DOCX", file: FILE("pdf") };
    expect(templateFileOf(body, "template Synth").ok).toBe(false);
    const changed = withFileType(body);
    expect(changed.type).toBe("PDF");
    expect(templateFileOf(changed, "template Synth")).toMatchObject({ ok: true, extension: "pdf" });
    // The body of the bundle does not change.
    expect(body.type).toBe("DOCX");
  });

  it("keeps a body that has no change to offer", () => {
    const body = { type: "PDF", file: FILE("qsd") };
    expect(withFileType(body)).toBe(body);
  });
});
