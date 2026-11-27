import type { ApiClient, ApiResult } from "./api";
import { isId } from "./schemes";

// Read calls for the rules view. Each function uses GET only. RA is SchemeServe.RulesApi.

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// The path of the rules list of one scheme, after the collection option adds the slash.
export function rulesPath(schemeId: number): string {
  return `/rules/?Schemes=${schemeId}`;
}

// GET /rules?Schemes={id}: every rule of the scheme in one bare list, with no paging
// (RA/Controllers/RulesController.cs:28-44, RA/DAL/RulesData.cs:84-92).
// Assist sends no other filter. The status filter replaces the record type filter, and the condition and
// action filters also cut child rows (RA/DAL/RulesDb.cs:146-151, :203-207, :241-245).
// "/rules" is the root route of the service, so the collection option adds the slash. See CallOptions in api.ts.
// It gives the raw JSON. parseRules in src/domain/rules/parse.ts checks it.
export async function getRules(api: ApiClient, schemeId: number): Promise<ApiResult<unknown>> {
  if (!isId(schemeId)) return { ok: false, kind: "bad-path" };
  return api.get(`/rules?Schemes=${schemeId}`, { collection: true });
}

// GET /rules/{id}: one rule (SchemeServe.BaseApi/Controllers/CrudController.cs:48-49, RA/DAL/RulesData.cs:126-139).
// Its conditions and actions are RuleCondition and RuleAction, which carry deletedById and deletedDate when they are
// set (RA/Models/RuleCondition.cs:81-109, RA/Models/RuleAction.cs:57-85). The list route has no such field (R9).
// So the export reads each rule by id, to leave out a deleted condition or action. No route marks a deleted parameter.
// It gives the raw JSON. ruleRecord in src/domain/bundle/rules.ts checks it.
export async function getRule(api: ApiClient, id: number): Promise<ApiResult<unknown>> {
  if (!isId(id)) return { ok: false, kind: "bad-path" };
  return api.get(`/rules/${id}`);
}

// GET /insurers/{id}: one insurer (InsurersApi/Controllers/InsurersController.cs:61-65).
export async function getInsurer(api: ApiClient, id: number): Promise<ApiResult<Record<string, unknown>>> {
  if (!isId(id)) return { ok: false, kind: "bad-path" };
  const result = await api.get(`/insurers/${id}`);
  if (!result.ok) return result;
  if (!isObject(result.data)) return { ok: false, kind: "bad-json", status: result.status };
  return { ok: true, status: result.status, data: result.data };
}

// The name of an insurer record (InsurersApi/Models/Insurer.cs:39), or null when it has no text name.
export function insurerName(record: Record<string, unknown>): string | null {
  const name = record.name;
  return typeof name === "string" && name.trim() !== "" ? name : null;
}
