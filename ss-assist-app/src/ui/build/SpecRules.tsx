import { useEffect, useMemo, useState } from "react";
import { withParts, type Added } from "../../domain/build/built-parts";
import type { LoadedReference } from "../../domain/build/reference-bundle";
import { documentsPart } from "../../domain/build/documents/hand-over-documents";
import { ruleFinder } from "../../domain/build/ratings/referring-rule";
import { coverNeeds, priceCovers, pricedQuestions, type CoverNeeds, type PriceCovers, type PricedQuestions } from "../../domain/build/ratings/priced-questions";
import { decisionQuestions, followed, isOpenChoice, settledPart, type SettingChoice, type RequiredChoices } from "../../domain/build/rules/decision-questions";
import { rulesParts, type ReviewForHandOver } from "../../domain/build/rules/hand-over-rules";
import { specReferrals } from "../../domain/build/rules/no-price-rules";
import type { PicturePage } from "../../domain/build/rules/review-signs";
import type { RuleSource } from "../../domain/build/rules/record";
import { settingsOf } from "../../domain/build/spec-compare";
import type { SpecResult } from "../../domain/build/spec-result";
import type { QuestionSet } from "../../domain/question-set/types";
import type { ModelProgress } from "../../jobs/usage/model-progress";
import { downloadFile } from "../../jobs/download";
import { DecisionQuestions } from "./DecisionQuestions";
import type { HandOverActions } from "./HandOverStep";
import { RATING_READ_TEXT } from "./rating-read-text";
import type { RuleOfCell } from "./RatingEditor";
import { RulesReview, type RulesActivity, type RulesCalls } from "./RulesReview";
import { useSpecRatings, type RatingCalls, type SpecRatingsState } from "./SpecRatings";
import { useDocumentsReview, type DocumentsState } from "./useDocumentsReview";
import { useRulesReview, useSameContent, type RulesReview as Review } from "./useRulesReview";
import type { SpecBuildState } from "./useSpecBuild";

// The review of the rules for a specification build (slice 18 Tasks 8b and 9): what the review needs from the build, and what the build
// gets from it. The state of the review is here and not in its view, so that the status and the hand over have each change in the same
// render. An old bundle can then never go with a new decision.

type Options = { spec: SpecBuildState; result: SpecResult | undefined; pictures?: readonly PicturePage[]; reference: LoadedReference | undefined; off: boolean; calls: RulesCalls };

const NO_PICTURES: readonly PicturePage[] = [];
const NOTHING: readonly never[] = [];
const NO_REQUIRED: RequiredChoices = new Map();
const NO_OPTIONAL: ReadonlySet<string> = new Set();
// What the rating gives for the suggested questions: the ones that a price uses, and its own referrals.
type OfRating = { priced: PricedQuestions; needs: CoverNeeds; covers?: PriceCovers; referrals: readonly RuleSource[] };
const NO_RATING: OfRating = { priced: new Map(), needs: new Map(), referrals: NOTHING };
const NO_REVIEW: ReviewForHandOver = { toMake: 0, items: [], open: [], units: [], accepted: { rules: [], endorsements: [], warnings: [] } };

const ofWarnings = ({ warnings }: ReviewForHandOver["accepted"]): RuleSource[] => warnings.map(({ result }) => ({ result, reference: null }));

export type SpecRulesState = ReturnType<typeof useSpecRules>;

