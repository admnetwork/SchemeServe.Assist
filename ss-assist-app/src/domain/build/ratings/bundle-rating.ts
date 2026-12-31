import { ratingRecord, type RatingRecordResult } from "../../bundle/ratings";
import type { RatingBody } from "../../change/rating-names";
import { withSchemeId } from "../rules/record";
import type { PreparedSet } from "./prepare-set";

// The rating of a built scheme as a bundle record, slice 12 Part B. The record has the same form as the record of an
// exported rating, so the import of Part A maps its ids and posts it. The build has one rating for each type of quote, and each one
// has its own id.

export const SOURCE_RATING_ID = 900_000_201;

const SOURCE_IDS: Record<string, number> = { "First Premium": SOURCE_RATING_ID, Adjustment: SOURCE_RATING_ID + 1, Renewal: SOURCE_RATING_ID + 2 };

export type BuiltRatingOptions = { bundleId: string; builtAt: string };

export function builtRatingRecord(body: RatingBody, prepared: PreparedSet, { bundleId, builtAt }: BuiltRatingOptions): RatingRecordResult {
  // The form of GET /ratings/{id}: each table has its run index (RatingsApi/Models/Rating.cs:15-47).
  const read = { ...body, ratingId: SOURCE_IDS[body.recordType] ?? SOURCE_RATING_ID, isMainRiskGroup: body.riskGroupId === 0, tables: body.tables.map((table, runIndex) => ({ runIndex, rows: table.rows })) };
  const made = ratingRecord(read, new Set(prepared.set.riskGroups.flatMap(({ id }) => (id === undefined ? [] : [id]))), builtAt);
  // A built bundle names its scheme by its bundle id (sourceSchemeId in bundle/origin.ts).
  return made.ok ? { ...made, record: withSchemeId(made.record, bundleId) } : made;
}
