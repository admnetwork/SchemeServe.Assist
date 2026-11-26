import type { RiskGroupRecord } from "../domain/change/insurers";
import type { ApiClient, ApiResult } from "./api";
import { isId } from "./schemes";

// Read the risk group records of one scheme, with GET only. Source: ../SchemeServe.Core at 247c7db46.
// Route: SchemeServe.RiskGroupsApi/Controllers/RiskGroupsController.cs:43-46. It gives a list, not a PagedList, so it
// has no pages. The list holds the records that are not deleted (RiskGroupsApi/DAL/RiskGroupDb.cs:197).
// Administrators may read it (SchemeServe.BaseApi/PermissionsJson/Administrators.json:1227-1228).
// The writes to this API are ServiceAuthorise (RiskGroupsController.cs:157-177). Assist sends none.
// After Publish, Assist reads the records to compare defaultInsurer with the set.

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// One record, or undefined when the shape is not a risk group record. Core sends camelCase keys.
// defaultInsurer is a C# int, 0 for no insurer (RiskGroup.cs:19). A negative value is not an insurer id.
function toRecord(value: unknown): RiskGroupRecord | undefined {
  if (!isObject(value) || !isId(value.riskGroupId) || !isId(value.schemeId)) return undefined;
  if (typeof value.name !== "string") return undefined;
  const insurer = value.defaultInsurer;
  if (insurer !== 0 && !isId(insurer)) return undefined;
  return { riskGroupId: value.riskGroupId, schemeId: value.schemeId, name: value.name, defaultInsurer: insurer };
}

// Every risk group record of the scheme. One record that does not match the shape fails the whole read.
export async function listSchemeRiskGroups(api: ApiClient, schemeId: number): Promise<ApiResult<RiskGroupRecord[]>> {
  if (!isId(schemeId)) return { ok: false, kind: "bad-path" };
  const result = await api.get(`/riskgroups/scheme/${schemeId}`);
  if (!result.ok) return result;
  if (!Array.isArray(result.data)) return { ok: false, kind: "bad-json", status: result.status };
  const records: RiskGroupRecord[] = [];
  for (const value of result.data) {
    const record = toRecord(value);
    if (!record) return { ok: false, kind: "bad-json", status: result.status };
    records.push(record);
  }
  return { ok: true, status: result.status, data: records };
}
