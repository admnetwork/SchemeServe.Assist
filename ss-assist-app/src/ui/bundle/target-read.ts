import type { ApiClient, ApiFailureKind } from "../../client/api";
import { getDocumentTemplates, getEndorsementRecords } from "../../client/library";
import { listSchemeRiskGroups } from "../../client/risk-groups";
import { getRules } from "../../client/rules";
import { getQuestionSet, getScheme } from "../../client/schemes";
import { questionNamesOf, riskGroupsOf, schemeRecordOf, targetEndorsementsOf, targetRulesOf, targetTemplatesOf, type TargetScheme } from "../../domain/bundle/target-scheme";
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

function failed(id: number, part: string, result: Failure | undefined): TargetReadResult {
  const base = TARGET_READ_TEXT.failed(id, part);
  if (!result) return { ok: false, gone: false, reason: `${base} ${TARGET_READ_TEXT.shape}` };
  const kind = result.kind;
  const reason = kind === "dropped" || kind === "stopped" || kind === "incomplete" ? base : failureReason(base, kind, result.status);
  return { ok: false, gone: false, reason };
}

// The form names of one question set. Null when Core answers 404: the scheme has no such set
// (QuestionSetsApi/Controllers/QuestionSetsController.cs:39-54).
async function namesOf(reads: ApiClient, schemeId: number, version: "published" | "saved"): Promise<{ ok: true; names: string[] | null } | TargetReadResult> {
  const part = `the ${version} question set`;
  const read = await getQuestionSet(reads, schemeId, version);
  if (!read.ok) {
    if (read.kind === "http" && read.status === 404) return { ok: true, names: null };
    return failed(schemeId, part, read);
  }
  const names = questionNamesOf(read.data);
  return names ? { ok: true, names } : failed(schemeId, part, undefined);
}

export async function readTargetScheme(reads: ApiClient, schemeId: number): Promise<TargetReadResult> {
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

  return {
    ok: true,
    target: {
      schemeId,
      name: record.name,
      insurers: record.insurers,
      published: published.names,
      saved: saved.names,
      riskGroups: riskGroupsOf(groups.data),
      rules,
      endorsements,
      templates: targetTemplatesOf(templateList.data.items),
    },
  };
}
