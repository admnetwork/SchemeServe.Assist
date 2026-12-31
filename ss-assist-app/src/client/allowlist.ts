import { ENVIRONMENTS, isKnownBase, type EnvironmentName } from "./environments";

export type WriteScope = { base: string; environment: EnvironmentName; readOnly: boolean };

// The two POST routes that a read-only session needs to sign in and to keep its token.
// Only auth.ts sends them. createApiClient refuses every /auth route before it calls canSend.
const AUTH_ROUTES = new Set(["/auth/token", "/auth/refresh"]);

// The largest value of a C# int. Core binds the scheme id of a route to an int.
// schemes.ts imports it, so that a scheme id has one upper limit.
export const MAX_ID = 2_147_483_647;

// The write routes. Apart from the auth routes, only these, CHECK_ROUTES, and READ_POST_ROUTES get a call other than GET.
// A captured id is a whole number from 1, with no leading zero. A route has no query.
// Save: QSA/Controllers/QuestionSetsController.cs:164-184. Publish: QuestionSetsController.cs:192-221.
// Edit lock take: POST /interfaceaccess/access (SchemeServe.InterfaceAccessApi/Controllers/InterfaceAccessController.cs:12,
// :23-41, prefix from SchemeServe.Libs/SchemeServe.Core.Common/RoutePrefixes.cs:50). Edit lock release:
// POST /interfaceaccess/access/{accessId}:release (InterfaceAccessController.cs:63-76). The access id is Base64
// (InterfaceAccessService.cs:157-158, InterfaceAccessRequestHelper.cs:36-41). The pattern refuses "/", so the id stays
// one path segment. Assist does not use refresh (:43-61), so it is not here.
// Status change: POST /quote/{caseRecordId}:setstatus (QA/Controllers/QuoteController.cs:198-205, prefix from
// SchemeServe.Libs/SchemeServe.Core.Common/RoutePrefixes.cs:62). Only quote.ts sends it.
// On Cover and Pending for a user below Administrators (slice 13 Task 17): POST /quote/{caseRecordId}:setoncover and
// :proceed (QA/Controllers/QuoteController.cs:176, :156, Core 8274e3ec7). Only quote.ts sends them.
// New business quote: POST /quote/ (QA/Controllers/QuoteController.cs:33-38, same prefix). It makes a case, so it is a
// business write. Only quote.ts sends it.
// Adjustment: POST /quote/adjustment (QA/Controllers/QuoteController.cs:61-68, same prefix). It makes a new case record
// on an existing case, so it is a business write. Only quote.ts sends it.
// Renewal: POST /quote/renewal (QA/Controllers/QuoteController.cs:91-98, same prefix). It makes a new case record on an
// existing case, so it is a business write. Only quote.ts sends it.
// Upload: POST /fileuploads/upload (FileUploadsApi/Controllers/FileUploadsController.cs:41-66, prefix from
// SchemeServe.Libs/SchemeServe.Core.Common/RoutePrefixes.cs:44). It stores the file and a status row. Attach: POST
// /documents/ (DocumentsApi/Controllers/DocumentsController.cs:90-97, prefix from RoutePrefixes.cs:38). It puts the file
// on a case record. Core answers 307 to "/documents" with no slash (BaseApi/Middleware/CourtesyRedirect.cs:29-32), so
// the route has the slash. Only documents.ts sends them.
// Import creates (slice 7 Task 9): POST /schemes/, /insurers/, /datalookups/, /endorsements/, and /rules/. Each is
// CrudController.Post (BaseApi/Controllers/CrudController.cs:150-183) on the root route of its service, so the route
// has the slash (BaseApi/Middleware/CourtesyRedirect.cs:29-32). Prefixes from RoutePrefixes.cs:69, :48, :36, :41, :67.
// Controllers: SchemesApi/Controllers/SchemesController.cs:22-24, InsurersApi/Controllers/InsurersController.cs:18-20,
// DataLookupsApi/Controllers/DataLookupsController.cs:21-23, EndorsementsApi/Controllers/EndorsementsController.cs:13-15,
// RulesApi/Controllers/RulesController.cs:16-18. Each one makes a record on the target, so it is a business write.
// Only the create functions in schemes.ts, insurers.ts, data-lookups.ts, library.ts, and rules.ts send them.
// POST /insurers/{id}:uploadlogo is not here.
// Lookup from a file (slice 10 Task 10): POST /datalookups/fromfile (DataLookupsApi/Controllers/DataLookupsController.cs:34-55,
// prefix from RoutePrefixes.cs:36). Core reads the file of an upload by its two ids and creates a lookup from it
// (DataLookupsApi/BLL/DataLookupService.cs:41-95), so it is a business write. Only data-lookups.ts sends it.
// Lookup replace (slice 13 Task 27): PUT /datalookups/{id} replaces each row and column of a lookup
// (DataLookupsApi/Controllers/DataLookupsController.cs:283-315, BLL/DataLookupService.cs:150-169, prefix from
// RoutePrefixes.cs:36), so a wrong body destroys the data of other persons. Only data-lookups.ts sends it: for the notes
// lookup of a scheme (only src/jobs/notes/save-note.ts), and to add one value to a lookup (only src/jobs/submission/add-lookup-row.ts).
// Template import (slice 7 Task 14): POST /documenttemplates/ creates a template. It is DocumentTemplateController.Post on
// the root route (DocumentTemplatesApi/Controllers/DocumentTemplateController.cs:13, :24-40, prefix from
// RoutePrefixes.cs:39), so the route has the slash. POST /documenttemplates/{id}:uploaddocument moves an uploaded file
// to the template (:125-160, DocumentTemplatesApi/BLL/DocumentTemplateService.cs:171-236). The file goes first through
// POST /fileuploads/upload above. Only library.ts sends them. :uploadimage is not here.
// Endorsement update (slice 10 Task 9): PATCH /endorsements/{id} is the base CrudController.Patch with UpdateAuthorise
// (BaseApi/Controllers/CrudController.cs:188-212) on EndorsementsController (EndorsementsApi/Controllers/
// EndorsementsController.cs:13-15). It applies the patch and writes the row (EndorsementsApi/BLL/EndorsementLibsService.cs:
// 62-68, DAL/EndorsementLibsData.cs:67-71). Only library.ts sends it, with replace on title, body, and type only.
// Rule update (slice 15 Task 6): PATCH /rules/{id} is the base CrudController.Patch with UpdateAuthorise
// (BaseApi/Controllers/CrudController.cs:188-212) on RulesController (RulesApi/Controllers/RulesController.cs:16-18). It
// writes the conditions and actions of an existing rule (RulesApi/BLL/RulesService.cs:71-76, DAL/RulesData.cs:67-78,
// :179-195). Only rules.ts sends it, with replace on a condition test value only.
// Email template update (slice 15 Task 9): PATCH /emails/templates/{id} is EmailTemplatesController.Patch with
// UpdateAuthorise (EmailsApi/Controllers/EmailTemplatesController.cs:18, :131-136, prefix "emails" from
// RoutePrefixes.cs:40). It applies the patch and writes the template (EmailsApi/BLL/EmailTemplatesService.cs:86-111).
// Only email-templates.ts sends it, with a test and a replace on the subject or the body only. The endorsement tokens
// of Task 9 use PATCH /endorsements/{id} above, and only library.ts sends them, with a test and a replace on the title
// or the body only.
// Rating create (slice 15 Task 8): POST /ratings/ is CrudController.Post (BaseApi/Controllers/CrudController.cs:150-183)
// on the root route of RatingsController, so the route has the slash. Core makes a new rating, then deletes the newest
// live rating of the same scheme, insurer, and risk group (RatingsApi/BLL/RatingsService.cs:31-60). Only ratings.ts sends it.
// A route with id true captures the id in group 1, and the id must be at most MAX_ID. A route with id false has no
// capture group. allowlist.test.ts checks that each route with a capture group has id true.
export const WRITE_ROUTES: readonly Readonly<{ method: "POST" | "PUT" | "PATCH"; pattern: RegExp; id: boolean }>[] = Object.freeze([
  Object.freeze({ method: "POST", pattern: /^\/questionsets\/scheme\/([1-9][0-9]{0,9})\/$/, id: true }),
  Object.freeze({ method: "POST", pattern: /^\/questionsets\/scheme\/([1-9][0-9]{0,9}):publish$/, id: true }),
  Object.freeze({ method: "POST", pattern: /^\/interfaceaccess\/access$/, id: false }),
  Object.freeze({ method: "POST", pattern: /^\/interfaceaccess\/access\/(?:[A-Za-z0-9+]{1,256}={0,2}):release$/, id: false }),
  Object.freeze({ method: "POST", pattern: /^\/quote\/([1-9][0-9]{0,9}):setstatus$/, id: true }),
  Object.freeze({ method: "POST", pattern: /^\/quote\/([1-9][0-9]{0,9}):setoncover$/, id: true }),
  Object.freeze({ method: "POST", pattern: /^\/quote\/([1-9][0-9]{0,9}):proceed$/, id: true }),
  Object.freeze({ method: "POST", pattern: /^\/quote\/$/, id: false }),
  Object.freeze({ method: "POST", pattern: /^\/quote\/adjustment$/, id: false }),
  Object.freeze({ method: "POST", pattern: /^\/quote\/renewal$/, id: false }),
  Object.freeze({ method: "POST", pattern: /^\/fileuploads\/upload$/, id: false }),
  Object.freeze({ method: "POST", pattern: /^\/documents\/$/, id: false }),
  Object.freeze({ method: "POST", pattern: /^\/schemes\/$/, id: false }),
  Object.freeze({ method: "POST", pattern: /^\/insurers\/$/, id: false }),
  Object.freeze({ method: "POST", pattern: /^\/datalookups\/$/, id: false }),
  Object.freeze({ method: "POST", pattern: /^\/datalookups\/fromfile$/, id: false }),
  Object.freeze({ method: "PUT", pattern: /^\/datalookups\/([1-9][0-9]{0,9})$/, id: true }),
  Object.freeze({ method: "POST", pattern: /^\/endorsements\/$/, id: false }),
  Object.freeze({ method: "POST", pattern: /^\/rules\/$/, id: false }),
  Object.freeze({ method: "POST", pattern: /^\/documenttemplates\/$/, id: false }),
  Object.freeze({ method: "POST", pattern: /^\/documenttemplates\/([1-9][0-9]{0,9}):uploaddocument$/, id: true }),
  Object.freeze({ method: "PATCH", pattern: /^\/endorsements\/([1-9][0-9]{0,9})$/, id: true }),
  Object.freeze({ method: "PATCH", pattern: /^\/rules\/([1-9][0-9]{0,9})$/, id: true }),
  Object.freeze({ method: "PATCH", pattern: /^\/emails\/templates\/([1-9][0-9]{0,9})$/, id: true }),
  Object.freeze({ method: "POST", pattern: /^\/ratings\/$/, id: false }),
]);

