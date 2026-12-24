import type { Rule } from "../../rules/types";
import { HIDDEN_RECORDS, parameterValue, ruleFailed, ruleNotEvaluated, rulesThatRun, type RuleCheck, type RuleFinding } from "./types";

// Underwriter convention on bespoke schemes, from the session of 2026-11-23: an automatic endorsement identifier,
// such as 084A, has a manual twin, such as 084M, in the endorsement library.
//
// An automatic identifier is one that an Include Endorsement action of a switched-on rule names, and that ends in
// an upper-case "A" after at least one other character. Its twin is the same text with "M" in place of the "A".
// The comparison is exact and keeps the case.
// Not every scheme uses the convention. So the check runs only when the library holds at least one twin pair:
// an identifier that ends in "A" and the same identifier with "M".
// Action type and parameter names come from query D1 (docs/core-contract-questions.md).

const INCLUDE = "Include Endorsement";
const IDENTIFIER = "EndorsementValue";

const TEXT = {
  notRead: "Assist did not read the whole endorsement library, so it cannot look for manual twins.",
  noPair:
    "The endorsement library holds no pair of an automatic and a manual identifier, such as 084A and 084M. So Assist treats the scheme as one that does not use the convention.",
} as const;

// The identifier without its last letter, when the identifier ends in the letter and has other text before it.
// The endorsement load (src/domain/build/endorsements/load.ts) uses this rule and hasTwinPair too.
export function stem(identifier: string, letter: "A" | "M"): string | null {
  return identifier.length > 1 && identifier.endsWith(letter) ? identifier.slice(0, -1) : null;
}

export function hasTwinPair(identifiers: ReadonlySet<string>): boolean {
  for (const identifier of identifiers) {
    const base = stem(identifier, "A");
    if (base !== null && identifiers.has(`${base}M`)) return true;
  }
  return false;
}

function included(rule: Rule): string[] {
  const values = rule.actions
    .filter((action) => action.actionTypeName === INCLUDE)
    .map((action) => parameterValue(action.parameters, IDENTIFIER))
    .filter((value): value is string => value !== null);
  return [...new Set(values)];
}

export const missingManualTwin: RuleCheck = {
  id: "missing-manual-twin",
  title: "An automatic endorsement with no manual twin",
  source: "Underwriter convention, bespoke schemes. Session of 2026-11-23.",
  run: ({ rules, library, otherAccount }) => {
    if (!library) return ruleNotEvaluated(TEXT.notRead);
    if (otherAccount) return ruleNotEvaluated(`${HIDDEN_RECORDS} So Assist cannot say if a manual twin is missing.`);
    const identifiers = new Set(library.flatMap((item) => (item.identifier === null ? [] : [item.identifier])));
    if (!hasTwinPair(identifiers)) return ruleNotEvaluated(TEXT.noPair);
    const findings: RuleFinding[] = [];
    for (const rule of rulesThatRun(rules)) {
      for (const identifier of included(rule)) {
        const base = stem(identifier, "A");
        if (base === null || identifiers.has(`${base}M`)) continue;
        findings.push({
          target: String(rule.ruleId),
          ruleIds: [rule.ruleId],
          message: `Rule ${rule.ruleId} includes the automatic endorsement ${identifier}. The endorsement library has no manual twin ${base}M.`,
        });
      }
    }
    return ruleFailed(findings);
  },
};