export function useSpecRules({ spec, result, pictures = NO_PICTURES, reference, off, calls }: Options) {
  const { build, corrections, canGoOn, accept, write, suggestFor, factsFailed, askedTwice } = spec;
  // The review goes away with the build, for example when the person changes the reference scheme. The text does not change then, so a new
  // list of the same sections starts the review again.
  const isBuild = result !== undefined;
  const [held, setHeld] = useState(() => ({ of: spec.sections, reference, isBuild, sections: [...spec.sections], withoutRules: false, required: NO_REQUIRED }));
  let own = held;
  if (own.of !== spec.sections || own.reference !== reference || own.isBuild !== isBuild) {
    own = { of: spec.sections, reference, isBuild, sections: [...spec.sections], withoutRules: false, required: NO_REQUIRED };
    setHeld(own);
  }
  // required: the choices about the suggested questions that a decline or a referral uses. A new read of the rules keeps them.
  const { sections, withoutRules, required: chosen } = own;
  const suggestions = spec.suggest?.suggestions ?? NOTHING;
  const accepted = spec.suggest?.accepted ?? NOTHING;
  const added = result?.suggested.added ?? NOTHING;
  const suggested = useMemo(() => ({ suggestions, accepted, added, canAccept: !off, accept, write, suggestFor, factsFailed }), [suggestions, accepted, added, off, accept, write, suggestFor, factsFailed]);
  const set = result?.build.set ?? spec.base;
  const review = useRulesReview({ send: calls.send, onCall: calls.onCall, onSessionEnded: calls.onSessionEnded, sections, set, pictures, suggested });
  // The questions that the specification says are optional.
  const { names: gone } = askedTwice;
  // A correction can move a question to a table, and the person can take one of two questions out.
  const moves = corrections?.moves;
  const required = useMemo(() => followed(chosen, new Map([...(moves ?? []).map(({ from, name }) => [from, name] as const), ...gone])), [chosen, moves, gone]);
  // limited is absent before the corrections end.
  const { optional, limited, sections: builtBy } = useMemo(() => (corrections === undefined ? { optional: NO_OPTIONAL, limited: undefined, sections: undefined } : settingsOf(corrections.checklist, corrections.build, gone)), [corrections, gone]);
  // A rule names an insurer by a number.
  const insurers = useMemo(() => (reference?.scheme.insurers ?? []).flatMap(({ sourceId, name }) => (typeof sourceId === "number" && sourceId > 0 ? [{ id: sourceId, name: name || String(sourceId) }] : [])), [reference]);
  // A correction can move a question to a table, so the calls wait for its end.
  const hasBuilt = build?.pages.some((page) => page.sections.some(({ state }) => state === "built")) ?? false;
  const chooseWithoutRules = (chosen: boolean) => setHeld((old) => ({ ...old, withoutRules: chosen }));
  const chooseRequired = (id: string, choice: SettingChoice) => setHeld((old) => ({ ...old, required: new Map(old.required).set(id, choice) }));
  return { review, required, optional, limited, builtBy, gone, sections, set, suggested, insurers, chooseRequired, isReady: !off && !canGoOn && corrections !== undefined && hasBuilt, withoutRules, chooseWithoutRules };
}

const NO_REASONS: readonly string[] = [];

type Handed = { build: (SpecResult["build"] & { added: Added }) | undefined; documents: DocumentsState; ratings: SpecRatingsState; prices: OfRating; ruleOf: RuleOfCell | undefined; reasons: { rules: readonly string[]; ratings: readonly string[] } };

