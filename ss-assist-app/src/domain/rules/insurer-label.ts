import type { RuleInRunOrder } from "./run-order";

// The insurer names that Assist read, by insurer id.
export type InsurerNames = ReadonlyMap<number, string>;

// The insurer selector of a rule. Insurer 0 is any insurer (reading ANY_INSURER).
// A named insurer whose name Assist did not read shows its id.
export function insurerLabel(insurerId: number, names: InsurerNames): string {
  if (insurerId === 0) return "Any insurer";
  return names.get(insurerId) ?? `Insurer ${insurerId}`;
}

// The scope group of a rule in the run order, such as "any insurer, All" (reading SCOPE_GROUPS).
export function scopeGroupText({ rule, group }: Pick<RuleInRunOrder, "rule" | "group">, names: InsurerNames): string {
  const insurer = group <= 2 ? "any insurer" : insurerLabel(rule.insurerId, names);
  const type = group === 1 || group === 3 ? "All" : (rule.caseRecordType ?? "no record type");
  return `${insurer}, ${type}`;
}
