import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FetchLike } from "../../client/auth";
import { newSchemeSet } from "../../domain/build/new-scheme-set";
import type { LoadedReference } from "../../domain/build/reference-bundle";
import { canCall, draftBuild, endedWell, pendingAgain, sectionsToRun, startDraft, startRun, withOutcome, withStart, type AgainCall, type SpecDraft } from "../../domain/build/spec-assemble";
import { findSection, startBuild, type SectionFailure, type SectionState, type SpecBuild } from "../../domain/build/spec-build";
import { askedTwice, TWICE_NONE, type AskedTwice, type TwiceChoice, type TwiceChoices } from "../../domain/build/spec-asked-twice";
import { compareBuild, leftOutConditions, type LeftOutCondition } from "../../domain/build/spec-compare";
import { specChecklist, type Checklist } from "../../domain/build/spec-checklist";
import { listInput, sectionsToRead, withTextReads, type TextReads } from "../../domain/build/spec-checklist-text";
import { withNeeded } from "../../domain/build/spec-needed";
import { partsNotChecked, type PartsNotChecked } from "../../domain/build/spec-not-checked";
import type { NotKept } from "../../domain/build/spec-correct";
import { MAX_FAILED_CALLS, addOptions, canCorrect, correctionInputOf, recordCorrection, roundPlace, startCorrections, type CorrectionOutcome, type CorrectionState } from "../../domain/build/spec-correct-loop";
import { divideParts, partsToDivide, type Division, type SubjectsReply } from "../../domain/build/spec-divide";
import { askedAgainst, earlySections, leftOutAsks, noAsks, placeAsked, planQuestions, type AskedAgainst, type LeftOutAsks, type NoAsk, type PlacedSection } from "../../domain/build/spec-early-reads";
import { dividedOf, generalOf } from "../../domain/build/spec-general";
import { coverRowOf } from "../../domain/build/spec-cover-places";
import { referencesOf } from "../../domain/build/spec-references";
import type { UnclearItems } from "../../domain/build/spec-item-needs";
import type { PlanSection, SpecPlan } from "../../domain/build/spec-plan";
import { keepReplies, replaceReply, rerunPlace } from "../../domain/build/spec-rerun";
import { isOpenSection, specResult, type LeftOut, type SpecResult } from "../../domain/build/spec-result";
import { acceptSuggestion, acceptedOf, beginSuggestions, needsSuggestions, openParts, recordPart, stopSuggestions, suggestInput, undoSuggestion, withAccepted, writeQuestion, factsInput, recordFacts, type MissingFact, type NotWritten, type PlaceInSpec, type SuggestOutcome, type SuggestState, type WrittenQuestion } from "../../domain/build/spec-suggest";
import { CALLS_IN_FLIGHT, planNeeds, runPool } from "../../domain/build/spec-schedule";
import type { SpecSection } from "../../domain/build/spec-sections";
import { runParts } from "../../domain/build/spec-suggest-parts";
import type { QuestionSet } from "../../domain/question-set/types";
import { againIfSilent } from "./again-if-silent";
import { createOpenCalls, type OpenCalls } from "./open-calls";
import { CALL_TEXT, correctionCall, listCall, planCall, sectionCall, sectionsCall, suggestCall, type ListResult } from "./spec-calls";
import { SPEC_READ_TEXT, type SpecReadResult } from "./spec-read";

// The state of a specification build (slice 11 Task 22): the call that finds the sections when the text has no heading (Task 35,
// spec-divide.ts), the plan call, the Confirm of the plan, and one call for each
// section. The sections run at the same time, and each one waits for the sections that it needs (Task 39, spec-assemble.ts). The calls that
// read the questions in a text run beside them (Task 35, spec-checklist-text.ts). For a text with no heading, they run before the plan
// call, which gets their questions (spec-early-reads.ts). They change nothing in the build. Then come the calls that correct the faults (Task 33, spec-correct-loop.ts), and the calls
// that suggest questions (Task 34, spec-suggest.ts), when no section is open. These last calls change nothing in the build, so
// a failure or a stop of them does not either. All of it stays in React state. Nothing is stored, and nothing here calls SchemeServe.
//
// A new file, a new or removed reference, and a closed panel abort the call in progress and start with no plan. Each reply
// is used only while its own run is the current one, so a late reply changes nothing.

export type SpecSource = { file: string; read: Extract<SpecReadResult, { ok: true }> };

// The calls in progress. "sections" is for sections at the same time, and running has the ids of the ones with a call.
// waiting has the ids of the ones that had no call in this run yet.
// "section" is for sections one after the other. n and of count the sections of this run, or the sections of the round of the correction.
export type SpecWork =
  | { step: "divide"; startedAt: number }
  // The calls that list the questions of the sections, before the plan call.
  | { step: "list"; startedAt: number; reading: Reading }
  | { step: "plan"; startedAt: number }
  | { step: "section"; sectionId: string; n: number; of: number; startedAt: number; reading?: Reading }
  | { step: "sections"; running: readonly string[]; waiting: readonly string[]; startedAt: number; reading?: Reading }
  // Only calls that read the text of a section are left.
  | { step: "read"; startedAt: number; reading: Reading }
  | { step: "correct"; round: number; sectionId: string; n: number; of: number; startedAt: number }
  | { step: "suggest"; isForRules?: true; startedAt: number };

// The calls that read the questions in the text of a section, in this run.
export type Reading = { done: number; of: number; atWork: number };

// True while the work can change the build. The last calls only suggest questions, so the person can use the build.
export const isBuilding = (work: SpecWork | undefined): boolean => work !== undefined && work.step !== "suggest";

// The sections of a specification with no heading. why is present when code made them, or a part of them, and says why the model did not.
// replies has the reply for each part of the text, so a new plan asks again only for a part that failed.
export type SpecDivision = Division & { why?: string; replies: readonly (SubjectsReply | null)[] };

