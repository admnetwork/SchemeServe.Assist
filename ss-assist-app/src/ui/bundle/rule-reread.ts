import type { ApiClient } from "../../client/api";
import { getRule } from "../../client/rules";
import { failureReason } from "../text";

// The read by id of the target rules that the rule match names, slice 10 Task 7. Spec: docs/specs/doing/
// slice-10-copy-gaps.md, Part A, "The target", point 3. The list route does not mark a deleted condition or action
// (R9). GET /rules/{id} does (src/client/rules.ts). So before the proposal is ready, Assist reads by id each target rule
// that a pair names, and only those: the rule read is slow on a large scheme. Each read is a GET through the client
// that the caller gives, in practice the paced read queue (retry.ts). Nothing goes to browser storage.

export type RuleReread = { id: number; ok: true; rule: Record<string, unknown> } | { id: number; ok: false; reason: string };

export const RULE_REREAD_TEXT = {
  failed: (id: number) => `Assist could not read rule ${id} of the target scheme by id.`,
  gone: (id: number, schemeId: number) => `Rule ${id} is not on scheme ${schemeId} of the target now. Read the target scheme again.`,
  shape: (id: number) => `Assist could not read rule ${id} of the target scheme by id. The answer is not in the form that Assist expects.`,
} as const;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Read each rule by id, one at a time, in the order given. A rule of another scheme is refused.
export async function readRulesById(reads: ApiClient, schemeId: number, ids: readonly number[], onEach?: (result: RuleReread) => void): Promise<RuleReread[]> {
  const results: RuleReread[] = [];
  for (const id of ids) {
    const read = await getRule(reads, id);
    let result: RuleReread;
    if (read.ok) {
      const data = read.data;
      if (!isObject(data) || data.ruleId !== id) result = { id, ok: false, reason: RULE_REREAD_TEXT.shape(id) };
      else if (data.schemeId !== schemeId) result = { id, ok: false, reason: RULE_REREAD_TEXT.gone(id, schemeId) };
      else result = { id, ok: true, rule: data };
    } else if (read.kind === "http" && read.status === 404) {
      result = { id, ok: false, reason: RULE_REREAD_TEXT.gone(id, schemeId) };
    } else {
      result = { id, ok: false, reason: failureReason(RULE_REREAD_TEXT.failed(id), read.kind, "status" in read ? read.status : undefined) };
    }
    results.push(result);
    onEach?.(result);
  }
  return results;
}
