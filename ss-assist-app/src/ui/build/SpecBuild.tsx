import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type Ref } from "react";
import { flushSync } from "react-dom";
import { isOpenChoice } from "../../domain/build/rules/decision-questions";
import { MAX_ROUNDS, isToDecide, openFaults } from "../../domain/build/spec-correct-loop";
import { HAND_OVER_TEXT } from "../../domain/build/hand-over";
import type { LoadedReference } from "../../domain/build/reference-bundle";
import { isOpenSection } from "../../domain/build/spec-result";
import { skippedParts } from "../../domain/build/spec-rerun";
import { countOnPage as countOfWarnings } from "../../domain/build/rules/warning-questions";
import { schemePlan, type SchemePartKind } from "../../domain/build/scheme-plan";
import type { SpecSection } from "../../domain/build/spec-sections";
import { isLastRun, progressOf } from "../../domain/build/spec-suggest";
import { WorkingLine } from "../parts/WorkingLine";
import { NumberedPart } from "../parts/NumberedPart";
import { ProgressBar } from "../parts/UnitProgress";
import { useStepFold } from "../bundle/useStepFold";
import type { Stage } from "../Proposal";
import { holdPlace } from "./hold-place";
import { plural } from "../text";
import { SpecPicturesProvider } from "./SpecPictures";
import { SpecWordsProvider } from "./SpecWords";
import type { HandOverActions } from "../../jobs/build/useHandOver";
import { HandOverStep } from "./HandOverStep";
import { COMPARED_TEXT, ComparedTick } from "./ComparedTick";
import { CORRECTION_TEXT, SpecCorrection } from "./SpecCorrection";
import type { ModelProgress } from "../../jobs/usage/model-progress";
import type { OpenCalls } from "../../jobs/build/open-calls";
import { useLongCall } from "../../jobs/build/useLongCall";
import { completeOf, countOnPage, countsOf, openSuggestions, sectionMarks, sectionsOf, stepProgress, type Counts } from "../../jobs/build/spec-progress";
import { settledCount } from "../../jobs/build/spec-compared";
import { buildState, faultsToCheck, openPointsOf, toneOf, type BuildState, type SpecOutcome, type Tone } from "../../jobs/build/spec-outcome";
import { openDocumentItems, openPlanPoints, blockingRates, openRates, openRules, openSuggestPoints, ruleCheckOf } from "../../jobs/build/spec-open-facts";
import { useBuildAll } from "../../jobs/build/useBuildAll";
import { usePageFolds } from "../../jobs/build/usePageFolds";
import { useSpecHandOver } from "../../jobs/build/useSpecHandOver";
import { useSpecLists } from "../../jobs/build/useSpecLists";
import { SpecAskedTwice } from "./SpecAskedTwice";
import { failedParts, sectionCount, SpecSuggestions, SUGGEST_TEXT } from "./SpecSuggestions";
import { openWork } from "../../domain/build/documents/review";
import type { RulesCalls } from "./RulesReview";
import { DocumentsReview } from "./DocumentsReview";
import { SpecRules, useEditsActivity, useHandedOver, useRulesActivity, useSpecRules, type EditsActivity } from "./SpecRules";
import { RATING_READ_TEXT } from "./rating-read-text";
import { RulesLastLook } from "./LastLook";
import { RULES_TEXT } from "./rules-review-text";
import { SpecRatings } from "./SpecRatings";
import { SPEC_BUILD_TEXT } from "./spec-build-text";
import { SchemePlanCard, type PartActions, type PartState } from "./SchemePlanCard";
import { SpecNotCovered } from "./SpecNotCovered";
import { BuildCounts, SpecPageList } from "./SpecPageList";
import { NotUsed, PlanStep, SPEC_PLAN_TEXT, SpecReadView } from "./SpecPlan";
import { SpecReview } from "./SpecReview";
import { SpecSectionProgress } from "./SpecSectionProgress";
import { isBuilding, type SpecBuildState, type SpecSource, type Reading, type SpecWork } from "../../jobs/build/useSpecBuild";

export { SPEC_BUILD_TEXT };

// The build of a specification (slice 11 Task 22, laid out as artboards A03 and A04 in slice 19 Task 16). Part 2, Action, has the plan and its
// Confirm, what the build does not cover, the sections, and the checks. Part 3, Change, has the pages, the rules, the ratings, the documents,
// and the hand-over of Task 15. Part 4 is in the import. The words of the model have the label "Assist says". A build that the domain code
// did not accept never shows as ready: handOver() gives the one answer.

function actText(spec: SpecBuildState, state: BuildState): string {
  const { work } = spec;
  switch (work?.step) {
    case "divide":
      return "finding the sections";
    case "list":
    case "read":
      return `reading the text, ${work.reading.done} of ${work.reading.of} complete`;
    case "plan":
      return "planning";
    case "correct":
      return `correcting, round ${work.round} of at most ${MAX_ROUNDS}`;
    case "section":
      return `building ${work.n} of ${work.of}`;
    case "sections":
      return `building, ${completeOf(spec).done} of ${completeOf(spec).of} complete`;
    case "suggest":
      return "built, looking for missing questions";
    default:
      return state === "not-complete" ? "not complete" : state === "plan-ready" ? "plan ready" : spec.build === undefined ? "not started" : "built";
  }
}

