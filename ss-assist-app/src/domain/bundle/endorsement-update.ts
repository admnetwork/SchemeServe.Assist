import { parseRules } from "../rules/parse";
import { isBlank } from "../question-set/blank";
import { titleOf } from "./endorsement-label";
import type { EnvironmentName } from "../environments";
import { entryOf, type ImportMap } from "./import-map";
import type { NeededId } from "./import-plan";
import { mappingKey, type MappingReview, type MappingState, type ReviewedMapping, type TargetItem } from "./mapping";
import { endorsementIdentifiers } from "./rules";
import type { TargetEndorsement, TargetRule, TargetScheme } from "./target-scheme";
import type { BundleRecord, SourceId } from "./types";

// The match and the update of a held endorsement in an import into an existing scheme, slice 10 Task 9. Plan:
// docs/specs/doing/slice-10-copy-gaps-plan.md, Task 9. Spec: docs/specs/doing/slice-10-copy-gaps.md, Part A,
// "Insurers, endorsements, lookups, and templates", point 2, and "Endorsement update".
// - A held endorsement whose identifier and target insurer equal those of an endorsement of the target scheme maps to
//   that endorsement. The target id and the title come from the target read of this session (TargetScheme), never from
//   the bundle. The target insurer comes from the import map, else from the matched insurer mapping.
// - Two such target endorsements make the mapping unresolved. Assist does not guess. The person leaves it out.
// - The import uses a matched endorsement as it is by default. The person can choose Update (Nic, 2026-12-03). Update
//   replaces title, body, and type only. It never changes identifier, insurerId, or schemeId.
// - The rules name an endorsement by identifier within the insurer, so a rule needs no change for the match.
// This module is pure. It sends no request.

export const ENDORSEMENT_UPDATE_FIELDS = ["title", "body", "type"] as const;
export type EndorsementUpdateField = (typeof ENDORSEMENT_UPDATE_FIELDS)[number];

// One changed field: before from the target record, after from the bundle record.
export type EndorsementChange = { field: EndorsementUpdateField; before: string | null; after: string | null };

export type EndorsementPatchOp = { op: "replace"; path: `/${EndorsementUpdateField}`; value: string };

// A held endorsement that maps to an endorsement of the target scheme.
// - key: the plan unit key of the held endorsement (planUnitKey).
// - target: the target endorsement, with the id and the title from the target read.
// - ruleCount: the target rules that name the identifier within the insurer. unreadRules: the target rules that Assist
//   could not read, so the count can be low.
// - update: true when the person chose Update and a field differs.
export type EndorsementMatch = {
  key: string;
  mappingKey: string;
  sourceId: SourceId;
  identifier: string;
  insurerId: number;
  target: TargetItem;
  changes: EndorsementChange[];
  ruleCount: number;
  unreadRules: number;
  update: boolean;
};

