import { NOT_SENT_FAILURES, type ApiClient, type ErrorTextResult } from "../../client/api";
import { coreMessage } from "../../client/core-message";
import { getRule, patchRuleTestValues, type RuleTestValuePatchOp } from "../../client/rules";
import { isRulePatchUnsafe } from "../../domain/change/live-rule-patch";
import { ruleTestValueKey, type RecordResult, type StoredWriteStep, type WriteRecord, type WriteStep } from "../../domain/change/write-steps";
import type { EnvironmentName } from "../../domain/environments";
import type { ReadBackRow } from "../../domain/proposal";
import { parseRules } from "../../domain/rules/parse";
import type { Rule } from "../../domain/rules/types";
import { stopWrite } from "./step-records";
import type { StepOutcome } from "../useConfirm";

// The rules step of a scheme edit, slice 15 Task 6. Plan: docs/specs/doing/slice-15-system-id-change-plan.md, Task 6.
// The step runner in useConfirm calls it after Confirm, after the set save.
// For each rule of the step, one at a time:
// 1. Read the rule with GET /rules/{id}.
// 2. Compare each condition of the plan with the record. A test value that has the new value already is skipped. A
//    test value that is not the value of the proposal stops the step, and Assist writes nothing to that rule.
// 3. Send one PATCH /rules/{id} with a test of the value before and a replace of each changed test value. The index of a
//    condition is its place in the conditions of the read. The read can hold a deleted condition, so the index counts it
//    too. Core reads the conditions with no ORDER BY, so the test makes Core refuse the patch, with no write, when
//    another condition is at the index (client/rules.ts, patchRuleTestValues).
//    On live, Assist sends no patch to a rule whose actions have parameters (isRulePatchUnsafe).
// 4. Read the rule again, and compare each value with the plan and with the first read. The compare matches the
//    conditions, the actions, and the parameters by their ids, so a different order is not a difference.
// A failure stops the step. The message says which rules Assist wrote and which it did not write. Nothing here sends a
// PATCH twice.

type RuleRecord = Extract<WriteRecord, { kind: "rule" }>;

export const RULE_STEP_TEXT = {
  done: "Assist changed the test values of the rules. Each rule reads back with the new system ids.",
  stopped: "Assist stopped the rules step at the first rule that failed. It did not write the rules after that rule.",
  written: (ruleId: number) => `Rule ${ruleId}: Assist changed the test values. The rule reads back with the new system ids.`,
  skipped: (ruleId: number) => `Rule ${ruleId}: the rule has the new system ids already, so Assist did not write it.`,
  notWritten: (ruleId: number) => `Rule ${ruleId}: Assist did not write this rule.`,
  readFailed: (ruleId: number) => `Rule ${ruleId}: Assist could not read the rule from SchemeServe, so it did not write the rule.`,
  missing: (ruleId: number) => `Rule ${ruleId}: the rule does not have each condition of the proposal, so Assist did not write the rule.`,
  changed: (ruleId: number) => `Rule ${ruleId}: a test value changed after the proposal, so Assist did not write the rule.`,
  unsafeOnLive: (ruleId: number) =>
    `Rule ${ruleId}: Assist did not write this rule. Its actions have parameters, or Assist cannot tell if they have. ` +
    "On live, an update of such a rule can change an unrelated rule. " +
    `Rule ${ruleId} still has the old system id. You must correct Rule ${ruleId} in SchemeServe.`,
  notSent: (ruleId: number) => `Rule ${ruleId}: Assist did not send the change, because this session cannot write now.`,
  refused: (ruleId: number) => `Rule ${ruleId}: SchemeServe refused the change. Assist did not write this rule.`,
  unknown: (ruleId: number) => `Rule ${ruleId}: Assist did not get a clear answer from SchemeServe. SchemeServe may have changed the rule.`,
  readBackFailed: (ruleId: number) => `Rule ${ruleId}: Assist sent the change, but it could not read the rule back. SchemeServe may have changed the rule.`,
  differs: (ruleId: number) => `Rule ${ruleId}: SchemeServe changed the rule, but the rule does not read back with the new system ids. Each difference is in the table below.`,
} as const;

