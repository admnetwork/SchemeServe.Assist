import { describe, expect, it } from "vitest";
import { slotProblems } from "./slots";
import { base64ToBytes, bytesToBase64, templateRecord, type TemplateRead } from "./templates";

// Template export. Plan: docs/specs/doing/slice-7-scheme-export-import-plan.md, Task 13.
// Synthetic data only: scheme 101, insurer 5, templates 8401+, and small made-up file bytes.

type Json = Record<string, unknown>;

// One template as GET /documenttemplates/{id} gives it (DocumentTemplatesApi/Models/DocumentTemplate.cs:62-176).
function rawTemplate(documentTemplateId: number, insurerId: number, name: string): Json {
  return {
    schemeId: 101,
    insurerId,
    importTemplateId: 77,
    name,
    standardHeader: true,
    standardFooter: false,
    useWatermark: false,
    landscape: false,
    pageNumbers: true,
    topMargin: 10,
    bottomMargin: null,
    leftMargin: null,
    rightMargin: null,
    pageNumberMargin: null,
    orderBy: 3,
    enabled: true,
    attachToEmail: false,
    limitedToType: "Any",
    limitedToStatus: null,
    type: "DOCX",
    generationType: "FirstPremium",
    generationStatus: "OnCover",
    masterAccountId: 7,
    accountId: 7,
    documentTemplateId,
    fileLocationAccountId: 7,
    history: 4,
    fileExtension: "docx",
    fileUrl: "https://synthstore.blob.core.windows.net/archive/x.docx?sig=synthetic",
    createdByIP: "10.0.0.1",
    createdById: 1,
    createdDate: "2026-01-01T00:00:00",
  };
}

function read(documentTemplateId = 8401, insurerId = 5, bytes = new Uint8Array([0, 1, 2, 250, 255])): TemplateRead {
  return { documentTemplateId, record: rawTemplate(documentTemplateId, insurerId, `Synth template ${documentTemplateId}`), file: { fileExtension: "docx", bytes } };
}

describe("templateRecord", () => {
  it("keeps the create fields and the file as base64, and leaves out the fields that Core sets", () => {
    const record = templateRecord(read());
    const body = record.body as Json;
    expect(record.unit).toEqual({ kind: "template", sourceId: 8401 });
    expect(body.name).toBe("Synth template 8401");
    expect(body.type).toBe("DOCX");
    expect(body.generationStatus).toBe("OnCover");
    expect(body.file).toEqual({ fileExtension: "docx", size: 5, base64: bytesToBase64(new Uint8Array([0, 1, 2, 250, 255])) });
    for (const field of ["documentTemplateId", "importTemplateId", "masterAccountId", "accountId", "fileUrl", "fileLocationAccountId", "history", "createdById", "createdDate"]) {
      expect(Object.hasOwn(body, field), field).toBe(false);
    }
  });

  it("keeps the source ids in slots, apart from the body", () => {
    const record = templateRecord(read());
    expect(record.sourceIds).toEqual([
      { path: "documentTemplateId", idKind: "template", sourceId: 8401 },
      { path: "schemeId", idKind: "scheme", sourceId: 101 },
      { path: "insurerId", idKind: "insurer", sourceId: 5 },
    ]);
    expect(slotProblems("templates-1.json", [record])).toEqual([]);
  });

  it("gives no insurer slot for insurer 0, because 0 means any insurer", () => {
    const record = templateRecord(read(8402, 0));
    expect(record.sourceIds.some((slot) => slot.idKind === "insurer")).toBe(false);
  });

  it("never puts the signed file link in the record", () => {
    expect(JSON.stringify(templateRecord(read()))).not.toContain("blob.core.windows.net");
  });
});

describe("bytesToBase64", () => {
  it("gives the bytes back after a round trip, for every byte value and a file larger than one chunk", () => {
    const every = Uint8Array.from({ length: 256 }, (_, index) => index);
    expect(base64ToBytes(bytesToBase64(every))).toEqual(every);
    const large = Uint8Array.from({ length: 100_003 }, (_, index) => (index * 31) % 256);
    expect(base64ToBytes(bytesToBase64(large))).toEqual(large);
    expect(bytesToBase64(new Uint8Array([]))).toBe("");
    expect(bytesToBase64(new TextEncoder().encode("Synth"))).toBe("U3ludGg=");
  });
});