// Fixed text from code. Identifiers and titles come from the records.
export const ENDORSEMENT_UPDATE_TEXT = {
  matched: (schemeId: number) =>
    `Matched by identifier within the insurer, on scheme ${schemeId}. The import uses it as it is, unless you choose Update in the proposal.`,
  ambiguous: (identifier: string, schemeId: number, ids: readonly number[]) =>
    `Scheme ${schemeId} has ${ids.length} endorsements ${identifier} of this insurer (id ${ids.join(", ")}). Assist cannot tell which one the rules use. Leave out this endorsement, or remove the extra endorsement on the target.`,
  rules: (count: number, unread: number) =>
    `${count === 1 ? "1 target rule names it" : `${count} target rules name it`}.${unread > 0 ? ` Assist could not read ${unread === 1 ? "1 target rule" : `${unread} target rules`}, so the count can be low.` : ""}`,
  noChange: "Its title, body, and type equal the bundle.",
  contentType:
    "Assist sent the update with Content-Type: application/json. SchemeServe may need Content-Type: application/json-patch+json for this route. Assist sent nothing again.",
  changedOnTarget: (identifier: string, id: number) =>
    `Endorsement ${identifier} (id ${id}) changed on the target after Assist read it. Assist sent no update. Build the proposal again.`,
  emptyField: (identifier: string, fields: readonly string[]) =>
    `The bundle has no ${fields.join(", ")} for endorsement ${identifier}, and SchemeServe requires ${fields.length === 1 ? "it" : "them"}. Clear Update to use the endorsement on the target as it is, or leave it out.`,
  differs: (identifiers: readonly string[]) => `The read-back of endorsement ${identifiers.join(", ")} differs from the bundle.`,
} as const;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// A text field: null, undefined, and "" are the same value.
function textValue(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

// The identifier and the source insurer of a held endorsement record.
function heldOf(record: BundleRecord): { identifier: string; insurer: unknown; body: Record<string, unknown> } | undefined {
  if (record.unit.kind !== "endorsement" || !isObject(record.body) || typeof record.body.identifier !== "string") return undefined;
  return { identifier: record.body.identifier, insurer: record.body.insurerId, body: record.body };
}

// The target id of a mapping key from the import map, when the map is of this bundle and environment. The plan and the
// panel use it, so that both make the same match (review of Task 9).
export function importMapTarget(map: ImportMap | undefined, bundleId: string, environment: EnvironmentName): (key: string) => number | undefined {
  const own = map && map.bundleId === bundleId && map.environment === environment ? map : undefined;
  return (key) => (own ? entryOf(own, key)?.targetId : undefined);
}

// The target insurer of a held endorsement: 0 stays 0. Any other insurer comes from the import map, else from the
// matched insurer mapping. Undefined when it has no target id yet, for example an insurer that the import creates.
function targetInsurerOf(insurer: unknown, byKey: ReadonlyMap<string, ReviewedMapping>, mapTarget: (key: string) => number | undefined): number | undefined {
  if (insurer === 0 || insurer === undefined || insurer === null) return 0;
  if (typeof insurer !== "number" && typeof insurer !== "string") return undefined;
  const key = mappingKey("insurer", insurer);
  const fromMap = mapTarget(key);
  if (fromMap !== undefined) return fromMap;
  const mapping = byKey.get(key);
  return mapping?.state === "matched" ? mapping.target?.id : undefined;
}

// The review with each held endorsement that the import would create mapped to the target endorsement of the same
// identifier and insurer. It changes only held endorsement mappings in the state "create", so a second run gives the
// same review.
export function withEndorsementMatches(review: MappingReview, records: readonly BundleRecord[], scheme: TargetScheme, mapTarget: (key: string) => number | undefined = () => undefined): MappingReview {
  const byKey = new Map(review.mappings.map((mapping) => [mapping.key, mapping]));
  const recordOf = new Map(records.filter(({ unit }) => unit.kind === "endorsement").map((record) => [mappingKey("endorsement", record.unit.sourceId), record]));
  let changed = false;
  const mappings = review.mappings.map((mapping): ReviewedMapping => {
    if (mapping.idKind !== "endorsement" || !mapping.held || mapping.sourceId === null || mapping.state !== "create") return mapping;
    const record = recordOf.get(mapping.key);
    const held = record ? heldOf(record) : undefined;
    if (!held) return mapping;
    const insurerId = targetInsurerOf(held.insurer, byKey, mapTarget);
    if (insurerId === undefined) return mapping;
    const found = scheme.endorsements.filter((item) => item.identifier === held.identifier && item.insurerId === insurerId);
    if (found.length === 0) return mapping;
    changed = true;
    if (found.length > 1) {
      return { ...mapping, state: "unresolved", reason: ENDORSEMENT_UPDATE_TEXT.ambiguous(held.identifier, scheme.schemeId, found.map(({ id }) => id)) };
    }
    const title = titleOf(found[0].title);
    return { ...mapping, state: "matched", target: { id: found[0].id, name: held.identifier, ...(title !== undefined ? { title } : {}) }, reason: ENDORSEMENT_UPDATE_TEXT.matched(scheme.schemeId) };
  });
  if (!changed) return review;
  const counts: Record<MappingState, number> = { matched: 0, choice: 0, create: 0, unresolved: 0, broken: 0 };
  for (const mapping of mappings) counts[mapping.state] += 1;
  return { mappings, counts };
}

// The plan unit key of a held endorsement mapping. The same text as planUnitKey in import-plan.ts, which imports this
// module.
function unitKeyOf(sourceId: SourceId): string {
  return JSON.stringify(["endorsement", typeof sourceId, sourceId]);
}

// The held endorsements that are open on their own unit, by plan unit key, so that the plan blocks them:
// - one that matches more than one target endorsement, until the person leaves it out;
// - one whose update would send an empty title, body, or type, until the person clears Update or leaves it out.
export function endorsementOpenOf(review: MappingReview, matches: readonly EndorsementMatch[] = []): Map<string, NeededId> {
  const open = new Map<string, NeededId>();
  for (const match of matches) {
    const empty = match.update ? emptyAfterFields(match) : [];
    if (empty.length === 0) continue;
    open.set(match.key, { key: match.mappingKey, idKind: "endorsement", sourceId: match.sourceId, name: match.identifier, state: "matched", open: true, reason: ENDORSEMENT_UPDATE_TEXT.emptyField(match.identifier, empty) });
  }
  for (const mapping of review.mappings) {
    if (mapping.idKind !== "endorsement" || !mapping.held || mapping.sourceId === null || mapping.state !== "unresolved" || mapping.byName !== "create") continue;
    open.set(unitKeyOf(mapping.sourceId), {
      key: mapping.key,
      idKind: "endorsement",
      sourceId: mapping.sourceId,
      name: mapping.name,
      state: "unresolved",
      open: true,
      ...(mapping.reason ? { reason: mapping.reason } : {}),
    });
  }
  return open;
}

// Each of title, body, and type of the bundle record that differs from the target record.
export function endorsementChanges(source: Record<string, unknown>, target: TargetEndorsement): EndorsementChange[] {
  const changes: EndorsementChange[] = [];
  for (const field of ENDORSEMENT_UPDATE_FIELDS) {
    const before = textValue(target[field]);
    const after = textValue(source[field]);
    if (before !== after) changes.push({ field, before, after });
  }
  return changes;
}

// The JSON Patch of the changes: one replace for each changed field. A change of any other field throws, so that no
// patch can name identifier, insurerId, or schemeId. An empty value throws too: Core requires title, body, and type
// (EndorsementsApi/Models/EndorsementLibs.cs:39-58), and the plan blocks such an update (endorsementOpenOf).
export function endorsementPatch(changes: readonly EndorsementChange[]): EndorsementPatchOp[] {
  return changes.map(({ field, after }) => {
    if (!(ENDORSEMENT_UPDATE_FIELDS as readonly string[]).includes(field)) throw new Error(`An endorsement update cannot change ${String(field)}.`);
    if (after === null) throw new Error(`An endorsement update cannot send an empty ${field}.`);
    return { op: "replace", path: `/${field}`, value: after };
  });
}

// The fields that an update would send empty or with only .NET white space (question-set/blank.ts). Core requires each.
export function emptyAfterFields(match: Pick<EndorsementMatch, "changes">): EndorsementUpdateField[] {
  return match.changes.filter(({ after }) => isBlank(after)).map(({ field }) => field);
}

// The target rules that name the identifier within the insurer: the rule is under any insurer, the endorsement is under
// any insurer, or both have the same insurer, as the export finds them (fitsInsurer in import-plan.ts). The list route
// can hold a deleted action (R9), so the count can include one.
export function rulesNaming(identifier: string, insurerId: number, rules: readonly TargetRule[]): { count: number; unread: number } {
  const parsed = parseRules(rules.map(({ rule }) => rule));
  const count = parsed.rules.filter((rule) => (rule.insurerId === 0 || insurerId === 0 || rule.insurerId === insurerId) && endorsementIdentifiers(rule).includes(identifier)).length;
  return { count, unread: parsed.problems.length };
}

// Each held endorsement that the review maps to an endorsement of the target scheme, with its changes, the rule count,
// and the person's choice. `updates` holds the plan unit keys that the person chose to update.
export function endorsementMatchesOf(review: MappingReview, records: readonly BundleRecord[], scheme: TargetScheme, updates: readonly string[]): EndorsementMatch[] {
  const chosen = new Set(updates);
  const recordOf = new Map(records.filter(({ unit }) => unit.kind === "endorsement").map((record) => [mappingKey("endorsement", record.unit.sourceId), record]));
  const matches: EndorsementMatch[] = [];
  for (const mapping of review.mappings) {
    if (mapping.idKind !== "endorsement" || !mapping.held || mapping.sourceId === null || mapping.state !== "matched" || !mapping.target) continue;
    const targetId = mapping.target.id;
    const found = scheme.endorsements.find(({ id }) => id === targetId);
    const record = recordOf.get(mapping.key);
    const held = record ? heldOf(record) : undefined;
    if (!found || !held) continue;
    const changes = endorsementChanges(held.body, found);
    const { count, unread } = rulesNaming(found.identifier, found.insurerId, scheme.rules);
    const key = unitKeyOf(mapping.sourceId);
    const title = titleOf(found.title);
    matches.push({
      key,
      mappingKey: mapping.key,
      sourceId: mapping.sourceId,
      identifier: found.identifier,
      insurerId: found.insurerId,
      target: { id: found.id, name: found.identifier, ...(title !== undefined ? { title } : {}) },
      changes,
      ruleCount: count,
      unreadRules: unread,
      update: chosen.has(key) && changes.length > 0,
    });
  }
  return matches;
}
