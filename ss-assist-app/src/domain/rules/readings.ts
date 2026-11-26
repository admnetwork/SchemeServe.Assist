// Assist's reading of the rules. The platform cannot test rules, so the rules view and the rule test
// use these readings. Each reading has a source, or its basis is "assumption".
// The Debug view lists READINGS. See "Assist's reading of the rules" in docs/specs/doing/slice-3-rules-view.md.

export type Reading = {
  id: string;
  topic: string;
  reading: string;
  // "source" when a Core file, a corpus page, or a saved response supports the reading.
  // "assumption" when no source confirms it.
  basis: "source" | "assumption";
  source: string;
};

// Source: Core's list does not filter deleted conditions, actions, or parameters
// (RA/DAL/RulesDb.cs:209-228, :247-266, :280-288). The list item has no audit field (RA/Models/RuleCondition.cs:71-79).
export const NO_DELETED_MARKER: Reading = {
  id: "no-deleted-marker",
  topic: "Deleted conditions",
  reading:
    "Core's list gives no marker for a deleted condition. Assist cannot leave a deleted condition, action, or parameter out of a rule.",
  basis: "source",
  source:
    "RA/DAL/RulesDb.cs:209-228, :247-266, :280-288 do not filter deleted children. RA/Models/RuleCondition.cs:71-79 has no audit field. The saved GET /rules?Schemes=76344 response from dev, 2026-11-26, has no audit field on any condition, action, or parameter.",
};

export const READINGS: readonly Reading[] = [NO_DELETED_MARKER];
