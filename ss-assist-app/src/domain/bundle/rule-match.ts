import { live, ruleShape, sameRule } from "./import-rules";
import { remapRecord, type Resolve } from "./remap";
import type { BundleRecord } from "./types";

// The rule match, the skip, and the priority of each added rule, slice 10 Task 7. Plan: docs/specs/doing/
// slice-10-copy-gaps-plan.md, Task 7. Spec: docs/specs/doing/slice-10-copy-gaps.md, Part A, "Rule match" and
// "Priority".
//
// A rule has no name in Core. Its row holds the scheme, the insurer, Enabled, Priority, CaseRecordType, and
// CaseRecordStatus, with conditions and actions (RulesApi/Models/Rule.cs:21-41). So code matches rules by content.
// After the mapping, each source rule body has target ids. It is compared with each rule of the target scheme:
// - equal: the same content as sameRule gives (import-rules.ts): the insurer, the row fields, and each live condition
//   and action with its type and parameters. Equal rules pair one to one, in priority order. Skip is the default.
// - similar: the same insurer and the same condition and action types in the same order, with other values. It is a
//   candidate pair for Replace, which waits for Core R2 (Task 8). Add is the default.
// - none: no such target rule. Add is the default.
// The list route does not mark a deleted condition or action (R9). So Assist reads by id each target rule that a pair
// names, and the match uses that read. The plan is not ready until each such rule is read.
// This module is pure. It sends no request. The UI holds the person's choices.

type Json = Record<string, unknown>;

export type RuleChoice = "add" | "skip";

// A source rule, with its body after the mapping. The body is undefined when an id of the rule has no target id yet,
// for example a lookup that this import creates. Such a rule cannot equal a target rule. `insurerId` is the target
// insurer, for the rules near its priority. `priority` is the source priority, also when the body is undefined.
export type MatchSource = { key: string; label: string; body: unknown; insurerId?: number; priority?: number };

export type MatchTarget = { id: number; rule: unknown };

export type RulePairing = { match: "equal"; targetId: number } | { match: "similar"; targetId: number; differs: string[] } | { match: "none" };

export type NearRule = { id: number; priority: number };

export type RuleMatchRow = {
  key: string;
  label: string;
  match: RulePairing["match"];
  // The target rule of the pair: equal, or the candidate of a similar rule.
  targetId?: number;
  // For a similar rule: the row fields that differ, and "parameter values" when a condition or action differs.
  differs?: string[];
  choice: RuleChoice;
  sourcePriority: number;
  // The priority of the create body: the person's, else the source priority.
  priority: number;
  priorityValid: boolean;
  // The target rules of the same insurer next to the priority, in priority order.
  near: NearRule[];
};

export type RuleMatchPlan = {
  rows: RuleMatchRow[];
  // The rules that the match leaves out, with the reason. by "match" is the default skip of an equal rule.
  skipped: Map<string, { by: "match" | "you"; reason: string }>;
  // The target rules that a pair names and that Assist has not read by id yet.
  unverified: number[];
  // Every rule of the target scheme that Assist read before the proposal. The rules step does not take such a rule as
  // a lost create of an earlier run: the person saw each match before Confirm.
  targetRuleIds: number[];
};

// Fixed text from code. No text comes from a record or a model.
export const RULE_MATCH_TEXT = {
  equal: (id: number) => `Equal to rule ${id} of the target scheme: the same insurer, row fields, conditions, and actions. Assist skips it. Choose Add to add it again.`,
  youSkip: "You chose Skip for this rule.",
  similar: (id: number, differs: readonly string[]) =>
    `Similar to rule ${id} of the target scheme: the same insurer, and the same condition and action types in the same order. Other values: ${differs.join(", ")}. Replace waits for Core R2, so Assist adds this rule as a new rule.`,
  none: "No rule of the target scheme has the same insurer and the same condition and action types.",
  reread: (count: number) =>
    `Assist reads ${count === 1 ? "1 rule" : `${count} rules`} of the target scheme by id before the proposal is ready. The list of the rules does not mark a deleted condition or action (R9).`,
  badPriority: (labels: readonly string[]) => `The priority of ${labels.join(", ")} is not a whole number from -2147483648 to 2147483647. Core keeps the priority as an int.`,
  priorityNote: (label: string, priority: number, source: number) => `${label}: priority ${priority}. The source priority is ${source}.`,
} as const;

