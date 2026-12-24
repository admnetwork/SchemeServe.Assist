import type { ApiClient, ApiResult } from "./api";
import { MAX_PAGE_SIZE, readAllPages, type PagedListResult } from "./paged-list";
import { isId } from "./schemes";
import { ratingEntriesOf, type RatingEntry } from "../domain/bundle/rating-lookups";
import type { RatingBody } from "../domain/change/rating-names";
import { postCreate, type CreateResult } from "./write-issues";

// Read calls for the ratings of a scheme. Slice 10 Task 17: the export reads them for the lookups that a rating names.
// Each function uses GET only. Administrators may read /ratings and /ratings/{id}
// (SchemeServe.BaseApi/PermissionsJson/Administrators.json:1151-1190).

// The path of the ratings list of one scheme, for the source card.
export function ratingsPath(schemeId: number): string {
  return `/ratings?schemes=${schemeId}`;
}

// One RatingScheme item, with the places of the ratings of its scheme. The id of the item is its scheme id.
type RatingSchemeItem = { schemeId: number; ratings: RatingEntry[] };

function toRatingScheme(value: unknown): RatingSchemeItem | undefined {
  const schemeId = typeof value === "object" && value !== null ? (value as Record<string, unknown>).schemeId : undefined;
  if (typeof schemeId !== "number") return undefined;
  const ratings = ratingEntriesOf([value], schemeId);
  return ratings === undefined ? undefined : { schemeId, ratings };
}

// GET /ratings?schemes={id}: PagedList<RatingScheme> (SchemeServe.RatingsApi/Controllers/RatingsController.cs:76-120).
// The page is a page of schemes, not of ratings: Core takes Size schemes from Skip, then every live rating of each
// (RatingsApi/DAL/RatingsDb.cs:85-135). It sets totalItemCount to the count of schemes on the page
// (BLL/RatingTranslationService.cs:86-125). With one scheme in the filter, the list has at most one item. Core lists
// only schemes of the user's master account (RatingsDb.cs:92), so the list of a scheme of another account is empty.
// The list holds no deleted rating (RatingsDb.cs:90) and no draft. "/ratings" is the root route of the service, so the
// collection option adds the slash. Gives each place of a rating in the list, so a rating can come more than once.
export async function listRatings(api: ApiClient, schemeId: number, isCurrent?: () => boolean): Promise<PagedListResult<RatingEntry>> {
  if (!isId(schemeId)) return { ok: false, kind: "bad-path" };
  const result = await readAllPages(api, {
    path: (skip) => `/ratings?schemes=${schemeId}&size=${MAX_PAGE_SIZE}&skip=${skip}&sortDirection=ASC`,
    toItem: toRatingScheme,
    idOf: (item) => item.schemeId,
    isCurrent,
  });
  if (!result.ok) return result;
  return { ok: true, status: result.status, data: result.data.filter((item) => item.schemeId === schemeId).flatMap((item) => item.ratings) };
}

// Each rating id of the scheme once.
export async function listRatingIds(api: ApiClient, schemeId: number, isCurrent?: () => boolean): Promise<PagedListResult<number>> {
  const result = await listRatings(api, schemeId, isCurrent);
  return result.ok ? { ...result, data: [...new Set(result.data.map(({ ratingId }) => ratingId))] } : result;
}

// GET /ratings/{id}: one Rating with its tables (SchemeServe.BaseApi/Controllers/CrudController.cs:48-49 on
// RatingsController, RatingsApi/DAL/RatingsData.cs:72-87). It gives the raw JSON. ratingItemsOf in
// src/domain/bundle/rating-lookups.ts checks it.
export async function getRating(api: ApiClient, id: number): Promise<ApiResult<unknown>> {
  if (!isId(id)) return { ok: false, kind: "bad-path" };
  return api.get(`/ratings/${id}`);
}

// Each draft rating id of the scheme, from the items of GET /ratings/drafts?schemes={id}: PagedList<DraftRatingScheme>
// (RatingsApi/Controllers/DraftRatingsController .cs:24, :36-50). A DraftRatingScheme has SchemeId and RecordTypes, a map
// of record type to DraftRatingInsurer with Main and RiskGroups. Each list item has DraftRatingId
// (RatingsApi/Models/DraftRatingScheme.cs:11-41). Slice 15 Task 3 reads them, because a draft rating can name a system id.
function draftRatingIdsOf(value: unknown): { schemeId: number; ids: number[] } | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const item = value as Record<string, unknown>;
  if (!isId(item.schemeId) || typeof item.recordTypes !== "object" || item.recordTypes === null) return undefined;
  const ids: number[] = [];
  for (const insurer of Object.values(item.recordTypes as Record<string, unknown>)) {
    if (typeof insurer !== "object" || insurer === null) return undefined;
    const { main, riskGroups } = insurer as Record<string, unknown>;
    if (!Array.isArray(main) || typeof riskGroups !== "object" || riskGroups === null) return undefined;
    for (const list of [main, ...Object.values(riskGroups as Record<string, unknown>)]) {
      if (!Array.isArray(list)) return undefined;
      for (const rating of list) {
        const id = typeof rating === "object" && rating !== null ? (rating as Record<string, unknown>).draftRatingId : undefined;
        if (!isId(id)) return undefined;
        ids.push(id);
      }
    }
  }
  return { schemeId: item.schemeId, ids };
}

// The route is not the root route of the service, so the path has no slash before the query. A list item in another
// form makes the whole read fail ("bad-json"), as for listRatingIds, so no draft rating is left out.
export async function listDraftRatingIds(api: ApiClient, schemeId: number, isCurrent?: () => boolean): Promise<PagedListResult<number>> {
  if (!isId(schemeId)) return { ok: false, kind: "bad-path" };
  const result = await readAllPages(api, {
    path: (skip) => `/ratings/drafts?schemes=${schemeId}&size=${MAX_PAGE_SIZE}&skip=${skip}&sortDirection=ASC`,
    toItem: draftRatingIdsOf,
    idOf: (item) => item.schemeId,
    isCurrent,
    collection: false,
  });
  if (!result.ok) return result;
  const ids = new Set(result.data.filter((item) => item.schemeId === schemeId).flatMap((item) => item.ids));
  return { ok: true, status: result.status, data: [...ids] };
}

// GET /ratings/drafts/{id}: one DraftRating with its tables, in the form of a rating (CrudController.GetSingle on
// DraftRatingsController, RatingsApi/Models/DraftRatings.cs:36-48). It gives the raw JSON.
export async function getDraftRating(api: ApiClient, id: number): Promise<ApiResult<unknown>> {
  if (!isId(id)) return { ok: false, kind: "bad-path" };
  return api.get(`/ratings/drafts/${id}`);
}

// POST /ratings/: make a new rating, slice 15 Task 8. Contract: docs/core-contract-questions.md, question 28. The body is
// RatingInput with the tables under tables (RatingsApi/Models/Rating.cs:27-35). Core checks the whole rating before it
// writes, makes the new rating, and then deletes the newest live rating of the same scheme, insurer, and risk group,
// outside the transaction (RatingsApi/BLL/RatingsService.cs:31-60). The 200 body is the new rating, with its id in
// ratingId (CrudController.cs:149-182). A scheme or an insurer that is not an id sends nothing.
export function createRating(api: ApiClient, body: RatingBody): Promise<CreateResult> {
  if (!isId(body.schemeId) || !isId(body.insurerId)) return Promise.resolve({ ok: false, kind: "bad-path" });
  return postCreate(api, "/ratings", body, "ratingId");
}
