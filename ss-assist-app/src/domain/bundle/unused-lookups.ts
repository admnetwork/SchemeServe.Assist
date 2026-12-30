import type { BundleRecord, Manifest, SourceId } from "./types";

// A lookup that a rule of the question set names and does not use, and that the export could not read.
//
// On scheme 15070, 18 display triggers test for text ("Yes") and still hold DATALOOKUP_ID_<n> in testParameter. The
// lookup is of another account (403), so the bundle does not hold it, and it blocked the pages. Core reads testParameter
// as a lookup only when testValueType is "Lookup" (QuoteApi/BLL/RuleEvaluationService.cs, IsLookupMatch, and
// QuoteApi/DAL/ValidationData.cs:823). So import sends the field empty, and the proposal says so. Assist never sends a
// source id. The older quote pages are not in the Core source, so what they do with the field is not known.
//
// A lookup that the bundle holds, or that the export could read, keeps its slot and its mapping. A rule with no text
// test value keeps its slot too: with an empty testParameter, Core reads testValue (QuestionSetsApi/BLL/
// QuestionSetSerializerService.cs, GetTestParameter), so an empty test value there can fail.

const TOKEN = /^DATALOOKUP_ID_\d+$/;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// The ids of the lookups that the export could not read, as text.
export function unreadLookupIds(manifest: Manifest): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const { kind, held, sourceId, code } of manifest.references) {
    if (kind === "lookup" && !held && sourceId !== null && (code === "lookup:forbidden" || code === "lookup:not-found")) ids.add(String(sourceId));
  }
  return ids;
}

function ruleAt(body: unknown, path: string): Record<string, unknown> | undefined {
  let value: unknown = body;
  for (const part of path.split(".").slice(0, -1)) value = Array.isArray(value) ? value[Number(part)] : isObject(value) ? value[part] : undefined;
  return isObject(value) ? value : undefined;
}

// The record with each such field set to null and its slot removed. A record with none is given back as it is.
export function clearUnusedLookups(record: BundleRecord, unread: ReadonlySet<string>): BundleRecord {
  if (unread.size === 0 || (record.unit.kind !== "page" && record.unit.kind !== "question-set")) return record;
  const clear = record.sourceIds.filter((slot) => {
    if (slot.idKind !== "lookup" || !slot.path.endsWith(".testParameter") || !unread.has(String(slot.sourceId))) return false;
    const rule = ruleAt(record.body, slot.path);
    if (!rule || typeof rule.testValueType !== "string" || rule.testValueType === "Lookup") return false;
    return typeof rule.testValue === "string" && !rule.testValue.toUpperCase().includes("DATALOOKUP_ID_") && typeof rule.testParameter === "string" && TOKEN.test(rule.testParameter);
  });
  if (clear.length === 0) return record;
  const body: unknown = structuredClone(record.body);
  for (const slot of clear) {
    const rule = ruleAt(body, slot.path);
    if (rule) rule.testParameter = null;
  }
  const unusedLookups: { path: string; sourceId: SourceId }[] = clear.map(({ path, sourceId }) => ({ path, sourceId }));
  return { ...record, body, sourceIds: record.sourceIds.filter((slot) => !clear.includes(slot)), unusedLookups };
}
