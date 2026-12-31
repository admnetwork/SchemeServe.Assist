import type { ResultKind, UntestedKind } from "./result";
import type { SumInParts } from "./sum-in-parts";

// The question that the "untested" texts of an item make (slice 18). The kinds come from the model (result.ts). Code does not
// read the words of a text to sort it, apart from a sum.
//
// - default: only an acceptance of a declared answer. The specification of slice 18 gives a rule as the default (Nic, 2026-12-26), so the
//   item is built, and the person can change it.
// - remark-referral: only a remark, and the rule is a referral. It makes no question, because an underwriter sees each case of it.
// - remark: only a remark, on a decline or a trigger. It asks, because no person sees a case that such a rule gets wrong.
// - always: an endorsement for every case. A condition is possibly lost, so the person looks at it one time.
// - missing-question: the rule has no condition, because no question gives the fact.
// - no-action: the text does not say to refer or to decline, or it is possibly no rule. The model then gives a referral with a doubt. The
//   person chooses the action.
// - one-cover: a decline that tests that the client wants a cover. The text can stop the cover or the case, and a rule of SchemeServe can stop
//   only the case (one-cover.ts). The person chooses the action. This question comes before the others, because the action also answers them.
//   With too-wide, the question about the missing fact stays, and the person also chooses the action.
// - exception, partly-tested: the rule has conditions, and they do not test an exception, or another part of the text.
// - too-wide: a fact is missing for each text of the rule, and one of its conditions has only yes or no answers, or tests that each case
//   passes (too-wide.ts). So the rule refers or declines, for example, each case with a cover. No choice for a group can build it.
// - sum: the text has one limit, and the rule tests it on each of two or more answers alone (sum-in-parts.ts).
// - underwriter-decision, process: the rule depends only on a decision, or on a step of the policy.
// - other: no kind, a doubt about a decline or a trigger, or kinds that do not go together. The item has a question of its own.
export type UntestedQuestion = "default" | "always" | "remark-referral" | "remark" | "missing-question" | "no-action" | "one-cover" | "exception" | "partly-tested" | "too-wide" | "sum" | "underwriter-decision" | "process" | "other";

// Another question, such as a missing action, stays, and the view shows the one about the sum beside it. With a clear sum, a missing fact is
// that sum.
export const orSum = (question: UntestedQuestion | null, sum: SumInParts | null): UntestedQuestion | null =>
  sum !== null && (isSettled(question) || (sum.isClear && (question === "partly-tested" || question === "too-wide" || question === "remark"))) ? "sum" : question;

// The person chooses the action of such a text.
export const asksAction = (question: string | null) => question === "no-action" || question === "one-cover";

// These make no question.
export const isSettled = (question: UntestedQuestion | null) => question === null || question === "default" || question === "remark-referral";

// lacksAction: the model gave a referral with a doubt.
type Source = { decides: boolean; isCovered: boolean; isUnnamed?: boolean; lacksAction?: boolean; isOneCover?: boolean; untested: string | null; untestedKinds: readonly UntestedKind[] };

// kind is null for a record of an endorsement, which is there with no conditions. A covered source can only have the kind other-option.
// isWide: a condition of the rule possibly applies to too many cases (too-wide.ts).
// For a trigger that names no endorsement (isUnnamed), a remark says only that, and the review asks about it in another way.
export function untestedQuestion(sources: readonly Source[], { kind, hasRules, isWide = false, isAlways = false }: { kind: ResultKind | null; hasRules: boolean; isWide?: boolean; isAlways?: boolean }): UntestedQuestion | null {
  const open = sources.filter(({ decides, isCovered, isUnnamed, untested, untestedKinds }) => (decides || isCovered) && untested !== null && !(isUnnamed && untestedKinds.length > 0 && untestedKinds.every((one) => one === "remark")));
  const isOneCover = hasRules && sources.some(({ decides }) => decides) && sources.every(({ decides, isOneCover: isCover }) => !decides || isCover === true);
  const isWideRule = isWide && (kind === "refer" || kind === "decline") && sources.filter(({ decides }) => decides).every(({ untestedKinds }) => untestedKinds.includes("missing-fact"));
  if (isOneCover && !isWideRule) return "one-cover";
  if (isAlways && open.every(({ untestedKinds }) => untestedKinds.length > 0 && untestedKinds.every((one) => one === "remark"))) return "always";
  if (open.length === 0) return null;
  if (open.some(({ untestedKinds }) => untestedKinds.length === 0)) return "other";
  const kinds = new Set(open.flatMap(({ untestedKinds }) => untestedKinds).filter((one) => one !== "remark"));
  // Another text of the same rule gives the action, so the doubt is only a remark. The view shows it with the referral.
  if (open.every(({ lacksAction, untestedKinds }) => lacksAction || !untestedKinds.includes("doubt")) && sources.some(({ decides, lacksAction }) => decides && !lacksAction)) kinds.delete("doubt");
  const only = (...names: UntestedKind[]) => kinds.size > 0 && [...kinds].every((one) => names.includes(one));
  // With no condition, the question comes first. The doubt asks after the new call.
  if (kinds.has("doubt")) {
    if (!hasRules && kinds.has("missing-fact") && !kinds.has("process")) return "missing-question";
    return sources.some(({ decides, lacksAction }) => decides && lacksAction) && only("doubt", "missing-fact", "exception", "other-option", "all-rows") ? "no-action" : "other";
  }
  // A remark cannot give a rule with no condition its fact.
  if (kinds.size === 0) return !hasRules ? "other" : kind === null ? null : kind === "refer" ? "remark-referral" : "remark";
  if (hasRules && kind === "endorsement-trigger" && only("acceptance")) return "default";
  if (only("acceptance", "underwriter-decision")) return "underwriter-decision";
  // A question cannot show a step of the policy, so a missing fact beside it changes nothing.
  if (!hasRules) return only("process", "missing-fact") && kinds.has("process") ? "process" : kinds.has("missing-fact") ? "missing-question" : "other";
  if (only("exception")) return "exception";
  if (isWideRule && only("exception", "missing-fact", "process", "other-option", "all-rows")) return "too-wide";
  return only("exception", "missing-fact", "process", "other-option", "all-rows") ? "partly-tested" : "other";
}
