import { hasText, isBlank } from "../question-set/blank";
import type { NeededId } from "./import-plan";
import { mappingKey, type MappingReview } from "./mapping";
import type { BundleRecord, UnitKey } from "./types";

// The check of a held endorsement that the import creates (Nic, 2026-12-04). Core refuses POST /endorsements/ when
// title, body, or identifier is empty, null, or only .NET white space ([Required], question-set/blank.ts), when the title has more than 4000 characters,
// or when the identifier has more than 25 (EndorsementsApi/Models/EndorsementLibs.cs:45-57). Such an endorsement is open
// on its own unit, so the proposal is not ready until the person leaves it out. The rules that need it are then left out
// too.

export type EndorsementCreateField = "title" | "body" | "identifier";

const LIMITS: Record<EndorsementCreateField, number | undefined> = { title: 4000, body: undefined, identifier: 25 };

export const ENDORSEMENT_CREATE_TEXT = {
  empty: (identifier: string, fields: readonly EndorsementCreateField[]) =>
    `SchemeServe refuses to create endorsement ${identifier}: the bundle has no ${fields.join(", ")} that SchemeServe accepts. ${fields.length === 1 ? "It is required" : "They are required"}, with at most 4000 characters in a title and 25 in an identifier. Fix it on the source and export again, or leave it out. The rules that need it are then left out too.`,
};

// Each required field of the create body that Core refuses.
export function endorsementCreateFields(body: Record<string, unknown>): EndorsementCreateField[] {
  return (Object.keys(LIMITS) as EndorsementCreateField[]).filter((field) => {
    const value = body[field];
    if (typeof value !== "string" || isBlank(value)) return true;
    const limit = LIMITS[field];
    return limit !== undefined && value.length > limit;
  });
}

// The open need of each held endorsement to create that Core would refuse, by plan unit key.
export function endorsementCreateOpen(records: readonly BundleRecord[], review: MappingReview, unitKey: (unit: Pick<UnitKey, "kind" | "sourceId">) => string): Map<string, NeededId> {
  const created = new Set(review.mappings.filter(({ idKind, state }) => idKind === "endorsement" && state === "create").map(({ key }) => key));
  const open = new Map<string, NeededId>();
  for (const record of records) {
    if (record.unit.kind !== "endorsement") continue;
    const key = mappingKey("endorsement", record.unit.sourceId);
    if (!created.has(key)) continue;
    const body = typeof record.body === "object" && record.body !== null ? (record.body as Record<string, unknown>) : {};
    const fields = endorsementCreateFields(body);
    if (fields.length === 0) continue;
    const identifier = typeof body.identifier === "string" && hasText(body.identifier) ? body.identifier : String(record.unit.sourceId);
    open.set(unitKey(record.unit), { key: `endorsement-create:${key}`, idKind: "endorsement", sourceId: record.unit.sourceId, name: identifier, state: "unresolved", open: true, reason: ENDORSEMENT_CREATE_TEXT.empty(identifier, fields) });
  }
  return open;
}
