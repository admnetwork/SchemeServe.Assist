import { useEffect, useMemo, useState } from "react";
import { withParts, type Added } from "../../domain/build/built-parts";
import type { LoadedReference } from "../../domain/build/reference-bundle";
import { rulesParts } from "../../domain/build/rules/hand-over-rules";
import type { PicturePage } from "../../domain/build/rules/review-signs";
import type { SpecResult } from "../../domain/build/spec-result";
import type { ModelProgress } from "../../jobs/usage/model-progress";
import { downloadFile } from "../../jobs/download";
import type { HandOverActions } from "./HandOverStep";
import { RulesReview, type RulesActivity, type RulesCalls } from "./RulesReview";
import { useRulesReview, type RulesReview as Review } from "./useRulesReview";
import type { SpecBuildState } from "./useSpecBuild";

// The review of the rules for a specification build (slice 18 Tasks 8b and 9): what the review needs from the build, and what the build
// gets from it. The state of the review is here and not in its view, so that the status and the hand over have each change in the same
// render. An old bundle can then never go with a new decision.

type Options = { spec: SpecBuildState; result: SpecResult | undefined; pictures?: readonly PicturePage[]; reference: LoadedReference | undefined; off: boolean; calls: RulesCalls };

const NO_PICTURES: readonly PicturePage[] = [];
const NOTHING: readonly never[] = [];
const NO_REVIEW: Pick<Review, "items" | "open" | "units" | "accepted"> = { items: [], open: [], units: [], accepted: { rules: [], endorsements: [], warnings: [] } };

export type SpecRulesState = ReturnType<typeof useSpecRules>;

export function useSpecRules({ spec, result, pictures = NO_PICTURES, reference, off, calls }: Options) {
  const { build, corrections, canGoOn, accept } = spec;
  // The review goes away with the build, for example when the person changes the reference scheme. The text does not change then, so a new
  // list of the same sections starts the review again.
  const isBuild = result !== undefined;
  const [held, setHeld] = useState(() => ({ of: spec.sections, reference, isBuild, sections: [...spec.sections], withoutRules: false }));
  let own = held;
  if (own.of !== spec.sections || own.reference !== reference || own.isBuild !== isBuild) {
    own = { of: spec.sections, reference, isBuild, sections: [...spec.sections], withoutRules: false };
    setHeld(own);
  }
  const { sections, withoutRules } = own;
  const suggestions = spec.suggest?.suggestions ?? NOTHING;
  const accepted = spec.suggest?.accepted ?? NOTHING;
  const added = result?.suggested.added ?? NOTHING;
  const suggested = useMemo(() => ({ suggestions, accepted, added, canAccept: !off, accept }), [suggestions, accepted, added, off, accept]);
  const set = result?.build.set ?? spec.base;
  const review = useRulesReview({ send: calls.send, onCall: calls.onCall, onSessionEnded: calls.onSessionEnded, sections, set, pictures, suggested });
  // A rule names an insurer by a number.
  const insurers = useMemo(() => (reference?.scheme.insurers ?? []).flatMap(({ sourceId, name }) => (typeof sourceId === "number" && sourceId > 0 ? [{ id: sourceId, name: name || String(sourceId) }] : [])), [reference]);
  // A correction can move a question to a table, so the calls wait for its end.
  const hasBuilt = build?.pages.some((page) => page.sections.some(({ state }) => state === "built")) ?? false;
  const chooseWithoutRules = (chosen: boolean) => setHeld((old) => ({ ...old, withoutRules: chosen }));
  return { review, sections, set, suggested, insurers, isReady: !off && !canGoOn && corrections !== undefined && hasBuilt, withoutRules, chooseWithoutRules };
}

// The build with the parts that go in its bundle. The review reads the set of the result, and never this one.
// This is the place to join the next parts. Each one is a key of withParts (built-parts.ts), beside the rules:
//   documents: from the review of the documents.
//   ratings: ({ set }) => the ratings, which get the set with the questions of the warnings.
export function useHandedOver(result: SpecResult | undefined, { review, withoutRules }: SpecRulesState): (SpecResult["build"] & { added: Added }) | undefined {
  // With no rules, a change of the review changes nothing in the bundle.
  const { items, open, units, accepted } = withoutRules ? NO_REVIEW : review;
  return useMemo(() => (result === undefined ? undefined : withParts(result.build, { ...rulesParts({ items, open, units, accepted }, { withoutRules }) })), [result, items, open, units, accepted, withoutRules]);
}

// The review as work in progress. A download of a bundle with the rules has the decisions, until the review changes. An import has them when
// it is whole, so the activity names its bundle. A bundle with no rules has none of them.
export function useRulesActivity(review: Pick<Review, "accepted">, withoutRules: boolean, actions: HandOverActions, calls: RulesCalls): { actions: HandOverActions; calls: RulesCalls } {
  const { accepted } = review;
  const [activity, setActivity] = useState<RulesActivity>();
  const [downloaded, setDownloaded] = useState<Review["accepted"]>();
  const [sent, setSent] = useState<{ accepted: Review["accepted"]; bundleId: string }>();
  const isDownloaded = downloaded === accepted && activity?.running === false;
  const bundleId = sent?.accepted === accepted ? sent.bundleId : undefined;
  const { onActivity } = calls;
  useEffect(() => onActivity?.(activity === undefined ? undefined : isDownloaded ? { running: false } : { ...activity, bundleId }), [onActivity, activity, isDownloaded, bundleId]);
  useEffect(() => () => onActivity?.(undefined), [onActivity]);
  return {
    calls: useMemo(() => ({ ...calls, onActivity: setActivity }), [calls]),
    actions: {
      ...actions,
      download: (...given) => {
        (actions.download ?? downloadFile)(...given);
        if (!withoutRules) setDownloaded(accepted);
      },
      onImport: (bundle) => {
        if (!withoutRules) setSent({ accepted, bundleId: bundle.manifest.bundleId });
        actions.onImport(bundle);
      },
    },
  };
}

export function SpecRules({ rules: { review, sections, set, suggested, insurers, isReady }, calls, progress }: { rules: SpecRulesState; calls: RulesCalls; progress?: ModelProgress }) {
  return <RulesReview review={review} sections={sections} set={set} suggested={suggested} insurers={insurers} isReady={isReady} calls={calls} progress={progress} />;
}
