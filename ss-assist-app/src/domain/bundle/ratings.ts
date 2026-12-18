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
//
// A rating names a question by its name, not by an id. So a question name gets no slot, and the body keeps it.

export type RatingRecordResult = { ok: true; record: BundleRecord; entry: ManifestRating } | { ok: false; reason: "unreadable" };

type Json = Record<string, unknown>;

const RATE_NAME = /(?<![A-Za-z0-9_])(?:Basic|Net)_([0-9]+)(?![0-9A-Za-z])/g;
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
  for (const found of text.matchAll(RATE_NAME)) {
    const sourceId = idOf(found[1]);
    if (riskGroupIds.has(sourceId)) slots.push({ path, idKind: "risk-group", sourceId, match: found[0], at: found.index });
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
