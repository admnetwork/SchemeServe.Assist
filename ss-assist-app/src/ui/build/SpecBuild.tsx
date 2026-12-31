import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type Ref } from "react";
import { MAX_FAILED_CALLS, MAX_ROUNDS, isToDecide, openFaults } from "../../domain/build/spec-correct-loop";
import { failReasons } from "../../domain/build/acturis-result";
import { HAND_OVER_TEXT, handOver, notInBase } from "../../domain/build/hand-over";
import type { LoadedReference } from "../../domain/build/reference-bundle";
import type { BuiltItem, SectionFailure, SectionState, SkippedPart } from "../../domain/build/spec-build";
import type { LeftOutCondition } from "../../domain/build/spec-compare";
import { testedAnswers, type ConditionRecord } from "../../domain/build/spec-conditions";
import { testWords } from "../../domain/build/spec-fault-words";
import { isOpenSection, itemsOf, specReview, type SpecReview } from "../../domain/build/spec-result";
import { skippedParts, type SkippedParts } from "../../domain/build/spec-rerun";
import { nowInBuild, type NowInBuild } from "../../domain/build/spec-old-note";
import { specRuleNotes, type RuleNote } from "../../domain/build/spec-rule-notes";
import { countOnPage as countOfWarnings } from "../../domain/build/rules/warning-questions";
import type { SpecSection } from "../../domain/build/spec-sections";
import { acceptedOf, isLastRun, progressOf } from "../../domain/build/spec-suggest";
import type { TableSetting } from "../../domain/build/spec-table";
import { ALL_CHECKS } from "../../domain/checks/run-checks";
import type { Question, QuestionSet, TableColumn } from "../../domain/question-set/types";
import { problemText } from "../change-problems";
import { WorkingLine } from "../parts/WorkingLine";
import type { Stage } from "../Proposal";
import { AssistSays } from "../SchemeEditParts";
import { plural } from "../text";
import { BuiltSetView } from "./BuiltSetView";
import { SpecPicturesProvider } from "./SpecPictures";
import { SpecWords, SpecWordsProvider } from "./SpecWords";
import { Disclosure, ReasonForm } from "./choice-parts";
import type { HandOverActions } from "../../jobs/build/useHandOver";
import { HandOverStep } from "./HandOverStep";
import { callFailureText } from "../../jobs/build/spec-calls";
import { CORRECTION_TEXT, LineItem, SpecCorrection, TextList, typeWords, type Line } from "./SpecCorrection";
import type { ModelProgress } from "../../jobs/usage/model-progress";
import { LONG_CALL_MS, type OpenCalls } from "../../jobs/build/open-calls";
import { blocksAgain, completeOf, SectionNotes } from "./SpecSectionNotes";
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
import { NotUsed, PlanStep, SectionText, SPEC_PLAN_TEXT, SpecReadView } from "./SpecPlan";
import { isBuilding, type SpecBuildState, type SpecSource, type Reading, type SpecWork } from "../../jobs/build/useSpecBuild";

// The build of a specification (slice 11 Task 22): the sections, the plan and its Confirm, the state of each section, the
// review, and the hand-over of Task 15. The words of the model have the label "Assist says". A build that the domain code
// did not accept never shows as ready: handOver() gives the one answer.