type State = {
  source: SpecSource | undefined;
  reference: LoadedReference | undefined;
  // Absent for a specification with headings, and before the first plan.
  division?: SpecDivision;
  // The replies of the calls that find the sections, by part, until the division has them. A stop keeps them for the next plan.
  subjects?: readonly (SubjectsReply | null)[];
  plan?: SpecPlan;
  // The sections with questions that the plan left out, and that code put on a page. Absent when there is none.
  placed?: readonly PlacedSection[];
  // The words of a general sentence for which code found no certain section with the table of the items. Absent when there is none.
  unclearItems?: readonly UnclearItems[];
  // Why the last plan call gave no usable plan.
  planProblems: string[];
  // Set by the Confirm of the plan.
  build?: SpecBuild;
  // The replies of the sections since the start, or since the last correction. build is put together from them. The correction and the
  // options of the person change the build itself, so each of them removes the draft. The draft stays when a second call waits (giveOptions).
  draft?: SpecDraft;
  // The replies of all runs, from the end of the first one. "Run again" of a section that is built in part needs them (spec-rerun.ts).
  replies?: SpecDraft;
  // Why the last "Run again" of a section that is built in part changed nothing. The next action removes it.
  firstStays?: { sectionId: string; why: "failed" | "not-better" };
  // The questions that the model read in the text of the sections, or why it gave none.
  reads?: TextReads;
  // The correction of the build, from the end of the first run of the sections. Its build is then the same as build.
  corrections?: CorrectionState;
  // The suggested questions, from the start of the first run of calls that suggest them. build never has them, also after an Accept.
  suggest?: SuggestState;
  // The last call for the questions of the rules that need a fact failed, or the person stopped it.
  factsFailed?: true;
  leftOut: LeftOut;
  // The choices of the person about the questions that two sections built, by group. A new run of a section keeps them.
  twice?: TwiceChoices;
  // The pages that the person compared with the specification, with the sign of what they saw (spec-compared.ts).
  compared: Readonly<Record<string, string>>;
  work?: SpecWork;
  // The calls in progress that Assist makes one more time, because the model gave no sign (again-if-silent.ts).
  tryingAgain?: number;
  // Why the last run stopped before its end.
  stopped?: "person" | "failures";
  // The options that the person added last, for the status. The next action removes it.
  optionsAdded?: { question: string; count: number };
};

export type SpecBuildState = Omit<State, "source" | "reference" | "draft" | "replies" | "reads" | "twice"> & {
  // The model calls in progress, with the stop of each one.
  openCalls: OpenCalls;
  base: QuestionSet;
  // The sections of the build: those of the headings, or those of the division.
  sections: readonly SpecSection[];
  // The sections that named a need, and whose second call did not end yet (spec-assemble.ts).
  buildsAgain: AgainCall[];
  // The sections that the plan leaves out, but that ask for something. It is empty for a specification with headings.
  leftOutAsks: readonly LeftOutAsks[];
  // The sections that ask nothing for the first reading, but that have questions.
  askedAgainst: readonly AskedAgainst[];
  // The questions that code left out, because their sentence asks for nothing.
  noAsks: readonly NoAsk[];
  // The questions of the specification so far: those that code read in a table, and those that a model read in a text.
  asked: Checklist | undefined;
  // The conditions of the specification that the build does not have. It is empty until the correction starts, because a later call can give one.
  leftOutConditions: readonly LeftOutCondition[];
  // True when the check for these conditions has a fault, so the list is empty and says nothing.
  conditionsNotChecked: boolean;
  // How many parts the person must decide and compare, from the start of the correction.
  notCheckedCounts: PartsNotChecked["counts"];
  // How many of the parts to decide each section has.
  decideSections: ReadonlyMap<string, number>;
  // True when that check has a fault, so it did not run.
  partsNotChecked: boolean;
  // The count of the calls that read a text and that start after the Confirm.
  readsLeft: number;
  result: SpecResult | undefined;
  // The questions that two sections built, from the end of the correction. The set of result has only one of them.
  askedTwice: Pick<AskedTwice, "groups" | "names">;
  keepOne: (group: string, choice: TwiceChoice) => void;
  // Keeps the answer of the person that they compared a page. No sign takes the answer back.
  setCompared: (key: string, sign: string | undefined) => void;
  makePlan: () => void;
  confirm: () => void;
  // Builds each section that has no result and no reason of the person, then corrects the faults that are left.
  goOn: () => void;
  // True when a stopped run left a section or a correction.
  canGoOn: boolean;
  // Sends the faults again that have no reason of the model, or whose reason is from before a change of the questions.
  correctAgain: () => void;
  canCorrectAgain: boolean;
  // Makes the calls again that must read the text of a section and gave no list, and then compares the build again.
  readAgain: () => void;
  canReadAgain: boolean;
  // Gives options to a list with no options, by its form name. It makes no call. The result says why the build does not take
  // them, or null. While a run is in progress it changes nothing.
  addOptions: (name: string, question: string, options: readonly string[]) => NotKept | null;
  // Makes the calls that suggest questions now: for the parts that failed, or for a build that is not complete.
  suggestAgain: () => void;
  canSuggestAgain: boolean;
  accept: (id: string) => void;
  undo: (id: string) => void;
  // Adds a question that the person wrote for the rules at these places, and accepts it. It gives the id, or why the build cannot have it.
  write: (question: WrittenQuestion, places: readonly PlaceInSpec[]) => { id: string } | NotWritten;
  // Asks for the questions of these rules, with one call. False when another run is in progress.
  suggestFor: (facts: readonly MissingFact[]) => boolean;
  runAgain: (sectionId: string) => void;
  // Calls each section again that failed and that has no reason of the person.
  runFailed: () => void;
  // False when "Run again" of a section that is built in part must wait for "Go on".
  canBuildAgain: boolean;
  stop: () => void;
  // Gives a reason not to build some sections. No reason sets them back.
  leaveOut: (sectionIds: readonly string[], reason: string | undefined) => void;
};

