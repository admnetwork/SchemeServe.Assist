// liveRule(raw, id): the rule that GET /rules/{id} gives, with only its live conditions and actions.
// Reading EXCLUSIVE_EQUAL_TESTS needs it, because the list of GET /rules does not mark a deleted condition
// (reading NO_DELETED_MARKER, RA/DAL/RulesDb.cs:209-230). The single read gives RuleCondition and RuleAction, which
// carry deletedById and deletedDate (RA/Models/RuleCondition.cs:80-109, RA/Models/RuleAction.cs:57-85). A child with
// deletedById above 0 or a deletedDate is not live. RA is SchemeServe.RulesApi in ../SchemeServe.Core.
import { parseRules } from "./parse";
import type { Rule } from "./types";

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isDeleted(child: unknown): boolean {
  if (!isObject(child)) return false;
  const by = child.deletedById;
  return (typeof by === "number" && by > 0) || (child.deletedDate !== undefined && child.deletedDate !== null && child.deletedDate !== "");
}

function live(list: unknown): unknown {
  return Array.isArray(list) ? list.filter((child) => !isDeleted(child)) : list;
}

// Null when the body does not parse as one rule, or when it is a rule with another id.
export function liveRule(raw: unknown, id: number): Rule | null {
  if (!isObject(raw)) return null;
  const filtered: Json = { ...raw };
  if (Object.hasOwn(raw, "conditions")) filtered.conditions = live(raw.conditions);
  if (Object.hasOwn(raw, "actions")) filtered.actions = live(raw.actions);
  const parsed = parseRules([filtered]);
  const rule = parsed.rules[0];
  if (rule === undefined || parsed.problems.length > 0 || rule.ruleId !== id) return null;
  return rule;
}
