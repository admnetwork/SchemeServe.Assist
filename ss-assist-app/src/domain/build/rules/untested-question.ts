import type { UntestedKind } from "./result";

// The question that the "untested" texts of an item make (slice 18). The kinds come from the model (result.ts). Code never reads the words
// of a text to sort it.
//
// - default: only an acceptance of a declared answer. The specification of slice 18 gives a rule as the default (Nic, 2026-12-26), so the
//   item is built, and the person can change it.
// - missing-question: the rule has no condition, because no question gives the fact.
// - exception, partly-tested: the rule has conditions, and they do not test an exception, or another part of the text.
// - underwriter-decision, process: the rule depends only on a decision, or on a step of the policy.
// - other: no kind, a doubt, or kinds that do not go together. The item has a question of its own.
export type UntestedQuestion = "default" | "missing-question" | "exception" | "partly-tested" | "underwriter-decision" | "process" | "other";

type Source = { decides: boolean; untested: string | null; untestedKinds: readonly UntestedKind[] };

// Null when there is no question. A remark makes none, but it cannot give a rule with no condition its fact.
export function untestedQuestion(sources: readonly Source[], { isTrigger, hasRules }: { isTrigger: boolean; hasRules: boolean }): UntestedQuestion | null {
  const open = sources.filter(({ decides, untested }) => decides && untested !== null);
  if (open.length === 0) return null;
  if (open.some(({ untestedKinds }) => untestedKinds.length === 0)) return "other";
  const kinds = new Set(open.flatMap(({ untestedKinds }) => untestedKinds).filter((kind) => kind !== "remark"));
  const only = (...names: UntestedKind[]) => kinds.size > 0 && [...kinds].every((kind) => names.includes(kind));
  if (kinds.has("doubt")) return "other";
  if (kinds.size === 0) return hasRules ? null : "other";
  if (hasRules && isTrigger && only("acceptance")) return "default";
  if (only("acceptance", "underwriter-decision")) return "underwriter-decision";
  if (!hasRules) return kinds.has("missing-fact") ? "missing-question" : only("process") ? "process" : "other";
  if (only("exception")) return "exception";
  return only("exception", "missing-fact", "process") ? "partly-tested" : "other";
}
