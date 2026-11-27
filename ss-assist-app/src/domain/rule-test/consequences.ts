// The consequences block of a status proposal: Assist's reading of what the rules of the case's scheme would give at
// the target status. Spec: docs/specs/doing/slice-4-case-status.md, user story 8. Plan Task 11.
// It runs the slice 3 rule test (runRuleTest) and keeps the lines that a status change can give: referrals, declines,
// endorsements, documents, and emails. Each line names its rule. Each value comes from the rule record.
import type { ConsequencesCount } from "../checks/case/types";
import { isRuleOnlyStatus } from "../rules/status-groups";
import type { Rule } from "../rules/types";
import { actionKind, actionParameters, type ActionKind, type ActionParameter } from "./actions";
import { isReferred, type CaseRead } from "./case";
import { runRuleTest, type RuleTestInputs, type RuleTestResult } from "./run";

export type ConsequenceKind = "referral" | "decline" | "endorsement-add" | "endorsement-remove" | "document" | "email";

// "would run": the rule fired in the test. "may run": the test cannot evaluate the rule.
// "not sent": a document or email while the record is referred.
export type ConsequenceState = "would run" | "may run" | "not sent";

export type ConsequenceLine = {
  kind: ConsequenceKind;
  ruleId: number;
  actionId: number;
  actionType: string;
  parameters: ActionParameter[];
  state: ConsequenceState;
  // Why the line may run or is not sent. Undefined for a line that would run.
  reason?: string;
  // The notes of the rule test on the line, such as an email that may not send.
  notes: string[];
};

export type Consequences = {
  result: RuleTestResult;
  lines: ConsequenceLine[];
  // The counts for the rule-test-open warning. Null when Assist did not run the test.
  counts: ConsequencesCount | null;
};

export const CONSEQUENCES_TEXT = {
  // Core: SetStatus calls SetStatusNoDocumentsIfReferredOrDeclined (QA/BLL/CaseRecordCreationService.cs:2481-2485).
  notSentReferred: "The case is referred. SchemeServe sends no document or email while the record is referred.",
  mayRun: (ruleId: number, reason: string) => `Assist cannot say if rule ${ruleId} fires. ${reason}`,
} as const;

const KINDS: ReadonlyMap<ActionKind, ConsequenceKind> = new Map([
  ["refer", "referral"],
  ["decline", "decline"],
  ["endorsement-add", "endorsement-add"],
  ["endorsement-remove", "endorsement-remove"],
  ["document", "document"],
  ["email", "email"],
]);

const SENDS: ReadonlySet<ConsequenceKind> = new Set(["document", "email"]);

// Run the rule test on the case at the target status, and give the lines of the block. It does not change its inputs.
// A rule at Referral or On Save Questions never runs here: they are not case statuses (reading
// RULE_ONLY_STATUS_NOT_TESTED).
export function consequencesOf(rules: readonly Rule[], read: CaseRead, inputs: RuleTestInputs): Consequences {
  const caseRules = rules.filter((rule) => rule.caseRecordStatus === null || !isRuleOnlyStatus(rule.caseRecordStatus));
  const result = runRuleTest(caseRules, read, inputs);
  if (result.refused !== null) return { result, lines: [], counts: null };

  const lines: ConsequenceLine[] = [];
  // A run that stopped at a question gives no line: the lines after the answer can differ.
  if (result.stoppedAt === null) {
    for (const entry of result.trace) {
      if (entry.outcome.kind === "fired") {
        for (const line of result.combined.filter((item) => item.ruleId === entry.rule.ruleId)) {
          const kind = KINDS.get(line.kind);
          if (kind === undefined) continue;
          const notes = [line.sendReason, line.note, line.replacedBy === undefined ? undefined : `Replaced by rule ${line.replacedBy}.`].filter(
            (note): note is string => note !== undefined,
          );
          lines.push({ kind, ruleId: line.ruleId, actionId: line.actionId, actionType: line.actionType, parameters: line.parameters, state: "would run", notes });
        }
      } else if (entry.outcome.kind === "not evaluated") {
        for (const action of entry.rule.actions) {
          const kind = KINDS.get(actionKind(action));
          if (kind === undefined) continue;
          lines.push({
            kind,
            ruleId: entry.rule.ruleId,
            actionId: action.actionId,
            actionType: action.actionTypeName ?? "(no type name)",
            parameters: actionParameters(action),
            state: "may run",
            reason: CONSEQUENCES_TEXT.mayRun(entry.rule.ruleId, entry.outcome.reason),
            notes: [],
          });
        }
      }
    }
  }

  const referred = isReferred(read.record);
  const shown = lines.map((line): ConsequenceLine =>
    referred && SENDS.has(line.kind) ? { ...line, state: "not sent", reason: CONSEQUENCES_TEXT.notSentReferred, notes: [] } : line,
  );
  const counts: ConsequencesCount = {
    mayRun: shown.filter((line) => line.state === "may run").length,
    unanswered: result.questions.length,
  };
  return { result, lines: shown, counts };
}
