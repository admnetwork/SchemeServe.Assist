import { integer, object, readItems, text } from "./read";
import type { CaseProblem } from "./read";

// One live referral of GET /cases/caserecords/{id}/referrals (CA/Models/Referral.cs:7-26).
// The reason can hold case data, such as a postcode. It stays in memory and never goes to the Worker.
export type LiveReferral = {
  referralId: number;
  caseRecordId: number;
  reason: string | null;
  referralAuthLevel: number;
};

// live holds the referrals that are not deleted. deleted counts the others.
export type ParsedReferrals = { live: LiveReferral[]; deleted: number; problems: CaseProblem[] };

type ReferralJson = LiveReferral & { deletedById: number; deletedDate: string | null };

const referral = object<ReferralJson>({
  referralId: integer,
  caseRecordId: integer,
  reason: text,
  referralAuthLevel: integer,
  deletedById: integer,
  deletedDate: text,
});

// Checks the bare list of GET /cases/caserecords/{id}/referrals (CA/Controllers/CaseRecordsController.cs:134-143).
// It never throws. Core also returns deleted referrals (CA/DAL/CaseRecordsDb.cs:487-519).
// A live referral has deletedById 0 and no deletedDate, as for the referred flag (CA/DAL/CaseRecordsDb.cs:70).
export function parseReferrals(json: unknown): ParsedReferrals {
  if (!Array.isArray(json)) {
    return { live: [], deleted: 0, problems: [{ index: null, id: null, issues: [{ path: "$", message: "expected a list" }] }] };
  }
  const { items, problems } = readItems(json, "$", referral, "referralId");
  const live: LiveReferral[] = [];
  let deleted = 0;
  for (const { deletedById, deletedDate, ...item } of items) {
    if (deletedById === 0 && deletedDate === null) live.push(item);
    else deleted += 1;
  }
  return { live, deleted, problems };
}

// The words when the record is referred and no live referral is readable.
export const REFERRED_NO_READABLE_REASON =
  "Referred. The reasons are above your referral authority level, so Assist cannot read them.";

// What the context can say about the referral reasons of a record.
// - reasons: the live referrals that the signed-in user can read.
// - referred-no-readable-reason: the record is referred, and no live referral is readable.
// - not-read: no live referral, and the list had a problem. Assist cannot say why.
// - not-referred: the record is not referred, and the list has no live referral.
export type ReferralReasons =
  | { kind: "reasons"; referrals: LiveReferral[] }
  | { kind: "referred-no-readable-reason" }
  | { kind: "not-read" }
  | { kind: "not-referred" };

// referred is the record's flag. It is true for a referral at any authority level, but Core returns only the
// referrals at or below the user's level (CA/DAL/CaseRecordsDb.cs:70, :487-519). So a referred record can
// return no live referral. The words then never say "no referrals".
export function referralReasons(parsed: ParsedReferrals, referred: boolean): ReferralReasons {
  if (parsed.live.length > 0) return { kind: "reasons", referrals: parsed.live };
  if (parsed.problems.length > 0) return { kind: "not-read" };
  return referred ? { kind: "referred-no-readable-reason" } : { kind: "not-referred" };
}