// Core's Priority is a C# int with no range check (RulesApi/Models/Rule.cs:26).
export function isPriority(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= -2147483648 && value <= 2147483647;
}

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function priorityOf(rule: unknown): number {
  const value = isObject(rule) ? rule.priority : undefined;
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function insurerOf(rule: unknown): unknown {
  return isObject(rule) ? (rule.insurerId ?? 0) : undefined;
}

// The insurer and the condition and action types of the live children, in the order of the record.
function structureOf(rule: unknown): string {
  const value = isObject(rule) ? rule : {};
  return JSON.stringify([value.insurerId ?? 0, live(value.conditions).map((item) => item.conditionTypeId), live(value.actions).map((item) => item.actionTypeId)]);
}

const ROW_FIELDS = [
  ["enabled", "Enabled"],
  ["priority", "Priority"],
  ["caseRecordType", "CaseRecordType"],
  ["caseRecordStatus", "CaseRecordStatus"],
] as const;

// What differs between two rules of the same structure.
function differences(a: unknown, b: unknown): string[] {
  const left = ruleShape(a);
  const right = ruleShape(b);
  const list: string[] = ROW_FIELDS.filter(([field]) => JSON.stringify(left[field]) !== JSON.stringify(right[field])).map(([, name]) => name);
  if (JSON.stringify([left.conditions, left.actions]) !== JSON.stringify([right.conditions, right.actions])) list.push("parameter values");
  return list;
}

// Pair each source rule with at most one target rule, and each target rule with at most one source rule. The sources go
// in priority order, then in bundle order. Equal pairs come first, each with the first free equal target in priority
// order, then by id. A similar source then takes the free target of the same structure with the nearest priority,
// then the lowest id.
export function pairRules(sources: readonly MatchSource[], targets: readonly MatchTarget[]): Map<string, RulePairing> {
  const order = sources.map((source, at) => ({ source, at })).sort((a, b) => priorityOf(a.source.body) - priorityOf(b.source.body) || a.at - b.at);
  const free = [...targets].sort((a, b) => priorityOf(a.rule) - priorityOf(b.rule) || a.id - b.id);
  const used = new Set<number>();
  const result = new Map<string, RulePairing>();
  for (const { source } of order) {
    if (source.body === undefined) continue;
    const found = free.find((target) => !used.has(target.id) && sameRule(source.body, target.rule));
    if (!found) continue;
    used.add(found.id);
    result.set(source.key, { match: "equal", targetId: found.id });
  }
  for (const { source } of order) {
    if (result.has(source.key)) continue;
    if (source.body === undefined) {
      result.set(source.key, { match: "none" });
      continue;
    }
    const shape = structureOf(source.body);
    const priority = priorityOf(source.body);
    const candidates = free
      .filter((target) => !used.has(target.id) && structureOf(target.rule) === shape)
      .sort((a, b) => Math.abs(priorityOf(a.rule) - priority) - Math.abs(priorityOf(b.rule) - priority) || a.id - b.id);
    const found = candidates[0];
    if (!found) {
      result.set(source.key, { match: "none" });
      continue;
    }
    used.add(found.id);
    result.set(source.key, { match: "similar", targetId: found.id, differs: differences(source.body, found.rule) });
  }
  return result;
}

// The target rules of the insurer next to the priority: up to `count` at or below it and up to `count` above it.
export function nearRules(targets: readonly MatchTarget[], insurerId: number, priority: number, count = 2): NearRule[] {
  const same = targets
    .filter((target) => insurerOf(target.rule) === insurerId)
    .map((target) => ({ id: target.id, priority: priorityOf(target.rule) }))
    .sort((a, b) => a.priority - b.priority || a.id - b.id);
  const below = same.filter((item) => item.priority <= priority).slice(-count);
  const above = same.filter((item) => item.priority > priority).slice(0, count);
  return [...below, ...above];
}

export type RuleMatchInput = {
  // The kept rules of the bundle that the import map does not hold, in bundle order.
  sources: readonly MatchSource[];
  // The rules of the target scheme, from the list route.
  targets: readonly MatchTarget[];
  // The target rules that Assist read by id in this session (R9).
  reads: ReadonlyMap<number, unknown>;
  // The target rule ids that the import map holds. An earlier run of the bundle created them, so they match nothing.
  mapped: ReadonlySet<number>;
  choices?: Readonly<Record<string, RuleChoice>>;
  priorities?: Readonly<Record<string, number>>;
};

export function ruleMatchPlan({ sources, targets, reads, mapped, choices = {}, priorities = {} }: RuleMatchInput): RuleMatchPlan {
  const known = targets.filter(({ id }) => !mapped.has(id)).map(({ id, rule }) => ({ id, rule: reads.has(id) ? reads.get(id) : rule }));
  const pairs = pairRules(sources, known);
  const rows: RuleMatchRow[] = [];
  const skipped = new Map<string, { by: "match" | "you"; reason: string }>();
  const unverified = new Set<number>();
  for (const source of sources) {
    const pair = pairs.get(source.key) ?? { match: "none" as const };
    const fallback: RuleChoice = pair.match === "equal" ? "skip" : "add";
    const choice = choices[source.key] ?? fallback;
    const sourcePriority = source.priority ?? priorityOf(source.body);
    const set = priorities[source.key];
    const priority = set ?? sourcePriority;
    const insurerId = source.insurerId ?? (typeof insurerOf(source.body) === "number" ? (insurerOf(source.body) as number) : undefined);
    if (pair.match !== "none" && !reads.has(pair.targetId)) unverified.add(pair.targetId);
    if (choice === "skip") skipped.set(source.key, pair.match === "equal" && choice === fallback ? { by: "match", reason: RULE_MATCH_TEXT.equal(pair.targetId) } : { by: "you", reason: RULE_MATCH_TEXT.youSkip });
    rows.push({
      key: source.key,
      label: source.label,
      match: pair.match,
      ...(pair.match !== "none" ? { targetId: pair.targetId } : {}),
      ...(pair.match === "similar" ? { differs: pair.differs } : {}),
      choice,
      sourcePriority,
      priority,
      priorityValid: isPriority(priority),
      near: insurerId !== undefined && isPriority(priority) ? nearRules(known, insurerId, priority) : [],
    });
  }
  return { rows, skipped, unverified: [...unverified].sort((a, b) => a - b), targetRuleIds: targets.map(({ id }) => id) };
}

// The rule match of the plan of an import into an existing scheme. Each kept rule of the bundle that the import map does
// not hold is remapped as the rules step remaps it (remap.ts), with the target ids that the plan knows: the import map,
// then a matched mapping of the review. The scheme is the target scheme. A rule with an id that has no target id yet
// gets no pair. Task 5 rewrites a mapped question name in the same body when it lands.
export function planRuleMatch({
  records,
  keyOf,
  labelOf,
  inMap,
  leftOut,
  resolve,
  schemeId,
  targets,
  reads,
  mapped,
  choices,
  priorities,
}: {
  records: readonly BundleRecord[];
  keyOf: (record: BundleRecord) => string;
  labelOf: (record: BundleRecord) => string;
  // True when the import map holds the rule: the rules step reads it back and creates nothing.
  inMap: (record: BundleRecord) => boolean;
  // True when the person left out the unit.
  leftOut: (key: string) => boolean;
  resolve: Resolve;
  schemeId: number;
  targets: readonly MatchTarget[];
  reads: ReadonlyMap<number, unknown>;
  mapped: ReadonlySet<number>;
  choices?: Readonly<Record<string, RuleChoice>>;
  priorities?: Readonly<Record<string, number>>;
}): RuleMatchPlan {
  const sources: MatchSource[] = [];
  for (const record of records) {
    if (record.unit.kind !== "rule" || inMap(record) || leftOut(keyOf(record))) continue;
    const remapped = remapRecord(record, resolve);
    const insurer = isObject(record.body) ? record.body.insurerId : undefined;
    const insurerId = typeof insurer === "number" ? resolve("insurer", insurer) : undefined;
    sources.push({
      key: keyOf(record),
      label: labelOf(record),
      body: remapped.ok && isObject(remapped.body) ? { ...remapped.body, schemeId } : undefined,
      ...(insurerId !== undefined ? { insurerId } : {}),
      priority: priorityOf(record.body),
    });
  }
  return ruleMatchPlan({ sources, targets, reads, mapped, ...(choices ? { choices } : {}), ...(priorities ? { priorities } : {}) });
}