// The check routes. A check is not a business write, so it is allowed on every environment, live included.
// Validation check: POST /quote/{requestId}:validate-all (QA/Controllers/ValidationController.cs:117-127, prefix from
// SchemeServe.Libs/SchemeServe.Core.Common/RoutePrefixes.cs:62). It saves a copy of the request and the response on the
// platform (QA/BLL/ValidationService.cs:113-135), and writes no case. The request id is a Guid in the "D" form.
// Only quote.ts sends it.
export const CHECK_ROUTES: readonly Readonly<{ method: "POST"; pattern: RegExp }>[] = Object.freeze([
  Object.freeze({
    method: "POST",
    pattern: /^\/quote\/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}:validate-all$/,
  }),
]);

// The POST routes that only read. Each one writes nothing, so it is allowed on every environment, live included.
// Arden search: POST /logs/search/adm (SchemeServe.LogsApi/Controllers/ArdenQueryController.cs:37-50, prefix from
// SchemeServe.Libs/SchemeServe.Core.Common/RoutePrefixes.cs:52). Core allows it only for an AdmSuperUser, and Arden does
// not log it (ArdenQueryController.cs:15). Only logs.ts sends it. POST /logs/sink is not here.
export const READ_POST_ROUTES: readonly Readonly<{ method: "POST"; pattern: RegExp }>[] = Object.freeze([
  Object.freeze({ method: "POST", pattern: /^\/logs\/search\/adm$/ }),
]);