const NO_TWICE: TwiceChoices = new Map();
const NO_SECTIONS: readonly SpecSection[] = [];
const NO_ASKS: readonly LeftOutAsks[] = [];
const NO_AGAINST: readonly AskedAgainst[] = [];
const NO_NOASKS: readonly NoAsk[] = [];
const NO_DECIDE: ReadonlyMap<string, number> = new Map();
const NO_LEFT: { conditions: readonly LeftOutCondition[]; hasFault: boolean } = { conditions: [], hasFault: false };

// onCall tells if the last call failed, for the usage job of the build.
type Options = { send: FetchLike; onCall?: (failed: boolean) => void; onSessionEnded: () => void; source: SpecSource | undefined; reference: LoadedReference | undefined };

export function useSpecBuild({ send, onCall, onSessionEnded, source, reference }: Options): SpecBuildState {
  const [held, setState] = useState<State>({ source, reference, planProblems: [], leftOut: {}, compared: {} });
  let state = held;
  if (state.source !== source || state.reference !== reference) {
    // The sections of the text and the questions in them do not depend on the reference.
    const { division, reads } = state.source === source ? state : {};
    state = { source, reference, planProblems: [], leftOut: {}, compared: {}, ...(division === undefined ? {} : { division, ...(reads === undefined ? {} : { reads }) }) };
    setState(state);
  }
  const base = useMemo(() => reference?.set ?? newSchemeSet(), [reference]);
  const latest = useRef(state);
  latest.current = state;
  const callers = useRef({ send, onCall, onSessionEnded });
  callers.current = { send, onCall, onSessionEnded };
  const run = useRef<AbortController | null>(null);
  const [openCalls] = useState(createOpenCalls);

  const abort = useCallback(() => {
    run.current?.abort();
    run.current = null;
  }, []);
  useEffect(() => abort, [source, reference, abort]);

  // Starts a run, or gives undefined while another run is in progress. job gets the signal, a function that changes the
  // state only while the run is the current one, and the send of the run.
  const start = useCallback(
    (job: (signal: AbortSignal, change: (edit: (old: State) => State) => void, send: FetchLike) => Promise<void>) => {
      if (run.current !== null) return;
      const controller = new AbortController();
      run.current = controller;
      setState((old) => (old.optionsAdded === undefined && old.tryingAgain === undefined && old.firstStays === undefined ? old : { ...old, optionsAdded: undefined, tryingAgain: undefined, firstStays: undefined }));
      const change = (edit: (old: State) => State) => {
        if (!controller.signal.aborted) setState((old) => (old.source === source && old.reference === reference ? edit(old) : old));
      };
      const send = againIfSilent(openCalls.follow(callers.current.send), (isOn) => change((old) => ({ ...old, tryingAgain: (old.tryingAgain ?? 0) + (isOn ? 1 : -1) })));
      void job(controller.signal, change, send).finally(() => {
        if (run.current !== controller) return;
        run.current = null;
        change((old) => ({ ...old, work: undefined }));
      });
    },
    [source, reference, openCalls],
  );

  // The divided sections stay the same object until the next division, as the ones of the source.
  const sections = state.division?.sections ?? source?.read.sections ?? NO_SECTIONS;

  const makePlan = useCallback(() => {
    if (source === undefined || latest.current.build !== undefined) return;
    start(async (signal, change, send) => {
      const { read } = source;
      const known = latest.current.division;
      // The sections of the model stay for the next plan. For a part of the text with no reply, the call runs again.
      const isDivided = !read.startOnly || (known?.by === "model" && known.failedParts === 0);
      let division: Division | undefined = known;
      let own = known?.sections ?? read.sections;
      let reads = latest.current.reads ?? {};
      change((old) => ({ ...old, plan: undefined, placed: undefined, unclearItems: undefined, planProblems: [], stopped: undefined, work: { step: isDivided ? "plan" : "divide", startedAt: Date.now() } }));
      if (!isDivided) {
        const parts = partsToDivide(read.text);
        const replies = parts.map((_, index) => latest.current.subjects?.[index] ?? (known?.by === "model" ? known.replies[index] : null) ?? null);
        const whys: string[] = [];
        let hasEnded = false;
        await runPool(
          parts.flatMap((part, index) => (replies[index] === null ? [{ ...part, index }] : [])),
          async ({ from, to, index }) => {
            const found = await sectionsCall(send, signal, read.text.slice(from, to), parts.length === 1 ? undefined : { n: index + 1, of: parts.length });
            if (signal.aborted) return "stop";
            callers.current.onCall?.(!found.ok);
            if (found.ok) {
              replies[index] = { starts: found.starts, general: found.general, changes: found.changes };
              const ended = [...replies];
              change((old) => ({ ...old, subjects: ended }));
            } else whys.push(found.why);
            hasEnded ||= !found.ok && found.ended;
            return hasEnded ? "stop" : "next";
          },
        );
        if (signal.aborted) return;
        if (hasEnded) return callers.current.onSessionEnded();
        const made = divideParts(read.text, parts, replies);
        const why = whys.length > 0 ? [...new Set(whys)].join(" ") : made.by === "model" ? undefined : made.tooMany ? SPEC_READ_TEXT.tooMany : SPEC_READ_TEXT.noPlace;
        const next: SpecDivision = { ...made, replies, ...(why === undefined ? {} : { why }) };
        division = next;
        own = next.sections;
        // What the model read in a section with the same text stays.
        reads = Object.fromEntries((known?.sections ?? []).flatMap((old) => {
          const [same, had] = [next.sections.find((one) => one.start === old.start && one.end === old.end && one.title === old.title), reads[old.id]];
          return same === undefined || had === undefined ? [] : [[same.id, had] as const];
        }));
        const kept = reads;
        change((old) => ({ ...old, division: next, subjects: undefined, reads: kept, work: { step: "plan", startedAt: Date.now() } }));
      }
      const checklist = specChecklist(own);
      if (division !== undefined) {
        // The plan call waits for these calls, because it gets their questions. A failed one does not stop the plan.
        const ids = unread(earlySections(checklist, own, division.changes), reads);
        const reading: Reading = { done: 0, of: ids.length, atWork: 0 };
        const startedAt = Date.now();
        const show = () => change((old) => ({ ...old, work: { step: "list", startedAt, reading: { ...reading } } }));
        const { general, changes } = division;
        let hasEnded = false;
        await runPool(ids, async (id) => {
          reading.atWork += 1;
          show();
          const { read: found, hasFailed, ended } = await listCall(send, signal, { ...listInput(checklist, own, id, changes), ...generalOf(general, own.find((section) => section.id === id)) });
          if (signal.aborted) return "stop";
          reading.atWork -= 1;
          reading.done += 1;
          reads = { ...reads, [id]: found };
          change((old) => ({ ...old, reads: { ...old.reads, [id]: found } }));
          show();
          hasEnded ||= ended;
          return ended ? "stop" : hasFailed ? "failed" : "next";
        });
        if (signal.aborted) return;
        if (hasEnded) return callers.current.onSessionEnded();
        change((old) => ({ ...old, work: { step: "plan", startedAt: Date.now() } }));
      }
      const asked: PlanSection[] = division === undefined ? own.map(({ id, title }) => ({ id, title })) : withUsable(reads, (usable) => planQuestions(checklist, own, usable, division.changes));
      const outcome = await planCall(send, signal, asked, base, generalOf(division?.general));
      if (signal.aborted) return;
      callers.current.onCall?.(!outcome.ok);
      if (!outcome.ok) {
        change((old) => ({ ...old, planProblems: outcome.texts }));
        if (outcome.ended) callers.current.onSessionEnded();
        return;
      }
      const { plan, placed, unclear } = division === undefined ? { plan: outcome.plan, placed: [], unclear: [] } : withUsable(reads, (usable) => placeAsked(outcome.plan, checklist, own, usable, division.changes));
      change((old) => ({ ...old, plan, ...(placed.length === 0 ? {} : { placed }), ...(unclear.length === 0 ? {} : { unclearItems: unclear }) }));
    });
  }, [start, source, base]);

  // Makes the calls that suggest questions for the finished build, one for each part with no reply. A failure goes in the
  // state of the suggestions only. onCall does not get it, because the usage job would then say that the build failed.
  const suggest = useCallback(
    async (signal: AbortSignal, change: (edit: (old: State) => State) => void, send: FetchLike, { set }: SpecBuild) => {
      const old = latest.current.suggest;
      if (source === undefined || !needsSuggestions(old, set)) return;
      change((state) => ({ ...state, suggest: beginSuggestions(state.suggest, set, sections), work: { step: "suggest", startedAt: Date.now() } }));
      const edit = (next: (state: SuggestState) => SuggestState) => change((state) => (state.suggest === undefined ? state : { ...state, suggest: next(state.suggest) }));
      // Accept is off while the calls run, so each call gets the same questions.
      const asked = withAccepted(set, acceptedOf(old)).set;
      let hasEnded = false;
      await runParts(openParts(beginSuggestions(old, set, sections)), async (part) => {
        const { outcome, ended } = await suggestCall(send, signal, suggestInput(asked, sections, part, latest.current.division?.changes));
        if (signal.aborted) return "stop";
        edit((state) => recordSuggested(state, set, sections, part.id, outcome));
        if (ended && !hasEnded) callers.current.onSessionEnded();
        hasEnded ||= ended;
        return ended ? "stop" : "failure" in outcome && outcome.failure.kind === "call-failed" ? "failed" : "next";
      });
      // A part is still open here only when the run stopped before its call.
      edit((state) => stopSuggestions(state, hasEnded ? { kind: "call-failed", message: CALL_TEXT.ended } : { kind: "failures" }));
    },
    [source, sections],
  );

  const checklist = useMemo(() => (source === undefined ? undefined : specChecklist(sections)), [source, sections]);

  // Corrects the faults of the build, and then asks for the suggestions. onCall is the one of the start of the run.
  const correct = useCallback(
    async (signal: AbortSignal, change: (edit: (old: State) => State) => void, send: FetchLike, from: CorrectionState, onCall: Options["onCall"]) => {
      const { division } = latest.current;
      const general = division?.general;
      let corrections = from;
      let failedCalls = 0;
      change((held) => ({ ...held, build: corrections.build, corrections, stopped: undefined }));
      for (let next = corrections.next; next !== null; next = corrections.next) {
        const { round, sectionId } = next;
        change((held) => ({ ...held, work: { step: "correct", round, sectionId, ...roundPlace(corrections), startedAt: Date.now() } }));
        const input = correctionInputOf(corrections, sections);
        const section = sections.find(({ id }) => id === sectionId);
        if (input === null || section === undefined) return;
        const { outcome, durationMs, ended } = await correctionCall(send, signal, { ...input, ...dividedOf(division !== undefined, general, section, division?.changes), ...coverRowOf(sections, section), ...referencesOf(sections, section) });
        if (signal.aborted) return;
        onCall?.("failure" in outcome);
        if (ended) return callers.current.onSessionEnded();
        corrections = recordCorrected(corrections, outcome, durationMs);
        const held = corrections;
        change((state) => ({ ...state, build: held.build, corrections: held }));
        failedCalls = "failure" in outcome && outcome.failure === "call-failed" ? failedCalls + 1 : 0;
        if (failedCalls >= MAX_FAILED_CALLS && corrections.next !== null) return change((state) => ({ ...state, stopped: "failures" }));
      }
      // A failed section can ask what looks missing now, so the calls wait until each section is built or has a reason.
      if (hasBuilt(corrections.build) && openSections({ build: corrections.build, leftOut: latest.current.leftOut }).length === 0) await suggest(signal, change, send, corrections.build);
    },
    [sections, suggest],
  );

  // Builds the sections, then corrects the faults. again starts the correction with round 1 also when no section is built.
  const buildSections = useCallback(
    (from: SpecBuild, sectionIds: readonly string[], again = false) => {
      if (source === undefined || checklist === undefined) return;
      // A run keeps the send of its start, so a later section never gets the job of a new file (slice 14 Task 13).
      const { onCall } = callers.current;
      start(async (signal, change, send) => {
        const { plan, corrections: before, leftOut, division } = latest.current;
        const general = division?.general;
        const needs = plan === undefined ? null : planNeeds(plan);
        let draft = startRun(latest.current.draft ?? startDraft(from, needs, { fault: APPLY_FAULT, given: new Set(before?.given.map(({ name }) => name)) }), sectionIds);
        let isNew = again;
        let hasEnded = false;
        const running = new Set<string>();
        const called = new Set<string>();
        // Each section of the plan can have a second call. It starts only when its first reply named a need. A stopped run can leave one.
        const builds = [...sectionIds.map((sectionId) => ({ sectionId, again: false })), ...(needs === null ? [] : [...needs.keys()].map((sectionId) => ({ sectionId, again: true })))];
        // The calls that read a text come last, so they take only the places that no section needs at that time.
        const toRead = textsToRead(checklist, plan, leftOut, sections, division);
        let reads: TextReads = latest.current.reads ?? {};
        const texts = unread(toRead, reads);
        const items: { sectionId: string; again: boolean; isText?: true }[] = [...builds, ...texts.map((sectionId) => ({ sectionId, again: false, isText: true as const }))];
        const startedAt = Date.now();
        const reading: Reading = { done: 0, of: texts.length, atWork: 0 };
        let failedReads = 0;
        const withReading = () => (texts.length === 0 ? {} : { reading: { ...reading } });
        let n = 0;
        let sectionAt = startedAt;
        const workOf = (sectionId: string): SpecWork =>
          needs === null ? { step: "section", sectionId, n, of: sectionIds.length, startedAt: sectionAt, ...withReading() } : { step: "sections", running: [...running], waiting: sectionIds.filter((id) => !called.has(id)), startedAt, ...withReading() };
        // The work after the end of a call. It is absent when the next step sets it.
        const isStarted = new Set<object>();
        const isReady = (item: { sectionId: string; again: boolean }) => canCall(draft, leftOut, item.sectionId, item.again) && (needs !== null || running.size === 0);
        const workLeft = (): SpecWork | undefined => {
          const [sectionId] = running;
          if (sectionId !== undefined) return workOf(sectionId);
          return reading.atWork === 0 || items.some((item) => item.isText !== true && !isStarted.has(item) && isReady(item)) ? undefined : { step: "read", startedAt, reading: { ...reading } };
        };
        // work is absent when no call is in progress. The next step then sets it.
        const show = (work?: SpecWork) => {
          const [now, build] = [draft, draftBuild(draft)];
          change((old) => ({ ...old, draft: now, build, stopped: undefined, work: work ?? old.work }));
        };
        const { left, stopped } = await runPool(
          items,
          async (item) => {
            const { sectionId, again } = item;
            isStarted.add(item);
            const section = sections.find(({ id }) => id === sectionId);
            if (item.isText === true) {
              reading.atWork += 1;
              show(workLeft());
              // The call does not change the build, so the usage job does not get its failure.
              const { read, hasFailed, ended } = await listCall(send, signal, { ...listInput(checklist, sections, sectionId, division?.changes), ...generalOf(general, section) });
              if (signal.aborted) return "stop";
              reading.atWork -= 1;
              reading.done += 1;
              reads = { ...reads, [sectionId]: read };
              isNew ||= "questions" in read;
              const now = reads;
              change((old) => ({ ...old, reads: { ...old.reads, ...now } }));
              show(workLeft());
              if (ended && !hasEnded) callers.current.onSessionEnded();
              hasEnded ||= ended;
              failedReads = hasFailed ? failedReads + 1 : 0;
              return ended ? "stop" : "apart";
            }
            // checkPlanCoverage accepted the plan, so each id is a section.
            if (section === undefined) return "next";
            running.add(sectionId);
            called.add(sectionId);
            n += 1;
            sectionAt = Date.now();
            show(workOf(sectionId));
            const { outcome, ended } = await sectionCall(send, signal, section, draft, sections, again, dividedOf(division !== undefined, general, section, division?.changes));
            if (signal.aborted) return "stop";
            onCall?.("failure" in outcome);
            running.delete(sectionId);
            // At the end of the session, a second call has no outcome, so "Go on" makes it again.
            if (!ended || !again) draft = withOutcome(draft, sectionId, outcome, again);
            isNew ||= endedWell(draft, sectionId);
            show(workLeft());
            if (ended && !hasEnded) callers.current.onSessionEnded();
            hasEnded ||= ended;
            return ended ? "stop" : "failure" in outcome && outcome.failure.kind === "call-failed" ? "failed" : "next";
          },
          {
            limit: needs === null && texts.length === 0 ? 1 : CALLS_IN_FLIGHT,
            isReady: (item) => (item.isText === true ? failedReads < MAX_FAILED_CALLS : isReady(item)),
            isAside: (item) => item.isText === true,
            waits: (item) => !item.again || pendingAgain(draft, leftOut).some(({ sectionId }) => sectionId === item.sectionId),
          },
        );
        if (signal.aborted || hasEnded) return;
        const isLeft = (item: { sectionId: string; again: boolean; isText?: true }) => item.isText !== true && (!item.again || pendingAgain(draft, leftOut).some(({ sectionId }) => sectionId === item.sectionId));
        if (stopped === "failures" && left.some(isLeft)) return change((old) => ({ ...old, stopped }));
        // "Run again" of one section can leave a second call that waits for a section with no result. The draft then stays, as after Stop.
        if (pendingAgain(startRun(draft, []), leftOut).length > 0) return;
        const build = draftBuild(draft);

        const old = latest.current.corrections;
        // A section that a stopped run built also starts the correction again. A section that only failed does not.
        // A stop during the calls of an earlier run can leave a reading that the correction does not have yet.
        const isUnused = old !== undefined && toRead.some((id) => "questions" in (reads[id] ?? {}) && old.checklist.sections.find(({ sectionId }) => sectionId === id)?.model?.state !== "read");
        const corrections = old === undefined || isNew || isUnused || old.build.set !== build.set ? startCorrected(build, withReads(checklist, sections, toRead, reads, division), old) : { ...old, build };
        const last = draft;
        change((held) => ({ ...held, draft: undefined, replies: keepReplies(held.replies, last) }));
        await correct(signal, change, send, corrections, onCall);
      });
    },
    [start, source, sections, checklist, correct],
  );

  // Makes a new call for a built section with parts that Assist did not use. The first result stays until the new one is better (spec-rerun.ts). The
  // build is then put together again, so the correction starts again. The options of the person stay.
  const buildAgain = useCallback(
    (sectionId: string) => {
      const { onCall } = callers.current;
      start(async (signal, change, send) => {
        const { replies, build, plan, leftOut, corrections: old, division, reads = {} } = latest.current;
        const section = sections.find(({ id }) => id === sectionId);
        if (checklist === undefined || replies === undefined || build === undefined || plan === undefined || section === undefined) return;
        change((held) => ({ ...held, work: { step: "sections", running: [sectionId], waiting: [], startedAt: Date.now() } }));
        const { draft, again } = rerunPlace(replies, sectionId);
        const { outcome, ended } = await sectionCall(send, signal, section, draft, sections, again, dividedOf(division !== undefined, division?.general, section, division?.changes));
        if (signal.aborted) return;
        onCall?.("failure" in outcome);
        if (ended) return callers.current.onSessionEnded();
        const next = replaced(replies, sectionId, outcome, build);
        if (next === null) return change((held) => ({ ...held, firstStays: { sectionId, why: "failure" in outcome ? "failed" : "not-better" } }));
        change((held) => ({ ...held, replies: next.replies, stopped: undefined }));
        const started = startCorrected(next.build, withReads(checklist, sections, textsToRead(checklist, plan, leftOut, sections, division), reads, division), undefined);
        await correct(signal, change, send, withGiven(started, old?.given ?? []), onCall);
      });
    },
    [start, sections, checklist, correct],
  );

  const confirm = useCallback(() => {
    const { plan, build } = latest.current;
    if (plan === undefined || build !== undefined) return;
    const start = startBuild(base, plan.pages);
    buildSections(start, sectionsToRun(start, planNeeds(plan), {}));
  }, [buildSections, base]);

  const goOn = useCallback(() => {
    const { build, plan, leftOut } = latest.current;
    if (build !== undefined && plan !== undefined && isOpen(latest.current)) buildSections(build, sectionsToRun(build, planNeeds(plan), leftOut));
  }, [buildSections]);

  const runFailed = useCallback(() => {
    const { build, plan, leftOut } = latest.current;
    const failed = openSections(latest.current).map(({ sectionId }) => sectionId);
    if (build !== undefined && plan !== undefined && failed.length > 0) buildSections(build, sectionsToRun(build, planNeeds(plan), leftOut, failed));
  }, [buildSections]);

  const correctAgain = useCallback(() => {
    const { build, corrections } = latest.current;
    if (build !== undefined && corrections !== undefined) buildSections(build, [], true);
  }, [buildSections]);

  const readAgain = useCallback(() => {
    const { build, corrections } = latest.current;
    if (build !== undefined && corrections !== undefined) buildSections(build, []);
  }, [buildSections]);

  const giveOptions = useCallback((name: string, question: string, options: readonly string[]): NotKept | null => {
    const { build, corrections } = latest.current;
    if (build === undefined || corrections === undefined || run.current !== null) return null;
    // After a stopped run, the build on the page can have sections that the correction does not have yet.
    const isOld = corrections.build.set !== build.set;
    const from = isOld ? startCorrected(build, corrections.checklist, corrections) : { ...corrections, build };
    const added = addOptions(from, name, options);
    if ("notKept" in added) return added.notKept;
    // A second call that waits still needs the replies of the stopped run. The list is in the start of that run, so the start gets the options too.
    const { draft } = latest.current;
    const start = draft === undefined || againOf(latest.current).length === 0 ? undefined : addOptions({ ...corrections, build: draft.start }, name, options);
    const kept = draft === undefined || start === undefined || "notKept" in start ? undefined : withStart(draft, start.state.build, name);
    setState((old) => (old.corrections === corrections && old.build === build ? { ...old, draft: kept, ...(draft === undefined || kept !== undefined ? {} : { replies: keepReplies(old.replies, draft) }), build: added.state.build, corrections: added.state, optionsAdded: { question, count: options.length } } : old));
    return null;
  }, []);

  const suggestAgain = useCallback(() => {
    const { build } = latest.current;
    if (build === undefined || !hasBuilt(build)) return;
    start((signal, change, send) => suggest(signal, change, send, build));
  }, [start, suggest]);

  const editSuggestions = useCallback((edit: (state: SuggestState, id: string) => SuggestState) => (id: string) => setState((old) => (old.suggest === undefined ? old : { ...old, optionsAdded: undefined, suggest: edit(old.suggest, id) })), []);
  const accept = useMemo(() => editSuggestions(acceptSuggestion), [editSuggestions]);
  const undo = useMemo(() => editSuggestions(undoSuggestion), [editSuggestions]);
  // A failure adds nothing to the list. The person can then ask again, or write the question.
  const suggestFor = useCallback(
    (facts: readonly MissingFact[]) => {
      const { build } = latest.current;
      if (run.current !== null || build === undefined || facts.length === 0) return false;
      start(async (signal, change, send) => {
        change((old) => ({ ...old, factsFailed: undefined, work: { step: "suggest", isForRules: true, startedAt: Date.now() } }));
        const asked = withAccepted(build.set, acceptedOf(latest.current.suggest)).set;
        const { outcome, ended } = await suggestCall(send, signal, factsInput(asked, sections, facts, latest.current.division?.changes));
        if (signal.aborted) return;
        if (ended) callers.current.onSessionEnded();
        change((old) => {
          if (!("reply" in outcome)) return { ...old, factsFailed: true };
          try {
            return { ...old, suggest: recordFacts(old.suggest, build.set, sections, outcome.reply) };
          } catch {
            return { ...old, factsFailed: true };
          }
        });
      });
      return true;
    },
    [start, sections],
  );
  const write = useCallback(
    (question: WrittenQuestion, places: readonly PlaceInSpec[]): { id: string } | NotWritten => {
      const { build, suggest: old } = latest.current;
      if (build === undefined) return { why: "refused" };
      const result = writeQuestion(old, build.set, sections, question, places);
      if ("why" in result) return result;
      setState((now) => {
        const next = now.build === undefined ? undefined : writeQuestion(now.suggest, now.build.set, sections, question, places);
        return next === undefined || "why" in next ? now : { ...now, optionsAdded: undefined, suggest: next.state };
      });
      return { id: result.id };
    },
    [sections],
  );

  const runAgain = useCallback(
    (sectionId: string) => {
      const { build, plan, leftOut } = latest.current;
      if (build === undefined || plan === undefined) return;
      if (findSection(build, sectionId).state.state === "built") {
        if (latest.current.draft === undefined) buildAgain(sectionId);
      } else buildSections(build, sectionsToRun(build, planNeeds(plan), leftOut, [sectionId]));
    },
    [buildSections, buildAgain],
  );

  const stop = useCallback(() => {
    if (run.current === null) return;
    abort();
    // The build is complete before the last calls, so a stop there does not stop the build.
    setState((old) =>
      old.work?.step === "suggest" && old.suggest !== undefined
        ? { ...old, work: undefined, suggest: stopSuggestions(old.suggest), ...(old.work.isForRules ? { factsFailed: true as const } : {}) }
        : { ...old, work: undefined, stopped: "person" },
    );
  }, [abort]);

  const leaveOut = useCallback((sectionIds: readonly string[], reason: string | undefined) => {
    setState((old) => {
      const kept = Object.entries(old.leftOut).filter(([id]) => !sectionIds.includes(id));
      return { ...old, optionsAdded: undefined, firstStays: undefined, leftOut: Object.fromEntries([...kept, ...(reason === undefined ? [] : sectionIds.map((id) => [id, reason] as const))]) };
    });
  }, []);

  const keepOne = useCallback((group: string, choice: TwiceChoice) => setState((old) => ({ ...old, twice: new Map(old.twice).set(group, choice) })), []);

  const setCompared = useCallback((key: string, sign: string | undefined) => {
    setState((old) => {
      const { [key]: _, ...others } = old.compared;
      return { ...old, compared: sign === undefined ? others : { ...others, [key]: sign } };
    });
  }, []);

  const { draft, replies, reads, twice: twiceChoices = NO_TWICE, ...shown } = state;
  const { plan, build, leftOut, suggest: suggested, corrections, work, division } = shown;
  const asks = useMemo(() => (division === undefined || plan === undefined || checklist === undefined ? NO_ASKS : leftOutAsks(checklist, sections, plan, reads ?? {}, division.changes)), [division, plan, checklist, sections, reads]);
  const against = useMemo(() => (division === undefined || checklist === undefined ? NO_AGAINST : withUsable(reads ?? {}, (usable) => askedAgainst(checklist, sections, usable, division.changes))), [division, checklist, sections, reads]);
  const withoutAsk = useMemo(() => (division === undefined || checklist === undefined ? NO_NOASKS : withUsable(reads ?? {}, (usable) => noAsks(checklist, sections, usable, division.changes))), [division, checklist, sections, reads]);
  const readsLeft = useMemo(() => (checklist === undefined ? 0 : unread(textsToRead(checklist, plan, leftOut, sections, state.division), reads ?? {}).length), [checklist, plan, leftOut, sections, reads, state.division]);
  const asked = useMemo(() => (checklist === undefined ? undefined : withReads(checklist, sections, Object.keys(reads ?? {}), reads ?? {}, state.division)), [checklist, sections, reads, state.division]);
  const conditionsLeft = useMemo(() => {
    try {
      return corrections === undefined ? NO_LEFT : { conditions: leftOutConditions(corrections.checklist, corrections.build), hasFault: false };
    } catch {
      // A fault of this list must not lose the view of the build. The view says that the check did not run.
      return { conditions: [], hasFault: true };
    }
  }, [corrections]);
  const parts = useMemo(() => {
    const none = { counts: { decide: 0, compare: 0 }, sections: NO_DECIDE, hasFault: false };
    try {
      if (corrections === undefined) return none;
      const { counts, decide, unclear, notUsed } = partsNotChecked(corrections.checklist, corrections.build, corrections);
      const sections = new Map<string, number>();
      for (const id of [...decide.map(({ sectionId }) => sectionId), ...unclear.map(({ sectionId }) => sectionId), ...notUsed.flatMap(({ sectionIds }) => sectionIds.slice(0, 1))]) sections.set(id, (sections.get(id) ?? 0) + 1);
      return { ...none, counts, sections };
    } catch {
      // The same as for the conditions.
      return { ...none, hasFault: true };
    }
  }, [corrections]);
  const buildsAgain = useMemo(() => againOf({ draft, leftOut, work }), [draft, leftOut, work]);
  // The form for the options is on the page only for a list that the compare found.
  const canGiveOptions = useMemo(() => corrections !== undefined && compareBuild(corrections.checklist, corrections.build).some(({ faults }) => faults.some(({ kind }) => kind === "no-options")), [corrections]);
  // A later call can still build or change one of the two, so this waits for the end of the correction. The calls that suggest questions change no question.
  const isWhole = corrections !== undefined && corrections.next === null && corrections.build === build && !isBuilding(work);
  const twice = useMemo<Partial<AskedTwice>>(() => {
    if (!isWhole || build === undefined || corrections === undefined) return {};
    try {
      return askedTwice({ build, checklist: corrections.checklist, sections, changes: state.division?.changes, choices: twiceChoices });
    } catch {
      // A fault of this step must not lose the build. Both questions then stay.
      return {};
    }
  }, [isWhole, build, corrections, sections, state.division, twiceChoices]);
  const { groups = TWICE_NONE.groups, names = TWICE_NONE.names } = twice;
  const askedTwo = useMemo(() => ({ groups: [...groups], names }), [groups, names]);
  // An open group is a decision of the person. It does not block the import.
  const openTwice = groups.filter((one) => one.state === "open").length;
  const partCounts = useMemo(() => ({ ...parts.counts, decide: parts.counts.decide + openTwice }), [parts, openTwice]);
  const result = useMemo(() => (source === undefined || plan === undefined || build === undefined ? undefined : specResult({ sections, plan, build, leftOut, accepted: acceptedOf(suggested), set: twice.set, canGiveOptions })), [source, sections, plan, build, leftOut, suggested, twice.set, canGiveOptions]);
  const canSuggestAgain = useMemo(() => build !== undefined && hasBuilt(build) && needsSuggestions(suggested, build.set), [build, suggested]);
  const canCorrectAgain = useMemo(() => corrections !== undefined && canCorrect(corrections), [corrections]);
  const canReadAgain = useMemo(() => corrections !== undefined && corrections.next === null && checklist !== undefined && unread(textsToRead(checklist, plan, leftOut, sections, state.division), reads ?? {}).length > 0, [corrections, checklist, plan, leftOut, sections, reads, state.division]);
  return { ...shown, base, sections, buildsAgain, leftOutAsks: asks, askedAgainst: against, noAsks: withoutAsk, asked, leftOutConditions: conditionsLeft.conditions, conditionsNotChecked: conditionsLeft.hasFault, notCheckedCounts: partCounts, decideSections: parts.sections, askedTwice: askedTwo, keepOne, setCompared, partsNotChecked: parts.hasFault, openCalls, readsLeft, result, makePlan, confirm, goOn, canGoOn: work === undefined && isOpen(state), correctAgain, canCorrectAgain: work === undefined && canCorrectAgain, readAgain, canReadAgain: work === undefined && canReadAgain, addOptions: giveOptions, suggestAgain, canSuggestAgain: work === undefined && canSuggestAgain, accept, undo, write, suggestFor, runAgain, runFailed, canBuildAgain: work === undefined && replies !== undefined && draft === undefined, stop, leaveOut };
}

