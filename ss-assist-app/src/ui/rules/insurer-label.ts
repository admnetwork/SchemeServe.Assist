// The insurer names that the rules view read, by insurer id.
export type InsurerNames = ReadonlyMap<number, string>;

// The insurer selector of a rule. Insurer 0 is any insurer (reading ANY_INSURER).
// A named insurer whose name Assist did not read shows its id.
export function insurerLabel(insurerId: number, names: InsurerNames): string {
  if (insurerId === 0) return "Any insurer";
  return names.get(insurerId) ?? `Insurer ${insurerId}`;
}