function isCheckRoute(method: string, path: string): boolean {
  return CHECK_ROUTES.some((route) => route.method === method && route.pattern.test(path));
}

function isReadPostRoute(method: string, path: string): boolean {
  return READ_POST_ROUTES.some((route) => route.method === method && route.pattern.test(path));
}

function isWriteRoute(method: string, path: string): boolean {
  return WRITE_ROUTES.some((route) => {
    if (route.method !== method) return false;
    const match = route.pattern.exec(path);
    if (match === null) return false;
    return !route.id || (match[1] !== undefined && Number(match[1]) <= MAX_ID);
  });
}

// The base must also be the table's base for the named environment.
// Without this check, a live base under the name "dev" could get a write.
// It does not name live. openSession in session.ts sets readOnly for the own login on live.
export function canWrite(session: WriteScope): boolean {
  return (
    isKnownBase(session.base) &&
    Object.hasOwn(ENVIRONMENTS, session.environment) &&
    ENVIRONMENTS[session.environment].base === session.base &&
    !session.readOnly
  );
}

// A check needs the same binding of base and environment as a write. It allows every environment, live included.
// It does not read readOnly, because the check is not a business write. The own login on live is read-only (session.ts,
// openSession), and it can still run a check. Nic decided this on 2026-11-27 (slice 5 Task 1, option A).
export function canCheck(session: WriteScope): boolean {
  return (
    isKnownBase(session.base) &&
    Object.hasOwn(ENVIRONMENTS, session.environment) &&
    ENVIRONMENTS[session.environment].base === session.base
  );
}

