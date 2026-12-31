// The one list of rule ids in a sentence: "rule 1", "rules 1 and 2", "rules 1, 2, and 3". An id shows one time.
export function ruleList(ids: readonly number[]): string {
  const items = [...new Set(ids)];
  if (items.length < 3) return `${items.length === 1 ? "rule" : "rules"} ${items.join(" and ")}`;
  return `rules ${items.slice(0, -1).join(", ")}, and ${items.at(-1)}`;
}

// The same list at the start of a sentence: "Rules 1 and 2".
export const ruleListAtStart = (ids: readonly number[]): string => `R${ruleList(ids).slice(1)}`;
