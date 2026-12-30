import { parseRatingRead } from "../change/rating-names";
import { idOf, tokenSlots } from "./question-set";
import { lookupIdOf } from "./rating-lookups";
import type { BundleRecord, ManifestRating, SourceId, SourceIdSlot } from "./types";

// The record of one rating in a bundle. Plan: docs/specs/doing/slice-12-ratings-plan.md, Task 1. Spec:
// docs/specs/doing/slice-12-ratings.md, "Part A, Export", steps 1 to 5 and 7. RA is SchemeServe.RatingsApi.
//
// The body is the JSON of GET /ratings/{id} (RA/Models/Rating.cs:37-186), with only the fields of BODY_FIELDS.
// BODY_FIELDS is an allowlist. So a new top-level field of Core does not go in the bundle until a change adds it here.
// As in the rules record, the account and the audit fields stay out: masterAccountId, and each created, modified, and
// deleted field. The rating id stays out too. The unit holds it as its source id, and the write check does not index
// rating units. The export does not use the CSV route, because that route loses data (spec, Core facts 10 and 11).
// A rating is one unit. It never splits over batches.
//
// The slots of a rating:
// - schemeId, and insurerId when above 0.
// - riskGroupId when above 0. Risk group 0 is the main rating and stays 0.
// - In each name, parameter, and value of a condition or an action: each id token that tokenSlots finds
//   (RISKGROUP_ID_<n>, DATALOOKUP_ID_<n>, DOCUMENTTEMPLATE_ID_<n>, Commission_<n>, CommissionFromInsurer_<n>), and
//   Basic_<n> and Net_<n>. Publish makes the rates Basic_<n> and Net_<n> from a risk group id
//   (QuestionSetsApi/DAL/QuestionSetsData.cs:652-677, :748-773). A rating can name them. The same rules as for the
//   commission names apply: the name must stand alone, and n must be a risk group id of the source set.
// - In each parameter: the lookup that the item names by its id, as the rating engine reads it (lookupIdOf).
// - Slice 12 Task 10h. A real bundle had these forms with no slot. In each, n must be a risk group id of the source set:
//   - RiskGroup_<n> in a name, a parameter, or a value, such as [RiskGroup_<n>].Insurer.Name in a Formula parameter.
//     No letter or digit can come just before it, and no letter or digit just after the number. The match is
//     case-sensitive, as the bundle holds it. No Core source names this form, so Assist does not guess at other cases.
//     The coverage check (unslottedRiskGroupIds) shows a number in another case as a warning. RISKGROUP_ID_<n> stays a
//     token of tokenSlots, and this pattern cannot match it.
//   - The parameter of SetRiskGroupMinNet: <n>, or <n>|<text> such as <n>|OVERWRITE. Core's comment gives
//     SetRiskGroupMinNet:RISKGROUP_ID (RA/BLL/RatingsService.cs:526). The name check trims the spaces at the start and
//     end, as Task 10f does, and it is case-sensitive, as Core's Enum.TryParse is (RA/BLL/RatingsService.cs:146).
//   - Basic_<n>, Net_<n>, Commission_<n>, and CommissionFromInsurer_<n> inside a longer name, such as
//     PreviousAnswer_Basic_<n>_Object. A "_" can come just before or after. A letter or a digit cannot. The question
//     set keeps the rule that a commission name stands alone (tokenSlots).
//
// A rating names a question by its name, not by an id. So a question name gets no slot, and the body keeps it.

export type RatingRecordResult = { ok: true; record: BundleRecord; entry: ManifestRating } | { ok: false; reason: "unreadable" };

type Json = Record<string, unknown>;

// Task 10h: a rate or commission name, also inside a longer name. tokenSlots gives a commission name that stands alone,
// so textSlots skips a match at the same offset.
const RATE_NAME = /(?<![A-Za-z0-9])(?:Basic|Net|Commission(?:FromInsurer)?)_([0-9]+)(?![0-9A-Za-z])/g;
const RISK_GROUP_NAME = /(?<![A-Za-z0-9])RiskGroup_([0-9]+)(?![0-9A-Za-z])/g;
// The parameter of SetRiskGroupMinNet: the id, then the end or "|". Spaces around the id are allowed.
const MIN_NET_ACTION = "SetRiskGroupMinNet";
const MIN_NET_PARAMETER = /^(\s*)([0-9]+)\s*(?:\||$)/;
// A run of digits with no digit next to it, for the coverage check.
const NUMBER = /(?<![0-9])[0-9]+(?![0-9])/g;
const DATE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}/;
const ITEM_FIELDS = ["name", "parameter", "value"] as const;
// The fields of the read that the post or a rating file needs.
const BODY_FIELDS = ["schemeId", "insurerId", "riskGroupId", "isMainRiskGroup", "recordType", "effectiveFromDate", "effectiveToDate", "tables"] as const;