const ofParts = (count: number) => (count === 0 ? "" : `, ${plural(count, "part", "parts")} not covered`);

// What is still open of a build that ended. The parts that are not covered come first, because they are the worst.
const openText = (state: BuildState, outcome: SpecOutcome | undefined) => `${openWords(state, outcome)}${state === "open" && outcome?.ruleCheck === "running" ? ", comparing the rules" : ""}`;
const openWords = (state: BuildState, outcome: SpecOutcome | undefined) =>
  outcome === undefined || (state !== "open" && state !== "blocked") ? "" : outcome.notCovered > 0 ? ofParts(outcome.notCovered) : state === "open" && outcome.openPoints > 0 ? `, ${plural(outcome.openPoints, "open point", "open points")}` : "";

// The import can take the build only when nothing blocks. outcome is absent before the build.
const applyText = (state: BuildState, outcome: SpecOutcome | undefined) => (outcome === undefined || state === "working" ? "nothing to apply" : outcome.canGo ? "ready to import" : "blocked");

const ACT_STAGE: Partial<Record<BuildState, NonNullable<Stage["state"]>>> = { working: "busy", looking: "busy", "not-complete": "stopped", blocked: "differs", open: "differs" };

// The loop strip of the panel for a specification.
export function specStages(spec: SpecBuildState, outcome?: SpecOutcome): Stage[] {
  const state = buildState(spec, outcome);
  const apply = applyText(state, outcome);
  // Before the build, the clock of a stage that waits.
  const stage = spec.build === undefined && state !== "working" ? undefined : toneOf(state, outcome) === "open" ? "differs" : ACT_STAGE[state];
  return [
    { name: "Load", status: `${plural(spec.sections.length, "section", "sections")} read`, done: true, current: false },
    { name: "Act", status: `${actText(spec, state)}${openText(state, outcome)}`, done: state === "complete", current: true, ...(stage === undefined ? {} : { state: stage }) },
    { name: "Apply", status: apply, done: false, current: apply === "ready to import", ...(apply === "blocked" ? { state: "blocked" as const } : {}) },
  ];
}

// The title of the panel: the file and the state of its build (BU8 of slice 19).
export function specTitle(file: string, spec: SpecBuildState, outcome?: SpecOutcome): string {
  const state = buildState(spec, outcome);
  const isEnded = outcome !== undefined && (state === "blocked" || state === "open" || state === "complete");
  return `Build from ${file}: ${state === "not-started" ? "no plan yet" : isEnded ? `${applyText(state, outcome)}${openText(state, outcome)}` : actText(spec, state)}`;
}

type Props = {
  source: SpecSource;
  spec: SpecBuildState;
  reference: LoadedReference | undefined;
  // True while Assist reads a reference bundle. A new reference starts the build again, so nothing can start now.
  reading: boolean;
  name: string;
  suggested: boolean;
  onName: (name: string) => void;
  actions: HandOverActions;
  importButton: Ref<HTMLButtonElement>;
  progress?: ModelProgress;
  // The calls that read the rules (Task 8b of slice 18).
  rules: RulesCalls;
  onDocuments?: (activity: EditsActivity | undefined) => void;
  onRatings?: (activity: EditsActivity | undefined) => void;
  // The state of the build for the title and the strip of the panel.
  onOutcome?: (outcome: SpecOutcome | undefined) => void;
  // The person went on to the next step, so the steps before it fold.
  onNext?: () => void;
};

// The lists use the names of the questions of the build with its corrections.
export function SpecBuild(props: Props) {
  const { sections, corrections, asked, build } = props.spec;
  return (
    <SpecPicturesProvider pictures={props.source.read.pictures}>
      <SpecWordsProvider sections={sections} checklist={corrections?.checklist ?? asked} build={corrections?.build ?? build}>
        <BuildSteps {...props} />
      </SpecWordsProvider>
    </SpecPicturesProvider>
  );
}

