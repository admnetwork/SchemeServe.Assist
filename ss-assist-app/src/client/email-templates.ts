import type { ApiClient, ApiResult } from "./api";
import { readEveryPage, type IsCurrent, type PagedResult } from "./library";
import { isId } from "./schemes";

// Read calls for the email templates of a scheme, slice 15 Task 3. Each function uses GET only.
// Source: ../SchemeServe.Core. EA is SchemeServe.EmailsApi. The route prefix is "emails"
// (SchemeServe.Libs/SchemeServe.Core.Common/RoutePrefixes.cs:40), and the controller route is "Templates"
// (EA/Controllers/EmailTemplatesController.cs:18). Core routes ignore case.

// The path of the email templates list of one scheme, for the source card.
export function emailTemplatesPath(schemeId: number): string {
  return `/emails/templates?Schemes=${schemeId}`;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// GET /emails/templates?Schemes={id}: PagedList<EmailTemplateListItem> (EA/Controllers/EmailTemplatesController.cs:37-43).
// The filter keeps the templates whose SchemeId is the scheme (EA/DAL/EmailTemplatesDb.cs:104-107). The list item has no
// body (EA/Models/EmailTemplateListItem.cs:20-21), so the caller reads each template by id. Gives each template id.
export function getEmailTemplateIds(api: ApiClient, schemeId: number, isCurrent: IsCurrent = () => true): Promise<PagedResult<number>> {
  if (!isId(schemeId)) return Promise.resolve({ ok: false, kind: "bad-path" });
  return readEveryPage(
    api,
    {
      route: "/emails/templates",
      filter: `Schemes=${schemeId}&`,
      collection: false,
      sortBy: "EmailTemplateId",
      toItem: (value) => (isObject(value) && isId(value.emailTemplateId) ? value.emailTemplateId : undefined),
      idOf: (id) => id,
    },
    isCurrent,
  );
}

// GET /emails/templates/{id}: one EmailTemplate with its subject, body, and body JSON (EA/Controllers/
// EmailTemplatesController.cs:62-80, EA/Models/EmailTemplate.cs:11-22). Core gives 404 for a missing template.
export async function getEmailTemplate(api: ApiClient, id: number): Promise<ApiResult<Record<string, unknown>>> {
  if (!isId(id)) return { ok: false, kind: "bad-path" };
  const result = await api.get(`/emails/templates/${id}`);
  if (!result.ok) return result;
  if (!isObject(result.data) || result.data.emailTemplateId !== id) return { ok: false, kind: "bad-json", status: result.status };
  return { ok: true, status: result.status, data: result.data };
}
