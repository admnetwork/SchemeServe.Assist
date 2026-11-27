import type { BundleRecord, SourceIdSlot } from "./types";

// The records of endorsements and data lookups in a bundle. Plan: docs/specs/doing/slice-7-scheme-export-import-plan.md,
// Task 4. Source: ../SchemeServe.Core at e4dafc793.

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

// The fields of the endorsement create body, EndorsementLibsInput (EndorsementsApi/Models/EndorsementLibs.cs:39-58).
const ENDORSEMENT_FIELDS = ["schemeId", "insurerId", "title", "body", "type", "identifier"] as const;

// The record of one endorsement of the library list. The body holds the fields of the create body only. The id that
// Core sets, endorsementLibId, keeps a slot whose path names the field that the body no longer holds. schemeId keeps a
// slot, and insurerId keeps one when above 0, because 0 means any insurer and stays 0.
// An item with no whole endorsementLibId gives undefined.
export function endorsementRecord(raw: unknown): BundleRecord | undefined {
  if (!isObject(raw) || !isPositiveInteger(raw.endorsementLibId)) return undefined;
  const body: Json = {};
  for (const field of ENDORSEMENT_FIELDS) if (Object.hasOwn(raw, field)) body[field] = raw[field];
  const slots: SourceIdSlot[] = [{ path: "endorsementLibId", idKind: "endorsement", sourceId: raw.endorsementLibId }];
  if (isPositiveInteger(body.schemeId)) slots.push({ path: "schemeId", idKind: "scheme", sourceId: body.schemeId });
  if (isPositiveInteger(body.insurerId)) slots.push({ path: "insurerId", idKind: "insurer", sourceId: body.insurerId });
  return { unit: { kind: "endorsement", sourceId: raw.endorsementLibId }, sourceIds: slots, body };
}

// One data lookup as the export reads it: the fields of the create body, DataLookupInput
// (DataLookupsApi/Models/DataLookup.cs:16-34), with its columns and every row as Core sent them.
// Lookups are account-wide, not part of a scheme (DataLookup.cs:16-58), so the body has no scheme id.
export type LookupRead = {
  dataLookupId: number;
  displayName: string;
  organiseDirectory: string | null;
  columns: unknown[];
  rows: unknown[];
};

// The record of one lookup. The id that Core sets, dataLookupId, keeps a slot whose path names the field that the body
// no longer holds. Import reuses a target lookup of the same exact name, or creates one.
export function lookupRecord({ dataLookupId, displayName, organiseDirectory, columns, rows }: LookupRead): BundleRecord {
  return {
    unit: { kind: "lookup", sourceId: dataLookupId },
    sourceIds: [{ path: "dataLookupId", idKind: "lookup", sourceId: dataLookupId }],
    body: { displayName, organiseDirectory, columns, rows },
  };
}