export const SPEC_BUILD_TEXT = {
  statusLabel: "State of the build",
  noPlan: "No plan yet. Load a reference scheme first if you want one, then make the page plan.",
  dividing: "The model finds the sections of the specification.",
  // Before the plan, for a specification with no heading.
  listing: (done: number, of: number, atWork = "") => `Assist lists the questions in the text of each section, for the page plan: ${plural(done, "section", "sections")} of ${of} complete${atWork}.`,
  planning: "Assist makes the page plan.",
  noUsablePlan: "There is no usable plan.",
  planReady: "The plan is ready. Check it, then confirm it.",
  building: (n: number, of: number, title: string) => `Assist builds section ${n} of ${of}: "${title}".`,
  buildingAll: (done: number, of: number, atWork: string) => `Assist builds the sections: ${done} of ${of} complete${atWork}.`,
  reading: (done: number, of: number, atWork = "") => `Assist also reads the questions in the text, to compare the build with them: ${plural(done, "section", "sections")} of ${of} complete${atWork}.`,
  keepOpen: "Keep this page open. If you close or reload it, or load another file or reference, the build stops and Assist loses its results.",
  inProgress: "The build is in progress.",
  tryingAgain: (count: number) => `The model gave no sign for ${count === 1 ? "one call, so Assist makes that call" : `${count} calls, so Assist makes these calls`} one more time.`,
  done: "The build ended.",
  notComplete: "The build is not complete.",
  stoppedByPerson: "You stopped the build. The results so far stay.",
  stoppedByFailures: `The build stopped, because ${MAX_FAILED_CALLS} calls in a row failed. The results so far stay.`,
  // A count of 0 has no words, but the built sections always have.
  counts: ({ built, notBuilt, failed, notRun, noPage }: Counts) =>
    `${[built === 0 ? "No section built" : `${plural(built, "section", "sections")} built`, ...(notBuilt === 0 ? [] : [`${notBuilt} not built`]), ...(failed === 0 ? [] : [`${failed} failed`]), ...(notRun === 0 ? [] : [`${notRun} not started`])].join(", ")}.${noPage === 0 ? "" : ` ${plural(noPage, "section is", "sections are")} on no page.`}`,
  lostParts: (count: number, sections: number) => `${plural(count, "part", "parts")} of ${plural(sections, "section", "sections")} ${count === 1 ? "is" : "are"} not in the build. "What to check" names ${sections === 1 ? "the section" : "the sections"}.`,
  blocked: (count: number) => `${plural(count, "problem blocks", "problems block")} the import.`,
  ready: "Nothing blocks the import.",
  againLater: (count: number) => `${plural(count, "section needs", "sections need")} one more call. Go on with the build to make ${count === 1 ? "it" : "them"}.`,
  can: (actions: readonly string[]) => `You can ${actions.join(", and ")}.`,
  documents: (count: number) => `${plural(count, "decision about the documents is", "decisions about the documents are")} open. ${count === 1 ? "It does" : "They do"} not block the import.`,
  toDocuments: "Go to the documents",
  toProblem: (count: number) => (count === 1 ? "Go to the problem" : "Go to the first problem"),
  toSuggestions: "Go to the suggestions",
  longCall: (minutes: number, title?: string) => `The longest call${title === undefined ? "" : `, for the section "${title}",`} has run for ${plural(minutes, "minute", "minutes")}.`,
  longCallNote: "A call can take more than 5 minutes. If you stop it, Assist makes only this call again. The other calls go on, and all results stay.",
  callAgain: "Stop this call and make it again",
  stop: "Stop",
  goOn: "Go on with the build",
  runAgain: "Run again",
  runAgainNote: "The corrections of the build then start from zero.",
  setBack: "Undo my answer",
  sections: "Sections",
  sectionsLead: "To make another plan, load the specification again. That removes this build.",
  states: { built: "Built", "built-in-part": "Built in part", "not-built": "Not built", failed: "Failed", "not-run": "Not started", running: "In progress" },
  open: "The model did not build this part of the section:",
  lostQuestions: "The build does not have these questions of the section:",
  lostUnknown: "The build does not have the questions of this section. Assist has no list of them, so read the section in the specification.",
  leftOutConditions: "The build does not have these conditions of the specification. Each question always shows:",
  leftOutCondition: (text: string, words: string) => `"${text}"${words === "" ? "" : `. The specification says: "${words}"`}`,
  skipped: "Assist did not use these parts of the section. Compare them with the specification:",
  firstStays: {
    failed: "Assist built this section again, but the call failed. The first result stays.",
    "not-better": "Assist built this section again, but the new result is not better. The first result stays.",
  },
  goOnFirst: "Go on with the build first. After that, you can run this section again.",
  inPart: "Sections that are built in part",
  inPartLead: "The build does not have some parts that the model gave for these sections. The row of the section lists them. You can run the section again. These points do not block the import.",
  inPartItem: (title: string, count: number) => `"${title}": ${plural(count, "part is", "parts are")} not in the build. `,
  toSection: (title: string) => `Go to the section "${title}"`,
  partsNotChecked: "Assist has a fault, so it did not list the parts of the build that it cannot check. Compare the build with the specification.",
  conditionsNotChecked: "Assist has a fault, so it did not check which conditions of the specification the build does not have. Compare the conditions with the specification.",
  oldNote: "A correction changed this after the model gave the note above, so the note can be out of date. The build has this now:",
  changedLater: `Assist also changed this section. See "${CORRECTION_TEXT.changed}".`,
  unreadable: "The model gave a reply that Assist cannot read.",
  empty: "The model built no part of the section, and it gave no reason.",
  checkFailed: (titles: readonly string[]) => `Assist did not use the changes, because these checks then fail: ${titles.join(" ")}`,
  review: "What to check",
  tables: "Settings of the new tables",
  tablesLead: "A suggestion comes from Assist, because the specification did not give the value. Change it in SchemeServe after the import if it is not correct.",
  specification: "from the specification",
  suggestion: "suggestion of Assist",
  givenOptions: "(you gave these options)",
  refusedOptions: (question: string, options: readonly string[]) => `This section also gives the ${options.length === 1 ? "answer" : "answers"} ${options.join(", ")} for "${question}". You gave the options of that list, so Assist did not add ${options.length === 1 ? "it" : "them"}.`,
  addedOptions: "Options that a section added to a question of an earlier section or of the base question set",
  otherPages: "Items that are not on the page of the plan",
  notInBase: "Pages of the reference scheme that its bundle does not hold, so they are not in the base",
  addedColumns: "Columns that a section added to a table of an earlier section or of the base question set",
  emptyPages: "Pages with no question",
  conditions: "Questions that show only for some answers",
  conditionsLead: "SchemeServe hides each of these for each other answer, and it then needs no answer. Compare them with the specification.",
  openConditions: "Conditions that Assist did not build",
  lostConditions: "Conditions of a question that Assist does not know",
  lostConditionsLead: "Assist cannot say which question each of these is for, so that question always shows. Look for a question of the section that is required and must not be. Make it optional and add its condition in SchemeServe after the import. These points do not block the import.",
  openConditionsLead: "Each of these questions always shows, and a person can leave it empty. These points do not block the import. Add the condition in SchemeServe after the import.",
  ruleNotes: "SchemeServe rules that the build does not follow",
  ruleNotesLead: "These points do not block the import. SchemeServe accepts them. Change them in SchemeServe after the import if you do not want them.",
  nothingToCheck: "The build has no section that is built in part, no new table, no column or option on an earlier question, no item on another page, no page without a question, no condition, and no point about the SchemeServe rules.",
  setLead: "These are all the pages of the new question set: the pages that the build started from, and the pages that Assist built.",
  onPage: (count: number) => (count === 0 ? "The specification gave no question to this page." : `The specification gave ${plural(count, "question", "questions")} to this page.`),
  acceptedOnPage: (count: number) => (count === 0 ? "" : ` You accepted ${plural(count, "suggested question", "suggested questions")} for this page.`),
  warningsOnPage: (count: number) => (count === 0 ? "" : ` The warnings of the specification gave ${plural(count, "question", "questions")} to this page.`),
  accepted: "Questions that you accepted",
  acceptedFor: (text: string, title: string, rule: string) => `"${text}" is in the build because you accepted it. The section "${title}" needs the answer. From the specification: "${rule}"`,
  alsoFor: (title: string, rule: string) => ` The section "${title}" needs it too: "${rule}"`,
  baseFails: "The reference scheme does not pass these checks. They block the import of the build. Correct the scheme and export it again, or remove the reference.",
  referenceLead:
    "Load the bundle of a scheme that Assist exported. The build then starts from its whole question set, with each page, question, trigger, and risk group of the bundle. It copies no rule, endorsement, document, or rating. SchemeServe starts a charge with no source column with a cover of 0, so the new scheme needs its own rating. The build also uses its category, insurers, and settings. The model gets the page titles and the form names. A change of the reference removes the plan and each built section, so load it first.",
} as const;

// The condition in words: "MooringName shows when MooredYN is Yes."
function conditionText(record: ConditionRecord): string {
  const tests = testedAnswers(record).map((tested) => `${tested.question} is ${testWords(tested)}`);
  return `${record.target.trim() === "" ? "A question" : record.target} shows when ${tests.join(" and ")}.`;
}

