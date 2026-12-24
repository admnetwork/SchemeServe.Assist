import { runStatusChecks } from "../checks/case/run-status-checks";
import type { ConsequencesCount, StatusCheckInput, StatusCheckResult } from "../checks/case/types";
import { ENVIRONMENTS, type EnvironmentName } from "../environments";
import type { Issue, Proposal, Step } from "../proposal";
import type { CaseRecordRow } from "./record-list";
import { statusAccess } from "./status-access";
import { isTargetStatus } from "./statuses";

// The status proposal. Spec: docs/specs/done/slice-4-case-status.md, "Module structure". Plan Task 8.
// The proposal has one step that sets the status of the latest record of a case.
// before is the record's status. after is the target label. Neither comes from model text.

// The fields of the latest record that the proposal reads. A CaseRecordRow has them.
// laterQuote: see hasLaterQuote in status-access.ts.
export type StatusRecord = Pick<CaseRecordRow, "caseId" | "caseRecordId" | "status" | "referred"> & { laterQuote?: boolean };

// Where the change goes. A SessionIdentity has these fields.
export type StatusSession = Readonly<{ environment: EnvironmentName; accountId: number; readOnly: boolean; accessGroup?: string }>;

const TEXT = {
  unknownTargetTitle: "Assist cannot set this status",
  unknownTargetReason:
    "Core accepts only Quotation, Cancelled, Declined, Draft, Lapsed, More Info, NTU, On Cover, Pending, and User Saved.",
  accessTitle: "You cannot set this status",
  decidesTitle: "SchemeServe makes the last check",
  decidesReason: "SchemeServe decides if you can put this case on cover, for example because of the scheme settings or an unpaid premium.",
  liveTitle: "Live is read-only",
  liveReason: "Assist does not change a status on live.",
} as const;

// Build the proposal for one status change. It never changes the record. A target that is not a target status gives
// no step and a blocking issue. In a read-only session, which is the own login on live, the proposal has no step. The
// seven status warnings show in part 2.
export function buildStatusProposal(record: StatusRecord, target: string, session: StatusSession): Proposal {
  const { caseId, caseRecordId, status, referred } = record;
  const { environment, readOnly, accessGroup } = session;
  const accountId = String(session.accountId);
  const issues: Issue[] = [];
  let steps: Step[] = [];
  let checks: StatusCheckResult[] | undefined;

  if (!isTargetStatus(target)) {
    issues.push({ id: "case-status:unknown-target", title: TEXT.unknownTargetTitle, reason: TEXT.unknownTargetReason, blocking: true });
  } else {
    checks = runStatusChecks({ caseRecordId, status, referred, target, environment });
    const access = statusAccess(accessGroup, { status: status || null, referred, laterQuote: record.laterQuote ?? false }, target);
    if (readOnly) {
      issues.push({ id: "case-status:live", title: TEXT.liveTitle, reason: TEXT.liveReason, blocking: false });
    } else if (!access.ok) {
      issues.push({ id: "case-status:access", title: TEXT.accessTitle, reason: access.reason, blocking: true });
    } else {
      if (access.schemeServeDecides) issues.push({ id: "case-status:scheme-serve-decides", title: TEXT.decidesTitle, reason: TEXT.decidesReason, blocking: false });
      steps = [
        {
          n: 1,
          operation: "case.set-status",
          target: `case ${caseId}, case record ${caseRecordId}`,
          destination: { environment, base: ENVIRONMENTS[environment].base, accountId },
          before: { status },
          after: { status: target },
          checks: [],
          included: true,
        },
      ];
    }
  }

  return {
    // The target is in the id, so the Confirm state of one target never applies to another target.
    id: isTargetStatus(target) ? `case-status:${caseRecordId}:${target}` : `case-status:${caseRecordId}:unknown-target`,
    title: isTargetStatus(target) ? `Set case ${caseId} to ${target}` : `Set the status of case ${caseId}`,
    environment,
    accountId,
    context: { sources: [], notRead: [] },
    action: { method: { kind: "code" }, coverage: [], evidence: [], questions: [], issues, ...(checks ? { checks } : {}) },
    change: { steps },
    result: null,
  };
}

// Plan Task 11: the counts of the consequences block go to the status warnings, so rule-test-open shows when a line may
// run or a question has no answer. Only action.checks changes. The steps, before, and after stay as built. With no
// counts, the proposal comes back unchanged. The caller validates the new proposal before it shows.
export function withConsequenceChecks(proposal: Proposal, input: StatusCheckInput, counts: ConsequencesCount | null): Proposal {
  if (counts === null) return proposal;
  return { ...proposal, action: { ...proposal.action, checks: runStatusChecks({ ...input, consequences: counts }) } };
}
