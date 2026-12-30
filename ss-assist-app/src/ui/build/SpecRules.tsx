import { useMemo } from "react";
import type { LoadedReference } from "../../domain/build/reference-bundle";
import type { PicturePage } from "../../domain/build/rules/review-signs";
import type { SpecResult } from "../../domain/build/spec-result";
import type { ModelProgress } from "../../jobs/usage/model-progress";
import { RulesReview, type RulesCalls } from "./RulesReview";
import type { SpecBuildState } from "./useSpecBuild";

// The review of the rules for a specification build (slice 18 Task 8b): what the review needs from the build. The review goes away with the
// build, for example when the person changes the reference scheme.

type Props = { spec: SpecBuildState; result: SpecResult; pictures?: readonly PicturePage[]; reference: LoadedReference | undefined; off: boolean; calls: RulesCalls; progress?: ModelProgress };

const NO_PICTURES: readonly PicturePage[] = [];
const NOTHING: readonly never[] = [];

export function SpecRules({ spec, result, pictures = NO_PICTURES, reference, off, calls, progress }: Props) {
  const { sections, build, corrections, canGoOn, accept } = spec;
  const suggestions = spec.suggest?.suggestions ?? NOTHING;
  const accepted = spec.suggest?.accepted ?? NOTHING;
  const { added } = result.suggested;
  const suggested = useMemo(() => ({ suggestions, accepted, added, canAccept: !off, accept }), [suggestions, accepted, added, off, accept]);
  // A rule names an insurer by a number.
  const insurers = useMemo(() => (reference?.scheme.insurers ?? []).flatMap(({ sourceId, name }) => (typeof sourceId === "number" && sourceId > 0 ? [{ id: sourceId, name: name || String(sourceId) }] : [])), [reference]);
  // A correction can move a question to a table, so the calls wait for its end.
  const hasBuilt = build?.pages.some((page) => page.sections.some(({ state }) => state === "built")) ?? false;
  return <RulesReview sections={sections} set={result.build.set} pictures={pictures} suggested={suggested} insurers={insurers} isReady={!off && !canGoOn && corrections !== undefined && hasBuilt} calls={calls} progress={progress} />;
}