// The sections whose text a model must read, without the ones that the person left out.
type Said = Pick<Division, "general" | "changes"> | undefined;
const textsToRead = (checklist: Checklist, plan: SpecPlan | undefined, leftOut: LeftOut, sections: readonly SpecSection[], division: Said) => (plan === undefined ? [] : sectionsToRead(checklist, plan, sections, division?.changes).filter((id) => leftOut[id] === undefined));
const unread = (sectionIds: readonly string[], reads: TextReads) => sectionIds.filter((id) => !("questions" in (reads[id] ?? {})));

// A fault of the code that checks the questions must not lose the build. The checklist then has the questions of the tables only.
const withReads = (checklist: Checklist, sections: readonly SpecSection[], sectionIds: readonly string[], reads: TextReads, division: Said): Checklist => withUsable(reads, (usable) => withNeeded(withTextReads(checklist, sections, sectionIds, usable, division?.changes), sections, division?.general));
function withUsable<T>(reads: TextReads, use: (reads: TextReads) => T): T {
  try {
    return use(reads);
  } catch {
    return use({});
  }
}

// The sections that failed or did not run, and that have no reason of the person.
function openSections({ build, leftOut }: Pick<State, "build" | "leftOut">): SectionState[] {
  return (build?.pages ?? []).flatMap((page) => page.sections).filter((section) => isOpenSection(section) && leftOut[section.sectionId] === undefined);
}

