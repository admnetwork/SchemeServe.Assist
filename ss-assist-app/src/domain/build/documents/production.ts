import { CASE_TYPES, TARGET_STATUSES, type TargetStatus } from "../../case/statuses";
import type { DocumentKind } from "./requested";
import { wordsOf } from "./words";

// When SchemeServe makes a document: the status of the case, and the type of the case. A rule of the bundle does it (hand-over-documents.ts).

export const RULE_CASE_TYPES = ["All", ...CASE_TYPES] as const;
export type RuleCaseType = (typeof RULE_CASE_TYPES)[number];
export type DocumentTimes = { statuses: readonly TargetStatus[]; recordType: RuleCaseType };

// The times when the specification gives none. The client checks the answers before cover starts, and the schedule confirms the cover.
export const DEFAULT_STATUSES: Readonly<Record<DocumentKind, readonly TargetStatus[]>> = { statement: ["Quotation", "On Cover"], schedule: ["On Cover"] };

// An adjustment and a renewal come to "On Cover" too, and a rule for each type of case includes them.
const WORDS: readonly [RegExp, TargetStatus][] = [
  [/\bquot(?:e|es|ed|ing|ation|ations)\b/gi, "Quotation"],
  [/\b(?:on[ -]cover|bind|binds|binding|bound|bought|purchased?|inception|mtas?|mid[- ]term|adjust(?:ed|ments?)|renew(?:ed|als?))\b/gi, "On Cover"],
  [/\bcancel(?:led|lations?)?\b/gi, "Cancelled"],
  [/\blaps(?:ed|es?)\b/gi, "Lapsed"],
];
const NAME = /^\W*(?:the |an? )?(?:statement of facts?|sof|policy schedule)\b/i;
const NO_MEANING = new Set(wordsOf("a an the at on in and or when is it each every stage time policy case"));

// isClear is false when code finds no status, or when the text has another word. "Never at quote" is not "at quote".
export function readTimes(text: string): { statuses: TargetStatus[]; isClear: boolean } {
  let rest = text.replace(NAME, " ");
  const found = new Set<TargetStatus>();
  for (const [words, status] of WORDS) {
    rest = rest.replace(words, () => {
      found.add(status);
      return " ";
    });
  }
  const statuses = TARGET_STATUSES.filter((status) => found.has(status));
  return { statuses: sortedStatuses(statuses), isClear: statuses.length > 0 && wordsOf(rest).every((word) => NO_MEANING.has(word)) };
}

// The order of a policy: the quote, the cover, then the end.
export const STATUS_CHOICES: readonly TargetStatus[] = ["Quotation", "Pending", "On Cover", ...TARGET_STATUSES.filter((status) => !["Quotation", "Pending", "On Cover"].includes(status))];
export const sortedStatuses = (statuses: readonly TargetStatus[]): TargetStatus[] => STATUS_CHOICES.filter((status) => statuses.includes(status));

// At these statuses, a referral does not stop the document (Endorsement.ShouldGenerateDocuments, and the path of a cancellation).
export const WITH_REFERRAL: ReadonlySet<TargetStatus> = new Set<TargetStatus>(["Declined", "Cancelled"]);
