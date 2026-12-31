import { boolean, integer, list, listOrNull, map, number, object, readPage, string } from "./read";
import type { ParsedPage, Reader } from "./read";

// One case record of a list: a page of GET /cases/caserecords/ or of GET /cases/{id}/history.
// Source: ../SchemeServe.Core at 247c7db46, CA/Models/CaseRecord.cs:14-32, :69-117. CA is SchemeServe.CasesApi.
// The type keeps only the fields that Assist shows or needs. The values stay in memory, never in browser storage.
// status and type are the text that Core writes, such as "On Cover". A status that is not a known label stays as text.
export type CaseRecordRow = {
  caseRecordId: number;
  caseId: number;
  clientId: number;
  schemeId: number;
  // The agent of the record (CaseRecord.cs, AgentId). Undefined when the reply has none. The search by agent name shows its name.
  agentId?: number;
  referred: boolean;
  status: string;
  type: string;
  inceptionDate: string;
  expiryDate: string;
  createdDate: string;
  totalPremium: number;
  // The riskGroupId of each item of caseRecordRiskGroups (CaseRecord.cs:30). Null in the history is empty.
  riskGroupIds: number[];
  // The tagId of each item of tags (CaseRecord.cs:31, CaseRecordTag.cs:18-24). Null in the history is empty.
  tagIds: number[];
};

type RowJson = Omit<CaseRecordRow, "riskGroupIds" | "tagIds"> & {
  caseRecordRiskGroups: number[];
  tags: number[];
};

// The agent id only helps to name a row. So a reply with no agent id, or with another shape, is not a problem.
const agentIdOf: Reader<number | undefined> = (value) => (typeof value === "number" && Number.isInteger(value) && value > 0 ? value : undefined);

function idsOf(key: string): Reader<number[]> {
  const item = map(object<Record<string, number>>({ [key]: integer }), (value) => value[key]!);
  return listOrNull(item);
}

const rowJson = object<RowJson>({
  caseRecordId: integer,
  caseId: integer,
  clientId: integer,
  schemeId: integer,
  agentId: agentIdOf,
  referred: boolean,
  status: string,
  type: string,
  inceptionDate: string,
  expiryDate: string,
  createdDate: string,
  totalPremium: number,
  caseRecordRiskGroups: idsOf("riskGroupId"),
  tags: idsOf("tagId"),
});

export const caseRecordRow: Reader<CaseRecordRow> = map(rowJson, ({ caseRecordRiskGroups, tags, agentId, ...row }) => ({
  ...row,
  ...(agentId === undefined ? {} : { agentId }),
  riskGroupIds: caseRecordRiskGroups,
  tagIds: tags,
}));

// Checks one page of GET /cases/caserecords/ (CA/Models/CaseRecordsSearch.cs:45-59). It never throws.
// The page keeps Core's order: newest first by case record id when no SortBy is sent (R10).
export function parseCaseRecordPage(json: unknown): ParsedPage<CaseRecordRow> {
  return readPage(json, caseRecordRow, "caseRecordId");
}
