import { boolean, integer, INVALID, number, object, string } from "./read";
import type { CaseIssue } from "./read";

// The reply to POST /quote/{caseRecordId}:setstatus: a CaseRecordResponse.
// Source: ../SchemeServe.Core at 247c7db46, QA/Models/CaseRecordCreation/CaseResponse.cs:17-38. QA is SchemeServe.QuoteApi.
// recordType and recordStatus are the display text, such as "User Saved" (CaseResponse.cs:53-75). A status that is
// not a known label stays as text. The dates are C# DateTime values, so the JSON holds them as text.
// The values stay in memory, never in browser storage. The outcome of a change never comes from this reply alone.
export type CaseRecordReply = {
  siteId: number;
  agentId: number;
  clientId: number;
  schemeId: number;
  caseId: number;
  caseRecordId: number;
  recordType: string;
  recordStatus: string;
  inceptionDate: string;
  expiryDate: string;
  totalPremium: number;
  policyFee: number;
  commissionToAgent: number;
  tax: number;
  currency: string;
  referred: boolean;
};

// record is null when the reply has the wrong shape. issues then names each wrong field. It never holds a value.
export type ParsedCaseRecordReply = { record: CaseRecordReply | null; issues: CaseIssue[] };

const replyJson = object<CaseRecordReply>({
  siteId: integer,
  agentId: integer,
  clientId: integer,
  schemeId: integer,
  caseId: integer,
  caseRecordId: integer,
  recordType: string,
  recordStatus: string,
  inceptionDate: string,
  expiryDate: string,
  totalPremium: number,
  policyFee: number,
  commissionToAgent: number,
  tax: number,
  currency: string,
  referred: boolean,
});

// Checks the reply to POST /quote/{id}:setstatus. It never throws.
export function parseCaseRecordReply(json: unknown): ParsedCaseRecordReply {
  const issues: CaseIssue[] = [];
  const read = replyJson(json, "$", issues);
  return read === INVALID ? { record: null, issues } : { record: read, issues };
}
