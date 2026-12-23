import { declaresEqual, type ImportMap } from "./import-map";
import { SAME_ID_KINDS } from "./mapping";
import { sourceSchemeId, sourceSchemeName } from "./origin";
import { CORE_SET_IDS } from "./slots";
import { ID_KINDS, type BundleRecord, type IdKind, type Manifest, type SourceId, type UnitKind } from "./types";

// Rule 4 of "Id switching, for every task" (plan slice 7), slice 7 Task 10: check every write body before it goes. No
// source id of the bundle may appear in it, unless the import map says that the target id is equal. The kinds of
// SAME_ID_KINDS are equal by a recorded rule. Each step calls checkWriteBody before each write, and a body with a
// refusal is not sent: the step stops with the reason.
//
// The check reads three places, because an id can hide in a body in more than one form:
// 1. Each value under an id key: the key "id", a key that ends in "Id" or "Ids", or the key "insurers" of a scheme body.
//    A key that names its kind, such as insurerId, is checked against the source ids of that kind. Any other id key is
//    checked against the source ids of every kind that is not in SAME_ID_KINDS. Such a value passes for a kind only
//    when the map has an entry of that kind with this target id. Insurer 0 means any insurer and stays 0, so 0 is
//    never a source id here.
// 2. Each DATALOOKUP_ID_<n>, DOCUMENTTEMPLATE_ID_<n>, and RISKGROUP_ID_<n> token in a text.
// 3. Each slot of the record that the write is for: the value at the slot path must not be the source value, unless the
//    map declares it equal. A text slot is refused when the text at its path is the source text without change.
// Numbers in other fields, such as the row items of a lookup, are not ids, so the check does not read them.

// The source ids of a bundle by kind, each as text, with the source name of the item ("" when the bundle has none).
export type SourceIdIndex = ReadonlyMap<IdKind, ReadonlyMap<string, string>>;

// A refused value: where it is, the kind and source id that it collides with, and the source name of that item.
export type WriteRefusal = { path: string; idKind: IdKind; value: string; name: string };

export type WriteCheckContext = {
  index: SourceIdIndex;
  map: ImportMap;
  // The record that the write is for, when there is one.
  record?: BundleRecord;
  // Top-level keys that the body must not have, such as the fields that Core sets on create.
  forbidden?: readonly string[];
};

// The kind of the ids under a key that names it.
const KEY_KINDS: Readonly<Record<string, IdKind>> = {
  schemeId: "scheme",
  insurerId: "insurer",
  insurers: "insurer",
  dataLookupId: "lookup",
  endorsementLibId: "endorsement",
  documentTemplateId: "template",
  riskGroupId: "risk-group",
  primaryCategoryId: "primary-category",
  secondaryCategoryId: "secondary-category",
  conditionTypeId: "condition-type",
  actionTypeId: "action-type",
  questionSetId: "question-set",
  ruleId: "rule",
};

const TOKENS: readonly [RegExp, IdKind][] = [
  [/DATALOOKUP_ID_(\d+)/g, "lookup"],
  [/DOCUMENTTEMPLATE_ID_(\d+)/g, "template"],
  [/RISKGROUP_ID_(\d+)/g, "risk-group"],
];

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function idText(value: unknown): string | undefined {
  if (typeof value === "number" && Number.isSafeInteger(value)) return String(value);
  if (typeof value === "string" && /^[0-9]+$/.test(value)) return String(Number(value));
  return undefined;
}

function isIdKey(key: string): boolean {
  return key === "insurers" || key === "id" || /(?:Id|Ids|ID)$/.test(key);
}

function isIdKind(kind: UnitKind): kind is UnitKind & IdKind {
  return (ID_KINDS as readonly string[]).includes(kind);
}

