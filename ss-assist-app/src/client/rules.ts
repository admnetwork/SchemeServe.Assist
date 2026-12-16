import type { ApiClient, ApiResult, ErrorTextResult } from "./api";
import { isId } from "./schemes";
import { isInsurerIdOrAny, postCreate, type CreateResult } from "./write-issues";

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

// The body of POST /rules/: RuleInput on RuleBase (RA/Models/Rule.cs:21-42). SchemeId is from 1 and InsurerId from 0
// (:23-24). Each condition is RuleConditionInput with ConditionTypeId from 1 (RA/Models/RuleCondition.cs:32-42). Each
// action is RuleActionInput with ActionTypeId from 1 (RA/Models/RuleAction.cs:13-21). Task 11 builds the conditions and
// actions with target ids, so this type does not check them.
export type RuleCreateBody = {
  schemeId: number;
  insurerId: number;
  enabled: boolean;
  priority: number;
  caseRecordType?: string | null;
  caseRecordStatus?: string | null;
  conditions: readonly unknown[];
  actions: readonly unknown[];
};

// POST /rules/: create one rule. No list route exists (RA/Controllers/RulesController.cs:87-96 is commented out). The
// route is CrudController.Post (RulesController.cs:16-18). Core reads the rule again after the create
// (RA/BLL/RulesService.cs:25-29). The 200 body is Rule, with the new id in ruleId (Rule.cs:66-69, :78). Builds without
// R3 refuse InsurerId 0 (docs/core-issues/r3-rule-post-insurer-zero.md). A scheme that is not an id, or an insurer that
// is not 0 or an id, sends nothing.
export function createRule(api: ApiClient, body: RuleCreateBody): Promise<CreateResult> {
  if (!isId(body.schemeId) || !isInsurerIdOrAny(body.insurerId)) return Promise.resolve({ ok: false, kind: "bad-path" });
  return postCreate(api, "/rules", body, "ruleId");
}

// The JSON Patch of a rule test value change, slice 15 Task 6: pairs of a test and a replace on the same
// /conditions/{index}/testValue. The index is the place of the condition in the conditions of GET /rules/{id}. The test
// holds the value before, so Core writes nothing when another condition is at that index.
export type RuleTestValuePatchOp = { op: "test" | "replace"; path: string; value: string };

const TEST_VALUE_PATH = /^\/conditions\/(?:0|[1-9][0-9]{0,3})\/testValue$/;

// PATCH /rules/{id}: the base CrudController.Patch with UpdateAuthorise (BaseApi/Controllers/CrudController.cs:188-212)
// on RulesController (RA/Controllers/RulesController.cs:16-18). Core reads the rule, applies the patch, writes the
// conditions and actions that the rule has, and reads the rule again (RA/BLL/RulesService.cs:71-76).
// Why only the test value works (Core at 3fb05abdf):
// - Core checks each path against RuleInput, where Conditions is a List of RuleConditionInput with TestValue
//   (BaseApi/Extensions/JsonPatchDocumentExtension.cs:29-36, :88-95, RA/Models/Rule.cs:29-42, RA/Models/RuleCondition.cs:32-43).
// - Core then applies the patch to the rule that it read, where the conditions are an array
//   (RA/DAL/RulesData.cs:230-236). A path to the test value of a condition steps into the array.
// - UpdateCondition writes the condition row with its test value (RA/DAL/RulesData.cs:179-186).
// - A parameter of a condition is a query, not a list (RA/DAL/RulesData.cs:257-265), so a patch cannot step into it.
//   That is Core issue R2, item 4.
// Why the test: Core reads the conditions with no ORDER BY (RA/DAL/RulesDb.cs:209-229), so the order of the array can
// change between the read of Assist and the read that the PATCH applies to. Core accepts test
// (JsonPatchDocumentExtension.cs:75-85). JsonPatch 9.0.0 compares the current value with the test value and throws
// JsonPatchException (ValueNotEqualToTestValue) when they differ. The throw comes before _data.Update
// (RA/BLL/RulesService.cs:73-74), so Core writes nothing, and the answer is 400 (BaseApi/Middleware/ExceptionWriter.cs:141-144).
// The client sends the body as application/json, as patchEndorsement does (library.ts). The call reads the error text,
// so that the step can show Core's answer. A patch with another operation or path, an empty patch, or an id that is not
// an id sends nothing.
export function patchRuleTestValues(api: ApiClient, id: number, ops: readonly RuleTestValuePatchOp[]): Promise<ErrorTextResult<unknown>> {
  if (!isId(id) || ops.length === 0 || ops.length % 2 !== 0) return Promise.resolve({ ok: false, kind: "bad-path" });
  const valid = (item: unknown, op: "test" | "replace"): item is RuleTestValuePatchOp =>
    isObject(item) && item.op === op && typeof item.path === "string" && TEST_VALUE_PATH.test(item.path) && typeof item.value === "string" && Object.keys(item).length === 3;
  for (let at = 0; at < ops.length; at += 2) {
    const test = ops[at];
    const replace = ops[at + 1];
    if (!valid(test, "test") || !valid(replace, "replace") || test.path !== replace.path) return Promise.resolve({ ok: false, kind: "bad-path" });
  }
  return api.patch(`/rules/${id}`, ops.map(({ op, path, value }) => ({ op, path, value })), { errorText: true });
}