// The build with the parts that go in its bundle, and the review of its ratings and its documents. The review of the rules reads the set of
// the result, and never this one. The rates can use each question of the warnings, and the documents print the charges of the rating too. So
// each review gets the set after the parts before it, from the same function and the same parts as the build of the bundle.
export function useHandedOver(result: SpecResult | undefined, base: QuestionSet, { review, required, optional, limited, builtBy, gone, sections, set: callSet, suggested, withoutRules }: SpecRulesState, calls: RatingCalls): Handed {
  // With no rules, a change of the review changes nothing in the bundle.
  const { items, open, units, accepted, toMake, oppositeCheck } = withoutRules ? NO_REVIEW : { ...review, toMake: review.decisions.toMake, oppositeCheck: review.opposites.check };
  const { added } = suggested;
  const ofRules = useMemo(() => rulesParts({ items, open, units, accepted, toMake, oppositeCheck }, { withoutRules, suggested: added, required }), [items, open, units, accepted, toMake, oppositeCheck, withoutRules, added, required]);
  const { set: ruledSet, reasons: ofRulesReasons } = useAfter(result, base, ofRules);
  const referring = useSameContent(useMemo(() => ({ ...specReferrals({ items, accepted }, withoutRules), required: { optional: [...optional], choices: [...required], added } }), [items, accepted, withoutRules, optional, required, added]));
  const ratings = useSpecRatings({ sections, set: ruledSet, callSet, calls, rules: referring });
  const { referrals, hasRating, job } = ratings;
  // The questions that a price uses become required after the rating, so they change nothing that the rating reads.
  const { spec, referCells } = job.review;
  const priced = useSameContent(useMemo(() => (hasRating ? [...pricedQuestions({ spec, referCells, settings: job.settings })] : NOTHING), [hasRating, spec, referCells, job.settings]));
  const prices = useMemo<PricedQuestions>(() => new Map(priced), [priced]);
  const needed = useSameContent(useMemo(() => (hasRating ? [...coverNeeds({ spec, referCells })] : NOTHING), [hasRating, spec, referCells]));
  const needs = useMemo<CoverNeeds>(() => new Map(needed), [needed]);
  const covers = useMemo(() => (hasRating ? priceCovers({ spec, settings: job.settings }) : undefined), [hasRating, spec, job.settings]);
  // The rating gives a rule for each cover with no price. Such a rule changes no question, so the set of the rating stays the same.
  const parts = useMemo(() => ({ ...rulesParts({ items, open, units, accepted, toMake, oppositeCheck }, { withoutRules, referrals, suggested: added, required, gone }), ratings: settledPart(ratings.part, { rules: [...accepted.rules, ...ofWarnings(accepted), ...referrals], priced: prices, needs, optional, limited, sections: builtBy, covers, added, choices: required }) }), [items, open, units, accepted, toMake, oppositeCheck, withoutRules, referrals, added, required, gone, ratings.part, prices, needs, optional, limited, builtBy, covers]);
  const { set, reasons: allReasons } = useAfter(result, base, parts);
  // The list of the questions of the warnings in this set. A question of the specification can have a name that looks the same.
  const { added: asked } = review.withWarnings;
  const prompts = useSameContent(useMemo(() => (withoutRules ? [] : asked.map(({ name }) => name)), [withoutRules, asked]));
  const documents = useDocumentsReview({ set, sections, prompts });
  const { review: reviewed, set: reviewedSet } = documents;
  const build = useMemo(
    () => (result === undefined ? undefined : withParts(result.build, { ...parts, documents: documentsPart({ review: reviewed, set: reviewedSet }) })),
    [result, parts, reviewed, reviewedSet],
  );
  // Before the read of the rules, the editor says nothing about them.
  const isRead = withoutRules || review.units.length > 0;
  const ruleOf = useMemo<RuleOfCell | undefined>(() => {
    if (!isRead) return undefined;
    const find = ruleFinder(ruledSet, items);
    return (cell) => {
      const rule = find(cell);
      return rule?.isOpen ? RATING_READ_TEXT.open(rule.text) : rule?.text;
    };
  }, [isRead, ruledSet, items]);
  // The reasons that each part gives, so that the status can go to the part that blocks.
  const reasons = useMemo(() => {
    // An open choice about a question comes from the last step, and its place is below the rules.
    const ofChoices = allReasons.filter(isOpenChoice);
    return { rules: [...ofRulesReasons, ...ofChoices], ratings: allReasons.filter((text) => !ofRulesReasons.includes(text) && !ofChoices.includes(text)) };
  }, [ofRulesReasons, allReasons]);
  return { build, documents, ratings, prices: useMemo(() => ({ priced: prices, needs, covers, referrals }), [prices, needs, covers, referrals]), ruleOf, reasons };
}

// The set after some of the parts, and the reasons of these parts that block the import.
function useAfter(result: SpecResult | undefined, base: QuestionSet, parts: Parameters<typeof withParts>[1]): { set: QuestionSet; reasons: readonly string[] } {
  const { set, added } = useMemo(() => (result === undefined ? { set: base, added: undefined } : withParts(result.build, parts)), [result, base, parts]);
  return { set: useSameContent(set), reasons: useSameContent(added?.reasons ?? NO_REASONS) };
}

