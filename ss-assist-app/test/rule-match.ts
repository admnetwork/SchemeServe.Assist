import type { OppositeInput, OppositeReply } from "../src/domain/build/rules/opposite-reply";
import type { GivenResult, RulesReply } from "../src/domain/build/rules/match-reply";
import { specSections } from "../src/domain/build/spec-sections";
import { ruleResult, test } from "./rule-result";

// A synthetic specification for the match call (slice 18 Task 6), for the set of rule-result.ts. "Unacceptable risks" is a heading that
// code does not place.

export const KENNEL_SPEC = [
  "# Kennel Scheme",
  "",
  "## 1. Purpose",
  "",
  "This scheme insures kennels.",
  "",
  "## 2. Unacceptable risks",
  "",
  "Decline each of these:",
  "",
  "- A kennel in the East",
  "- An owner with no licence",
  "",
  "## 3. Limits",
  "",
  "| Ref | Limit | Note |",
  "| --- | --- | --- |",
  "| K1 | Number of dogs | Refer over 20. Decline over 50 |",
  "| K2 | Roof | Refer a thatch roof |",
  "",
].join("\n");

export const kennelSections = () => specSections(KENNEL_SPEC);

export function given(quote: string, fields: Partial<GivenResult> = {}): GivenResult {
  const { unitId: _unitId, ...result } = ruleResult([[test("Region", "is", "East")]]);
  return { quote, ...result, ...fields };
}

export const EAST = given("A kennel in the East", { kind: "decline", reason: "The kennel is in the East", authorityLevel: null });
export const LICENCE = given("An owner with no licence", { kind: "decline", anyOf: [[test("LicenceYN", "is", "No")]], reason: "The owner has no licence", authorityLevel: null });
export const OVER_20 = given("Refer over 20", { anyOf: [[test("Dogs", "more-than", "20")]], reason: "More than 20 dogs", authorityLevel: null });
export const OVER_50 = given("Decline over 50", { kind: "decline", anyOf: [[test("Dogs", "more-than", "50")]], reason: "More than 50 dogs", authorityLevel: null });
export const THATCH = given("Refer a thatch roof", { anyOf: [[test("Kennels_Roof", "is", "Thatch")]], reason: "Thatch roof", authorityLevel: null });

// The good results of each unit, by the start of its text.
const GOOD: [string, GivenResult[]][] = [
  ["- A kennel", [EAST]],
  ["- An owner", [LICENCE]],
  ["| K1", [OVER_20, OVER_50]],
  ["| K2", [THATCH]],
];

// The reply of the check against the whole specification (rules/opposite.ts): no text disagrees with a rule.
export const noOpposites = (body: object): OppositeReply => ({ rules: (body as OppositeInput).rules.map(({ id }) => ({ id, against: [] })) });
export const isOppositesCall = (body: object) => (body as { task?: unknown }).task === "build-opposites";

// A good reply for the units of a call. change replaces the results of a unit by the start of its text, and null leaves the unit out.
export function replyFor(units: readonly { id: string; text: string }[], change: Record<string, GivenResult[] | null> = {}): RulesReply {
  return {
    units: units.flatMap(({ id, text }) => {
      const other = Object.entries(change).find(([start]) => text.startsWith(start));
      const results = other === undefined ? (GOOD.find(([start]) => text.startsWith(start))?.[1] ?? []) : other[1];
      return results === null ? [] : [{ unitId: id, results }];
    }),
  };
}
