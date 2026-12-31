import type { ApiFailureKind } from "../../client/api";
import type { ClientDetail } from "../../domain/case/clients";
import type { ParsedHistory } from "../../domain/case/history";
import type { ParsedReferrals, ReferralReasons } from "../../domain/case/referrals";
import type { Source } from "../../domain/proposal";
import type { CaseAnswer, CaseRecord } from "../../domain/rule-test/case";
import { failureReason } from "../text";

// The open case that a job reads, and the texts of its open. useOpenCase (src/ui/case) does the read.

// invalidId is the one text for a case id that is not a whole number, in each case id box.
export const OPEN_CASE_TEXT = {
  invalidId: "Enter the case id as a whole number, such as 790312.",
  unexpected: "Assist stopped because of an unexpected error.",
} as const;

export type CaseReferrals = { parsed: ParsedReferrals; reasons: ReferralReasons };

// The answers of the latest record. When Assist could not read them, text says why. The text is also a not-read line.
export type CaseAnswersRead = { ok: true; answers: CaseAnswer[]; unnamed?: number } | { ok: false; text: string };

// The client of the latest record. name is the name for the person, in React state only. It is null when the client
// record has no name in its name fields. detail has the fields of the record for "Hide personal data", and no view shows them. It is
// null when Assist could read the names only. The chat then sends no case with hidden data.
// not-read: Assist did not read the name. clientId is null when the record holds no client id. notRead says why.
export type CaseClientRead = { kind: "read"; clientId: number; name: string | null; firstname: string | null; surname: string | null; detail: ClientDetail | null } | { kind: "not-read"; clientId: number | null };

export type OpenCase = {
  // A new id for each open. A view that belongs to one open compares it.
  openId: string;
  // The case id that the person gave. record is the latest case record of that case.
  caseId: number;
  // The number of case records of the case in the list.
  records: number;
  record: CaseRecord;
  // The field names of the record. Names only, never values.
  fields: string[];
  // Null when Assist could not read it. notRead then says why.
  history: ParsedHistory | null;
  referrals: CaseReferrals | null;
  answers: CaseAnswersRead;
  client: CaseClientRead;
  sources: Source[];
  notRead: string[];
};

// What to do with a case on a scheme other than openSchemeId.
// - "open": open the case. The result names the other scheme, so that the caller can open it too.
// - "refuse": do not open the case. The rule test uses it, because it tests a case only on the rules of its own scheme.
export type OpenOptions = {
  openSchemeId: number | undefined;
  otherScheme: "open" | "refuse";
  // Asks the person after the read, before the case replaces the case that is open. False keeps the case that was open.
  agrees?: (otherScheme: OtherScheme | null) => Promise<boolean>;
  // A failed read then keeps the case that was open.
  keepOnFailure?: boolean;
};

// The scheme of the case when it is not openSchemeId. name is null when Assist could not read it.
export type OtherScheme = { schemeId: number; name: string | null };

export type OpenCaseResult =
  | { kind: "open"; openCase: OpenCase; otherScheme: OtherScheme | null }
  | { kind: "failed"; caseId: number; text: string }
  | { kind: "other-scheme"; caseId: number; caseRecordId: number; schemeId: number; schemeName: string | null }
  // The person stayed with the case that was open.
  | { kind: "declined" }
  | { kind: "dropped" };

// The reason of a failed read of a route of the case record. Core gives 403 for other reasons too, so the text says "may".
// - The record: Core gives 403 when the record belongs to a site other than the site of the signed-in user
//   (BaseApi/Controllers/CrudController.cs:48-58, SchemeServe.Libs/SchemeServe.Core.Auth/Authorisation/CrudOperationAuthHandler.cs:43-47).
// - The referrals: the route checks that the user may read the record before it reads the referrals
//   (SchemeServe.CasesApi/Controllers/CaseRecordsController.cs:134-141).
export function recordFailure(base: string, kind: ApiFailureKind, status: number | undefined): string {
  if (kind === "http" && status === 403) return `${base} SchemeServe returned status 403: the record may belong to another site.`;
  return failureReason(base, kind, status);
}