function BuildSteps({ source, spec, reference, reading, name, suggested, onName, actions, importButton, progress, rules, onDocuments, onRatings, onOutcome, onNext }: Props) {
  const { plan, planProblems, build, work, result, base, sections, division } = spec;
  // The next plan first needs the call that finds the sections.
  const needsSections = source.read.startOnly && (division?.by !== "model" || division.failedParts > 0);
  const status = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLDivElement>(null);
  // An item that the page scrolls to stops below the sticky status, and the height of the status changes with its text.
  useLayoutEffect(() => {
    const [box, root] = [status.current, top.current];
    if (box === null || root === null || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => root.style.setProperty("--build-status-height", `${box.offsetHeight}px`));
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  // The first item that blocks the import has data-problem, and the title of the suggestions has data-suggestions. The scroll goes to
  // the whole item, so that its text shows too.
  const goTo = (selector: string | HTMLElement | undefined) => {
    const target = typeof selector === "string" ? top.current?.querySelector<HTMLElement>(selector) : selector;
    target?.focus({ preventScroll: true });
    (target?.closest("li, .build-field") ?? target)?.scrollIntoView?.({ block: "start" });
  };
  // The long plan goes away at its Confirm, so the view moves to the start of the build. The status is sticky, so the
  // focus alone does not scroll. jsdom has no scrollIntoView.
  const isBuild = build !== undefined;
  useEffect(() => {
    if (isBuild) top.current?.scrollIntoView?.({ block: "start" });
  }, [isBuild]);
  // The button of each of these actions goes away, so the focus goes to the status above.
  const then = (action: () => void) => () => {
    action();
    status.current?.focus();
  };
  const addOptions = (...given: Parameters<typeof spec.addOptions>) => {
    const notKept = spec.addOptions(...given);
    if (notKept === null) status.current?.focus();
    return notKept;
  };
  const off = work !== undefined || reading;
  const ruled = useSpecRules({ spec, result, pictures: source.read.pictures, reference, off, calls: rules });
  const handed = useRulesActivity({ accepted: ruled.review.accepted, required: ruled.required }, ruled.withoutRules, actions, rules);
  // One of the two readings runs at a time, because they share the line that shows what the model does.
  const canRead = (other: unknown) => ({ ...ruled, isReady: ruled.isReady && other === undefined });
  // The build as it goes to the bundle, with the rules, the rating, and the documents. The status, the last step, and the view of the set use it.
  const { build: handedOver, documents, ratings, prices, ruleOf, reasons: partReasons } = useHandedOver(result, spec.base, ruled, rules);
  // With no rules, the bundle has the documents, but not the times that the person chose for them.
  const documentActions = useEditsActivity({ content: documents.review, count: documents.count, isWhole: !ruled.withoutRules || !documents.hasTimes }, handed.actions, onDocuments);
  const [unsentRatings, setUnsentRatings] = useState(0);
  const onUnsentRatings = useCallback((has: boolean, count = 1) => setUnsentRatings(has ? count : 0), []);
  const { content, changes, hasReferralChoice } = ratings.job;
  // With no rules, the bundle has the rating, but not the choices about its referrals.
  const handedActions = useEditsActivity({ content, count: changes, isWhole: !ratings.withoutRatings && (!ruled.withoutRules || !hasReferralChoice), unused: Math.max(0, unsentRatings - changes) }, documentActions, onRatings);
  const { state, baseFails, missing, review, notes } = useSpecHandOver({ spec, handedOver, reading, name, reference });
  const lists = useSpecLists({ spec, source, set: handedOver?.set, conditions: review?.conditions, rated: ratings.rated });
  const isRunning = isBuilding(work);
  const folds = usePageFolds(
    lists.pages.filter(({ needsPerson }) => needsPerson).map(({ key }) => key),
    isRunning,
    () => holdPlace(top.current, status.current),
  );
  // The page of the section opens first, because a closed page has no row to go to.
  const goToSection = (sectionId: string) => {
    const page = lists.pages.find(({ sections: ofPage }) => ofPage.some((one) => one.sectionId === sectionId));
    if (page !== undefined) flushSync(() => folds.set(page.key, true));
    goTo([...(top.current?.querySelectorAll<HTMLElement>("[data-section]") ?? [])].find((one) => one.dataset.section === sectionId));
  };
  // The sections that block are in closed pages, so they do not come from a search in the page.
  const blocking = sectionsOf(spec).filter((section) => isOpenSection(section) && spec.leftOut[section.sectionId] === undefined);
  const blockingSection = blocking[0]?.sectionId;
  const blockingTitles = blocking.map(({ sectionId }) => ({ sectionId, title: sections.find(({ id }) => id === sectionId)?.title ?? sectionId }));
  const goToProblem = () => (blockingSection === undefined ? goTo(problemOf(state?.reasons ?? [], partReasons)) : goToSection(blockingSection));
  // From its values, because the state can be a new object at each render. A new outcome for the same values makes the panel render again and again.
  const [canGo, reasonCount] = [state?.canGo ?? false, state?.reasons.length];
  const documentsOpen = openWork(documents.review);
  const notRead = notReadOf(spec);
  const ruleCheck = ruled.withoutRules ? undefined : ruleCheckOf(ruled.review.opposites);
  const facts = {
    unread: source.read.unread.length,
    notRead,
    base: missing.length,
    plan: openPlanPoints(spec),
    suggestions: openSuggestPoints(spec, notRead),
    rules: ruled.withoutRules ? 0 : openRules(ruled.review),
    ruleCheck: Number(ruleCheck === "failed" || ruleCheck === "missing"),
    rates: ratings.withoutRatings ? 0 : openRates(ratings, state?.notes ?? []),
    documents: documentsOpen.decisions.length + documentsOpen.texts.length + openDocumentItems(documents.review, documents.base.items),
  };
  const openPoints = openPointsOf(spec, { reasons: reasonCount ?? 0, missing: lists.missing.sections, pages: lists.pages, checks: lists.checks.total, facts, settled: settledCount(lists.settled) });
  const outcome = useMemo((): SpecOutcome | undefined => (reasonCount === undefined ? undefined : { canGo, reasons: reasonCount, notCovered: lists.count, openPoints, ruleCheck, settled: lists.settled }), [canGo, reasonCount, lists.count, openPoints, ruleCheck, lists.settled]);
  // Before the paint, so the title and the status never disagree.
  useLayoutEffect(() => onOutcome?.(outcome), [outcome, onOutcome]);
  const readFold = useStepFold({
    canFold: plan !== undefined || build !== undefined,
    startsFolded: build !== undefined,
    line: SPEC_PLAN_TEXT.read(sections.length, source.read.text.length),
    problem: source.read.unread.length === 0 ? undefined : SPEC_PLAN_TEXT.notRead(source.read.unread.length),
  });
  const next = (action: () => void) =>
    then(() => {
      action();
      onNext?.();
    });
  const confirm = next(() => {
    spec.confirm();
    readFold.close();
  });
  const { match } = ruled.review;
  const { reading: rates } = ratings;
  // A new file or another reference scheme is a new build. The sections of a text with no headings change in the plan call, so they are no sign.
  // The search can start, and it did not. A part that is too large for a call never gets one, so it stops nothing and counts as a point.
  const isSearched = (spec.suggest?.asked ?? null) !== null || !spec.canSuggestAgain;
  const hasFailed = work === undefined && blocking.length > 0;
  const owner = useMemo(() => ({ source, reference }), [source, reference]);
  const all = useBuildAll(
    owner,
    { spec, failed: hasFailed ? "section" : notRead > 0 && spec.canSuggestAgain ? "suggest" : undefined, isSearched, set: ruled.set, reading, isReady: ruled.isReady, rules: { work: match.work, canGoOn: match.canGoOn, groups: match.groups, isOff: ruled.withoutRules }, rates: { work: rates.work, canGoOn: rates.canGoOn, read: rates.read, isOff: ratings.withoutRatings } },
    { makePlan: next(spec.makePlan), confirm, goOn: spec.goOn, runFailed: spec.runFailed, suggestAgain: spec.suggestAgain, accept: spec.accept, startRules: match.start, goOnRules: match.goOn, startRates: rates.start, goOnRates: rates.goOn },
  );
  // The Stop of the status also ends the run. If not, the next step starts immediately.
  const stopAll = () => {
    all.stop();
    spec.stop();
  };
  const scheme = useMemo(() => schemePlan(sections, plan), [sections, plan]);
  // A step that reads the questions can start only when no other step runs.
  const afterQuestions = (isRead: boolean, isWorking: boolean, isStopped: boolean, count: number): PartState =>
    isWorking ? { state: "working" } : isRead ? (isStopped ? { state: "stopped" } : { state: "built", count }) : { state: ruled.isReady ? "start" : "later" };
  const ruleState: PartState = ruled.withoutRules ? { state: "out" } : afterQuestions(match.groups.length > 0, match.work !== undefined, match.canGoOn, facts.rules + ruled.review.decisions.toMake);
  const hasRates = scheme.parts.some(({ kind, sectionIds }) => kind === "rating" && sectionIds !== null && sectionIds.length > 0);
  const hasEndorsements = ruled.review.accepted.endorsements.length > 0 || scheme.parts.some(({ kind, sectionIds }) => kind === "endorsements" && (sectionIds?.length ?? 0) > 0);
  const partStates: Record<SchemePartKind, PartState> = {
    questions: work !== undefined ? { state: "working" } : plan === undefined ? { state: "start" } : ruled.isReady && !hasFailed && isSearched && (notRead === 0 || !spec.canSuggestAgain) ? { state: "built", count: openSuggestions(spec) + notRead + partReasons.rules.filter(isOpenChoice).length + spec.notCheckedCounts.decide - (lists.settled.decide ?? 0) } : { state: "stopped" },
    rules: ruleState,
    endorsements: ruleState.state === "built" ? { state: hasEndorsements ? "built" : "none", count: 0 } : ruleState.state === "start" ? { state: "with-rules" } : ruleState,
    rating: ratings.withoutRatings ? { state: "out" } : !hasRates ? { state: "none" } : afterQuestions(rates.read !== undefined, rates.work !== undefined, rates.canGoOn, facts.rates + blockingRates(ratings)),
    documents: build === undefined || !ruled.isReady ? { state: "later" } : { state: "built", count: facts.documents },
  };
  const partActions: Record<SchemePartKind, PartActions> = {
    questions: plan === undefined ? { build: next(spec.makePlan) } : { go: () => goTo(build === undefined ? "[data-confirm-plan]" : "[data-suggestions]") },
    rules: partStates.rules.state === "start" && match.work === undefined ? { build: match.start } : build === undefined ? {} : { go: () => goTo("[data-rules]") },
    endorsements: {},
    rating: partStates.rating.state === "start" && match.work === undefined ? { build: rates.start } : build === undefined ? {} : { go: () => goTo("[data-ratings] h2") },
    documents: build === undefined ? {} : { go: () => goTo("[data-documents]") },
  };
  return (
    <div ref={top} className="build-steps">
      <Status progress={progress} spec={spec} sections={sections} outcome={outcome} focus={status} off={off} onStop={then(stopAll)} onGoOn={then(spec.goOn)} onProblem={goToProblem} openDocuments={documentsOpen.decisions.length} onDocuments={() => goTo("[data-documents]")} onDecide={() => goTo("[data-to-decide]")} onSuggestions={() => goTo("[data-suggestions]")} onNotCovered={() => goTo("[data-not-covered]")} onPlan={() => goTo("[data-confirm-plan]")} onCallAgain={() => status.current?.focus()} />
      <SpecReadView source={source} division={division} fold={readFold.fold} />
      <SchemePlanCard plan={scheme} sections={sections} states={partStates} actions={partActions} all={all} off={off || match.work !== undefined || rates.work !== undefined} onAdded={build === undefined ? undefined : () => goTo("[data-suggestions]")} />
      {baseFails.length > 0 && (
        <div className="error" role="alert">
          <p>{SPEC_BUILD_TEXT.baseFails}</p>
          <ul className="build-limits">
            {baseFails.map(({ text }) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </div>
      )}
      {missing.length > 0 && (
        <div className="banner banner--unknown-outcome">
          <p className="build-limits__lead">{SPEC_BUILD_TEXT.notInBase}</p>
          <ul className="build-limits" aria-label={SPEC_BUILD_TEXT.notInBase}>
            {missing.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </div>
      )}
      {build === undefined && (work === undefined || plan !== undefined) && (
        <NumberedPart n={2} title="Action" subtitle="the page plan" className="build-part">
          {/* The plan and its Confirm come first. The call that makes another plan is below them (BU13 of slice 19). */}
          {build === undefined && plan !== undefined && <PlanStep plan={plan} sections={sections} base={base} asks={spec.leftOutAsks} against={spec.askedAgainst} noAsk={spec.noAsks} readsLeft={spec.readsLeft} placed={spec.placed} unclearItems={spec.unclearItems} off={off} onConfirm={confirm} />}
          {build === undefined && work === undefined && (
            <section className="export-card" aria-label="Plan call">
              {planProblems.length > 0 && (
                <div className="error" role="alert">
                  <p>{SPEC_PLAN_TEXT.problems}</p>
                  <ul className="build-limits">
                    {planProblems.map((text) => (
                      <li key={text}>{text}</li>
                    ))}
                  </ul>
                </div>
              )}
              <p className="compare__note">{needsSections ? SPEC_PLAN_TEXT.makeNoteDivide : SPEC_PLAN_TEXT.makeNote}</p>
              <div className="export-row">
                <button type="button" className="small-button" disabled={off} onClick={next(spec.makePlan)}>
                  {plan === undefined && planProblems.length === 0 ? SPEC_PLAN_TEXT.make : SPEC_PLAN_TEXT.again}
                </button>
                {reading && <span className="mapping-row__source">{HAND_OVER_TEXT.reading}</span>}
              </div>
            </section>
          )}
        </NumberedPart>
      )}
      {build !== undefined && plan !== undefined && result !== undefined && state !== undefined && handedOver !== undefined && review !== undefined && outcome !== undefined && lists.totals !== undefined && (
        <>
          <NumberedPart n={2} title="Action" subtitle="the plan, the sections, and the checks" className="build-part">
            <SpecNotCovered items={lists.missing.sections} noPage={lists.missing.noPage} unread={source.read.unread} isBuilding={isRunning} sections={sections} onSection={goToSection}>
              {spec.conditionsNotChecked && <p className="banner banner--unknown-outcome">{SPEC_BUILD_TEXT.conditionsNotChecked}</p>}
              {spec.partsNotChecked && <p className="banner banner--unknown-outcome">{SPEC_BUILD_TEXT.partsNotChecked}</p>}
              <NotUsed plan={plan} sections={sections} asks={spec.leftOutAsks} against={spec.askedAgainst} noAsk={spec.noAsks} placed={spec.placed} unclearItems={spec.unclearItems} built={sectionMarks(spec).builtIds} onRules={() => goTo("[data-rules]")} />
            </SpecNotCovered>
            <SpecSectionProgress spec={spec} sections={sections} isRunning={isRunning} />
            <SpecAskedTwice groups={spec.askedTwice.groups} sections={sections} off={off} isRead={{ rules: ruled.review.units.length > 0, rates: (ratings.reading.read?.groups.length ?? 0) > 0 }} onKeep={spec.keepOne} />
            {spec.corrections !== undefined && (
              <div data-compare="" tabIndex={-1}>
                <SpecCorrection corrections={spec.corrections} twice={spec.askedTwice.groups} sections={sections} off={off} canCorrectAgain={spec.canCorrectAgain} onCorrectAgain={then(spec.correctAgain)} canReadAgain={spec.canReadAgain} onReadAgain={then(spec.readAgain)} onAddOptions={addOptions}>
                  <ComparedTick item={lists.rest} label={COMPARED_TEXT.rest} note={COMPARED_TEXT.restNote} off={off} onCompared={spec.setCompared} />
                </SpecCorrection>
              </div>
            )}
            {(spec.suggest !== undefined || spec.canSuggestAgain) && (
              <SpecSuggestions
                suggest={spec.suggest}
                names={spec.askedTwice.names}
                built={build.set}
                isPart={sectionsOf(spec).some(isOpenSection)}
                suggested={result.suggested}
                set={result.build.set}
                sections={sections}
                off={off}
                canLook={spec.canSuggestAgain && !reading}
                onAccept={spec.accept}
                onUndo={spec.undo}
                onLook={then(spec.suggestAgain)}
              />
            )}
            <SpecReview review={review} notes={notes} sections={sections} inPart={skippedParts(build)} onSection={goToSection} />
          </NumberedPart>
          <NumberedPart n={3} title="Change" subtitle="the new scheme: its question set, and then the import" className="build-part">
            <BuildCounts totals={lists.totals} openPoints={outcome.openPoints} />
            <div className="export-card">
              <h4 className="export-card__title">{SPEC_BUILD_TEXT.pages}</h4>
              <p className="compare__note">{SPEC_BUILD_TEXT.pagesLead}</p>
              <SpecPageList
                spec={spec}
                pages={lists.pages}
                build={handedOver}
                conditions={review.conditions}
                sections={sections}
                off={off}
                isOpen={folds.isOpen}
                onOpen={folds.set}
                onRunAgain={(id) => then(() => spec.runAgain(id))()}
                onCompare={() => goTo("[data-compare]")}
                noteOf={(pageId) => SPEC_BUILD_TEXT.onPage(countOnPage(spec, pageId)) + SPEC_BUILD_TEXT.acceptedOnPage(result.suggested.added.filter(({ table, page }) => table === null && page === pageId).length) + SPEC_BUILD_TEXT.warningsOnPage(ruled.withoutRules ? 0 : countOfWarnings(handedOver.set, ruled.review.withWarnings.added, pageId))}
              />
            </div>
            <SpecRules rules={canRead(ratings.reading.work)} prices={prices} calls={handed.calls} progress={progress} />
            <SpecRatings ratings={ratings} isReady={canRead(ruled.review.match.work).isReady} progress={progress} gone={spec.askedTwice.names} ruleOf={ruleOf} onUnsent={onUnsentRatings} />
            <DocumentsReview review={documents} withoutRules={ruled.withoutRules} download={actions.download} />
            <HandOverStep
              lastLook={!ruled.withoutRules && <RulesLastLook review={ruled.review} insurers={ruled.insurers} />}
              partOf={(reason) => {
                // First the rules and the rates, because a reason of theirs can also quote the title of a section.
                const place = placeOfReason(reason, partReasons);
                if (place !== undefined) return { title: place.title, go: () => goTo(place.selector) };
                const failed = blockingTitles.find(({ title }) => reason.includes(`"${title}"`));
                return failed && { title: failed.title, go: () => goToSection(failed.sectionId) };
              }}
              build={handedOver}
              withoutRules={{ chosen: ruled.withoutRules, onChange: ruled.chooseWithoutRules }}
              withoutRatings={{ chosen: ratings.withoutRatings, onChange: ratings.chooseWithoutRatings }}
              reference={reference}
              file={source.file}
              fileKind="specification"
              name={name}
              suggested={suggested}
              onName={onName}
              state={state}
              actions={handedActions}
              importButton={importButton}
            />
          </NumberedPart>
        </>
      )}
    </div>
  );
}

type StatusProps = { progress?: ModelProgress; spec: SpecBuildState; sections: readonly SpecSection[]; outcome: SpecOutcome | undefined; focus: Ref<HTMLDivElement>; off: boolean; onStop: () => void; onGoOn: () => void; onProblem: () => void; onDecide: () => void; onSuggestions: () => void; onNotCovered: () => void; onPlan: () => void; onCallAgain: () => void; openDocuments: number; onDocuments: () => void };

type PartReasons = Record<"rules" | "ratings", readonly string[]>;
const PLACES = { rules: { selector: "[data-rules]", title: RULES_TEXT.title }, ratings: { selector: "[data-rating-problem]", title: RATING_READ_TEXT.title } } as const;
const placeOfReason = (reason: string, parts: PartReasons) => (parts.rules.includes(reason) ? PLACES.rules : parts.ratings.includes(reason) ? PLACES.ratings : undefined);

// The places of the reasons. The first one in the page is the problem to go to. The list of the reasons comes last in the page, so it is
// the problem only when nothing before it blocks.
function problemOf(reasons: readonly string[], parts: PartReasons): string {
  return [...new Set(reasons.map((reason) => placeOfReason(reason, parts)?.selector ?? "[data-problem]"))].join(", ") || "[data-problem]";
}

const BOX: Record<Tone, string> = { working: "spec-status--working", waiting: "spec-status--waiting", stop: "banner--stop", open: "banner--unknown-outcome", done: "banner--all-done" };

// The one line that tells the state. It stays in view while the person scrolls, with the button that stops the work.
function Status({ progress, spec, sections, outcome, focus, off, onStop, onGoOn, onProblem, onDecide, onSuggestions, onNotCovered, onPlan, onCallAgain, openDocuments, onDocuments }: StatusProps) {
  const { work, plan, planProblems, build } = spec;
  const counts = countsOf(spec);
  const reasons = outcome?.reasons;
  const notCovered = outcome?.notCovered ?? 0;
  const canGoTo = build !== undefined && !off;
  // The parts that the person compared wait for nothing.
  const toDecide = build === undefined ? 0 : spec.notCheckedCounts.decide - (outcome?.settled?.decide ?? 0);
  const tone = toneOf(buildState(spec, outcome), outcome);
  const steps = stepProgress(spec);
  const percent = work === undefined || steps === null ? null : Math.floor((steps.done / steps.of) * 100);
  const stops = work !== undefined && isBuilding(work) && build !== undefined;
  return (
    <div ref={focus} tabIndex={-1} className="build-status">
      <div className={`banner spec-status ${BOX[tone]}`}>
        <div role="status" aria-label={SPEC_BUILD_TEXT.statusLabel}>
          {work !== undefined ? (
            <WorkingLine
              key={work.startedAt}
              live={false}
              startedAt={work.startedAt}
              progress={progress}
              phaseBelow
              stop={work.step === "plan" || work.step === "divide" || work.step === "list" ? "only" : "keeps"}
              text={(atWork) => `${workText(spec, work, sections, atWork, reasons)}${spec.tryingAgain ? ` ${SPEC_BUILD_TEXT.tryingAgain(spec.tryingAgain)}` : ""}`}
            />
          ) : (
            statusText(spec, counts, outcome)
          )}
        </div>
        {percent !== null && (
          <div className="spec-status__bar">
            <ProgressBar label={SPEC_BUILD_TEXT.bar} percent={percent} />
          </div>
        )}
        {canGoTo && openDocuments > 0 && <p className="compare__note">{SPEC_BUILD_TEXT.documents(openDocuments)}</p>}
        {work !== undefined && <p className="compare__note">{SPEC_BUILD_TEXT.keepOpen}</p>}
        {work !== undefined && <LongestCall calls={spec.openCalls} onAgain={onCallAgain} />}
        <div className="export-row">
          {work !== undefined && (
            <button type="button" className="small-button" onClick={onStop}>
              {stops ? SPEC_BUILD_TEXT.stopBuild : SPEC_BUILD_TEXT.stop}
            </button>
          )}
          {stops && <span className="compare__note">{SPEC_BUILD_TEXT.stopKeeps}</span>}
          {build === undefined && plan !== undefined && work === undefined && (
            <button type="button" className="small-button" onClick={onPlan}>
              {SPEC_PLAN_TEXT.toConfirm}
            </button>
          )}
          {spec.canGoOn && (
            <button type="button" className="small-button" disabled={off} onClick={onGoOn}>
              {SPEC_BUILD_TEXT.goOn}
            </button>
          )}
          {canGoTo && reasons !== undefined && reasons > 0 && (
            <button type="button" className="small-button" onClick={onProblem}>
              {SPEC_BUILD_TEXT.toProblem(reasons)}
            </button>
          )}
          {canGoTo && notCovered > 0 && (
            <button type="button" className="small-button" onClick={onNotCovered}>
              {SPEC_BUILD_TEXT.toNotCovered}
            </button>
          )}
          {canGoTo && toDecide > 0 && (
            <button type="button" className="small-button" onClick={onDecide}>
              {CORRECTION_TEXT.toDecide(toDecide)}
            </button>
          )}
          {canGoTo && openDocuments > 0 && (
            <button type="button" className="small-button" onClick={onDocuments}>
              {SPEC_BUILD_TEXT.toDocuments}
            </button>
          )}
          {canGoTo && openSuggestions(spec) > 0 && (
            <button type="button" className="small-button" onClick={onSuggestions}>
              {SPEC_BUILD_TEXT.toSuggestions}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// The longest call in progress, when it runs for more than LONG_CALL_MS. It is outside the live region, so its minutes do not interrupt a screen reader.
function LongestCall({ calls, onAgain }: { calls: OpenCalls; onAgain: () => void }) {
  const long = useLongCall(calls);
  if (long === undefined) return null;
  const again = () => {
    long.again();
    onAgain();
  };
  return (
    <div className="export-row">
      <span>{SPEC_BUILD_TEXT.longCall(long.minutes, long.title)}</span>
      <button type="button" className="small-button" onClick={again}>
        {SPEC_BUILD_TEXT.callAgain}
      </button>
      <span className="compare__note">{SPEC_BUILD_TEXT.longCallNote}</span>
    </div>
  );
}

function workText(spec: SpecBuildState, work: SpecWork, sections: readonly SpecSection[], atWork: string, reasons = 0): string {
  const { suggest } = spec;
  if (work.step === "divide") return SPEC_BUILD_TEXT.dividing;
  if (work.step === "list") return SPEC_BUILD_TEXT.listing(work.reading.done, work.reading.of, atWork);
  if (work.step === "plan") return SPEC_BUILD_TEXT.planning;
  if (work.step === "suggest" && work.isForRules) return SUGGEST_TEXT.forRules;
  if (work.step === "suggest") {
    const { done, of } = suggest === undefined ? { done: 0, of: 0 } : progressOf(suggest);
    return `${SUGGEST_TEXT.working} ${SUGGEST_TEXT.progress(done, of, atWork)} ${reasons === 0 ? SPEC_BUILD_TEXT.ready : SPEC_BUILD_TEXT.blocked(reasons)}`;
  }
  if (work.step === "sections") {
    const { done, of } = completeOf(spec);
    return SPEC_BUILD_TEXT.buildingAll(done, of, atWork) + readingText(work.reading);
  }
  if (work.step === "read") return `${SPEC_BUILD_TEXT.inProgress}${readingText(work.reading, atWork)}`;
  const title = sections.find(({ id }) => id === work.sectionId)?.title ?? "";
  return work.step === "correct" ? CORRECTION_TEXT.working(work.round, work.n, work.of, title) : SPEC_BUILD_TEXT.building(work.n, work.of, title) + readingText(work.reading);
}

const readingText = (reading: Reading | undefined, atWork?: string) => (reading === undefined ? "" : ` ${SPEC_BUILD_TEXT.reading(reading.done, reading.of, atWork)}`);

// The sections whose text the last run for the missing questions did not read. While the calls run, none of them is lost.
const notReadOf = ({ build, suggest, work }: SpecBuildState) => (work === undefined && build !== undefined && suggest !== undefined && isLastRun(suggest, build.set) ? sectionCount(failedParts(suggest)) : 0);

// The result, then what blocks the import, then what the person can do. A list with no options blocks the import, so it is not
// also one of the faults to check.
function statusText(spec: SpecBuildState, counts: Counts, outcome: SpecOutcome | undefined): string {
  const { plan, planProblems, build } = spec;
  const { reasons = 0, notCovered = 0, openPoints = 0, ruleCheck, settled } = outcome ?? {};
  if (build === undefined) return plan !== undefined ? SPEC_BUILD_TEXT.planReady : planProblems.length > 0 ? SPEC_BUILD_TEXT.noUsablePlan : SPEC_BUILD_TEXT.noPlan;
  const open = openSuggestions(spec);
  const faults = faultsToCheck(spec) - (settled?.faults ?? 0);
  const parts = { decide: spec.notCheckedCounts.decide - (settled?.decide ?? 0), compare: spec.notCheckedCounts.compare - (settled?.compare ?? 0) };
  const actions = [...(faults === 0 ? [] : [CORRECTION_TEXT.canCheck(faults)]), ...(open === 0 ? [] : [SUGGEST_TEXT.canAccept(open)])];
  const notRead = notReadOf(spec);
  const toCheck = parts.decide + parts.compare === 0 ? "" : ` ${CORRECTION_TEXT.notCheckedStatus(parts.decide, parts.compare)}`;
  const added = spec.optionsAdded === undefined ? "" : `${CORRECTION_TEXT.optionsAdded(spec.optionsAdded.question, spec.optionsAdded.count)} `;
  const importWords = `${notCovered === 0 ? "" : ` ${SPEC_BUILD_TEXT.notCovered(notCovered)}`} ${reasons === 0 ? SPEC_BUILD_TEXT.ready : SPEC_BUILD_TEXT.blocked(reasons)}`;
  // What the person must decide comes before the fact that nothing blocks the import.
  const isFirst = reasons === 0 && parts.decide > 0;
  return `${added}${leadText(spec, counts)}${isFirst ? `${toCheck}${importWords}` : importWords}${actions.length === 0 ? "" : ` ${SPEC_BUILD_TEXT.can(actions)}`}${isFirst ? "" : toCheck}${settledCount(settled) === 0 ? "" : ` ${COMPARED_TEXT.status(settledCount(settled))}`}${notRead === 0 ? "" : ` ${SUGGEST_TEXT.notRead(notRead)}`}${ruleCheck === undefined ? "" : ` ${SPEC_BUILD_TEXT.ruleCheck[ruleCheck]}`}${reasons === 0 && openPoints > 0 ? ` ${SPEC_BUILD_TEXT.openPoints(openPoints)}` : ""}`;
}

// How far the build is, for the compare view (Task 17).
export function progressText(spec: SpecBuildState): string {
  const left = !isBuilding(spec.work) && spec.corrections !== undefined ? openFaults(spec.corrections).filter((fault) => !isToDecide(fault)).length : 0;
  return `${leadText(spec, countsOf(spec))}${left === 0 ? "" : ` ${CORRECTION_TEXT.left(left)}`}`;
}

function leadText({ work, stopped, canGoOn, buildsAgain }: SpecBuildState, counts: Counts): string {
  const lead =
    isBuilding(work) ? SPEC_BUILD_TEXT.inProgress : stopped === "person" ? SPEC_BUILD_TEXT.stoppedByPerson : stopped === "failures" ? SPEC_BUILD_TEXT.stoppedByFailures : counts.notRun > 0 || canGoOn ? SPEC_BUILD_TEXT.notComplete : SPEC_BUILD_TEXT.done;
  const again = work === undefined && buildsAgain.length > 0 ? ` ${SPEC_BUILD_TEXT.againLater(buildsAgain.length)}` : "";
  const lost = counts.lost.count === 0 ? "" : ` ${SPEC_BUILD_TEXT.lostParts(counts.lost.count, counts.lost.sections)}`;
  return `${lead} ${SPEC_BUILD_TEXT.counts(counts)}${lost}${again}`;
}

