import type { ApiClient, ApiResult, ErrorTextResult } from "./api";
import { readEveryPage, type IsCurrent, type PagedResult } from "./library";
import { isId } from "./schemes";
import { isTextPatch, type TextPatchOp } from "./text-patch";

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

const TOKEN_PATHS: ReadonlySet<string> = new Set(["/subject", "/body"]);

// PATCH /emails/templates/{id} for the tokens of a system id change, slice 15 Task 9: pairs of a test of the text before
// and a replace with the new text, on the subject or the body. Core at 3fb05abdf:
// - The route is EmailTemplatesController.Patch with UpdateAuthorise (EA/Controllers/EmailTemplatesController.cs:131-136).
//   The body is a JsonPatchDocumentExtension<EmailTemplateInput>. Subject and Body are its fields (EA/Models/
//   EmailTemplate.cs:13-15). The body JSON is a field too (:21), but Assist does not write it.
// - Core reads the template, applies the patch, and writes it (EA/BLL/EmailTemplatesService.cs:86-111). For a default
//   template of SchemeServe (MasterAccountId 0, EA/BLL/EmailTemplateTranslationService.cs:18, :35), Core makes a new
//   template of the account and does not change the template that Assist read (EmailTemplatesService.cs:99-104). The
//   step does not send a patch for such a template.
// - Administrators.json gives /emails and /emails/{id} only, not /emails/templates (BaseApi/PermissionsJson/
//   Administrators.json:776-781). An Administrator can get 403. The step then shows a failed step.
// The client sends the body as application/json, as patchEndorsement does (library.ts). The call reads the error text,
// so that the step can show Core's answer. A patch with another operation or path, an empty patch, or an id that is
// not an id sends nothing.
export function patchEmailTemplateTokens(api: ApiClient, id: number, ops: readonly TextPatchOp[]): Promise<ErrorTextResult<unknown>> {
  if (!isId(id) || !isTextPatch(ops, TOKEN_PATHS)) return Promise.resolve({ ok: false, kind: "bad-path" });
  return api.patch(`/emails/templates/${id}`, ops.map(({ op, path, value }) => ({ op, path, value })), { errorText: true });
}
