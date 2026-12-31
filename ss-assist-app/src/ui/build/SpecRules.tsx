import { useEffect, useMemo, useState } from "react";
import { withParts, type Added } from "../../domain/build/built-parts";
import type { LoadedReference } from "../../domain/build/reference-bundle";
import { documentsPart } from "../../domain/build/documents/hand-over-documents";
import { rulesParts, type ReviewForHandOver } from "../../domain/build/rules/hand-over-rules";
import type { PicturePage } from "../../domain/build/rules/review-signs";
import type { SpecResult } from "../../domain/build/spec-result";
import type { QuestionSet } from "../../domain/question-set/types";
import type { ModelProgress } from "../../jobs/usage/model-progress";
import { downloadFile } from "../../jobs/download";
import type { HandOverActions } from "./HandOverStep";
import { RulesReview, type RulesActivity, type RulesCalls } from "./RulesReview";
import { useDocumentsReview, type DocumentsState } from "./useDocumentsReview";
import { useRulesReview, useSameContent, type RulesReview as Review } from "./useRulesReview";
import type { SpecBuildState } from "./useSpecBuild";

// The review of the rules for a specification build (slice 18 Tasks 8b and 9): what the review needs from the build, and what the build
// gets from it. The state of the review is here and not in its view, so that the status and the hand over have each change in the same
// render. An old bundle can then never go with a new decision.

type Options = { spec: SpecBuildState; result: SpecResult | undefined; pictures?: readonly PicturePage[]; reference: LoadedReference | undefined; off: boolean; calls: RulesCalls };

const NO_PICTURES: readonly PicturePage[] = [];
const NOTHING: readonly never[] = [];
const NO_REVIEW: ReviewForHandOver = { toMake: 0, items: [], open: [], units: [], accepted: { rules: [], endorsements: [], warnings: [] } };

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

type Handed = { build: (SpecResult["build"] & { added: Added }) | undefined; documents: DocumentsState };

// The build with the parts that go in its bundle, and the review of its documents. The review of the rules reads the set of the result, and
// never this one. The documents print the questions of the warnings and the ratings, so their review gets the set after those parts. It comes
// from the same function and the same parts as the build of the bundle.
export function useHandedOver(result: SpecResult | undefined, base: QuestionSet, { review, sections, withoutRules }: SpecRulesState): Handed {
  // With no rules, a change of the review changes nothing in the bundle.
  const { items, open, units, accepted, toMake } = withoutRules ? NO_REVIEW : { ...review, toMake: review.decisions.toMake };
  const parts = useMemo(
    () => ({
      ...rulesParts({ items, open, units, accepted, toMake }, { withoutRules }),
      // This is the place to join the ratings: `ratings: ({ set }) => ...`. They get the set with the questions of the warnings.
    }),
    [items, open, units, accepted, toMake, withoutRules],
  );
  const set = useSameContent(useMemo(() => (result === undefined ? base : withParts(result.build, parts).set), [result, base, parts]));
  const documents = useDocumentsReview({ set, sections });
  const { review: reviewed, set: reviewedSet } = documents;
  const build = useMemo(
    () => (result === undefined ? undefined : withParts(result.build, { ...parts, documents: documentsPart({ review: reviewed, set: reviewedSet }) })),
    [result, parts, reviewed, reviewedSet],
  );
  return { build, documents };
}

// If a download or an import has this content. A download has it until the content changes. An import has it when it is whole, so the activity
// names its bundle. A bundle with no rules does not have all of the work (isWhole).
function useSentWith(content: unknown, isWhole: boolean, actions: HandOverActions) {
  const [downloaded, setDownloaded] = useState<{ content: unknown }>();
  const [sent, setSent] = useState<{ content: unknown; bundleId: string }>();
  return {
    isDownloaded: downloaded !== undefined && downloaded.content === content,
    bundleId: sent !== undefined && sent.content === content ? sent.bundleId : undefined,
    actions: {
      ...actions,
      download: (...given: Parameters<NonNullable<HandOverActions["download"]>>) => {
        (actions.download ?? downloadFile)(...given);
        if (isWhole) setDownloaded({ content });
      },
      onImport: (bundle: Parameters<HandOverActions["onImport"]>[0]) => {
        if (isWhole) setSent({ content, bundleId: bundle.manifest.bundleId });
        actions.onImport(bundle);
      },
    },
  };
}

// The review as work in progress.
export function useRulesActivity(review: Pick<Review, "accepted">, withoutRules: boolean, given: HandOverActions, calls: RulesCalls): { actions: HandOverActions; calls: RulesCalls } {
  const [activity, setActivity] = useState<RulesActivity>();
  const { isDownloaded, bundleId, actions } = useSentWith(review.accepted, !withoutRules, given);
  const isDone = isDownloaded && activity?.running === false;
  const { onActivity } = calls;
  useEffect(() => onActivity?.(activity === undefined ? undefined : isDone ? { running: false } : { ...activity, bundleId }), [onActivity, activity, isDone, bundleId]);
  useEffect(() => () => onActivity?.(undefined), [onActivity]);
  return { calls: useMemo(() => ({ ...calls, onActivity: setActivity }), [calls]), actions };
}

// The changes of the person to the documents as work in progress.
export type DocumentsActivity = { count: number; bundleId?: string };
export function useDocumentsActivity({ review, count }: DocumentsState, withoutRules: boolean, given: HandOverActions, onActivity?: (activity: DocumentsActivity | undefined) => void): HandOverActions {
  const { isDownloaded, bundleId, actions } = useSentWith(review, !withoutRules, given);
  const open = isDownloaded ? 0 : count;
  useEffect(() => onActivity?.(open === 0 ? undefined : { count: open, bundleId }), [onActivity, open, bundleId]);
  useEffect(() => () => onActivity?.(undefined), [onActivity]);
  return actions;
}

export function SpecRules({ rules: { review, sections, set, suggested, insurers, isReady, withoutRules }, calls, progress }: { rules: SpecRulesState; calls: RulesCalls; progress?: ModelProgress }) {
  return <RulesReview review={review} sections={sections} set={set} suggested={suggested} insurers={insurers} isReady={isReady} withoutRules={withoutRules} calls={calls} progress={progress} />;
}