// What occurred to one rule. "stop" ends the step. Its state is "not run" when Assist sent nothing to the rule, "failed"
// when Core refused the change or the rule does not read back, and "outcome unknown" when Core may have changed it.
type RuleResult =
  | { kind: "written" }
  | { kind: "skipped" }
  | { kind: "stop"; line: string; state: "not run" | "failed" | "outcome unknown"; rows?: ReadBackRow[] };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// The rule as Core sent it, parsed, and its raw conditions. Undefined when the read failed or has another rule.
async function readRule(api: ApiClient, ruleId: number): Promise<{ rule: Rule; raw: unknown[] } | undefined> {
  let read: Awaited<ReturnType<typeof getRule>>;
  try {
    read = await getRule(api, ruleId);
  } catch {
    return undefined;
  }
  if (!read.ok || !isObject(read.data)) return undefined;
  const parsed = parseRules([read.data]);
  const rule = parsed.rules[0];
  if (parsed.problems.length > 0 || rule === undefined || rule.ruleId !== ruleId) return undefined;
  const raw = Array.isArray(read.data.conditions) ? read.data.conditions : [];
  return { rule, raw };
}

// The rule in a fixed order: the conditions, the actions, and their parameters, each sorted by id. Core reads them with
// no ORDER BY (RA/DAL/RulesDb.cs:209-229), so two reads can give another order.
function sorted(rule: Rule): Rule {
  const byId = <T>(id: (item: T) => number) => (a: T, b: T) => id(a) - id(b);
  const parameters = <T extends { parameters: Rule["conditions"][number]["parameters"] }>(item: T): T => ({
    ...item,
    parameters: [...item.parameters].sort(byId((parameter) => parameter.parameterValueId)),
  });
  return {
    ...rule,
    conditions: [...rule.conditions].sort(byId((condition) => condition.conditionId)).map(parameters),
    actions: [...rule.actions].sort(byId((action) => action.actionId)).map(parameters),
  };
}

// The rule with the new test values of the plan.
function withNewValues(rule: Rule, record: RuleRecord): Rule {
  const after = new Map(record.conditions.map((item) => [item.conditionId, item.after]));
  return { ...rule, conditions: rule.conditions.map((condition) => (after.has(condition.conditionId) ? { ...condition, testValue: after.get(condition.conditionId) ?? null } : condition)) };
}

function patchFailure(ruleId: number, result: Exclude<ErrorTextResult<unknown>, { ok: true }>): RuleResult {
  if (NOT_SENT_FAILURES.has(result.kind)) return { kind: "stop", line: RULE_STEP_TEXT.notSent(ruleId), state: "not run" };
  if (result.kind === "http" && result.status !== undefined && result.status >= 400 && result.status < 500) {
    const message = "body" in result ? coreMessage(result.body) : null;
    return { kind: "stop", line: message ? `${RULE_STEP_TEXT.refused(ruleId)} ${message}` : RULE_STEP_TEXT.refused(ruleId), state: "failed" };
  }
  return { kind: "stop", line: RULE_STEP_TEXT.unknown(ruleId), state: "outcome unknown" };
}

