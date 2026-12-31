import { MAX_ID } from "./allowlist";
import type { ApiClient, ApiResult } from "./api";
import { postCreate, type CreateResult } from "./write-issues";

// Read calls for schemes and question sets. Each function uses GET only.
// Routes: SchemeServe.Core CrudController.cs:116-127 (list), SchemesController.cs:52-89 (one scheme),
// QSA/Controllers/QuestionSetsController.cs:39-55 (published) and :69-85 (saved).
// The version list: QuestionSetsController.cs:93-108. One published version by its id: QuestionSetsController.cs:116-131.

// The largest page that Core gives. PageOptions.cs:25-50.
export const SEARCH_SIZE = 100;

export type QuestionSetVersion = "saved" | "published";

// One row of the scheme list. SchemeServe.SchemesApi/Models/Schemes/SchemeListItem.cs:6-12
// and SharedSchemeBaseItem in Models/Schemes/SharedScheme.cs:6-14. Core sends camelCase keys.
export type SchemeListItem = {
  schemeId: number;
  name: string;
  description?: string;
  lcid?: number;
  currencyCode?: string;
  masterAccountId?: number;
};

// "full" is true when Core gave a whole page, so more schemes can match.
export type SchemeSearch = { items: SchemeListItem[]; full: boolean };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isId(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0 && value <= MAX_ID;
}

// One list item, or undefined when the shape is not a scheme. A null name becomes "".
function toListItem(value: unknown): SchemeListItem | undefined {
  if (!isObject(value) || !isId(value.schemeId)) return undefined;
  if (value.name !== null && typeof value.name !== "string") return undefined;
  const item: SchemeListItem = { schemeId: value.schemeId, name: value.name ?? "" };
  if (typeof value.description === "string") item.description = value.description;
  if (typeof value.lcid === "number") item.lcid = value.lcid;
  if (typeof value.currencyCode === "string") item.currencyCode = value.currencyCode;
  if (typeof value.masterAccountId === "number") item.masterAccountId = value.masterAccountId;
  return item;
}

// Core sends PagedList<T> as an object, because of [JsonObject] on the class.
// Keys: skip, size, sortBy, sortDirection, totalItemCount, items.
// SchemeServe.Libs/SchemeServe.Core.Data/DataStructures/PagedList.cs:11-20
// A list without items, or with one item that is not a scheme, gives undefined. No row is dropped.
function toItems(data: unknown): SchemeListItem[] | undefined {
  if (!isObject(data) || !Array.isArray(data.items)) return undefined;
  const items: SchemeListItem[] = [];
  for (const value of data.items) {
    const item = toListItem(value);
    if (!item) return undefined;
    items.push(item);
  }
  return items;
}

