import { describe, expect, it } from "vitest";
import { MANIFEST, RESOLVING, variantPlan } from "../../../test/import-plan";
import { bundleRecords } from "./mapping";
import type { BundleRecord, Manifest } from "./types";
import { clearUnheldTemplates, unheldTemplateIds } from "./unheld-templates";

// Template ids that the bundle does not hold, on questions that are not document controls, are sent empty (Nic,
// 2026-11-30). Synthetic data only.

const UNHELD = new Set(["777"]);
const token = "DOCUMENTTEMPLATE_ID_777";
const slot = (question: number, field: string) => ({ path: `questions.${question}.${field}`, idKind: "template" as const, sourceId: 777, match: token, at: 0 });

function page(questions: Record<string, unknown>[], slots: BundleRecord["sourceIds"]): BundleRecord {
  return { unit: { kind: "page", sourceId: "p-9" }, sourceIds: slots, body: { name: "Extra", questions } };
}

describe("clearUnheldTemplates", () => {
  it("sends each template field of a question that is not a document control empty, and removes its slot", () => {
    const record = page(
      [{ name: "Trade", controlType: "Radio", downloadDocumentTemplateId: token, privacyDocumentTemplateId: token, termsConditionsTemplateId: token }],
      [slot(0, "downloadDocumentTemplateId"), slot(0, "privacyDocumentTemplateId"), slot(0, "termsConditionsTemplateId")],
    );
    const { record: out, cleared } = clearUnheldTemplates(record, UNHELD);
    expect(cleared).toHaveLength(3);
    expect(out.sourceIds).toEqual([]);
    expect(out.cleared).toEqual(cleared);
    expect(out.body).toEqual({ name: "Extra", questions: [{ name: "Trade", controlType: "Radio", downloadDocumentTemplateId: null, privacyDocumentTemplateId: null, termsConditionsTemplateId: null }] });
    // The source record is not changed.
    expect((record.body as { questions: { downloadDocumentTemplateId: string }[] }).questions[0].downloadDocumentTemplateId).toBe(token);
  });

  it("keeps the slot on a document control, on a held template, and on a field with other text", () => {
    const record = page(
      [
        { name: "Docs", controlType: "DownloadDocument", downloadDocumentTemplateId: token },
        { name: "Terms", controlType: "PrivacyTermsConditions", termsConditionsTemplateId: token },
        { name: "Mixed", controlType: "Text", downloadDocumentTemplateId: `${token} and more` },
      ],
      [slot(0, "downloadDocumentTemplateId"), slot(1, "termsConditionsTemplateId"), slot(2, "downloadDocumentTemplateId")],
    );
    expect(clearUnheldTemplates(record, UNHELD).cleared).toEqual([]);
    const held = page([{ name: "Trade", controlType: "Radio", downloadDocumentTemplateId: token }], [slot(0, "downloadDocumentTemplateId")]);
    expect(clearUnheldTemplates(held, new Set(["31"])).cleared).toEqual([]);
  });

  it("names the template ids that the manifest references and the bundle does not hold", () => {
    const manifest: Manifest = { ...MANIFEST, references: [...MANIFEST.references, { kind: "template", sourceId: 777, name: "", held: false, reason: "x" }] };
    expect(unheldTemplateIds(manifest).has("777")).toBe(true);
    expect(unheldTemplateIds(manifest).has("31")).toBe(false);
  });

  it("is applied by bundleRecords", () => {
    const manifest: Manifest = {
      ...MANIFEST,
      batches: [{ file: "question-set-9.json", kinds: ["question-set"], unitCount: 1, bytes: 0, sha256: "", dependsOn: [] }],
      references: [...MANIFEST.references, { kind: "template", sourceId: 777, name: "", held: false, reason: "x" }],
    };
    const record = page([{ name: "Trade", controlType: "Radio", downloadDocumentTemplateId: token }], [slot(0, "downloadDocumentTemplateId")]);
    const files = new Map([["question-set-9.json", new TextEncoder().encode(JSON.stringify({ records: [record] }))]]);
    const [out] = bundleRecords(files, manifest);
    expect(out.sourceIds).toEqual([]);
    expect(out.cleared).toHaveLength(1);
  });
});

describe("the proposal of a set with cleared template fields", () => {
  it("does not block the page, has no mapping for the id, and names the cleared fields on the question-set step", () => {
    const extra = page([{ name: "Trade", controlType: "Radio", downloadDocumentTemplateId: token, termsConditionsTemplateId: token }], [slot(0, "downloadDocumentTemplateId"), slot(0, "termsConditionsTemplateId")]);
    const unheld = new Set(["777"]);
    const built = variantPlan(
      {
        records: (records) => [...records, extra].map((record) => clearUnheldTemplates(record, unheld).record),
        references: [{ kind: "template", sourceId: 777, name: "", held: false, reason: "x" }],
        units: [{ kind: "page", sourceId: "p-9", batch: "question-set-1.json" }],
      },
      () => RESOLVING,
    );
    const step = built.steps.find(({ kind }) => kind === "question-set");
    expect(step?.notes?.join(" ")).toMatch(/sends 2 template fields empty\. Each names template 777/);
    expect(built.steps.flatMap(({ open }) => open).some(({ idKind, sourceId }) => idKind === "template" && sourceId === 777)).toBe(false);
  });
});