async function writeRule(api: ApiClient, environment: EnvironmentName, record: RuleRecord): Promise<RuleResult> {
  const { ruleId } = record;
  const first = await readRule(api, ruleId);
  if (first === undefined) return { kind: "stop", line: RULE_STEP_TEXT.readFailed(ruleId), state: "not run" };
  const ops: RuleTestValuePatchOp[] = [];
  for (const { conditionId, before, after } of record.conditions) {
    const condition = first.rule.conditions.find((item) => item.conditionId === conditionId);
    const index = first.raw.findIndex((item) => isObject(item) && item.conditionId === conditionId);
    if (condition === undefined || index < 0) return { kind: "stop", line: RULE_STEP_TEXT.missing(ruleId), state: "not run" };
    if (condition.testValue === after) continue;
    if (condition.testValue !== before) return { kind: "stop", line: RULE_STEP_TEXT.changed(ruleId), state: "not run" };
    const path = `/conditions/${index}/testValue`;
    ops.push({ op: "test", path, value: before }, { op: "replace", path, value: after });
  }
  if (ops.length === 0) return { kind: "skipped" };
  if (isRulePatchUnsafe(environment, first.rule)) return { kind: "stop", line: RULE_STEP_TEXT.unsafeOnLive(ruleId), state: "not run" };

  let sent: ErrorTextResult<unknown>;
  try {
    sent = await patchRuleTestValues(api, ruleId, ops);
  } catch {
    return { kind: "stop", line: RULE_STEP_TEXT.unknown(ruleId), state: "outcome unknown" };
  }
  if (!sent.ok) return patchFailure(ruleId, sent);

  const back = await readRule(api, ruleId);
  if (back === undefined) return { kind: "stop", line: RULE_STEP_TEXT.readBackFailed(ruleId), state: "outcome unknown" };
  const rows: ReadBackRow[] = [];
  for (const { conditionId, after } of record.conditions) {
    const value = back.rule.conditions.find((item) => item.conditionId === conditionId)?.testValue;
    if (value !== after) rows.push({ field: ruleTestValueKey(ruleId, conditionId), intended: after, readBack: value, matches: false });
  }
  // Each other value of the rule must stay as the first read gave it.
  if (rows.length === 0 && JSON.stringify(sorted(back.rule)) !== JSON.stringify(sorted(withNewValues(first.rule, record)))) {
    rows.push({ field: `Rule ${ruleId} / other values`, intended: "no change", readBack: "changed", matches: false });
  }
  if (rows.length > 0) return { kind: "stop", line: RULE_STEP_TEXT.differs(ruleId), state: "failed", rows };
  return { kind: "written" };
}

// Run the rules step of the plan. The step runner gives "not run" when nothing was written, "failed" when Core refused a
// change or a rule does not read back, and "outcome unknown" when Assist cannot tell if Core changed a rule.
// The step can come from the plan in memory or from the stored plan (slice 15 Task 12). Both hold the same rule records.
// environment is that of the session, or of the stored plan. A stored plan runs only in a session of its environment.
// The outcome gives what the step did to each rule.
export async function ruleStep({ api, environment, step }: { api: ApiClient; environment: EnvironmentName; step: WriteStep | StoredWriteStep }): Promise<StepOutcome> {
  const records = step.records.filter((record): record is RuleRecord => record.kind === "rule");
  const lines: string[] = [];
  const results: RecordResult[] = [];
  let written = 0;
  for (const [index, record] of records.entries()) {
    const result = await writeRule(api, environment, record);
    if (result.kind === "written") {
      written += 1;
      lines.push(RULE_STEP_TEXT.written(record.ruleId));
      results.push({ id: record.ruleId, write: "written" });
      continue;
    }
    if (result.kind === "skipped") {
      lines.push(RULE_STEP_TEXT.skipped(record.ruleId));
      results.push({ id: record.ruleId, write: "new names" });
      continue;
    }
    lines.push(result.line, ...records.slice(index + 1).map((item) => RULE_STEP_TEXT.notWritten(item.ruleId)));
    results.push({ id: record.ruleId, write: stopWrite(result) }, ...records.slice(index + 1).map((item): RecordResult => ({ id: item.ruleId, write: "not written" })));
    const message = [RULE_STEP_TEXT.stopped, ...lines].join("\n");
    if (result.rows) return { state: "failed", message, check: "differs", readBack: result.rows, records: results };
    // A stop before any write is "not run" only when no earlier rule was written.
    return { state: result.state === "not run" && written > 0 ? "failed" : result.state, message, records: results };
  }
  return { state: "done", message: [RULE_STEP_TEXT.done, ...lines].join("\n"), check: "matches", records: results };
}