// encodeURIComponent keeps ! ' ( ) *. The URL parser encodes ' in a query, so the client
// would see a changed route and refuse it. Encode all five here.
export function encodeQuery(text: string): string {
  return encodeURIComponent(text).replace(/[!'()*]/g, (mark) => `%${mark.charCodeAt(0).toString(16).toUpperCase()}`);
}

// The scheme id in the text, when the text is a whole number in the range of a scheme id.
export function schemeIdOf(text: string): number | undefined {
  const trimmed = text.trim();
  if (!/^[0-9]{1,10}$/.test(trimmed)) return undefined;
  const value = Number(trimmed);
  return isId(value) ? value : undefined;
}

// A whole number reads one scheme by id. Core has no id filter on the list. CrudController.cs:116-127.
// Other text is a name search: Search is Name LIKE %text%. SchemeQueryOptions.cs:6-22, SchemesDb.cs:98-103.
export async function findSchemes(api: ApiClient, text: string): Promise<ApiResult<SchemeSearch>> {
  const trimmed = text.trim();
  if (trimmed === "") return { ok: true, status: 0, data: { items: [], full: false } };

  const id = schemeIdOf(trimmed);
  if (id !== undefined) {
    const result = await getScheme(api, id);
    if (!result.ok) {
      // No scheme has this id. That is an empty result, not a failure.
      if (result.kind === "http" && result.status === 404) return { ok: true, status: 404, data: { items: [], full: false } };
      return result;
    }
    const item = toListItem(result.data);
    if (!item) return { ok: false, kind: "bad-json", status: result.status };
    return { ok: true, status: result.status, data: { items: [item], full: false } };
  }

  // "/schemes" is the root route of a service. The collection option adds the slash. See CallOptions in api.ts.
  const result = await api.get(`/schemes?Search=${encodeQuery(trimmed)}&Size=${SEARCH_SIZE}`, { collection: true });
  if (!result.ok) return result;
  const items = toItems(result.data);
  if (!items) return { ok: false, kind: "bad-json", status: result.status };
  return { ok: true, status: result.status, data: { items, full: items.length >= SEARCH_SIZE } };
}

// The whole Scheme record. SchemeServe.SchemesApi/Models/Schemes/Scheme.cs:136-139.
export async function getScheme(api: ApiClient, id: number): Promise<ApiResult<Record<string, unknown>>> {
  if (!isId(id)) return { ok: false, kind: "bad-path" };
  const result = await api.get(`/schemes/${id}`);
  if (!result.ok) return result;
  if (!isObject(result.data)) return { ok: false, kind: "bad-json", status: result.status };
  return { ok: true, status: result.status, data: result.data };
}

// One JSON Patch operation that adds an insurer to a scheme. Plan: slice 2, Task 25.
export type AddInsurerPatch = [{ op: "add"; path: "/insurers/-"; value: number }];

// The body of PATCH /schemes/{id} that adds one insurer to the scheme, and nothing else. Source: ../SchemeServe.Core
// at 247c7db46. SchemesApi/BLL/SchemesService.cs:109-125 takes each "add" operation whose path holds "insurers" and
// adds its value, cast to int, as an insurer id of the scheme. It is the only route that adds a scheme insurer.
// The cast of the value is not checked on a real call (plan Task 25, open question 1). An id that is not a valid id
// gives no body.
export function addInsurerPatch(insurerId: number): AddInsurerPatch | undefined {
  if (!isId(insurerId)) return undefined;
  return [{ op: "add", path: "/insurers/-", value: insurerId }];
}

// The raw question set JSON. The parser in domain/question-set checks its shape.
// The version must be "saved" or "published" at run time too. Any other name goes to the obsolete file route,
// which can save a set (see isDeniedRead in allowlist.ts).
export async function getQuestionSet(api: ApiClient, id: number, version: QuestionSetVersion): Promise<ApiResult<unknown>> {
  if (!isId(id)) return { ok: false, kind: "bad-path" };
  if (version !== "saved" && version !== "published") return { ok: false, kind: "bad-path" };
  return api.get(`/questionsets/scheme/${id}/${version}`);
}

// One published version of a question set, from the version list. The version list gives a row for each publish,
// with the id of the record that Publish wrote (QSA/BLL/QuestionSetTranslationService.cs:22-33).
// createdBy is the user name that Core gives. It shows in the UI only and is never stored.
// createdAt is the server time of SchemeServe, with no zone: Core writes DateTime.Now (QSA/DAL/QuestionSetDb.cs:38).
export type PublishedVersion = { questionSetId: number; createdBy: string; createdAt: string };

// unpublished counts the saves that were never published. Core reads them only through the deprecated route
// GET questionsets/scheme/{id}/{fileName} (QuestionSetsController.cs:139-155). For the default file, that route can
// save a new set when the file is missing (QSA/DAL/QuestionSetsData.cs:345-356). Assist does not use it.
export type VersionList = { published: PublishedVersion[]; unpublished: number };

// The default file name of the saved set (QSA/Models/QuestionSets/QuestionSet.cs:11). The version
// list always holds a row for it (QSA/DAL/QuestionSetsData.cs:165-187). It is the Saved version.
const DEFAULT_FILE = "qbuilding.xml";

// The list of the current and older versions of the question set. Assist sends no sortDirection, so Core binds the
// default ASC (SchemeServe.Core.Data/DataStructures/PageOptions.cs:11-15) and sorts oldest first, with the default
// file last (QSA/DAL/QuestionSetsData.cs:160-187). Assist does not use that order. It sorts the published versions
// newest first.
// UserAccess includes Administrators (SchemeServe.Core.Auth/Authorisation/UserAccessAttributes.cs:19-60).
export async function listQuestionSetVersions(api: ApiClient, schemeId: number): Promise<ApiResult<VersionList>> {
  if (!isId(schemeId)) return { ok: false, kind: "bad-path" };
  const result = await api.get(`/questionsets/scheme/${schemeId}`);
  if (!result.ok) return result;
  if (!Array.isArray(result.data)) return { ok: false, kind: "bad-json", status: result.status };
  const published: PublishedVersion[] = [];
  let unpublished = 0;
  for (const row of result.data) {
    if (!isObject(row)) continue;
    if (isId(row.questionSetId)) {
      published.push({
        questionSetId: row.questionSetId,
        createdBy: typeof row.createdByUsername === "string" ? row.createdByUsername : "",
        createdAt: typeof row.createdDate === "string" ? row.createdDate : "",
      });
    } else if (typeof row.quotationTemplateFilePath === "string" && row.quotationTemplateFilePath !== DEFAULT_FILE) {
      unpublished += 1;
    }
  }
  // An ISO date sorts as text.
  published.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : b.questionSetId - a.questionSetId));
  return { ok: true, status: result.status, data: { published, unpublished } };
}

// One published version by the id from the version list. Core checks that the user may read its scheme
// (QuestionSetsController.cs:127). It does not check that the scheme is the open scheme. The caller checks that.
export async function getQuestionSetById(api: ApiClient, questionSetId: number): Promise<ApiResult<unknown>> {
  if (!isId(questionSetId)) return { ok: false, kind: "bad-path" };
  return api.get(`/questionsets/${questionSetId}`);
}

// The body of POST /schemes/. SchemeInput (SchemesApi/Models/Schemes/Scheme.cs:96-110) on SchemeBase (:13-94).
// Name is required, up to 64 characters (:62-63). PrimaryCategoryId is required, from 1 (:107-109). Category ids can
// differ for each environment, so the caller gives the target's id. Insurers are target insurer ids. The other fields
// of SchemeBase are optional settings, and the caller chooses them. Core sends and reads camelCase keys.
export type SchemeCreateBody = { name: string; primaryCategoryId: number; insurers: readonly number[] } & Readonly<Record<string, unknown>>;

// POST /schemes/: create a scheme (CrudController.Post, SchemesController.cs:22-24). Core creates the scheme, makes its
// settings, saves the default question set on it, and adds each insurer in Insurers to it. Then it reads the scheme
// again (SchemesApi/BLL/SchemesService.cs:41-51). The 200 body is Scheme, with the new id in schemeId (Scheme.cs:136-139).
// These steps are not one transaction. A failure after the first step can leave the scheme on the target while the
// client sees a failure or a 400. After any failure, the caller reads the schemes by name and does not create again.
// A primary category or an insurer that is not an id sends nothing.
export function createScheme(api: ApiClient, body: SchemeCreateBody): Promise<CreateResult> {
  if (!isId(body.primaryCategoryId) || !body.insurers.every(isId)) return Promise.resolve({ ok: false, kind: "bad-path" });
  return postCreate(api, "/schemes", body, "schemeId");
}
