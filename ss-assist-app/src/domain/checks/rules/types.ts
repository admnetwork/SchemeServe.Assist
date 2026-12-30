import type { NameIndex } from "../../question-set/names";
import type { DocumentTemplateItem, LibraryEndorsement } from "../../rules/library";
import type { Rule } from "../../rules/types";
import type { Finding } from "../types";

// The rule check contract. A rule check finds a pattern in the rules of a scheme that an underwriter must read.
// Each rule check is a warn check. A warning never blocks anything.
// Each rule check returns the slice 1 CheckOutcome shape, so CheckList shows the results.

// The input of every rule check. Tasks 7 and 8 add the optional sources: the endorsement library, the document
// templates, the insurer ids of the scheme, and the name index of the Published set. A source that Assist did not
// read is then null, and a check that needs it gives "not evaluated" with a reason.
export type RuleCheckInput = {
  // The rules that parseRules read. A rule that did not parse is not here.
  rules: readonly Rule[];
  // The named insurer ids on the scheme record (SchemesApi/Models/Schemes/Scheme.cs:104).
  // Null or absent when Assist did not read them.
  insurerIds?: readonly number[] | null;
  // The names of the insurers that Assist read, by insurer id. An insurer with no name here shows as "insurer <id>".
  insurerNames?: ReadonlyMap<number, string>;
  // The endorsement library of the scheme. Null or absent when Assist did not read all of it.
  library?: readonly LibraryEndorsement[] | null;
  // The document templates of the scheme. Null or absent when Assist did not read all of them.
  templates?: readonly DocumentTemplateItem[] | null;
  // The name index of the Published set. Null or absent when Assist did not read the set.
  nameIndex?: NameIndex | null;
  // The rules that Assist read by id with GET /rules/{id}, with only their live conditions and actions, by rule id.
  // Only the rules that rulesToConfirm in two-document-rules.ts names. A rule that Assist did not read is absent.
  // Null or absent when Assist read none. Reading EXCLUSIVE_EQUAL_TESTS.
  liveRules?: ReadonlyMap<number, Rule> | null;
  // The count of rules of the scheme that parseRules did not read. Their actions are not known, so a check that needs
  // every action of the scheme cannot rule one out. Absent is 0.
  rulesNotRead?: number;
  // True when the scheme belongs to another account than the session, or when Assist does not know its account. Core lists
  // the endorsements and the document templates of the account of the user only (EndorsementsApi/DAL/EndorsementLibsDb.cs,
  // GetList, and DocumentTemplateDb.cs:93), and its count is the count of that list. So a name that is not in the list can
  // be on the scheme, and no check may say that it is missing. Absent is false.
  otherAccount?: boolean;
};

export const HIDDEN_RECORDS =
  "The scheme belongs to another account, or Assist could not read its account. SchemeServe can hide the endorsements and the document templates of another account.";

// One finding of a rule check. target is the id of the rule that the finding is about, as text.
// ruleIds names that rule first, then each other rule that the finding names. The view counts the finding
// as one warning on the first rule, and gives each id a control that opens the rule.
export type RuleFinding = Finding & { ruleIds: number[] };

export type RuleCheckOutcome =
  | { state: "passed"; findings: RuleFinding[] }
  // note says what the check could not decide beside its findings.
  | { state: "failed"; findings: RuleFinding[]; note?: string }
  | { state: "not evaluated"; findings: RuleFinding[]; reason: string };

export type RuleCheck = {
  id: string;
  // The Core file and line, the platform fact, or the named underwriter convention that the check comes from.
  source: string;
  // Plain words for an underwriter.
  title: string;
  run: (input: RuleCheckInput) => RuleCheckOutcome;
};

// One row of the Warnings tab. It is a CheckResult with level "warn".
export type RuleCheckResult = RuleCheckOutcome & {
  id: string;
  level: "warn";
  title: string;
  source: string;
};

export function rulePassed(): RuleCheckOutcome {
  return { state: "passed", findings: [] };
}

export function ruleFailed(findings: RuleFinding[]): RuleCheckOutcome {
  return findings.length === 0 ? rulePassed() : { state: "failed", findings };
}

export function ruleNotEvaluated(reason: string): RuleCheckOutcome {
  return { state: "not evaluated", findings: [], reason };
}

// Reading RULE_CHECKS_READ_ON_RULES: a switched-off rule does not run, so the rule checks read switched-on rules only.
export function rulesThatRun(rules: readonly Rule[]): Rule[] {
  return rules.filter((rule) => rule.enabled);
}

// The value of the first parameter with the name, or null when it is absent or empty.
export function parameterValue(parameters: readonly { name: string | null; value: string | null }[], name: string): string | null {
  const value = parameters.find((parameter) => parameter.name === name)?.value ?? null;
  return value === null || value === "" ? null : value;
}

// "rule 12", "rule 12 and rule 13", "rule 12, rule 13 and rule 14".
export function joinWords(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}