// If a download or an import has this content. A download has it until the content changes. An import has it when it is whole, so the activity
// names its bundle. isWhole is false when a bundle does not have all of the work, for example one with no rules.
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
export function useRulesActivity({ accepted, required }: Pick<Review, "accepted"> & { required?: RequiredChoices }, withoutRules: boolean, given: HandOverActions, calls: RulesCalls): { actions: HandOverActions; calls: RulesCalls } {
  const [activity, setActivity] = useState<RulesActivity>();
  // The rules of each bundle that went to the import, because Assist can find a text that disagrees with one of them after it.
  const [bundles, setBundles] = useState<readonly { bundleId: string; sourceIds: string[] }[]>([]);
  const imported = useSameContent(bundles.map(({ bundleId, sourceIds }) => ({ sourceIds, scheme: given.schemeOf(bundleId)?.name })));
  const { isDownloaded, bundleId: sent, actions: sending } = useSentWith(useMemo(() => ({ accepted, required }), [accepted, required]), !withoutRules, given);
  const actions: HandOverActions = {
    ...sending,
    onImport: (bundle) => {
      if (!withoutRules) setBundles((old) => [...old, { bundleId: bundle.manifest.bundleId, sourceIds: accepted.rules.flatMap(({ sources }) => sources.map(({ id }) => id)) }]);
      sending.onImport(bundle);
    },
  };
  // No bundle has a wording that the person did not use, or a question that the person did not add.
  const hasDrafts = activity?.drafts !== undefined || activity?.questions !== undefined;
  const bundleId = hasDrafts ? undefined : sent;
  const isDone = isDownloaded && !hasDrafts && activity?.running === false;
  const { onActivity } = calls;
  useEffect(() => onActivity?.(activity === undefined ? undefined : isDone ? { running: false } : { ...activity, bundleId }), [onActivity, activity, isDone, bundleId]);
  useEffect(() => () => onActivity?.(undefined), [onActivity]);
  return { calls: useMemo(() => ({ ...calls, onActivity: setActivity, imported }), [calls, imported]), actions };
}

// The changes of the person to the documents or to the ratings as work in progress.
// - content: what the person chose. isWhole: the bundle has all of it.
// - unused: the count of the texts that the person typed and that content does not have, so no download has them.
export type EditsActivity = { count: number; bundleId?: string };
type Edits = { content: unknown; count: number; isWhole: boolean; unused?: number };
export function useEditsActivity({ content, count, isWhole, unused = 0 }: Edits, given: HandOverActions, onActivity?: (activity: EditsActivity | undefined) => void): HandOverActions {
  const { isDownloaded, bundleId: sent, actions } = useSentWith(content, isWhole, given);
  const open = (isDownloaded ? 0 : count) + unused;
  const bundleId = unused > 0 ? undefined : sent;
  useEffect(() => onActivity?.(open === 0 ? undefined : { count: open, bundleId }), [onActivity, open, bundleId]);
  useEffect(() => () => onActivity?.(undefined), [onActivity]);
  return actions;
}

export function SpecRules({ rules: { review, required, optional, limited, builtBy, sections, set, suggested, insurers, isReady, withoutRules, chooseRequired }, prices = NO_RATING, calls, progress }: { rules: SpecRulesState; prices?: OfRating; calls: RulesCalls; progress?: ModelProgress }) {
  const { accepted } = review;
  const { added } = suggested;
  const { lines, group, lost } = useMemo(() => decisionQuestions({ set, rules: [...(withoutRules ? NOTHING : [...accepted.rules, ...ofWarnings(accepted)]), ...prices.referrals], added, choices: required, priced: prices.priced, needs: prices.needs, covers: prices.covers, optional, limited, sections: builtBy }), [set, withoutRules, accepted, added, required, prices, optional, limited, builtBy]);
  return (
    <>
      <RulesReview review={review} sections={sections} set={set} suggested={suggested} insurers={insurers} isReady={isReady} withoutRules={withoutRules} calls={calls} progress={progress} />
      <DecisionQuestions lines={lines} group={group} lost={lost} onChoose={chooseRequired} />
    </>
  );
}