const recordText = (record: ConditionRecord) => `${conditionText(record)}${record.state === "built" ? "" : ` Not built: ${record.reason}`}`;

// notBuilt counts the sections of the plan that gave no question or that the person left out. noPage counts the sections that the
// plan put on no page.
// lost has the parts of a reply that are not in the build, and the count of their sections.
type Counts = { lost: { count: number; sections: number }; built: number; notBuilt: number; failed: number; notRun: number; noPage: number };

function sectionsOf({ build }: SpecBuildState): SectionState[] {
  return build === undefined ? [] : build.pages.flatMap((page) => page.sections);
}

function lostOf(build: SpecBuildState["build"]): Counts["lost"] {
  const parts = build === undefined ? [] : skippedParts(build);
  return { count: parts.reduce((sum, { count }) => sum + count, 0), sections: parts.length };
}

function countsOf(spec: SpecBuildState): Counts {
  const { build, plan, leftOut } = spec;
  if (build === undefined || plan === undefined) return { lost: lostOf(build), built: 0, notBuilt: 0, failed: 0, notRun: 0, noPage: 0 };
  const count = (state: SectionState["state"]) => sectionsOf(spec).filter((section) => section.state === state && (!isOpenSection(section) || leftOut[section.sectionId] === undefined)).length;
  const [built, failed, notRun] = [count("built"), count("failed"), count("not-run")];
  return { lost: lostOf(build), built, failed, notRun, notBuilt: sectionsOf(spec).length - built - failed - notRun, noPage: plan.notUsed.length };
}

// The loop strip of the panel for a specification.
export function specStages(spec: SpecBuildState): Stage[] {
  const { plan, build, work } = spec;
  const counts = countsOf(spec);
  const isDone = build !== undefined && !isBuilding(work) && !spec.canGoOn && counts.failed + counts.notRun === 0;
  const act = work?.step === "divide" ? "finding the sections" : work?.step === "list" ? `reading the text, ${work.reading.done} of ${work.reading.of} complete` : work?.step === "plan" ? "planning" : work?.step === "correct" ? `correcting, round ${work.round} of at most ${MAX_ROUNDS}` : work?.step === "section" ? `building ${work.n} of ${work.of}` : work?.step === "sections" ? `building, ${completeOf(spec).done} of ${completeOf(spec).of} complete` : work?.step === "read" ? `reading the text, ${work.reading.done} of ${work.reading.of} complete` : isDone ? "built" : build !== undefined ? "not complete" : plan !== undefined ? "plan ready" : "not started";
  return [
    { name: "Load", status: `${plural(spec.sections.length, "section", "sections")} read`, done: true, current: false },
    { name: "Act", status: act, done: isDone, current: true },
    { name: "Apply", status: "nothing to apply", done: false, current: false },
  ];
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

function BuildSteps({ source, spec, reference, reading, name, suggested, onName, actions, importButton, progress, rules, onDocuments, onRatings }: Props) {
  const { plan, planProblems, build, work, result, base, sections, division } = spec;
  // The next plan first needs the call that finds the sections.
  const needsSections = source.read.startOnly && (division?.by !== "model" || division.failedParts > 0);
  // The person can use the build while the last calls only suggest questions.
  const building = isBuilding(work);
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
  const state = useMemo(
    () => (result === undefined || handedOver === undefined ? undefined : handOver({ result: { ...result, build: handedOver }, stopped: false, running: building, reading, schemeName: name, reference, fileKind: "specification", lost: lostOf(build) })),
    [result, handedOver, build, building, reading, name, reference],
  );
  const baseFails = useMemo(() => (reference === undefined ? [] : failReasons(base).reasons), [reference, base]);
  const missing = useMemo(() => (reference === undefined ? [] : notInBase(reference)), [reference]);
  // The set with the accepted suggestions.
  const set = result?.build.set;
  const review = useMemo(() => (build === undefined ? undefined : specReview(set === undefined ? build : { ...build, set }, base)), [build, set, base]);
  const notes = useMemo(() => (build === undefined ? [] : specRuleNotes(build)), [build]);
  return (
    <div ref={top} className="build-steps">
      <Status progress={progress} spec={spec} sections={sections} reasons={state?.reasons.length} focus={status} off={off} onStop={then(spec.stop)} onGoOn={then(spec.goOn)} onProblem={() => goTo(problemOf(state?.reasons ?? [], partReasons))} openDocuments={openWork(documents.review).decisions.length} onDocuments={() => goTo("[data-documents]")} onDecide={() => goTo("[data-to-decide]")} onSuggestions={() => goTo("[data-suggestions]")} onCallAgain={() => status.current?.focus()} />
      <SpecReadView source={source} division={division} />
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
            <button type="button" className={plan === undefined ? "primary-button primary-button--small" : "small-button"} disabled={off} onClick={then(spec.makePlan)}>
              {plan === undefined && planProblems.length === 0 ? SPEC_PLAN_TEXT.make : SPEC_PLAN_TEXT.again}
            </button>
            {reading && <span className="mapping-row__source">{HAND_OVER_TEXT.reading}</span>}
          </div>
        </section>
      )}
      {build === undefined && plan !== undefined && <PlanStep plan={plan} sections={sections} base={base} asks={spec.leftOutAsks} against={spec.askedAgainst} noAsk={spec.noAsks} readsLeft={spec.readsLeft} placed={spec.placed} unclearItems={spec.unclearItems} off={off} onConfirm={then(spec.confirm)} />}
      {build !== undefined && plan !== undefined && result !== undefined && state !== undefined && handedOver !== undefined && review !== undefined && (
        <>
          <SectionList spec={spec} conditions={review.conditions} sections={sections} off={off} onRunAgain={(id) => then(() => spec.runAgain(id))()} onRules={() => goTo("[data-rules]")} />
          <SpecAskedTwice groups={spec.askedTwice.groups} sections={sections} off={off} isRead={{ rules: ruled.review.units.length > 0, rates: (ratings.reading.read?.groups.length ?? 0) > 0 }} onKeep={spec.keepOne} />
          {spec.corrections !== undefined && <SpecCorrection corrections={spec.corrections} twice={spec.askedTwice.groups} sections={sections} off={off} canCorrectAgain={spec.canCorrectAgain} onCorrectAgain={then(spec.correctAgain)} canReadAgain={spec.canReadAgain} onReadAgain={then(spec.readAgain)} onAddOptions={addOptions} />}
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
          <Review review={review} notes={notes} sections={sections} inPart={skippedParts(build)} onSection={(sectionId) => goTo([...(top.current?.querySelectorAll<HTMLElement>("[data-section]") ?? [])].find((one) => one.dataset.section === sectionId))} />
          <BuiltSetView build={handedOver} lead={SPEC_BUILD_TEXT.setLead} noteOf={(pageId) => SPEC_BUILD_TEXT.onPage(countOnPage(spec, pageId)) + SPEC_BUILD_TEXT.acceptedOnPage(result.suggested.added.filter(({ table, page }) => table === null && page === pageId).length) + SPEC_BUILD_TEXT.warningsOnPage(ruled.withoutRules ? 0 : countOfWarnings(handedOver.set, ruled.review.withWarnings.added, pageId))} />
          <SpecRules rules={canRead(ratings.reading.work)} prices={prices} calls={handed.calls} progress={progress} />
          <SpecRatings ratings={ratings} isReady={canRead(ruled.review.match.work).isReady} progress={progress} gone={spec.askedTwice.names} ruleOf={ruleOf} onUnsent={onUnsentRatings} />
          <DocumentsReview review={documents} withoutRules={ruled.withoutRules} download={actions.download} />
          <HandOverStep lastLook={!ruled.withoutRules && <RulesLastLook review={ruled.review} insurers={ruled.insurers} />} partOf={(reason) => {
              const place = placeOfReason(reason, partReasons);
              return place && { title: place.title, go: () => goTo(place.selector) };
            }} build={handedOver} withoutRules={{ chosen: ruled.withoutRules, onChange: ruled.chooseWithoutRules }} withoutRatings={{ chosen: ratings.withoutRatings, onChange: ratings.chooseWithoutRatings }} reference={reference} file={source.file} fileKind="specification" name={name} suggested={suggested} onName={onName} state={state} actions={handedActions} importButton={importButton} />
        </>
      )}
    </div>
  );
}

