// The consequences block of a status proposal: Assist's reading of what the rules of the case's scheme would give when
// the status change is written. Spec: docs/specs/done/slice-4-case-status.md, user story 8. Plan Task 11.
// It runs the slice 3 rule test (runRuleTest) for two groups: the rules at the target status, and the rules filed
// under On Save Questions (reading ON_SAVE_QUESTIONS_ON_STATUS_CHANGE). It keeps the lines that a status change can
// give: referrals, declines, endorsements, documents, and emails. Each line names its rule and its group. Each value
// comes from the rule record.
import type { ConsequencesCount } from "../checks/case/types";
import { isOnSaveQuestionsStatus, isRuleOnlyStatus } from "../rules/status-groups";
import { ruleListAtStart } from "../rules/rule-list";
import type { Rule } from "../rules/types";
import { actionKind, actionParameters, sendsEvenIfReferred, type ActionKind, type ActionParameter } from "./actions";
import { isReferred, type CaseRead } from "./case";
import { NO_INSURER_REASON, runRuleTest, type RuleTestInputs, type RuleTestResult } from "./run";

export type ConsequenceKind = "referral" | "decline" | "endorsement-add" | "endorsement-remove" | "document" | "email";

// "would run": the rule fired in the test. "may run": the test cannot evaluate the rule.
// "may not send": a document, or an email without "(Even if Referred)", on a record that is or may become referred
// or declined. Reading REFERRED_OR_DECLINED_SENDS.
export type ConsequenceState = "would run" | "may run" | "may not send";

// The group of a line: the rules at the target status, or the rules filed under On Save Questions.
export type ConsequenceGroup = "target" | "on save questions";

export type ConsequenceLine = {
  kind: ConsequenceKind;
  group: ConsequenceGroup;
  // The group mark that the block shows: "at <target>" or "on save questions".
  mark: string;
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

// One rule test of the block: the target status, or one stored form of On Save Questions.
export type ConsequenceRun = { group: ConsequenceGroup; status: string; result: RuleTestResult };

// A question of a run that stopped, with the rule that stopped it.
export type ConsequenceQuestion = { field: string; stoppedAt: number };

export type Consequences = {
  // The target status run first, then one run for each stored form of On Save Questions.
  runs: ConsequenceRun[];
  lines: ConsequenceLine[];
  // The questions of the runs that stopped. A question that two runs ask shows once, with the first rule that asks it.
  questions: ConsequenceQuestion[];
  // The reason that Assist did not run the test, or null. When one run is refused, the block gives no line.
  refused: string | null;
  // The counts for the rule-test-open warning. Null when Assist did not run the test.
  counts: ConsequencesCount | null;
};

export const CONSEQUENCES_TEXT = {
  atTarget: (target: string) => `at ${target}`,
  onSaveQuestions: "on save questions",
  // The refusal of the On Save Questions group. NO_INSURER_REASON says "at this status", which names the target.
  onSaveNoInsurer:
    "A rule under On Save Questions is under a named insurer, so Assist cannot run the test without an insurer. Choose the insurer of the test.",
  onSaveRefused: (reason: string) => `In the On Save Questions group: ${reason}`,
  mayRun: (ruleId: number, reason: string) => `Assist cannot say if rule ${ruleId} fires. ${reason}`,
  referred: "The record is referred.",
  declined: "The target status is Declined, so the record is declined.",
  refers: (ids: readonly number[]) => `${ruleListAtStart(ids)} of this test ${new Set(ids).size === 1 ? "refers" : "refer"} the case.`,
  mayRefer: (ids: readonly number[]) => `${ruleListAtStart(ids)} may refer the case, and Assist did not decide ${new Set(ids).size === 1 ? "it" : "them"}.`,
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

// The lines of one run, in run order. A run that stopped at a question gives no line: the lines after the answer can
// differ.
function linesOf(result: RuleTestResult, group: ConsequenceGroup, mark: string): ConsequenceLine[] {
  const lines: ConsequenceLine[] = [];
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
          lines.push({ kind, group, mark, ruleId: line.ruleId, actionId: line.actionId, actionType: line.actionType, parameters: line.parameters, state: "would run", notEvaluated: false, notes });
        }
      } else if (entry.outcome.kind === "not evaluated") {
        for (const action of entry.rule.actions) {
          const kind = KINDS.get(actionKind(action));
          if (kind === undefined) continue;
          lines.push({
            kind,
            group,
            mark,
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
  return lines;
}

// Run the rule test on the case for each group, and give the lines of the block. It does not change its inputs.
// Nic decided on 2026-11-27 that the block runs the rules at the target status and the rules filed under On Save
// Questions, because the platform runs both when the status change is written. In the On Save Questions group,
// [Record.Status] reads the target status. Each group starts from the case read, and the lines of the two groups are
// not combined. The rules filed under Referral never run in the block (reading REFERRAL_NOT_TESTED).
export function consequencesOf(rules: readonly Rule[], read: CaseRead, inputs: RuleTestInputs): Consequences {
  const caseRules = rules.filter((rule) => rule.caseRecordStatus === null || !isRuleOnlyStatus(rule.caseRecordStatus));
  const onSaveForms = [
    ...new Set(rules.flatMap((rule) => (rule.caseRecordStatus !== null && isOnSaveQuestionsStatus(rule.caseRecordStatus) ? [rule.caseRecordStatus] : []))),
  ].sort();
  const runs: ConsequenceRun[] = [
    { group: "target", status: inputs.status, result: runRuleTest(caseRules, read, inputs) },
    ...onSaveForms.map((status): ConsequenceRun => ({
      group: "on save questions",
      status,
      result: runRuleTest(rules, read, { ...inputs, status, recordStatus: inputs.status }),
    })),
  ];

  const refusedRun = runs.find((run) => run.result.refused !== null);
  const refusal = refusedRun?.result.refused ?? null;
  const refused =
    refusal === null || refusedRun?.group === "target"
      ? refusal
      : refusal === NO_INSURER_REASON
        ? CONSEQUENCES_TEXT.onSaveNoInsurer
        : CONSEQUENCES_TEXT.onSaveRefused(refusal);
  if (refused !== null) return { runs, lines: [], questions: [], refused, counts: null };

  const questions: ConsequenceQuestion[] = [];
  for (const { result } of runs) {
    if (result.stoppedAt === null) continue;
    for (const field of result.questions) {
      if (!questions.some((item) => item.field === field)) questions.push({ field, stoppedAt: result.stoppedAt });
    }
  }
  // While a question is open, the block gives no line: the reasons of one group depend on the lines of the other.
  const lines =
    questions.length > 0
      ? []
      : runs.flatMap((run) =>
          linesOf(run.result, run.group, run.group === "target" ? CONSEQUENCES_TEXT.atTarget(inputs.status) : CONSEQUENCES_TEXT.onSaveQuestions),
        );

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
    unanswered: questions.length,
  };
  return { runs, lines: shown, questions, refused: null, counts };
}