// Every source id of the bundle: the source scheme, the insurers of the scheme, the references, the units, and the
// slots of each record.
export function sourceIdIndex(manifest: Manifest, records: readonly BundleRecord[]): SourceIdIndex {
  const index = new Map<IdKind, Map<string, string>>();
  const add = (idKind: IdKind, sourceId: SourceId | null, name = "") => {
    if (sourceId === null) return;
    const text = idText(sourceId) ?? String(sourceId);
    if (text === "0") return;
    const names = index.get(idKind) ?? new Map<string, string>();
    if (!names.get(text)) names.set(text, name);
    index.set(idKind, names);
  };
  add("scheme", sourceSchemeId(manifest), sourceSchemeName(manifest));
  // Slice 11 Task 9: the items that a build copies from the reference bundle keep its ids, so its scheme id is a source
  // id too.
  if (manifest.origin?.reference) add("scheme", manifest.origin.reference.schemeId, manifest.origin.schemeName);
  add("primary-category", manifest.scheme.primaryCategory.sourceId, manifest.scheme.primaryCategory.name);
  if (manifest.scheme.secondaryCategory) add("secondary-category", manifest.scheme.secondaryCategory.sourceId, manifest.scheme.secondaryCategory.name);
  for (const insurer of manifest.scheme.insurers) add("insurer", insurer.sourceId, insurer.name);
  for (const reference of manifest.references) add(reference.kind, reference.sourceId, reference.name);
  // A rating unit (slice 12) has no id kind. Its id is not in the index.
  for (const unit of manifest.units) if (isIdKind(unit.kind)) add(unit.kind, unit.sourceId);
  for (const record of records) for (const slot of record.sourceIds) add(slot.idKind, slot.sourceId, slot.name ?? "");
  return index;
}

function valueAt(body: unknown, path: string): unknown {
  let value: unknown = body;
  for (const part of path.split(".")) {
    if (Array.isArray(value) && /^[0-9]+$/.test(part)) value = value[Number(part)];
    else if (isObject(value)) value = value[part];
    else return undefined;
  }
  return value;
}

export function checkWriteBody(body: unknown, { index, map, record, forbidden = [] }: WriteCheckContext): WriteRefusal[] {
  const refusals: WriteRefusal[] = [];
  const seen = new Set<string>();
  const refuse = (path: string, idKind: IdKind, value: string) => {
    const key = `${path}\u0000${idKind}\u0000${value}`;
    if (seen.has(key)) return;
    seen.add(key);
    refusals.push({ path, idKind, value, name: index.get(idKind)?.get(value) ?? "" });
  };
  const isSource = (idKind: IdKind, value: string) => value !== "0" && index.get(idKind)?.has(value) === true;
  const allowed = (idKind: IdKind, value: string) => SAME_ID_KINDS.has(idKind) || declaresEqual(map, idKind, value);
  const isTargetOf = (idKind: IdKind, value: string) => map.entries.some((entry) => entry.idKind === idKind && String(entry.targetId) === value);

  if (isObject(body)) for (const key of forbidden) if (Object.hasOwn(body, key)) refuse(key, KEY_KINDS[key] ?? "scheme", "");

  const checkId = (path: string, key: string, value: string) => {
    const known = KEY_KINDS[key];
    if (known !== undefined) {
      if (isSource(known, value) && !allowed(known, value)) refuse(path, known, value);
      return;
    }
    for (const [idKind, names] of index) {
      if (!SAME_ID_KINDS.has(idKind) && names.has(value) && !declaresEqual(map, idKind, value) && !isTargetOf(idKind, value)) refuse(path, idKind, value);
    }
  };
  const walk = (value: unknown, path: string, key: string) => {
    if (Array.isArray(value)) {
      value.forEach((item, at) => walk(item, path === "" ? String(at) : `${path}.${at}`, key));
      return;
    }
    if (isObject(value)) {
      for (const [name, item] of Object.entries(value)) walk(item, path === "" ? name : `${path}.${name}`, name);
      return;
    }
    if (typeof value === "string") {
      for (const [pattern, idKind] of TOKENS) {
        for (const match of value.matchAll(pattern)) {
          const id = String(Number(match[1]));
          if (isSource(idKind, id) && !allowed(idKind, id)) refuse(path, idKind, id);
        }
      }
    }
    if (isIdKey(key)) {
      const id = idText(value);
      if (id !== undefined) checkId(path, key, id);
    }
  };
  walk(body, "", "");

  // The slots of the record.
  if (record) {
    for (const slot of record.sourceIds) {
      // A whole-value slot of an id that Core sets names a field that the body does not hold. A text slot of any kind,
      // such as Commission_<risk group id>, is in the body and must be changed (review R2 of Task 11).
      if ((slot.match === undefined && CORE_SET_IDS.has(slot.idKind)) || SAME_ID_KINDS.has(slot.idKind)) continue;
      const sourceText = idText(slot.sourceId) ?? String(slot.sourceId);
      if (sourceText === "0" || declaresEqual(map, slot.idKind, slot.sourceId)) continue;
      const sent = valueAt(body, slot.path);
      if (sent === undefined) continue;
      if (slot.match !== undefined) {
        if (typeof sent === "string" && sent === valueAt(record.body, slot.path)) refuse(slot.path, slot.idKind, sourceText);
      } else if (idText(sent) === sourceText || sent === slot.sourceId) refuse(slot.path, slot.idKind, sourceText);
    }
  }
  return refusals;
}
