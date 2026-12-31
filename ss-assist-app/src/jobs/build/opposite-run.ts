import type { FetchLike } from "../../client/auth";
import { checkOpposites, oppositeInput, specParts, type ComparedRule, type Dropped, type Opposite } from "../../domain/build/rules/opposite";
import { readOppositeReply } from "../../domain/build/rules/opposite-reply";
import type { SpecSection } from "../../domain/build/spec-sections";
import { sendAct } from "../submission/mapping-run";

// The calls that compare the rules with the whole specification (slice 18, opposite.ts), with no React. useOpposites.ts and the evaluation
// (eval/e4/opposites-run.ts) use it, so both make the same calls. Nothing here stores a text.
//
// One call goes at a time: one for each part of the specification, then one more for the rules with no entry in the reply. A failed call
// ends the run, and nothing calls again by itself.

export type OppositeRun = {
  found: Opposite[];
  dropped: Dropped[];
  // The rules that have no entry for a part of the specification, also after the second call.
  missing: ComparedRule[];
  hasFailed: boolean;
};
// onCall tells if the last call failed, for the usage job of the build.
export type OppositeRunOptions = { send: FetchLike; signal: AbortSignal; onCall?: (failed: boolean) => void; onSessionEnded?: () => void };

export async function runOpposites(rules: readonly ComparedRule[], sections: readonly SpecSection[], { send, signal, onCall, onSessionEnded }: OppositeRunOptions): Promise<OppositeRun> {
  const found = new Map<string, Opposite>();
  const dropped: Dropped[] = [];
  const missing = new Set<ComparedRule>();
  const ended = (hasFailed: boolean): OppositeRun => ({ found: [...found.values()], dropped, missing: rules.filter((rule) => missing.has(rule)), hasFailed });
  for (const part of rules.length === 0 ? [] : specParts(sections)) {
    let open = [...rules];
    for (let call = 0; call < 2 && open.length > 0; call += 1) {
      const answer = await sendAct(send, { task: "build-opposites", ...oppositeInput(open, part) }, signal);
      if (signal.aborted) return ended(true);
      const body = answer?.status === 200 ? answer.body : null;
      const reply = readOppositeReply((body as { reply?: unknown } | null | undefined)?.reply);
      onCall?.(reply === null);
      if (answer?.status === 401) onSessionEnded?.();
      if (reply === null) return ended(true);
      const checked = checkOpposites(open, sections, reply);
      for (const one of checked.found) if (!found.has(one.id)) found.set(one.id, one);
      dropped.push(...checked.dropped);
      open = checked.missing;
    }
    for (const rule of open) missing.add(rule);
  }
  return ended(false);
}
