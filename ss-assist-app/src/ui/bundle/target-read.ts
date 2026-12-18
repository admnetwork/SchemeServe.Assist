import type { ApiClient, ApiFailureKind } from "../../client/api";
import { getDocumentTemplates, getEndorsementRecords } from "../../client/library";
import { listSchemeRiskGroups } from "../../client/risk-groups";
import { getRating, listRatingIds } from "../../client/ratings";
import { getRules } from "../../client/rules";
import { getQuestionSet, getScheme } from "../../client/schemes";
import {
  ratingsAccountReason,
  riskGroupsOf,
  schemeRecordOf,
  setNamesOf,
  targetEndorsementsOf,
  targetRatingOf,
  targetRulesOf,
  targetTemplatesOf,
  type TargetRating,
  type TargetRatingsRead,
  type TargetScheme,
} from "../../domain/bundle/target-scheme";
import { failureReason } from "../text";

// The read of an existing target scheme, slice 10 Task 4. Spec: docs/specs/doing/slice-10-copy-gaps.md, Part A,
// "The target". Each read is a GET through the client that the caller gives, in practice the paced read queue
// (retry.ts). The parse of each read is in target-scheme.ts. One part that Assist cannot read fails the whole read, so
// that no check runs on a part of the scheme. The result holds ids, names, and rule and endorsement records of the
// target scheme. It stays in React state and never goes to browser storage.

export type TargetReadResult = { ok: true; target: TargetScheme } | { ok: false; gone: boolean; reason: string };

export const TARGET_READ_TEXT = {
  failed: (id: number, part: string) => `Assist could not read ${part} of scheme ${id} on the target.`,
  shape: "The answer is not in the form that Assist expects.",
} as const;

type Failure = { ok: false; kind: ApiFailureKind | "dropped" | "stopped" | "incomplete"; status?: number };

function failureText(id: number, part: string, result: Failure | undefined): string {
  const base = TARGET_READ_TEXT.failed(id, part);
  if (!result) return `${base} ${TARGET_READ_TEXT.shape}`;
  const kind = result.kind;
  return kind === "dropped" || kind === "stopped" || kind === "incomplete" ? base : failureReason(base, kind, result.status);
}

function failed(id: number, part: string, result: Failure | undefined): TargetReadResult {
  return { ok: false, gone: false, reason: failureText(id, part, result) };
}

// The form names of one question set. Null when Core answers 404: the scheme has no such set
// (QuestionSetsApi/Controllers/QuestionSetsController.cs:39-54). Slice 12 Task 6: `ratingNames` holds the names that a
// rating post accepts in the set (ratingNamesOf). The post checks them against the saved set.
type SetNames = { ok: true; names: string[] | null; ratingNames: string[] | null };

async function namesOf(reads: ApiClient, schemeId: number, version: "published" | "saved"): Promise<SetNames | TargetReadResult> {
  const part = `the ${version} question set`;
  const read = await getQuestionSet(reads, schemeId, version);
  if (!read.ok) {
    if (read.kind === "http" && read.status === 404) return { ok: true, names: null, ratingNames: null };
    return failed(schemeId, part, read);
  }
  const names = setNamesOf(read.data);
  return names ? { ok: true, ...names } : failed(schemeId, part, undefined);
}

// Slice 12 Task 6: the live ratings of the scheme, with the list read and a read of each rating, as the export reads
// them (export-ratings.ts). A 404 rating read means that SchemeServe deleted the rating after the list read, so it is
// left out. Each other failure gives the reason, so that no rating of the plan looks safe to post.
// Core lists only the schemes of the master account of the user (RatingsApi/DAL/RatingsDb.cs:85-135, spec Core fact 3).
// The list of a scheme of another account is empty, and Assist cannot tell it from a scheme with no rating.
async function ratingsOf(reads: ApiClient, schemeId: number): Promise<TargetRatingsRead> {
  const reason = (result: Failure | undefined): TargetRatingsRead => ({ ok: false, reason: failureText(schemeId, "the ratings", result) });
  const list = await listRatingIds(reads, schemeId);
  if (!list.ok) return reason(list);
  const ratings: TargetRating[] = [];
  for (const id of list.data) {
    const read = await getRating(reads, id);
    if (!read.ok) {
      if (read.kind === "http" && read.status === 404) continue;
      return reason(read);
    }
    const rating = targetRatingOf(read.data, id, schemeId);
    if (!rating) return reason(undefined);
    ratings.push(rating);
  }
  return { ok: true, list: ratings };
}

// `accountId` is the MasterAccountId claim of the session (identityClaims in src/client/claims.ts). Undefined fails
// closed: the ratings are then unread (review C1).
export async function readTargetScheme(reads: ApiClient, schemeId: number, accountId: number | undefined): Promise<TargetReadResult> {
  // GET /schemes/{id} (SchemesApi/Controllers/SchemesController.cs:52). A 404 means that the target has no such scheme.
  const scheme = await getScheme(reads, schemeId);
  if (!scheme.ok) {
    const gone = scheme.kind === "http" && scheme.status === 404;
    return { ...(failed(schemeId, "the scheme", scheme) as Extract<TargetReadResult, { ok: false }>), gone };
  }
  const record = schemeRecordOf(scheme.data, schemeId);
  if (!record) return failed(schemeId, "the scheme", undefined);

  const published = await namesOf(reads, schemeId, "published");
  if (!("names" in published)) return published;
  const saved = await namesOf(reads, schemeId, "saved");
  if (!("names" in saved)) return saved;

  const groups = await listSchemeRiskGroups(reads, schemeId);
  if (!groups.ok) return failed(schemeId, "the risk groups", groups);

  // The rules by the list route, in one call. R9: the list does not mark a deleted condition or action, so Task 7 reads
  // by id each target rule that a match names.
  const ruleList = await getRules(reads, schemeId);
  if (!ruleList.ok) return failed(schemeId, "the rules", ruleList);
  const rules = targetRulesOf(ruleList.data);
  if (!rules) return failed(schemeId, "the rules", undefined);

  const endorsementList = await getEndorsementRecords(reads, schemeId);
  if (!endorsementList.ok) return failed(schemeId, "the endorsements", endorsementList);
  const endorsements = targetEndorsementsOf(endorsementList.data.items);
  if (!endorsements) return failed(schemeId, "the endorsements", undefined);

  const templateList = await getDocumentTemplates(reads, schemeId);
  if (!templateList.ok) return failed(schemeId, "the templates", templateList);

  // Review C1: an empty ratings list counts only for a scheme of the account of the session.
  const accountReason = ratingsAccountReason(record, accountId, schemeId);
  const ratings: TargetRatingsRead = accountReason === undefined ? await ratingsOf(reads, schemeId) : { ok: false, reason: accountReason };

  return {
    ok: true,
    target: {
      schemeId,
      name: record.name,
      insurers: record.insurers,
      published: published.names,
      saved: saved.names,
      ratingNames: saved.ratingNames,
      riskGroups: riskGroupsOf(groups.data),
      rules,
      endorsements,
      templates: targetTemplatesOf(templateList.data.items),
      ratings,
    },
  };
}
