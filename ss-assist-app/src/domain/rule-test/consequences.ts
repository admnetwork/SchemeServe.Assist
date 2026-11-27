// The consequences block of a status proposal: Assist's reading of what the rules of the case's scheme would give at
// the target status. Spec: docs/specs/doing/slice-4-case-status.md, user story 8. Plan Task 11.
// It runs the slice 3 rule test (runRuleTest) and keeps the lines that a status change can give: referrals, declines,
// endorsements, documents, and emails. Each line names its rule. Each value comes from the rule record.
import type { ConsequencesCount } from "../checks/case/types";
import { isRuleOnlyStatus } from "../rules/status-groups";
import type { Rule } from "../rules/types";
import { actionKind, actionParameters, sendsEvenIfReferred, type ActionKind, type ActionParameter } from "./actions";
import { isReferred, type CaseRead } from "./case";
import { runRuleTest, type RuleTestInputs, type RuleTestResult } from "./run";

export type ConsequenceKind = "referral" | "decline" | "endorsement-add" | "endorsement-remove" | "document" | "email";

// "would run": the rule fired in the test. "may run": the test cannot evaluate the rule.
// "may not send": a document, or an email without "(Even if Referred)", on a record that is or may become referred
// or declined. Reading REFERRED_OR_DECLINED_SENDS.
export type ConsequenceState = "would run" | "may run" | "may not send";

export type ConsequenceLine = {
  kind: ConsequenceKind;
  ruleId: number;
  actionId: number;
  actionType: string;
  parameters: ActionParameter[];
  state: ConsequenceState;
  // True for a line of a rule that the test cannot evaluate. The rule-test-open warning counts these lines.
  notEvaluated: boolean;
  // Why the line may run or may not send. Undefined for a line that would run.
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

function ruleList(ids: readonly number[]): string {
  return `Rule ${[...new Set(ids)].join(", rule ")}`;
}

export const CONSEQUENCES_TEXT = {
  mayRun: (ruleId: number, reason: string) => `Assist cannot say if rule ${ruleId} fires. ${reason}`,
  referred: "The record is referred.",
  declined: "The target status is Declined, so the record is declined.",
  refers: (ids: readonly number[]) => `${ruleList(ids)} of this test refers the case.`,
  mayRefer: (ids: readonly number[]) => `${ruleList(ids)} may refer the case, and Assist did not decide it.`,
  // Reading REFERRED_OR_DECLINED_SENDS. Assist's reading, not a platform fact.
  mayNotSend: (reasons: readonly string[]) =>
    `${reasons.join(" ")} The action has no "(Even if Referred)", so it may not send on a referred or declined record.`,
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
// The block runs at the target case status, so the rules filed under Referral or On Save Questions do not run in it.
// Whether the block should also run the On Save Questions rules is open for Nic.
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
          // The email note of REFERRED_EMAIL is left out: the block gives its own reason below.
          const notes = [line.note, line.replacedBy === undefined ? undefined : `Replaced by rule ${line.replacedBy}.`].filter(
            (note): note is string => note !== undefined,
          );
          lines.push({ kind, ruleId: line.ruleId, actionId: line.actionId, actionType: line.actionType, parameters: line.parameters, state: "would run", notEvaluated: false, notes });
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
            notEvaluated: true,
            reason: CONSEQUENCES_TEXT.mayRun(entry.rule.ruleId, entry.outcome.reason),
            notes: [],
          });
        }
      }
    }
  }

  // Reading REFERRED_OR_DECLINED_SENDS: why a document, or an email without "(Even if Referred)", may not send.
  const reasons: string[] = [];
  if (isReferred(read.record)) reasons.push(CONSEQUENCES_TEXT.referred);
  if (inputs.status === "Declined") reasons.push(CONSEQUENCES_TEXT.declined);
  const refers = lines.filter((line) => line.kind === "referral" && !line.notEvaluated).map((line) => line.ruleId);
  const mayRefer = lines.filter((line) => line.kind === "referral" && line.notEvaluated).map((line) => line.ruleId);
  if (refers.length > 0) reasons.push(CONSEQUENCES_TEXT.refers(refers));
  if (mayRefer.length > 0) reasons.push(CONSEQUENCES_TEXT.mayRefer(mayRefer));
  const holds = (line: ConsequenceLine) => SENDS.has(line.kind) && !(line.kind === "email" && sendsEvenIfReferred({ actionTypeName: line.actionType }));
  const shown = lines.map((line): ConsequenceLine => {
    if (reasons.length === 0 || !holds(line)) return line;
    const reason = CONSEQUENCES_TEXT.mayNotSend(reasons);
    return { ...line, state: "may not send", reason: line.reason === undefined ? reason : `${line.reason} ${reason}` };
  });
  const counts: ConsequencesCount = {
    mayRun: shown.filter((line) => line.notEvaluated).length,
    unanswered: result.questions.length,
  };
  return { result, lines: shown, counts };
}
