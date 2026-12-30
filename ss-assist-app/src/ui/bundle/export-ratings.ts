import type { ApiClient, ApiFailureKind } from "../../client/api";
import { getRating, listRatingIds } from "../../client/ratings";
import { lookupRefsOf, ratingItemsOf, type LookupRef, type RatingItem } from "../../domain/bundle/rating-lookups";
import type { RatingExportRead } from "../../domain/bundle/scheme";

// Slice 10 Task 17: the export reads the ratings of the scheme, for the lookups that a rating names. Plan:
// docs/specs/doing/slice-10-copy-gaps-plan.md, Task 17. Each read is a GET through the read queue of the export.
// A failed read does not stop the export: `unread` is then true, and the plan and the bundle say that the bundle can
// miss a lookup that only a rating names. The person can then give a rating file or pick the lookup by hand. A rating
// that SchemeServe did not find (404) was deleted after the list read, so it names no lookup that the scheme uses.
// The session end and a dropped read stop the export, as for every other read.
//
// Slice 12 Task 2: the read also keeps each rating, for the Ratings kind. Plan: docs/specs/doing/slice-12-ratings-plan.md,
// Task 2. The export reads each rating once. The lookups and the bundle use the same read. `reads` holds each rating of
// the list in order: its JSON, or "read-failed". A 404 read gives no entry. `listFailure` holds the failure of the list
// read, so that the export with the Ratings kind can stop.

export type RatingsRead =
  | {
      kind: "read";
      refs: LookupRef[];
      ratings: number;
      unread: boolean;
      reads: RatingExportRead[];
      listFailure?: { kind: ApiFailureKind | "incomplete"; status?: number };
    }
  | { kind: "session-ended" }
  | { kind: "dropped" };

function ended(kind: string): boolean {
  return kind === "session-ended" || kind === "signed-out";
}

export async function readRatingLookups(
  api: ApiClient,
  schemeId: number,
  isCurrent: () => boolean,
  progress: (done: number, total: number) => void,
): Promise<RatingsRead> {
  const list = await listRatingIds(api, schemeId, isCurrent);
  if (!list.ok) {
    if (list.kind === "stopped") return { kind: "dropped" };
    if (ended(list.kind)) return { kind: "session-ended" };
    return { kind: "read", refs: [], ratings: 0, unread: true, reads: [], listFailure: { kind: list.kind, ...(list.status === undefined ? {} : { status: list.status }) } };
  }
  const items: RatingItem[] = [];
  const reads: RatingExportRead[] = [];
  let unread = false;
  for (const [index, ratingId] of list.data.entries()) {
    if (!isCurrent()) return { kind: "dropped" };
    progress(index, list.data.length);
    const result = await getRating(api, ratingId);
    if (result.ok) {
      reads.push({ ratingId, raw: result.data });
      const read = ratingItemsOf(result.data);
      if (read === undefined) unread = true;
      else items.push(...read);
    } else if (ended(result.kind)) return { kind: "session-ended" };
    else if (!(result.kind === "http" && result.status === 404)) {
      unread = true;
      reads.push({ ratingId, unread: "read-failed" });
    }
  }
  return { kind: "read", refs: lookupRefsOf(items), ratings: list.data.length, unread, reads };
}