// The obsolete route GET questionsets/scheme/{id}/{fileName} can save a set. For the default file, Core saves a new
// set when the file is missing (QSA/Controllers/QuestionSetsController.cs:139-155, QSA/DAL/QuestionSetsData.cs:345-356).
// So a GET under questionsets/scheme/{id}/ may name only "saved" or "published". Core routes ignore case.
const SCHEME_SET_ROUTE = /^\/questionsets\/scheme\/[^/]+\/(.+)$/i;

// Slice 7 Task 21: a GET under /documents may only be the document list of one case, with paging. The list is
// DocumentsController.GetList (DocumentsApi/Controllers/DocumentsController.cs:31-34, prefix from RoutePrefixes.cs:38),
// with one Cases filter (DocumentsApi/Models/DocumentsSearch.cs:22) and PageOptions (Core.Data/DataStructures/
// PageOptions.cs:25-50). The list item has no file name and no file link (DocumentsApi/Models/DocumentListItem.cs:13-30).
// The route has the slash, because Core answers 307 to "/documents" (BaseApi/Middleware/CourtesyRedirect.cs:29-32).
// Every other GET under /documents is refused, such as a single document, its file, and the deleted documents.
// Only documents.ts sends the list.
const DOCUMENTS_ROUTE = /^\/documents(?:[/?]|$)/i;
const DOCUMENT_LIST =
  /^\/documents\/\?Cases=([1-9][0-9]{0,9})&Skip=(?:0|[1-9][0-9]{0,9})&Size=(?:[1-9]|[1-9][0-9]|100)&SortBy=DocumentId&SortDirection=ASC$/;

function isDocumentList(path: string): boolean {
  const match = DOCUMENT_LIST.exec(path);
  return match !== null && Number(match[1]) <= MAX_ID;
}

function isDeniedRead(path: string): boolean {
  if (DOCUMENTS_ROUTE.test(path)) return !isDocumentList(path);
  const query = path.indexOf("?");
  const route = query === -1 ? path : path.slice(0, query);
  const match = SCHEME_SET_ROUTE.exec(route);
  if (match === null) return false;
  const version = match[1].toLowerCase();
  return version !== "saved" && version !== "published";
}

// A call goes only to a known base. POST to an exact auth route needs nothing more.
// A GET goes out unless isDeniedRead refuses it. Under /documents, only the document list of one case goes out.
// A call to CHECK_ROUTES or READ_POST_ROUTES needs canCheck.
// Any other call that is not GET must match WRITE_ROUTES and also needs canWrite.
// canSend matches the path as text. It relies on isSafePath and urlFor in api.ts, which run first: they refuse a path
// with "//", "..", "%", or a backslash, and a URL that the parser changes. So a path such as "//documents/1/file",
// "/x/../documents/1/file", or "/%64ocuments/1/file" never reaches canSend (api.test.ts).
export function canSend(session: WriteScope, method: string, path: string): boolean {
  if (!isKnownBase(session.base)) return false;
  if (method === "GET") return !isDeniedRead(path);
  if (method === "POST" && AUTH_ROUTES.has(path)) return true;
  if (isCheckRoute(method, path) || isReadPostRoute(method, path)) return canCheck(session);
  return isWriteRoute(method, path) && canWrite(session);
}