function countOnPage(spec: SpecBuildState, pageId: string | null): number {
  return sectionsOf(spec).flatMap(itemsOf).filter((item) => (item.kind === "question" || item.kind === "table") && item.pageId === pageId && !spec.askedTwice.names.has(item.formName)).length;
}

type StatusProps = { progress?: ModelProgress; spec: SpecBuildState; sections: readonly SpecSection[]; reasons: number | undefined; focus: Ref<HTMLDivElement>; off: boolean; onStop: () => void; onGoOn: () => void; onProblem: () => void; onDecide: () => void; onSuggestions: () => void; onCallAgain: () => void; openDocuments: number; onDocuments: () => void };

type PartReasons = Record<"rules" | "ratings", readonly string[]>;
const PLACES = { rules: { selector: "[data-rules]", title: RULES_TEXT.title }, ratings: { selector: "[data-rating-problem]", title: RATING_READ_TEXT.title } } as const;
const placeOfReason = (reason: string, parts: PartReasons) => (parts.rules.includes(reason) ? PLACES.rules : parts.ratings.includes(reason) ? PLACES.ratings : undefined);

// The places of the reasons. The first one in the page is the problem to go to. The list of the reasons comes last in the page, so it is
// the problem only when nothing before it blocks.
function problemOf(reasons: readonly string[], parts: PartReasons): string {
  return [...new Set(reasons.map((reason) => placeOfReason(reason, parts)?.selector ?? "[data-problem]"))].join(", ") || "[data-problem]";
}

