import { SET_TEMPLATE_FIELDS } from "./question-set";
import type { BundleRecord, Manifest, SourceId } from "./types";

// Template ids that the bundle does not hold, on questions that are not document controls (Nic, 2026-11-30).
//
// On scheme 2313, 147 questions of 10 pages (Radio, Text, Number, Money, and others) hold the same template id in
// downloadDocumentTemplateId, privacyDocumentTemplateId, and termsConditionsTemplateId. The ids are not templates of the
// scheme, so the export holds no record of them (code template:no-template-id). Only the DownloadDocument and
// PrivacyTermsConditions controls use these fields (QuestionSetsApi/Models/SchemeServeObjects/QuestionControlTypes.cs:
// 292-294). Core stores them and reads them nowhere else (QuestionSetsApi/BLL/QuestionSetSerializerService.cs:634-671).
// So import sends such a field empty, and the proposal lists each one. A document control with such an id, or a field
// that holds other text too, keeps its slot, and the slot blocks as before, because Assist never sends a source id.

const DOCUMENT_CONTROLS: ReadonlySet<string> = new Set(["DownloadDocument", "PrivacyTermsConditions"]);

export type ClearedField = { path: string; sourceId: SourceId };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// The template ids that the manifest names and the bundle does not hold, as text.
export function unheldTemplateIds(manifest: Manifest): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const reference of manifest.references) {
    if (reference.kind === "template" && !reference.held && reference.sourceId !== null) ids.add(String(reference.sourceId));
  }
  return ids;
}

// The parent object of the value at a path, and the key of the value.
function parentAt(body: unknown, path: string): { parent: Record<string, unknown>; key: string } | undefined {
  const parts = path.split(".");
  let parent: unknown = body;
  for (const part of parts.slice(0, -1)) parent = Array.isArray(parent) ? parent[Number(part)] : isObject(parent) ? parent[part] : undefined;
  const key = parts[parts.length - 1];
  return isObject(parent) ? { parent, key } : undefined;
}

// The record with each such field set to null and its slot removed, and the fields cleared. A record with none is
// given back as it is.
export function clearUnheldTemplates(record: BundleRecord, unheld: ReadonlySet<string>): { record: BundleRecord; cleared: ClearedField[] } {
  if (unheld.size === 0 || (record.unit.kind !== "page" && record.unit.kind !== "question-set")) return { record, cleared: [] };
  const clear = record.sourceIds.filter((slot) => {
    const key = slot.path.split(".").pop() ?? "";
    if (slot.idKind !== "template" || !SET_TEMPLATE_FIELDS.has(key) || !unheld.has(String(slot.sourceId))) return false;
    const found = parentAt(record.body, slot.path);
    if (!found) return false;
    const control = found.parent.controlType;
    if (typeof control === "string" && DOCUMENT_CONTROLS.has(control)) return false;
    const value = found.parent[found.key];
    return value === slot.match || (typeof value === "string" && value === String(slot.sourceId)) || value === slot.sourceId;
  });
  if (clear.length === 0) return { record, cleared: [] };
  const body: unknown = structuredClone(record.body);
  for (const slot of clear) {
    const found = parentAt(body, slot.path);
    if (found) found.parent[found.key] = null;
  }
  return {
    record: { ...record, body, sourceIds: record.sourceIds.filter((slot) => !clear.includes(slot)), cleared: clear.map(({ path, sourceId }) => ({ path, sourceId })) },
    cleared: clear.map(({ path, sourceId }) => ({ path, sourceId })),
  };
}