function bodyOf(raw: Json): Json {
  const body: Json = {};
  for (const key of BODY_FIELDS) if (Object.hasOwn(raw, key)) body[key] = raw[key];
  return body;
}

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function listOf(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

// The slots of one text field of an item, in the order of their offsets.
function textSlots(path: string, field: (typeof ITEM_FIELDS)[number], item: Json, riskGroupIds: ReadonlySet<SourceId>): SourceIdSlot[] {
  const text = item[field];
  if (typeof text !== "string") return [];
  const slots = tokenSlots(path, text, riskGroupIds);
  const taken = new Set(slots.map((slot) => slot.at));
  for (const pattern of [RATE_NAME, RISK_GROUP_NAME]) {
    for (const found of text.matchAll(pattern)) {
      const sourceId = idOf(found[1]);
      if (riskGroupIds.has(sourceId) && !taken.has(found.index)) slots.push({ path, idKind: "risk-group", sourceId, match: found[0], at: found.index });
    }
  }
  if (field === "parameter" && typeof item.name === "string" && item.name.trim() === MIN_NET_ACTION) {
    const found = MIN_NET_PARAMETER.exec(text);
    const sourceId = found ? idOf(found[2]) : undefined;
    if (found && sourceId !== undefined && riskGroupIds.has(sourceId)) slots.push({ path, idKind: "risk-group", sourceId, match: found[2], at: found[1].length });
  }
  if (field === "parameter" && typeof item.name === "string") {
    const lookup = lookupIdOf({ name: item.name, parameter: text, value: typeof item.value === "string" ? item.value : null });
    if (lookup) slots.push({ path, idKind: "lookup", sourceId: lookup.id, match: lookup.match, at: lookup.at });
  }
  return slots.sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
}

// The slots of each condition and action of the read, in the order of the read: by table, by row, the conditions,
// then the actions.
function itemSlots(raw: Json, riskGroupIds: ReadonlySet<SourceId>): SourceIdSlot[] {
  const slots: SourceIdSlot[] = [];
  listOf(raw.tables).forEach((table, t) => {
    listOf(isObject(table) ? table.rows : undefined).forEach((row, r) => {
      if (!isObject(row)) return;
      for (const list of ["conditions", "actions"] as const) {
        listOf(row[list]).forEach((item, i) => {
          if (!isObject(item)) return;
          for (const field of ITEM_FIELDS) slots.push(...textSlots(`tables.${t}.rows.${r}.${list}.${i}.${field}`, field, item, riskGroupIds));
        });
      }
    });
  });
  return slots;
}

// The record and the manifest entry of one rating from GET /ratings/{id}. A read that does not have the shape of a
// rating, or that has an effective date that is not a date, gives { ok: false }.
// riskGroupIds holds the risk group ids of the source set. exportDate is the time of the export, as ISO 8601 text.
// The expired mark compares the dates only, so a rating that ends on the export date is not expired.
export function ratingRecord(raw: unknown, riskGroupIds: ReadonlySet<SourceId>, exportDate: string): RatingRecordResult {
  const read = parseRatingRead(raw);
  if (read === undefined || !isObject(raw)) return { ok: false, reason: "unreadable" };
  const { body } = read;
  const { effectiveFromDate, effectiveToDate } = body;
  if ([effectiveFromDate, effectiveToDate].some((date) => date !== undefined && !DATE.test(date))) return { ok: false, reason: "unreadable" };

  const slots: SourceIdSlot[] = [{ path: "schemeId", idKind: "scheme", sourceId: body.schemeId }];
  if (body.insurerId > 0) slots.push({ path: "insurerId", idKind: "insurer", sourceId: body.insurerId });
  if (body.riskGroupId > 0) slots.push({ path: "riskGroupId", idKind: "risk-group", sourceId: body.riskGroupId });
  slots.push(...itemSlots(raw, riskGroupIds));

  const entry: ManifestRating = {
    sourceId: read.ratingId,
    insurerId: body.insurerId,
    riskGroupId: body.riskGroupId,
    recordType: body.recordType,
    ...(effectiveFromDate === undefined ? {} : { effectiveFromDate }),
    ...(effectiveToDate === undefined ? {} : { effectiveToDate }),
    tables: body.tables.length,
    rows: body.tables.reduce((sum, table) => sum + table.rows.length, 0),
    // exportDate is UTC, and the read gives a local date with no zone. So near midnight the mark can be one day off.
    expired: effectiveToDate !== undefined && effectiveToDate.slice(0, 10) < exportDate.slice(0, 10),
  };
  return { ok: true, record: { unit: { kind: "rating", sourceId: read.ratingId }, sourceIds: slots, body: bodyOf(raw) }, entry };
}

// Slice 12 Task 10h: the record with the item slots of this build. A bundle that an earlier build made holds the slots of
// that build, so the load of a bundle (bundleRecords in mapping.ts) calls this for each rating record. The slots of the
// scheme, the insurer, and the risk group of the rating stay as they are. Each stored item slot stays, and each item slot
// that this build finds and the record does not hold is added. riskGroupIds holds the source risk group ids that the
// bundle knows. A record of another unit kind, or a body that is not a rating, comes back as it is.
export function refreshRatingSlots(record: BundleRecord, riskGroupIds: ReadonlySet<SourceId>): BundleRecord {
  if (record.unit.kind !== "rating" || !isObject(record.body)) return record;
  const keyOf = (slot: SourceIdSlot) => JSON.stringify([slot.path, slot.idKind, typeof slot.sourceId, slot.sourceId, slot.match ?? null, slot.at ?? null]);
  const held = new Set(record.sourceIds.map(keyOf));
  const added = itemSlots(record.body, riskGroupIds).filter((slot) => !held.has(keyOf(slot)));
  if (added.length === 0) return record;
  // Item slots go in the order of the read: by table, row, list, item, and field, then by offset.
  const order = new Map(itemSlots(record.body, riskGroupIds).map((slot, index) => [keyOf(slot), index]));
  const top = record.sourceIds.filter((slot) => !slot.path.startsWith("tables."));
  const items = [...record.sourceIds.filter((slot) => slot.path.startsWith("tables.")), ...added];
  const rank = (slot: SourceIdSlot) => order.get(keyOf(slot)) ?? Number.MAX_SAFE_INTEGER;
  return { ...record, sourceIds: [...top, ...items.sort((a, b) => rank(a) - rank(b))] };
}

// Slice 12 Task 10h: the place of a number in a rating item that equals a source risk group id but has no slot. Tables,
// rows, and columns count from 1, as the other reasons of the import do. The column is the columnIndex of the item.
export type UnslottedRiskGroupId = { table: number; row: number; column: number; sourceId: SourceId };

// Slice 12 Task 10h: each number in a name, a parameter, or a value of a rating item that equals a source risk group id
// and that no slot of the record covers. Only a run of digits with no digit next to it counts. A slot of any id kind
// covers it, such as a lookup slot. In the order of the read.
export function unslottedRiskGroupIds(record: BundleRecord, riskGroupIds: ReadonlySet<SourceId>): UnslottedRiskGroupId[] {
  if (riskGroupIds.size === 0) return [];
  const ids = new Map([...riskGroupIds].map((id) => [String(id), id]));
  const found: UnslottedRiskGroupId[] = [];
  listOf(isObject(record.body) ? record.body.tables : undefined).forEach((table, t) => {
    listOf(isObject(table) ? table.rows : undefined).forEach((row, r) => {
      if (!isObject(row)) return;
      for (const list of ["conditions", "actions"] as const) {
        listOf(row[list]).forEach((item, i) => {
          if (!isObject(item)) return;
          const column = typeof item.columnIndex === "number" ? item.columnIndex + 1 : i + 1;
          for (const field of ITEM_FIELDS) {
            const text = item[field];
            if (typeof text !== "string") continue;
            const path = `tables.${t}.rows.${r}.${list}.${i}.${field}`;
            const ranges = record.sourceIds.flatMap((slot) => (slot.path === path && slot.match !== undefined && slot.at !== undefined ? [[slot.at, slot.at + slot.match.length]] : []));
            for (const number of text.matchAll(NUMBER)) {
              const sourceId = ids.get(String(idOf(number[0])));
              if (sourceId === undefined) continue;
              const start = number.index;
              const end = start + number[0].length;
              if (ranges.some(([from, to]) => from <= start && end <= to)) continue;
              found.push({ table: t + 1, row: r + 1, column, sourceId });
            }
          }
        });
      }
    });
  });
  return found;
}