// The one line that tells the state. It stays in view while the person scrolls, with the button that stops the work.
function Status({ progress, spec, sections, reasons, focus, off, onStop, onGoOn, onProblem, onDecide, onSuggestions, onCallAgain, openDocuments, onDocuments }: StatusProps) {
  const { work, plan, planProblems, build } = spec;
  const counts = countsOf(spec);
  const canGoTo = build !== undefined && !off;
  const hasToDecide = build !== undefined && spec.notCheckedCounts.decide > 0;
  const isStop = build === undefined ? planProblems.length > 0 : reasons !== 0;
  return (
    <div ref={focus} tabIndex={-1} className="build-status">
      <div className={`banner spec-status ${work !== undefined || (plan === undefined && planProblems.length === 0) ? "spec-status--working" : isStop ? "banner--stop" : hasToDecide ? "banner--unknown-outcome" : "banner--all-done"}`}>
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
            statusText(spec, counts, reasons)
          )}
        </div>
        {canGoTo && openDocuments > 0 && <p className="compare__note">{SPEC_BUILD_TEXT.documents(openDocuments)}</p>}
        {work !== undefined && <p className="compare__note">{SPEC_BUILD_TEXT.keepOpen}</p>}
        {work !== undefined && <LongestCall calls={spec.openCalls} onAgain={onCallAgain} />}
        <div className="export-row">
          {work !== undefined && (
            <button type="button" className="small-button" onClick={onStop}>
              {SPEC_BUILD_TEXT.stop}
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
          {canGoTo && hasToDecide && (
            <button type="button" className="small-button" onClick={onDecide}>
              {CORRECTION_TEXT.toDecide(spec.notCheckedCounts.decide)}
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
  const open = useSyncExternalStore(calls.subscribe, calls.get);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const longest = open.reduce<(typeof open)[number] | undefined>((first, call) => (first === undefined || call.startedAt < first.startedAt ? call : first), undefined);
  if (longest === undefined || now - longest.startedAt <= LONG_CALL_MS) return null;
  const again = () => {
    longest.again();
    onAgain();
  };
  return (
    <div className="export-row">
      <span>{SPEC_BUILD_TEXT.longCall(Math.floor((now - longest.startedAt) / 60_000), longest.title)}</span>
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
    return `${SUGGEST_TEXT.working} ${SUGGEST_TEXT.progress(done, of, atWork)} ${reasons === 0 ? SUGGEST_TEXT.ready : SPEC_BUILD_TEXT.blocked(reasons)}`;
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

const openSuggestions = ({ suggest }: SpecBuildState) => (suggest?.suggestions.length ?? 0) - acceptedOf(suggest).length;

// The result, then what blocks the import, then what the person can do. A list with no options blocks the import, so it is not
// also one of the faults to check.
function statusText(spec: SpecBuildState, counts: Counts, reasons = 0): string {
  const { plan, planProblems, build } = spec;
  if (build === undefined) return plan !== undefined ? SPEC_BUILD_TEXT.planReady : planProblems.length > 0 ? SPEC_BUILD_TEXT.noUsablePlan : SPEC_BUILD_TEXT.noPlan;
  const open = openSuggestions(spec);
  const faults = spec.corrections === undefined ? 0 : openFaults(spec.corrections).filter((fault) => !fault.id.startsWith("no-options:") && !isToDecide(fault)).length;
  const actions = [...(faults === 0 ? [] : [CORRECTION_TEXT.canCheck(faults)]), ...(open === 0 ? [] : [SUGGEST_TEXT.canAccept(open)])];
  const notRead = spec.suggest !== undefined && isLastRun(spec.suggest, build.set) ? sectionCount(failedParts(spec.suggest)) : 0;
  const parts = spec.notCheckedCounts;
  const toCheck = parts.decide + parts.compare === 0 ? "" : ` ${CORRECTION_TEXT.notCheckedStatus(parts.decide, parts.compare)}`;
  const added = spec.optionsAdded === undefined ? "" : `${CORRECTION_TEXT.optionsAdded(spec.optionsAdded.question, spec.optionsAdded.count)} `;
  const importWords = ` ${reasons === 0 ? SPEC_BUILD_TEXT.ready : SPEC_BUILD_TEXT.blocked(reasons)}`;
  // What the person must decide comes before the fact that nothing blocks the import.
  const isFirst = reasons === 0 && parts.decide > 0;
  return `${added}${leadText(spec, counts)}${isFirst ? `${toCheck}${importWords}` : importWords}${actions.length === 0 ? "" : ` ${SPEC_BUILD_TEXT.can(actions)}`}${isFirst ? "" : toCheck}${notRead === 0 ? "" : ` ${SUGGEST_TEXT.notRead(notRead)}`}`;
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

function SectionList({ spec, conditions, sections, off, onRunAgain, onRules }: { spec: SpecBuildState; conditions: readonly ConditionRecord[]; sections: readonly SpecSection[]; off: boolean; onRunAgain: (sectionId: string) => void; onRules: () => void }) {
  const id = useId();
  const { build, plan, leftOut, leaveOut, work, result } = spec;
  if (build === undefined || plan === undefined) return null;
  const byId = new Map(sections.map((section) => [section.id, section]));
  // Also a section that can still build something in this run.
  const builtIds = new Set((spec.build?.pages ?? []).flatMap((page) => page.sections).flatMap(({ sectionId, state }) => (state === "built" || (state === "not-run" && spec.leftOut[sectionId] === undefined) ? [sectionId] : [])));
  const given = new Set(spec.corrections?.given.map(({ name }) => name));
  const running = work?.step === "section" ? [work.sectionId] : work?.step === "sections" ? [...work.running, ...spec.buildsAgain.map(({ sectionId }) => sectionId)] : [];
  // The questions that Assist changed after the sections. "Changed by Assist" lists each of them (SpecCorrection.tsx).
  const leftOutLines = spec.leftOutConditions;
  const changed = new Set([...(spec.corrections?.texts ?? []), ...(spec.corrections?.moves ?? []), ...(spec.corrections?.required ?? []), ...(spec.corrections?.changes ?? [])].map(({ sectionId }) => sectionId));
  return (
    <section className="export-card" aria-labelledby={id}>
      <h2 id={id} className="export-card__title">
        {SPEC_BUILD_TEXT.sections}
      </h2>
      <p className="compare__note">{SPEC_BUILD_TEXT.sectionsLead}</p>
      {spec.conditionsNotChecked && <p className="banner banner--unknown-outcome">{SPEC_BUILD_TEXT.conditionsNotChecked}</p>}
      {spec.partsNotChecked && <p className="banner banner--unknown-outcome">{SPEC_BUILD_TEXT.partsNotChecked}</p>}
      <ul className="build-list" aria-label="Pages of the build">
        {build.pages.map((page) => {
          const open = page.sections.filter((section) => isOpenSection(section) && leftOut[section.sectionId] === undefined).map(({ sectionId }) => sectionId);
          return (
            <li key={page.title} aria-label={page.title}>
              <h3 className="export-card__label">{page.title}</h3>
              <ul className="mapping-list" aria-label={`Sections of ${page.title}`}>
                {page.sections.map((state) => {
                  const section = byId.get(state.sectionId);
                  return (
                    section && (
                      <SectionRow
                        key={state.sectionId}
                        section={section}
                        state={state}
                        asked={spec.asked?.sections.find(({ sectionId }) => sectionId === state.sectionId)?.items.map(({ text }) => text) ?? []}
                        leftOut={leftOutLines.filter(({ sectionId }) => sectionId === state.sectionId)}
                        set={build.set}
                        withOptions={given}
                        changedLater={changed.has(state.sectionId)}
                        nowTexts={running.includes(state.sectionId) ? [] : oldNoteTexts(state, spec.corrections)}
                        openConditions={conditions.filter((record) => record.sectionId === state.sectionId && record.state === "not-built")}
                        running={running.includes(state.sectionId)}
                        notes={<SectionNotes spec={spec} state={state} running={running.includes(state.sectionId)} titleOf={(sectionId) => byId.get(sectionId)?.title ?? sectionId} />}
                        off={off}
                        cannotRun={state.state === "built" ? !spec.canBuildAgain : blocksAgain(spec, state).length > 0}
                        firstStays={spec.firstStays?.sectionId === state.sectionId ? SPEC_BUILD_TEXT.firstStays[spec.firstStays.why] : undefined}
                        given={isOpenSection(state) ? leftOut[state.sectionId] : undefined}
                        onReason={(reason) => leaveOut([state.sectionId], reason)}
                        onRunAgain={() => onRunAgain(state.sectionId)}
                      />
                    )
                  );
                })}
              </ul>
              {!off && open.length > 1 && <ReasonForm of={`the ${open.length} open sections of ${page.title}`} onReason={(reason) => leaveOut(open, reason)} />}
            </li>
          );
        })}
      </ul>
      <NotUsed plan={plan} sections={sections} asks={spec.leftOutAsks} against={spec.askedAgainst} noAsk={spec.noAsks} placed={spec.placed} unclearItems={spec.unclearItems} built={builtIds} closed onRules={onRules} />
      <TextList title={SPEC_BUILD_TEXT.accepted} texts={(result?.suggested.added ?? []).map(({ text, sectionId, quote, more = [] }) => [SPEC_BUILD_TEXT.acceptedFor(text, byId.get(sectionId)?.title ?? "", quote), ...more.map((place) => SPEC_BUILD_TEXT.alsoFor(byId.get(place.sectionId)?.title ?? "", place.quote))].join(""))} />
    </section>
  );
}

// What the build has now for a question that the old note of a section names.
function nowTexts({ text, shows, required, type, options = [], isRemoved }: NowInBuild): string[] {
  if (isRemoved) return [`The build does not have "${text}".`];
  return [
    ...(type === undefined ? [] : [`"${text}" has ${typeWords(type)} as its answer${options.length === 0 ? "" : `, with the answers ${options.join(", ")}`}.`]),
    ...(shows === undefined ? [] : [shows === null ? `"${text}" always shows.` : `"${text}" shows only when ${shows}.`]),
    ...(required === undefined ? [] : [`"${text}" is ${required ? "required" : "optional"}.`]),
  ];
}
// The lines for the note of a section. A fault of this check must not hide the row. The row also has the general line (changedLater),
// because a note can name a question in words that code does not find.
function oldNoteTexts(state: SectionState, corrections: SpecBuildState["corrections"]): string[] {
  const note = state.state === "built" ? state.notBuilt : state.state === "not-built" ? state.reason : null;
  if (note === null || corrections === undefined) return [];
  try {
    return nowInBuild(note, state.sectionId, corrections).flatMap(nowTexts);
  } catch {
    return [];
  }
}

type RowProps = { section: SpecSection; state: SectionState; asked: readonly string[]; leftOut: readonly LeftOutCondition[]; set: QuestionSet; withOptions: ReadonlySet<string>; changedLater: boolean; nowTexts: readonly string[]; openConditions: readonly ConditionRecord[]; running: boolean; notes: ReactNode; off: boolean; cannotRun: boolean; firstStays: string | undefined; given: string | undefined; onReason: (reason: string | undefined) => void; onRunAgain: () => void };

// withOptions has the names of the questions with options of the person.
// given is the reason of the person for a section that the build leaves out. A section that is built in full keeps its result, so it has
// no "Run again". firstStays says why the last "Run again" of a section that is built in part changed nothing. cannotRun turns "Run again" off, and notes then says why.
function SectionRow({ section, state, asked, leftOut, set, withOptions, changedLater, nowTexts: now, openConditions, running, notes, off, cannotRun, firstStays, given, onReason, onRunAgain }: RowProps) {
  const reason = useRef<HTMLInputElement>(null);
  const setBack = useRef<HTMLButtonElement>(null);
  // The form and the button replace each other, so the focus goes to the one that comes.
  const used = useRef(false);
  useEffect(() => {
    if (used.current) (reason.current ?? setBack.current)?.focus();
    used.current = false;
  }, [given]);
  const give = (value: string | undefined) => {
    used.current = true;
    onReason(value);
  };
  const { title } = section;
  const isInPart = state.state === "built" && state.skipped !== undefined;
  const shown = running ? "running" : given !== undefined ? "not-built" : isInPart ? "built-in-part" : state.state;
  const tone = shown === "built" ? "matched" : shown === "not-built" || shown === "built-in-part" ? "choice" : shown === "failed" ? "unresolved" : "";
  const items = itemsOf(state);
  const isProblem = !running && given === undefined && isOpenSection(state);
  const hasNote = (!running && state.state === "not-built") || (state.state === "built" && (state.notBuilt !== null || isInPart));
  return (
    <li className={`mapping-row${tone === "" ? "" : ` mapping-row--${tone}`}`} aria-label={title}>
      <div className="mapping-row__head">
        <span className="mapping-row__name" tabIndex={isProblem || isInPart ? -1 : undefined} data-section={section.id} data-problem={isProblem ? "" : undefined}>
          {title}
        </span>
        <span className={`mapping-pill${tone === "" ? "" : ` mapping-pill--${tone}`}`}>{SPEC_BUILD_TEXT.states[shown]}</span>
      </div>
      {!running && state.state === "failed" && <FailureText failure={state.failure} />}
      {!running && state.state === "failed" && <NoteList lead={asked.length === 0 ? SPEC_BUILD_TEXT.lostUnknown : SPEC_BUILD_TEXT.lostQuestions} texts={asked.map((text) => ({ text, words: { sectionId: section.id, about: [text] }, of: text }))} />}
      {state.state === "built" && state.skipped !== undefined && <NoteList lead={SPEC_BUILD_TEXT.skipped} texts={state.skipped.map(skippedText)} />}
      {!running && firstStays !== undefined && <p className="error">{firstStays}</p>}
      {!off && isInPart && cannotRun && <p className="compare__note">{SPEC_BUILD_TEXT.goOnFirst}</p>}
      {!running && state.state === "not-built" && <AssistSays text={state.reason} shortFor={title} />}
      {state.state === "built" && state.notBuilt !== null && (
        <>
          <p className="compare__note">{SPEC_BUILD_TEXT.open}</p>
          <AssistSays text={state.notBuilt} shortFor={title} />
        </>
      )}
      {hasNote && now.length > 0 && <NoteList lead={SPEC_BUILD_TEXT.oldNote} texts={now} />}
      {hasNote && changedLater && <p className="compare__note">{SPEC_BUILD_TEXT.changedLater}</p>}
      {!running &&
        refusedTexts(state).map((text) => (
          <p key={text} className="compare__note">
            {text}
          </p>
        ))}
      {notes}
      {openConditions.map((record) => (
        <p key={record.id} className="compare__note">
          {recordText(record)}
        </p>
      ))}
      {!running && leftOut.length > 0 && <NoteList lead={SPEC_BUILD_TEXT.leftOutConditions} texts={leftOut.map(({ itemId, text, words }) => ({ text: SPEC_BUILD_TEXT.leftOutCondition(text, words), words: { sectionId: section.id, about: [itemId], quotes: [words] }, of: text }))} />}
      {items.length > 0 && (
        <Disclosure label={`the ${plural(items.length, "built item", "built items")}`} of={title}>
          {() => (
            <ul className="build-limits">
              {items.map((item, index) => (
                <li key={index}>
                  {itemText(item, set, withOptions)}
                  {item.kind !== "page" && <SpecWords target={{ sectionId: item.sectionId, about: [item.kind === "column" ? `${item.formName}_${item.column}` : item.formName] }} of={itemText(item, set, withOptions)} />}
                </li>
              ))}
            </ul>
          )}
        </Disclosure>
      )}
      <SectionText section={section} />
      {!off && given === undefined && (state.state === "failed" || state.state === "not-built" || isInPart) && (
        <div className="export-row">
          <button type="button" className="small-button" disabled={cannotRun} aria-label={`${SPEC_BUILD_TEXT.runAgain}: ${title}`} onClick={onRunAgain}>
            {SPEC_BUILD_TEXT.runAgain}
          </button>
          <span className="mapping-row__source">{SPEC_BUILD_TEXT.runAgainNote}</span>
        </div>
      )}
      {!off && given === undefined && isOpenSection(state) && <ReasonForm of={title} onReason={give} input={reason} />}
      {given !== undefined && (
        <div className="export-row">
          <span className="mapping-row__source">{`Reason: ${given}`}</span>
          <button ref={setBack} type="button" className="small-button" disabled={off} aria-label={`${SPEC_BUILD_TEXT.setBack}: ${title}`} onClick={() => give(undefined)}>
            {SPEC_BUILD_TEXT.setBack}
          </button>
        </div>
      )}
    </li>
  );
}

// The answers that Assist did not add to a list whose options the person gave, in one text for each question.
function refusedTexts(state: SectionState): string[] {
  const refused = "refused" in state ? (state.refused ?? []) : [];
  return [...new Set(refused.map(({ question }) => question))].map((question) => SPEC_BUILD_TEXT.refusedOptions(question, refused.filter((one) => one.question === question).map(({ option }) => option)));
}

function failureTexts(failure: SectionFailure): string[] {
  switch (failure.kind) {
    case "call-failed":
      return [callFailureText(failure)];
    case "unreadable":
      return [SPEC_BUILD_TEXT.unreadable];
    case "empty-reply":
      return [SPEC_BUILD_TEXT.empty];
    case "check-failed":
      return [SPEC_BUILD_TEXT.checkFailed(failure.checkIds.map((id) => ALL_CHECKS.find((check) => check.id === id)?.title ?? id))];
    case "not-applied":
      if (failure.skipped !== undefined && failure.skipped.length > 0) return failure.skipped.map(skippedText);
      return failure.operations.map(({ index, problems }) => `Change ${index + 1}: ${problems.map(problemText).join(" ")}`);
  }
}

const PART_WORDS: Readonly<Record<SkippedPart["what"], string>> = { page: "The page", question: "The question", table: "The table", column: "The question of a table", answer: "The answer", condition: "The condition" };

function skippedText({ what, text, problems, checkIds }: SkippedPart): string {
  const why = checkIds !== undefined ? failureTexts({ kind: "check-failed", checkIds }) : problems.length > 0 ? problems.map(problemText) : [what === "condition" ? "It names a question that the reply gives two times, or that Assist did not use." : "It is for a question that Assist did not use, or that the reply gives two times."];
  return `${PART_WORDS[what]} "${text}". ${[...new Set(why)].join(" ")}`;
}

function NoteList({ lead, texts }: { lead: string; texts: readonly (string | Line)[] }) {
  return (
    <>
      <p className="compare__note">{lead}</p>
      {texts.length > 0 && (
        <ul className="build-limits" aria-label={lead}>
          {texts.map((line, index) => (
            <LineItem key={index} line={line} />
          ))}
        </ul>
      )}
    </>
  );
}

function FailureText({ failure }: { failure: SectionFailure }) {
  return (
    <>
      {failureTexts(failure).map((text) => (
        <p key={text} className="error">
          {text}
        </p>
      ))}
    </>
  );
}

function controlText({ text, formName, controlType, options }: Question | TableColumn, isGiven = false): string {
  const answers = (options ?? []).map(({ value }) => value).join(", ");
  return `"${text ?? ""}" (${formName ?? ""}, ${controlType ?? ""})${answers === "" ? "" : `, with the answers: ${answers}${isGiven ? ` ${SPEC_BUILD_TEXT.givenOptions}` : ""}`}`;
}

// One built item, with the values of the built set.
function itemText(item: BuiltItem, set: QuestionSet, withOptions: ReadonlySet<string>): string {
  const onPage = (pageId: string) => `on the page "${set.questionPages.find((page) => page.questionPageId === pageId)?.pageTitle ?? pageId}"`;
  if (item.kind === "page") return `New page "${set.questionPages.find((page) => page.questionPageId === item.pageId)?.pageTitle ?? item.pageId}"`;
  const question = set.questionPages.flatMap((page) => page.questions).find(({ formName }) => formName === item.formName);
  if (question === undefined) return item.formName;
  if (item.kind === "option") return `Option "${item.key}" of the question ${item.formName}`;
  if (item.kind === "question") return `Question ${controlText(question, withOptions.has(item.formName))}, ${onPage(item.pageId)}`;
  if (item.kind === "table") return `Table ${controlText(question)}, ${onPage(item.pageId)}`;
  const column = question.columns.find(({ formName }) => formName === item.column);
  return `Column of the table ${item.formName}: ${column === undefined ? item.column : controlText(column, withOptions.has(`${item.formName}_${item.column}`))}`;
}

function Review({ review: { tables, addedColumns, addedOptions, otherPages, emptyPages, conditions }, notes, sections, inPart, onSection }: { review: SpecReview; notes: readonly RuleNote[]; sections: readonly SpecSection[]; inPart: readonly SkippedParts[]; onSection: (sectionId: string) => void }) {
  const id = useId();
  const titleOf = (sectionId: string) => sections.find((section) => section.id === sectionId)?.title ?? sectionId;
  const conditionLists = [
    { label: SPEC_BUILD_TEXT.conditions, lead: SPEC_BUILD_TEXT.conditionsLead, records: conditions.filter(({ state }) => state === "built") },
    { label: SPEC_BUILD_TEXT.openConditions, lead: SPEC_BUILD_TEXT.openConditionsLead, records: conditions.filter((record) => record.state === "not-built" && record.hasTarget) },
    { label: SPEC_BUILD_TEXT.lostConditions, lead: SPEC_BUILD_TEXT.lostConditionsLead, records: conditions.filter((record) => record.state === "not-built" && !record.hasTarget) },
  ];
  return (
    <section className="export-card" aria-labelledby={id}>
      <h2 id={id} className="export-card__title">
        {SPEC_BUILD_TEXT.review}
      </h2>
      {tables.length + addedColumns.length + addedOptions.length + otherPages.length + emptyPages.length + conditions.length + notes.length + inPart.length === 0 && <p className="compare__note">{SPEC_BUILD_TEXT.nothingToCheck}</p>}
      {inPart.length > 0 && (
        <>
          <h3 className="export-card__label">{SPEC_BUILD_TEXT.inPart}</h3>
          <p className="compare__note">{SPEC_BUILD_TEXT.inPartLead}</p>
          <ul className="build-limits" aria-label={SPEC_BUILD_TEXT.inPart}>
            {inPart.map(({ sectionId, count }) => (
              <li key={sectionId}>
                {SPEC_BUILD_TEXT.inPartItem(titleOf(sectionId), count)}
                <button type="button" className="small-button" onClick={() => onSection(sectionId)}>
                  {SPEC_BUILD_TEXT.toSection(titleOf(sectionId))}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {tables.length > 0 && (
        <>
          <h3 className="export-card__label">{SPEC_BUILD_TEXT.tables}</h3>
          <p className="compare__note">{SPEC_BUILD_TEXT.tablesLead}</p>
          <div className="export-table">
            <table aria-label={SPEC_BUILD_TEXT.tables}>
              <thead>
                <tr>
                  {["Table", "Section", "Key question", "Link text", "Row limit"].map((text) => (
                    <th key={text} scope="col">
                      {text}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {tables.map((table) => (
                  <tr key={table.formName}>
                    <th scope="row">{table.formName}</th>
                    <td>{titleOf(table.sectionId)}</td>
                    <SettingCell setting={table.keyQuestion} />
                    <SettingCell setting={table.linkText} />
                    <SettingCell setting={table.rowLimit} />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {conditionLists.map(({ label, lead, records }) =>
        records.length === 0 ? null : (
          <Fragment key={label}>
            <h3 className="export-card__label">{label}</h3>
            <p className="compare__note">{lead}</p>
            <ul className="build-limits" aria-label={label}>
              {records.map((record) => (
                <li key={record.id}>{`${recordText(record)} From the section "${titleOf(record.sectionId)}".`}</li>
              ))}
            </ul>
          </Fragment>
        ),
      )}
      {otherPages.length > 0 && (
        <>
          <h3 className="export-card__label">{SPEC_BUILD_TEXT.otherPages}</h3>
          <ul className="build-limits" aria-label={SPEC_BUILD_TEXT.otherPages}>
            {otherPages.map(({ sectionId, planned, page, isNew, names }, index) => (
              <li key={index}>{`Section "${titleOf(sectionId)}", planned for the page "${planned}": ${isNew ? `the section added the page "${page}"${names.length === 0 ? "" : ` with ${names.join(", ")}`}` : `${names.join(", ")} on the page "${page}"`}`}</li>
            ))}
          </ul>
        </>
      )}
      {addedOptions.length > 0 && (
        <>
          <h3 className="export-card__label">{SPEC_BUILD_TEXT.addedOptions}</h3>
          <ul className="build-limits" aria-label={SPEC_BUILD_TEXT.addedOptions}>
            {addedOptions.map(({ sectionId, formName, options, inBase }) => (
              <li key={`${sectionId}:${formName}`}>{`${options.join(", ")}: in the question ${formName}${inBase ? " of the reference scheme" : ""}, from the section "${titleOf(sectionId)}"`}</li>
            ))}
          </ul>
        </>
      )}
      {addedColumns.length > 0 && (
        <>
          <h3 className="export-card__label">{SPEC_BUILD_TEXT.addedColumns}</h3>
          <ul className="build-limits" aria-label={SPEC_BUILD_TEXT.addedColumns}>
            {addedColumns.map(({ sectionId, table, columns, inBase }) => (
              <li key={`${sectionId}:${table}`}>{`${columns.join(", ")}: in the table ${table}${inBase ? " of the reference scheme" : ""}, from the section "${titleOf(sectionId)}"`}</li>
            ))}
          </ul>
        </>
      )}
      {emptyPages.length > 0 && (
        <>
          <h3 className="export-card__label">{SPEC_BUILD_TEXT.emptyPages}</h3>
          <ul className="build-limits" aria-label={SPEC_BUILD_TEXT.emptyPages}>
            {emptyPages.map(({ pageId, title }) => (
              <li key={pageId}>{title}</li>
            ))}
          </ul>
        </>
      )}
      {notes.length > 0 && (
        <>
          <h3 className="export-card__label">{SPEC_BUILD_TEXT.ruleNotes}</h3>
          <p className="compare__note">{SPEC_BUILD_TEXT.ruleNotesLead}</p>
          <ul className="build-limits" aria-label={SPEC_BUILD_TEXT.ruleNotes}>
            {notes.map(({ ruleId, text, names }) => (
              <li key={`${ruleId} ${names.join(" ")}`}>{`${text} ${names.join(", ")}`}</li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function SettingCell({ setting: { value, from } }: { setting: TableSetting<string | number> }) {
  return (
    <td>
      {value}
      <span className="compare__note">{` (${SPEC_BUILD_TEXT[from]})`}</span>
    </td>
  );
}