// With no work in progress, no section waits for a new first call.
const againOf = ({ draft, leftOut, work }: Pick<State, "draft" | "leftOut" | "work">) => (draft === undefined ? [] : pendingAgain(work === undefined ? startRun(draft, []) : draft, leftOut));

const hasNotRun = (state: State) => openSections(state).some((section) => section.state === "not-run");

// True when a section did not run, or the correction did not start or did not end.
function isOpen(state: State): boolean {
  return state.build !== undefined && (hasNotRun(state) || againOf(state).length > 0 || state.corrections === undefined || state.corrections.next !== null);
}

// With no built section, each question of the specification is missing, and the sections show that already.
const hasBuilt = ({ pages }: SpecBuild) => pages.some(({ sections }) => sections.some(({ state }) => state === "built"));

function recordSuggested(old: SuggestState, set: QuestionSet, sections: readonly SpecSection[], id: string, outcome: SuggestOutcome): SuggestState {
  try {
    return recordPart(old, set, sections, id, outcome);
  } catch {
    return recordPart(old, set, sections, id, { failure: { kind: "unreadable" } });
  }
}

// A fault of the correction code must not lose the build of the sections. The build then has no correction, but the options of
// the person keep their mark.
function startCorrected(build: SpecBuild, checklist: Checklist, old: CorrectionState | undefined): CorrectionState {
  try {
    return startCorrections(build, checklist, old);
  } catch {
    return { ...startCorrections(build, { sections: [] }), given: old?.given ?? [] };
  }
}

function recordCorrected(state: CorrectionState, outcome: CorrectionOutcome, durationMs: number): CorrectionState {
  try {
    return recordCorrection(state, outcome, durationMs);
  } catch {
    return recordCorrection(state, { failure: "unreadable" }, durationMs);
  }
}

// A fault of the code must not lose the first result.
function replaced(...given: Parameters<typeof replaceReply>): ReturnType<typeof replaceReply> {
  try {
    return replaceReply(...given);
  } catch {
    return null;
  }
}

// The options that the person gave, also in the build that starts again. When a list is not there, or it has options now, nothing changes.
const withGiven = (state: CorrectionState, given: CorrectionState["given"]): CorrectionState =>
  given.reduce((next, { name, options }) => {
    const added = addOptions(next, name, options);
    return "state" in added ? added.state : next;
  }, state);

// A fault of the apply code fails the section. It must not end the run with no word to the person.
const APPLY_FAULT: SectionFailure = { kind: "call-failed", error: "fault", message: "Assist has a fault: it could not apply the reply of the model." };
